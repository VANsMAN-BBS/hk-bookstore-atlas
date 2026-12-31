import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient, QueryResultRow } from 'pg';
import {
  SNAPSHOT_SCHEMA_VERSION,
  type BookstoreSnapshot,
  type CategoryCode,
  type SnapshotBookstore,
  type ValidationIssue,
} from '@hkb/shared';
import { canonicalStringify, sha256Tagged } from './canonical';
import { exportSnapshotFromClient } from './export';
import { computeSnapshotContentHash, validateSnapshotData } from './validate';

export type SyncEnvironment = 'local' | 'staging';
export type SyncRunStatus =
  | 'RUNNING'
  | 'SYNCED'
  | 'ALREADY_SYNCED'
  | 'VALIDATION_FAILED'
  | 'VERSION_CONFLICT'
  | 'EXECUTION_FAILED'
  | 'VERIFY_FAILED'
  | 'INTERRUPTED';
export type SyncAction =
  | 'INSERT'
  | 'UPDATE'
  | 'DEACTIVATE'
  | 'RELOCATE'
  | 'CLOSE'
  | 'REACTIVATE'
  | 'IMAGE_REFERENCE_CHANGE';

export interface SyncMetaInput {
  gitCommitSha: string;
  snapshotPath?: string;
  targetEnvironment: string;
}
export interface SyncMeta {
  gitCommitSha: string;
  dataVersion: string;
  schemaVersion: string;
  snapshotHash: string;
  semanticHash: string;
  snapshotPath: string;
  targetEnvironment: SyncEnvironment;
}
export interface SyncValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
  snapshot: BookstoreSnapshot | null;
  meta: SyncMeta | null;
}

export interface SyncPlanItem {
  action: SyncAction;
  actions: SyncAction[];
  bookstoreId: string;
  slug: string;
  changes: string[];
}
export interface SyncPlan {
  planId: string;
  environment: SyncEnvironment;
  commitSha: string;
  snapshotHash: string;
  semanticHash: string;
  baseSemanticHash: string;
  dataVersion: string;
  items: SyncPlanItem[];
  conflicts: ValidationIssue[];
  valid: boolean;
  summary: {
    inserted: number;
    updated: number;
    deactivated: number;
    relocated: number;
    closed: number;
    reactivated: number;
    imageChanged: number;
  };
}

export interface SyncRunRow {
  sync_id: string;
  git_commit_sha: string;
  data_version: string;
  schema_version: string;
  snapshot_hash: string;
  semantic_hash: string | null;
  target_environment: string;
  snapshot_path: string;
  status: SyncRunStatus;
  started_at: string;
  completed_at: string | null;
  inserted_count: number;
  updated_count: number;
  deactivated_count: number;
  relocated_count: number;
  closed_count: number;
  reactivated_count: number;
  image_changed_count: number;
  error_code: string | null;
  error_summary: string | null;
  plan_hash: string | null;
}

export interface SyncExecutionResult {
  status: SyncRunStatus;
  syncId: string;
  environment: string;
  commitSha: string;
  snapshotHash: string;
  semanticHash: string | null;
  inserted: number;
  updated: number;
  deactivated: number;
  relocated: number;
  closed: number;
  reactivated: number;
  imageChanged: number;
  errorCode: string | null;
  errorSummary: string | null;
  plan: SyncPlan | null;
}

export interface SyncStateRow {
  environment: string;
  last_commit_sha: string | null;
  last_snapshot_hash: string | null;
  last_semantic_hash: string | null;
  last_data_version: string | null;
  last_sync_id: string | null;
  updated_at: string;
}

export interface SyncStatusResult {
  environment: SyncEnvironment;
  state: SyncStateRow | null;
  runs: SyncRunRow[];
  interruptedStaleRuns?: number;
}

export interface VerifySyncResult {
  ok: boolean;
  status: 'VALID' | 'MISMATCH' | 'VALIDATION_FAILED';
  issues: ValidationIssue[];
  semanticHash: string | null;
  snapshotHash: string | null;
  currentSemanticHash: string | null;
  message: string;
}

export interface ExecuteSyncOptions {
  now?: () => Date;
  /** Optional expected plan id from a prior plan/diff step. */
  expectedPlanId?: string;
  /** Commit ancestry check used by the CLI to reject an older commit. */
  isAncestor?: (ancestor: string, descendant: string) => Promise<boolean> | boolean;
}

export class SyncVerifyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SyncVerifyError';
  }
}

const COMMIT_RE = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const PRODUCTION_ENV = 'production';

export function isAllowedSyncEnvironment(value: string): value is SyncEnvironment {
  return value === 'local' || value === 'staging';
}

function normalizeTime(value: string | null): string | null {
  if (value === null) return null;
  // PostgreSQL `time` is exported as HH:MM:SS while snapshots use HH:MM.
  return /^\d{2}:\d{2}:\d{2}$/.test(value) ? value.slice(0, 5) : value;
}

export function normalizeSnapshotForSync(snapshot: BookstoreSnapshot): unknown[] {
  const byId = (a: { id: string }, b: { id: string }): number => a.id.localeCompare(b.id);
  return [...snapshot.bookstores]
    .map((bookstore) => {
      const { version: _version, updated_at: _updatedAt, ...rest } = bookstore;
      void _version;
      void _updatedAt;
      return {
        ...rest,
        locations: [...bookstore.locations].sort(byId),
        categories: [...bookstore.categories].sort(),
        opening_hours: [...bookstore.opening_hours]
          .map((hour) => ({
            ...hour,
            opens_at: normalizeTime(hour.opens_at),
            closes_at: normalizeTime(hour.closes_at),
          }))
          .sort(byId),
        images: [...bookstore.images].sort(byId),
        sources: [...bookstore.sources].sort(byId),
      };
    })
    .sort(byId);
}

export function computeSyncSemanticHash(snapshot: BookstoreSnapshot): string {
  return sha256Tagged(canonicalStringify(normalizeSnapshotForSync(snapshot)));
}

export function validateSyncSnapshot(
  snapshotInput: unknown,
  metaInput: SyncMetaInput,
): SyncValidationResult {
  const issues: ValidationIssue[] = [];
  const snapshotPath = metaInput.snapshotPath ?? 'data/snapshots/bookstores.json';
  if (metaInput.targetEnvironment === PRODUCTION_ENV) {
    issues.push({
      code: 'TARGET_ENVIRONMENT_FORBIDDEN',
      message: 'production sync is disabled in Stage 3; only local and staging are allowed',
      path: 'targetEnvironment',
    });
  } else if (!isAllowedSyncEnvironment(metaInput.targetEnvironment)) {
    issues.push({
      code: 'INVALID_TARGET_ENVIRONMENT',
      message: `unsupported sync environment "${metaInput.targetEnvironment}"; use local or staging`,
      path: 'targetEnvironment',
    });
  }
  if (!COMMIT_RE.test(metaInput.gitCommitSha)) {
    issues.push({
      code: 'INVALID_COMMIT_SHA',
      message: 'gitCommitSha must be a full 40- or 64-character lowercase hexadecimal commit SHA',
      path: 'gitCommitSha',
    });
  }
  const validation = validateSnapshotData(snapshotInput);
  issues.push(...validation.issues);
  let snapshot: BookstoreSnapshot | null = null;
  if (validation.valid && snapshotInput && typeof snapshotInput === 'object') {
    const candidate = snapshotInput as BookstoreSnapshot;
    const expectedHash = computeSnapshotContentHash(candidate.bookstores);
    if (candidate.content_hash !== expectedHash) {
      issues.push({
        code: 'CONTENT_HASH_MISMATCH',
        message: `snapshot.content_hash does not match canonical bookstores hash ${expectedHash}`,
        path: 'content_hash',
      });
    }
    if (candidate.schema_version !== SNAPSHOT_SCHEMA_VERSION) {
      issues.push({
        code: 'UNSUPPORTED_SCHEMA_VERSION',
        message: `sync supports schema_version ${SNAPSHOT_SCHEMA_VERSION}, got ${candidate.schema_version}`,
        path: 'schema_version',
      });
    }
    snapshot = candidate;
  }
  if (issues.length > 0 || !snapshot) {
    return { valid: false, issues, snapshot: null, meta: null };
  }
  const meta: SyncMeta = {
    gitCommitSha: metaInput.gitCommitSha,
    dataVersion: snapshot.data_version,
    schemaVersion: snapshot.schema_version,
    snapshotHash: snapshot.content_hash,
    semanticHash: computeSyncSemanticHash(snapshot),
    snapshotPath,
    targetEnvironment: metaInput.targetEnvironment as SyncEnvironment,
  };
  return { valid: true, issues: [], snapshot, meta };
}

const SCALAR_COMPARE_FIELDS: Array<keyof SnapshotBookstore> = [
  'slug',
  'name_zh',
  'name_en',
  'name_original',
  'description',
  'operator_name',
  'official_website',
  'contact_phone',
  'status',
  'established_at',
  'verified_at',
  'created_at',
];

function sameValue(a: unknown, b: unknown): boolean {
  return canonicalStringify(a) === canonicalStringify(b);
}

function sortById<T extends { id: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.id.localeCompare(b.id));
}

export function buildSyncPlan(
  target: BookstoreSnapshot,
  current: BookstoreSnapshot,
  meta: SyncMeta,
): SyncPlan {
  const targetById = new Map(target.bookstores.map((bookstore) => [bookstore.id, bookstore]));
  const currentById = new Map(current.bookstores.map((bookstore) => [bookstore.id, bookstore]));
  const conflicts: ValidationIssue[] = [];
  const items: SyncPlanItem[] = [];

  for (const existing of current.bookstores) {
    if (!targetById.has(existing.id)) {
      conflicts.push({
        code: 'REMOVED_BOOKSTORE_UNSUPPORTED',
        message: `bookstore ${existing.id} (${existing.slug}) is absent from the target snapshot; sync never deletes bookstores (close/deactivate through an explicit status change)`,
        path: `bookstores.${existing.id}`,
      });
    }
  }

  const slugOwners = new Map<string, string>();
  for (const existing of current.bookstores) slugOwners.set(existing.slug, existing.id);
  for (const wanted of target.bookstores) {
    const owner = slugOwners.get(wanted.slug);
    if (owner && owner !== wanted.id) {
      conflicts.push({
        code: 'SLUG_OWNED_BY_OTHER_ID',
        message: `target slug "${wanted.slug}" belongs to existing bookstore ${owner}`,
        path: `bookstores.${wanted.id}.slug`,
      });
    }
  }

  for (const wanted of target.bookstores) {
    const existing = currentById.get(wanted.id);
    if (!existing) {
      const actions: SyncAction[] = ['INSERT'];
      const changes = ['new_bookstore'];
      if (wanted.images.length > 0) {
        conflicts.push({
          code: 'IMAGE_SYNC_UNSUPPORTED',
          message: `new bookstore ${wanted.id} references images; Stage 3 sync does not upload or insert image metadata (Stage 5 boundary)`,
          path: `bookstores.${wanted.id}.images`,
        });
      }
      items.push({
        action: 'INSERT',
        actions,
        bookstoreId: wanted.id,
        slug: wanted.slug,
        changes,
      });
      continue;
    }
    const actions: SyncAction[] = [];
    const changes: string[] = [];
    for (const field of SCALAR_COMPARE_FIELDS) {
      if (
        !sameValue(
          (existing as unknown as Record<string, unknown>)[field],
          (wanted as unknown as Record<string, unknown>)[field],
        )
      ) {
        changes.push(field as string);
      }
    }
    const statusChanged = existing.status !== wanted.status;
    const oldPrimary = existing.locations.find((loc) => loc.is_primary) ?? null;
    const newPrimary = wanted.locations.find((loc) => loc.is_primary) ?? null;
    const primaryComparable = (loc: typeof oldPrimary): unknown =>
      loc
        ? {
            id: loc.id,
            district: loc.district,
            address_zh: loc.address_zh,
            address_en: loc.address_en,
            latitude: loc.latitude,
            longitude: loc.longitude,
            google_maps_place_id: loc.google_maps_place_id,
            branch_name: loc.branch_name,
          }
        : null;
    const relocated = !sameValue(primaryComparable(oldPrimary), primaryComparable(newPrimary));
    const locationsChanged = !sameValue(sortById(existing.locations), sortById(wanted.locations));
    const categoriesChanged = !sameValue(
      [...existing.categories].sort(),
      [...wanted.categories].sort(),
    );
    const hoursChanged = !sameValue(
      sortById(existing.opening_hours),
      sortById(wanted.opening_hours),
    );
    const sourcesChanged = !sameValue(sortById(existing.sources), sortById(wanted.sources));
    if (locationsChanged) changes.push(relocated ? 'primary_location' : 'locations');
    if (categoriesChanged) changes.push('categories');
    if (hoursChanged) changes.push('opening_hours');
    if (sourcesChanged) changes.push('sources');

    const currentImages = new Map(existing.images.map((image) => [image.id, image]));
    const targetImages = new Map(wanted.images.map((image) => [image.id, image]));
    for (const image of wanted.images) {
      if (!currentImages.has(image.id)) {
        conflicts.push({
          code: 'IMAGE_SYNC_UNSUPPORTED',
          message: `target image ${image.id} for bookstore ${wanted.id} does not exist in the database; Stage 3 sync cannot create image rows without Stage 5 metadata`,
          path: `bookstores.${wanted.id}.images.${image.id}`,
        });
      }
    }
    for (const image of existing.images) {
      if (!targetImages.has(image.id)) {
        conflicts.push({
          code: 'IMAGE_REMOVAL_UNSUPPORTED',
          message: `database image ${image.id} for bookstore ${wanted.id} is absent from the target snapshot; review/unpublish through Stage 5 rather than sync`,
          path: `bookstores.${wanted.id}.images.${image.id}`,
        });
      }
    }
    let imageChanged = false;
    for (const image of wanted.images) {
      const old = currentImages.get(image.id);
      if (old && !sameValue(old, image)) imageChanged = true;
    }
    if (imageChanged) {
      actions.push('IMAGE_REFERENCE_CHANGE');
      changes.push('images');
    }
    if (statusChanged) {
      if (wanted.status === 'PERMANENTLY_CLOSED') actions.unshift('CLOSE');
      else if (existing.status !== 'OPEN' && wanted.status === 'OPEN')
        actions.unshift('REACTIVATE');
      else if (['TEMPORARILY_CLOSED', 'MOVED', 'UNKNOWN'].includes(wanted.status)) {
        actions.unshift('DEACTIVATE');
      } else actions.unshift('UPDATE');
      changes.push('status');
    }
    if (relocated) {
      if (!actions.includes('RELOCATE')) actions.push('RELOCATE');
    }
    const nonStatusChanges = changes.some(
      (field) => field !== 'status' && field !== 'primary_location' && field !== 'images',
    );
    if (nonStatusChanges && !actions.includes('UPDATE')) actions.push('UPDATE');
    if (actions.length === 0) continue;
    const primary = actions[0]!;
    items.push({
      action: primary,
      actions: [...new Set(actions)],
      bookstoreId: wanted.id,
      slug: wanted.slug,
      changes: [...new Set(changes)],
    });
  }

  const baseSemanticHash = computeSyncSemanticHash(current);
  const summary = {
    inserted: items.filter((item) => item.action === 'INSERT').length,
    updated: items.filter((item) => item.action !== 'INSERT').length,
    deactivated: items.filter((item) => item.actions.includes('DEACTIVATE')).length,
    relocated: items.filter((item) => item.actions.includes('RELOCATE')).length,
    closed: items.filter((item) => item.actions.includes('CLOSE')).length,
    reactivated: items.filter((item) => item.actions.includes('REACTIVATE')).length,
    imageChanged: items.filter((item) => item.actions.includes('IMAGE_REFERENCE_CHANGE')).length,
  };
  const planCore = {
    format: 'hkb-sync-plan-v1',
    environment: meta.targetEnvironment,
    commitSha: meta.gitCommitSha,
    snapshotHash: meta.snapshotHash,
    semanticHash: meta.semanticHash,
    baseSemanticHash,
    items,
    conflicts,
  };
  return {
    planId: sha256Tagged(canonicalStringify(planCore)),
    environment: meta.targetEnvironment,
    commitSha: meta.gitCommitSha,
    snapshotHash: meta.snapshotHash,
    semanticHash: meta.semanticHash,
    baseSemanticHash,
    dataVersion: meta.dataVersion,
    items,
    conflicts,
    valid: conflicts.length === 0,
    summary,
  };
}

function toIso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString();
}

function mapSyncRunRow(row: QueryResultRow): SyncRunRow {
  return {
    sync_id: String(row.sync_id),
    git_commit_sha: String(row.git_commit_sha),
    data_version: String(row.data_version),
    schema_version: String(row.schema_version),
    snapshot_hash: String(row.snapshot_hash),
    semantic_hash: row.semantic_hash === null ? null : String(row.semantic_hash),
    target_environment: String(row.target_environment),
    snapshot_path: String(row.snapshot_path),
    status: String(row.status) as SyncRunStatus,
    started_at: toIso(row.started_at) ?? String(row.started_at),
    completed_at: toIso(row.completed_at),
    inserted_count: Number(row.inserted_count ?? 0),
    updated_count: Number(row.updated_count ?? 0),
    deactivated_count: Number(row.deactivated_count ?? 0),
    relocated_count: Number(row.relocated_count ?? 0),
    closed_count: Number(row.closed_count ?? 0),
    reactivated_count: Number(row.reactivated_count ?? 0),
    image_changed_count: Number(row.image_changed_count ?? 0),
    error_code: row.error_code === null ? null : String(row.error_code),
    error_summary: row.error_summary === null ? null : String(row.error_summary),
    plan_hash: row.plan_hash === null ? null : String(row.plan_hash),
  };
}

function mapSyncStateRow(row: QueryResultRow): SyncStateRow {
  return {
    environment: String(row.environment),
    last_commit_sha: row.last_commit_sha === null ? null : String(row.last_commit_sha),
    last_snapshot_hash: row.last_snapshot_hash === null ? null : String(row.last_snapshot_hash),
    last_semantic_hash: row.last_semantic_hash === null ? null : String(row.last_semantic_hash),
    last_data_version: row.last_data_version === null ? null : String(row.last_data_version),
    last_sync_id: row.last_sync_id === null ? null : String(row.last_sync_id),
    updated_at: toIso(row.updated_at) ?? String(row.updated_at),
  };
}

async function readSnapshotInTransaction(
  client: PoolClient,
  options: { dataVersion?: string; generatedAt?: Date; generator?: string } = {},
): Promise<BookstoreSnapshot> {
  await client.query('begin transaction isolation level repeatable read read only');
  try {
    const snapshot = await exportSnapshotFromClient(client, options);
    await client.query('commit');
    return snapshot;
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  }
}

export async function getSyncStatus(pool: Pool, environment: string): Promise<SyncStatusResult> {
  if (!isAllowedSyncEnvironment(environment)) {
    throw new Error(`Unsupported sync environment "${environment}"`);
  }
  const stateResult = await pool.query('select * from public.sync_state where environment = $1', [
    environment,
  ]);
  const runsResult = await pool.query(
    'select * from public.sync_runs where target_environment = $1 order by started_at desc, sync_id desc limit 20',
    [environment],
  );
  return {
    environment,
    state: stateResult.rows[0] ? mapSyncStateRow(stateResult.rows[0]) : null,
    runs: runsResult.rows.map(mapSyncRunRow),
  };
}

export async function diffSync(
  pool: Pool,
  snapshotInput: unknown,
  metaInput: SyncMetaInput,
): Promise<{ validation: SyncValidationResult; plan: SyncPlan | null }> {
  const validation = validateSyncSnapshot(snapshotInput, metaInput);
  if (!validation.valid || !validation.snapshot || !validation.meta) {
    return { validation, plan: null };
  }
  const client = await pool.connect();
  try {
    const current = await readSnapshotInTransaction(client);
    return { validation, plan: buildSyncPlan(validation.snapshot, current, validation.meta) };
  } finally {
    client.release();
  }
}

export async function verifySync(
  pool: Pool,
  snapshotInput: unknown,
  metaInput: SyncMetaInput,
): Promise<VerifySyncResult> {
  const validation = validateSyncSnapshot(snapshotInput, metaInput);
  if (!validation.valid || !validation.snapshot || !validation.meta) {
    return {
      ok: false,
      status: 'VALIDATION_FAILED',
      issues: validation.issues,
      semanticHash: null,
      snapshotHash: null,
      currentSemanticHash: null,
      message: 'Target snapshot failed validation',
    };
  }
  const client = await pool.connect();
  try {
    const current = await readSnapshotInTransaction(client);
    const currentSemanticHash = computeSyncSemanticHash(current);
    const ok = currentSemanticHash === validation.meta.semanticHash;
    return {
      ok,
      status: ok ? 'VALID' : 'MISMATCH',
      issues: [],
      semanticHash: validation.meta.semanticHash,
      snapshotHash: validation.meta.snapshotHash,
      currentSemanticHash,
      message: ok
        ? 'Database business state matches the target snapshot semantic hash'
        : `Database state mismatch: expected ${validation.meta.semanticHash}, got ${currentSemanticHash}`,
    };
  } finally {
    client.release();
  }
}

async function insertRun(
  client: PoolClient,
  fields: {
    syncId: string;
    meta: SyncMeta | null;
    metaInput: SyncMetaInput;
    status: SyncRunStatus;
    startedAt: string;
    completedAt: string | null;
    counts?: Partial<
      Record<
        | 'inserted'
        | 'updated'
        | 'deactivated'
        | 'relocated'
        | 'closed'
        | 'reactivated'
        | 'imageChanged',
        number
      >
    >;
    errorCode?: string | null;
    errorSummary?: string | null;
    planHash?: string | null;
    semanticHash?: string | null;
  },
): Promise<void> {
  const counts = fields.counts ?? {};
  const snapshotHash = fields.meta?.snapshotHash ?? '';
  const dataVersion = fields.meta?.dataVersion ?? '';
  const schemaVersion = fields.meta?.schemaVersion ?? '';
  const env =
    fields.meta?.targetEnvironment ??
    (fields.metaInput.targetEnvironment === 'staging'
      ? 'staging'
      : fields.metaInput.targetEnvironment);
  await client.query(
    `insert into public.sync_runs (
       sync_id, git_commit_sha, data_version, schema_version, snapshot_hash, semantic_hash,
       target_environment, snapshot_path, status, started_at, completed_at,
       inserted_count, updated_count, deactivated_count, relocated_count, closed_count,
       reactivated_count, image_changed_count, error_code, error_summary, plan_hash
     ) values (
       $1, $2, $3, $4, $5, $6,
       $7, $8, $9, $10::timestamptz, $11::timestamptz,
       $12, $13, $14, $15, $16,
       $17, $18, $19, $20, $21
     )`,
    [
      fields.syncId,
      fields.metaInput.gitCommitSha,
      dataVersion,
      schemaVersion,
      snapshotHash,
      fields.semanticHash ?? fields.meta?.semanticHash ?? null,
      env,
      fields.metaInput.snapshotPath ?? 'data/snapshots/bookstores.json',
      fields.status,
      fields.startedAt,
      fields.completedAt,
      counts.inserted ?? 0,
      counts.updated ?? 0,
      counts.deactivated ?? 0,
      counts.relocated ?? 0,
      counts.closed ?? 0,
      counts.reactivated ?? 0,
      counts.imageChanged ?? 0,
      fields.errorCode ?? null,
      fields.errorSummary ? fields.errorSummary.slice(0, 1000) : null,
      fields.planHash ?? null,
    ],
  );
}

async function loadCategoryIds(client: PoolClient): Promise<Map<string, string>> {
  const result = await client.query<{ id: string; code: string }>(
    'select id, code from public.categories',
  );
  return new Map(result.rows.map((row) => [row.code, row.id]));
}

async function insertChildren(
  client: PoolClient,
  bookstoreId: string,
  target: SnapshotBookstore,
  categoryIds: Map<string, string>,
): Promise<void> {
  for (const location of target.locations) {
    await client.query(
      `insert into public.bookstore_locations (
         id, bookstore_id, branch_name, district, address_zh, address_en,
         latitude, longitude, google_maps_place_id, location_note, is_primary
       ) values ($1, $2, $3, $4::public.hk_district, $5, $6, $7, $8, $9, $10, $11)`,
      [
        location.id,
        bookstoreId,
        location.branch_name,
        location.district,
        location.address_zh,
        location.address_en,
        location.latitude,
        location.longitude,
        location.google_maps_place_id,
        location.location_note,
        location.is_primary,
      ],
    );
  }
  for (const category of target.categories as CategoryCode[]) {
    const categoryId = categoryIds.get(category);
    if (!categoryId) throw new Error(`SYNC_UNKNOWN_CATEGORY:${category}`);
    await client.query(
      `insert into public.bookstore_categories (bookstore_id, category_id)
       values ($1, $2) on conflict do nothing`,
      [bookstoreId, categoryId],
    );
  }
  for (const hour of target.opening_hours) {
    await client.query(
      `insert into public.opening_hours (
         id, bookstore_id, location_id, day_of_week, specific_date,
         is_closed, is_24_hours, opens_at, closes_at, closes_next_day,
         valid_from, valid_until, note
       ) values ($1, $2, $3, $4, $5::date, $6, $7, $8::time, $9::time, $10, $11::date, $12::date, $13)`,
      [
        hour.id,
        bookstoreId,
        hour.location_id,
        hour.day_of_week,
        hour.specific_date,
        hour.is_closed,
        hour.is_24_hours,
        hour.opens_at,
        hour.closes_at,
        hour.closes_next_day,
        hour.valid_from,
        hour.valid_until,
        hour.note,
      ],
    );
  }
  for (const source of target.sources) {
    await client.query(
      `insert into public.data_sources (
         id, bookstore_id, location_id, field_name, source_type, source_url,
         source_title, publisher, collected_at, verified_at, trust_level, notes
       ) values ($1, $2, $3, $4, $5::public.data_source_type, $6, $7, $8, $9::timestamptz, $10::timestamptz, $11, $12)`,
      [
        source.id,
        bookstoreId,
        source.location_id,
        source.field_name,
        source.source_type,
        source.source_url,
        source.source_title,
        source.publisher,
        source.collected_at,
        source.verified_at,
        source.trust_level,
        source.notes,
      ],
    );
  }
}

function bookstoreParams(bookstore: SnapshotBookstore): unknown[] {
  return [
    bookstore.id,
    bookstore.slug,
    bookstore.name_zh,
    bookstore.name_en,
    bookstore.name_original,
    bookstore.description,
    bookstore.operator_name,
    bookstore.official_website,
    bookstore.contact_phone,
    bookstore.status,
    bookstore.established_at,
    bookstore.created_at,
    bookstore.updated_at,
    bookstore.verified_at,
    bookstore.version,
  ];
}

async function applyInsert(
  client: PoolClient,
  target: SnapshotBookstore,
  categoryIds: Map<string, string>,
): Promise<void> {
  await client.query(
    `insert into public.bookstores (
       id, slug, name_zh, name_en, name_original, description, operator_name,
       official_website, contact_phone, status, established_at,
       created_at, updated_at, verified_at, version
     ) values (
       $1, $2, $3, $4, $5, $6, $7, $8, $9, $10::public.bookstore_status,
       $11::date, $12::timestamptz, $13::timestamptz, $14::timestamptz, $15
     )`,
    bookstoreParams(target),
  );
  await client.query("select set_config('app.suppress_bookstore_touch', 'on', true)");
  try {
    await insertChildren(client, target.id, target, categoryIds);
  } finally {
    await client
      .query("select set_config('app.suppress_bookstore_touch', '', true)")
      .catch(() => undefined);
  }
}

async function applyUpdate(
  client: PoolClient,
  target: SnapshotBookstore,
  categoryIds: Map<string, string>,
): Promise<void> {
  await client.query(
    `update public.bookstores
     set slug = $2, name_zh = $3, name_en = $4, name_original = $5, description = $6,
         operator_name = $7, official_website = $8, contact_phone = $9,
         status = $10::public.bookstore_status, established_at = $11::date,
         created_at = $12::timestamptz, verified_at = $13::timestamptz
     where id = $1`,
    [
      target.id,
      target.slug,
      target.name_zh,
      target.name_en,
      target.name_original,
      target.description,
      target.operator_name,
      target.official_website,
      target.contact_phone,
      target.status,
      target.established_at,
      target.created_at,
      target.verified_at,
    ],
  );
  await client.query("select set_config('app.suppress_bookstore_touch', 'on', true)");
  try {
    await client.query('delete from public.opening_hours where bookstore_id = $1', [target.id]);
    await client.query('delete from public.bookstore_categories where bookstore_id = $1', [
      target.id,
    ]);
    await client.query('delete from public.data_sources where bookstore_id = $1', [target.id]);
    await client.query(
      'update public.bookstore_locations set is_primary = false where bookstore_id = $1',
      [target.id],
    );
    const targetLocationIds = target.locations.map((location) => location.id);
    if (targetLocationIds.length === 0) {
      await client.query('delete from public.bookstore_locations where bookstore_id = $1', [
        target.id,
      ]);
    } else {
      await client.query(
        `delete from public.bookstore_locations
         where bookstore_id = $1 and not (id = any($2::uuid[]))`,
        [target.id, targetLocationIds],
      );
    }
    for (const location of target.locations) {
      const updated = await client.query(
        `update public.bookstore_locations
         set branch_name = $3, district = $4::public.hk_district,
             address_zh = $5, address_en = $6, latitude = $7, longitude = $8,
             google_maps_place_id = $9, location_note = $10, is_primary = $11
         where id = $1 and bookstore_id = $2`,
        [
          location.id,
          target.id,
          location.branch_name,
          location.district,
          location.address_zh,
          location.address_en,
          location.latitude,
          location.longitude,
          location.google_maps_place_id,
          location.location_note,
          location.is_primary,
        ],
      );
      if (updated.rowCount === 0) {
        await client.query(
          `insert into public.bookstore_locations (
             id, bookstore_id, branch_name, district, address_zh, address_en,
             latitude, longitude, google_maps_place_id, location_note, is_primary
           ) values ($1, $2, $3, $4::public.hk_district, $5, $6, $7, $8, $9, $10, $11)`,
          [
            location.id,
            target.id,
            location.branch_name,
            location.district,
            location.address_zh,
            location.address_en,
            location.latitude,
            location.longitude,
            location.google_maps_place_id,
            location.location_note,
            location.is_primary,
          ],
        );
      }
    }
    for (const category of target.categories as CategoryCode[]) {
      const categoryId = categoryIds.get(category);
      if (!categoryId) throw new Error(`SYNC_UNKNOWN_CATEGORY:${category}`);
      await client.query(
        `insert into public.bookstore_categories (bookstore_id, category_id)
         values ($1, $2) on conflict do nothing`,
        [target.id, categoryId],
      );
    }
    for (const hour of target.opening_hours) {
      await client.query(
        `insert into public.opening_hours (
           id, bookstore_id, location_id, day_of_week, specific_date,
           is_closed, is_24_hours, opens_at, closes_at, closes_next_day,
           valid_from, valid_until, note
         ) values ($1, $2, $3, $4, $5::date, $6, $7, $8::time, $9::time, $10, $11::date, $12::date, $13)`,
        [
          hour.id,
          target.id,
          hour.location_id,
          hour.day_of_week,
          hour.specific_date,
          hour.is_closed,
          hour.is_24_hours,
          hour.opens_at,
          hour.closes_at,
          hour.closes_next_day,
          hour.valid_from,
          hour.valid_until,
          hour.note,
        ],
      );
    }
    for (const source of target.sources) {
      await client.query(
        `insert into public.data_sources (
           id, bookstore_id, location_id, field_name, source_type, source_url,
           source_title, publisher, collected_at, verified_at, trust_level, notes
         ) values ($1, $2, $3, $4, $5::public.data_source_type, $6, $7, $8, $9::timestamptz, $10::timestamptz, $11, $12)`,
        [
          source.id,
          target.id,
          source.location_id,
          source.field_name,
          source.source_type,
          source.source_url,
          source.source_title,
          source.publisher,
          source.collected_at,
          source.verified_at,
          source.trust_level,
          source.notes,
        ],
      );
    }
    if (target.images.length > 0) {
      await client.query(
        'update public.bookstore_images set is_cover = false where bookstore_id = $1',
        [target.id],
      );
      for (const image of target.images) {
        await client.query(
          `update public.bookstore_images
           set location_id = $3, image_type = $4::public.image_type, storage_path = $5,
               source_type = $6::public.image_source_type, source_url = $7,
               copyright_status = $8::public.copyright_status, caption = $9,
               alt_text_zh = $10, alt_text_en = $11, attribution = $12, license_note = $13,
               is_cover = $14, created_at = $15::timestamptz
           where id = $1 and bookstore_id = $2`,
          [
            image.id,
            target.id,
            image.location_id,
            image.image_type,
            image.storage_path,
            image.source_type,
            image.source_url,
            image.copyright_status,
            image.caption,
            image.alt_text_zh,
            image.alt_text_en,
            image.attribution,
            image.license_note,
            image.is_cover,
            image.created_at,
          ],
        );
      }
    }
  } finally {
    await client
      .query("select set_config('app.suppress_bookstore_touch', '', true)")
      .catch(() => undefined);
  }
}

function resultCounts(plan: SyncPlan | null): {
  inserted: number;
  updated: number;
  deactivated: number;
  relocated: number;
  closed: number;
  reactivated: number;
  imageChanged: number;
} {
  return (
    plan?.summary ?? {
      inserted: 0,
      updated: 0,
      deactivated: 0,
      relocated: 0,
      closed: 0,
      reactivated: 0,
      imageChanged: 0,
    }
  );
}

function makeResult(
  status: SyncRunStatus,
  syncId: string,
  metaInput: SyncMetaInput,
  meta: SyncMeta | null,
  plan: SyncPlan | null,
  extra: {
    errorCode?: string | null;
    errorSummary?: string | null;
    counts?: ReturnType<typeof resultCounts>;
  } = {},
): SyncExecutionResult {
  const counts = extra.counts ?? resultCounts(plan);
  return {
    status,
    syncId,
    environment: meta?.targetEnvironment ?? metaInput.targetEnvironment,
    commitSha: metaInput.gitCommitSha,
    snapshotHash: meta?.snapshotHash ?? '',
    semanticHash: meta?.semanticHash ?? null,
    inserted: counts.inserted,
    updated: counts.updated,
    deactivated: counts.deactivated,
    relocated: counts.relocated,
    closed: counts.closed,
    reactivated: counts.reactivated,
    imageChanged: counts.imageChanged,
    errorCode: extra.errorCode ?? null,
    errorSummary: extra.errorSummary ?? null,
    plan,
  };
}

export async function executeSync(
  pool: Pool,
  snapshotInput: unknown,
  metaInput: SyncMetaInput,
  options: ExecuteSyncOptions = {},
): Promise<SyncExecutionResult> {
  const now = options.now ?? (() => new Date());
  const startedAt = now().toISOString();
  const syncId = randomUUID();
  const validation = validateSyncSnapshot(snapshotInput, metaInput);
  const client = await pool.connect();
  let lockHeld = false;
  try {
    const lock = await client.query<{ locked: boolean }>(
      `select pg_try_advisory_lock(hashtext('hkb-bookstore-sync')) as locked`,
    );
    lockHeld = Boolean(lock.rows[0]?.locked);
    if (!lockHeld) {
      return makeResult('EXECUTION_FAILED', syncId, metaInput, validation.meta, null, {
        errorCode: 'SYNC_LOCKED',
        errorSummary: 'another sync operation holds the advisory lock',
      });
    }

    const interrupted = await client.query<{ sync_id: string }>(
      `update public.sync_runs
       set status = 'INTERRUPTED', completed_at = now(),
           error_code = coalesce(error_code, 'INTERRUPTED'),
           error_summary = coalesce(error_summary, 'Previous sync run did not complete; marked interrupted after acquiring the sync lock')
       where target_environment = $1 and status = 'RUNNING'
       returning sync_id`,
      [metaInput.targetEnvironment],
    );
    void interrupted;

    if (!validation.valid || !validation.snapshot || !validation.meta) {
      const summary = validation.issues
        .map((issue) => `${issue.code}: ${issue.message}`)
        .join('; ')
        .slice(0, 900);
      try {
        await insertRun(client, {
          syncId,
          meta: validation.meta,
          metaInput,
          status: 'VALIDATION_FAILED',
          startedAt,
          completedAt: now().toISOString(),
          errorCode: 'VALIDATION_FAILED',
          errorSummary: summary || 'snapshot validation failed',
        });
      } catch {
        // If meta is not valid enough for the audit row, still return validation failure.
      }
      return makeResult('VALIDATION_FAILED', syncId, metaInput, validation.meta, null, {
        errorCode: 'VALIDATION_FAILED',
        errorSummary: summary || 'snapshot validation failed',
      });
    }
    const target = validation.snapshot;
    const meta = validation.meta;
    const current = await readSnapshotInTransaction(client, {
      dataVersion: target.data_version,
      generatedAt: new Date(target.generated_at),
      generator: target.generator,
    });
    const currentSemanticHash = computeSyncSemanticHash(current);
    const stateResult = await client.query(
      'select * from public.sync_state where environment = $1',
      [meta.targetEnvironment],
    );
    const state = stateResult.rows[0] ? mapSyncStateRow(stateResult.rows[0]) : null;

    const failAndRecord = async (
      status: SyncRunStatus,
      errorCode: string,
      message: string,
      plan: SyncPlan | null = null,
    ): Promise<SyncExecutionResult> => {
      const at = now().toISOString();
      await insertRun(client, {
        syncId,
        meta,
        metaInput,
        status,
        startedAt,
        completedAt: at,
        errorCode,
        errorSummary: message,
        planHash: plan?.planId ?? null,
        semanticHash: meta.semanticHash,
      });
      return makeResult(status, syncId, metaInput, meta, plan, {
        errorCode,
        errorSummary: message,
        counts: plan ? resultCounts(plan) : undefined,
      });
    };

    if (state) {
      if (state.last_semantic_hash && currentSemanticHash !== state.last_semantic_hash) {
        return failAndRecord(
          'VERSION_CONFLICT',
          'DATABASE_DRIFT',
          `database state differs from the last synced snapshot (${state.last_semantic_hash}); refusing to overwrite without review`,
        );
      }
      if (state.last_snapshot_hash === meta.snapshotHash) {
        const at = now().toISOString();
        await insertRun(client, {
          syncId,
          meta,
          metaInput,
          status: 'ALREADY_SYNCED',
          startedAt,
          completedAt: at,
          semanticHash: meta.semanticHash,
        });
        return makeResult('ALREADY_SYNCED', syncId, metaInput, meta, null, {
          counts: resultCounts(null),
        });
      }
      if (state.last_commit_sha) {
        if (meta.gitCommitSha === state.last_commit_sha) {
          return failAndRecord(
            'VERSION_CONFLICT',
            'COMMIT_HASH_MISMATCH',
            'the same git commit produced a different snapshot hash; refusing to apply',
          );
        }
        const older =
          options.isAncestor !== undefined
            ? await options.isAncestor(meta.gitCommitSha, state.last_commit_sha)
            : false;
        if (older) {
          return failAndRecord(
            'VERSION_CONFLICT',
            'OLD_COMMIT_REJECTED',
            `commit ${meta.gitCommitSha} is older than the last synced commit ${state.last_commit_sha}`,
          );
        }
      }
    }

    const plan = buildSyncPlan(target, current, meta);
    if (!plan.valid) {
      const message = plan.conflicts
        .map((issue) => `${issue.code}: ${issue.message}`)
        .join('; ')
        .slice(0, 900);
      return failAndRecord('VALIDATION_FAILED', 'PLAN_CONFLICT', message, plan);
    }
    if (options.expectedPlanId && options.expectedPlanId !== plan.planId) {
      return failAndRecord(
        'VERSION_CONFLICT',
        'PLAN_MISMATCH',
        `confirmed plan ${options.expectedPlanId} does not match current plan ${plan.planId}`,
        plan,
      );
    }

    const counts = resultCounts(plan);
    await insertRun(client, {
      syncId,
      meta,
      metaInput,
      status: 'RUNNING',
      startedAt,
      completedAt: null,
      counts,
      planHash: plan.planId,
      semanticHash: meta.semanticHash,
    });

    const targetById = new Map(target.bookstores.map((bookstore) => [bookstore.id, bookstore]));
    try {
      await client.query('begin');
      const categoryIds = await loadCategoryIds(client);
      for (const item of plan.items) {
        const wanted = targetById.get(item.bookstoreId)!;
        if (item.action === 'INSERT') {
          await applyInsert(client, wanted, categoryIds);
        } else {
          await applyUpdate(client, wanted, categoryIds);
        }
      }
      const after = await exportSnapshotFromClient(client, {
        dataVersion: target.data_version,
        generatedAt: new Date(target.generated_at),
        generator: target.generator,
      });
      const afterSemanticHash = computeSyncSemanticHash(after);
      if (afterSemanticHash !== meta.semanticHash) {
        throw new SyncVerifyError(
          `database read-back semantic hash ${afterSemanticHash} does not match target ${meta.semanticHash}`,
        );
      }
      await client.query(
        `insert into public.sync_state (
           environment, last_commit_sha, last_snapshot_hash, last_semantic_hash,
           last_data_version, last_sync_id, updated_at
         ) values ($1, $2, $3, $4, $5, $6, now())
         on conflict (environment) do update set
           last_commit_sha = excluded.last_commit_sha,
           last_snapshot_hash = excluded.last_snapshot_hash,
           last_semantic_hash = excluded.last_semantic_hash,
           last_data_version = excluded.last_data_version,
           last_sync_id = excluded.last_sync_id,
           updated_at = now()`,
        [
          meta.targetEnvironment,
          meta.gitCommitSha,
          meta.snapshotHash,
          meta.semanticHash,
          meta.dataVersion,
          syncId,
        ],
      );
      await client.query(
        `update public.sync_runs
         set status = 'SYNCED', completed_at = now(),
             error_code = null, error_summary = null
         where sync_id = $1`,
        [syncId],
      );
      await client.query('commit');
      return makeResult('SYNCED', syncId, metaInput, meta, plan);
    } catch (error) {
      await client.query('rollback').catch(() => undefined);
      const isVerifyError = error instanceof SyncVerifyError;
      const status: SyncRunStatus = isVerifyError ? 'VERIFY_FAILED' : 'EXECUTION_FAILED';
      const errorCode = isVerifyError ? 'VERIFY_FAILED' : 'EXECUTION_FAILED';
      const message = error instanceof Error ? error.message : String(error);
      await client.query(
        `update public.sync_runs
         set status = $2, completed_at = now(), error_code = $3, error_summary = $4
         where sync_id = $1`,
        [syncId, status, errorCode, message.replace(/\s+/g, ' ').slice(0, 900)],
      );
      return makeResult(status, syncId, metaInput, meta, plan, {
        errorCode,
        errorSummary: message.replace(/\s+/g, ' ').slice(0, 900),
        counts,
      });
    }
  } finally {
    if (lockHeld) {
      await client
        .query(`select pg_advisory_unlock(hashtext('hkb-bookstore-sync'))`)
        .catch(() => undefined);
    }
    client.release();
  }
}
