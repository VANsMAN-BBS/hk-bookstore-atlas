import type { Pool, PoolClient, QueryResultRow } from 'pg';
import type {
  CategoryCode,
  DistrictCode,
  ImportBatch,
  ImportBookstoreRecord,
  ImportExecutionResult,
  ImportIssue,
  ImportPlan,
  ImportPlanItem,
  ImportPreviewResult,
  SnapshotLocation,
  SnapshotOpeningHours,
} from '@hkb/shared';
import { canonicalStringify, sha256Tagged } from './canonical';
import { validateImportBatchData } from './validate';

export interface CurrentBookstore {
  id: string;
  slug: string;
  version: number;
  updated_at: string;
  name_zh: string | null;
  name_en: string | null;
  district: DistrictCode | null;
  latitude: number | null;
  longitude: number | null;
}

export interface ImportOptions {
  dataVersion?: string | null;
  now?: Date;
}

export class ImportValidationError extends Error {
  constructor(public readonly errors: ImportIssue[]) {
    super(`Import batch failed validation: ${errors.map((issue) => issue.message).join('; ')}`);
    this.name = 'ImportValidationError';
  }
}

export class ImportPlanConflictError extends Error {
  constructor(public readonly plan: ImportPlan) {
    super(`Import plan has ${plan.conflicts.length} conflict(s)`);
    this.name = 'ImportPlanConflictError';
  }
}

export class ImportPlanMismatchError extends Error {
  constructor(
    public readonly confirmedPlanId: string,
    public readonly actualPlanId: string,
  ) {
    super(
      `Plan mismatch: confirmed ${confirmedPlanId} but the plan against the current database is ${actualPlanId}. Preview again.`,
    );
    this.name = 'ImportPlanMismatchError';
  }
}

export function normalizeTimestamp(value: string | Date): string | null {
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
}

function normalizeName(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}

function haversineMeters(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const earthRadius = 6371000;
  const dLat = toRadians(b.latitude - a.latitude);
  const dLng = toRadians(b.longitude - a.longitude);
  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadius * Math.asin(Math.sqrt(h));
}

function primaryCoordinates(record: {
  locations: Array<{ latitude: number; longitude: number; is_primary: boolean }>;
}): { latitude: number; longitude: number } | null {
  const location = record.locations.find((item) => item.is_primary) ?? record.locations[0];
  if (!location) return null;
  return { latitude: location.latitude, longitude: location.longitude };
}

function primaryDistrict(record: {
  locations: Array<{ district: string; is_primary: boolean }>;
}): string | null {
  const location = record.locations.find((item) => item.is_primary) ?? record.locations[0];
  return location?.district ?? null;
}

/**
 * Pure planning step. It never writes. Every item is either a create or a
 * pinned update; anything that could overwrite newer data becomes a conflict
 * and blocks execution. The plan id binds the confirmed preview to the exact
 * incoming records and current database state.
 */
export function buildImportPlan(
  batch: ImportBatch,
  current: CurrentBookstore[],
  options: ImportOptions = {},
): ImportPlan {
  const currentById = new Map(current.map((row) => [row.id, row]));
  const currentBySlug = new Map(current.map((row) => [row.slug, row]));
  const seenIds = new Set<string>();
  const seenSlugs = new Set<string>();
  const items: ImportPlanItem[] = [];
  const conflicts: ImportIssue[] = [];
  const warnings: ImportIssue[] = [];

  batch.records.forEach((record, index) => {
    const path = `records[${index}]`;
    const identity = { record_id: record.id, record_slug: record.slug };

    if (seenIds.has(record.id)) {
      conflicts.push({
        code: 'DUPLICATE_INCOMING_ID',
        message: `Bookstore id "${record.id}" appears more than once in the batch`,
        path: `${path}.id`,
        ...identity,
      });
      return;
    }
    if (seenSlugs.has(record.slug)) {
      conflicts.push({
        code: 'DUPLICATE_INCOMING_SLUG',
        message: `Bookstore slug "${record.slug}" appears more than once in the batch`,
        path: `${path}.slug`,
        ...identity,
      });
      return;
    }
    seenIds.add(record.id);
    seenSlugs.add(record.slug);

    const byId = currentById.get(record.id);
    const bySlug = currentBySlug.get(record.slug);
    const conflictCountBefore = conflicts.length;

    if (byId && bySlug && byId.id !== bySlug.id) {
      conflicts.push({
        code: 'ID_SLUG_MISMATCH',
        message: `id "${record.id}" and slug "${record.slug}" belong to two different existing bookstores`,
        path,
        ...identity,
      });
      return;
    }

    if (!byId && bySlug) {
      conflicts.push({
        code: 'SLUG_OWNED_BY_OTHER_ID',
        message: `slug "${record.slug}" is already owned by bookstore ${bySlug.id}; import the correct id or choose a new slug`,
        path: `${path}.slug`,
        ...identity,
      });
      return;
    }

    if (byId) {
      if (byId.slug !== record.slug && bySlug && bySlug.id !== byId.id) {
        conflicts.push({
          code: 'SLUG_IN_USE',
          message: `slug "${record.slug}" is already used by bookstore ${bySlug.id}`,
          path: `${path}.slug`,
          ...identity,
        });
      }

      const incomingTimestamp =
        record.updated_at === undefined ? null : normalizeTimestamp(record.updated_at);

      if (record.version === undefined || record.version < 1) {
        conflicts.push({
          code: 'MISSING_VERSION_PIN',
          message: 'Updating an existing bookstore requires its current version (export it first)',
          path: `${path}.version`,
          ...identity,
        });
      } else if (record.version !== byId.version) {
        conflicts.push({
          code: 'STALE_VERSION',
          message: `version ${record.version} is stale; database has version ${byId.version}`,
          path: `${path}.version`,
          ...identity,
        });
      }

      if (record.updated_at === undefined) {
        conflicts.push({
          code: 'MISSING_UPDATED_AT_PIN',
          message:
            'Updating an existing bookstore requires its current updated_at (export it first)',
          path: `${path}.updated_at`,
          ...identity,
        });
      } else if (incomingTimestamp === null) {
        conflicts.push({
          code: 'INVALID_UPDATED_AT_PIN',
          message: `updated_at "${record.updated_at}" is not a valid timestamp`,
          path: `${path}.updated_at`,
          ...identity,
        });
      } else if (incomingTimestamp !== byId.updated_at) {
        conflicts.push({
          code: 'STALE_UPDATED_AT',
          message: `updated_at ${incomingTimestamp} does not match database value ${byId.updated_at}`,
          path: `${path}.updated_at`,
          ...identity,
        });
      }

      if (conflicts.length === conflictCountBefore) {
        items.push({
          action: 'update',
          id: record.id,
          slug: record.slug,
          current_version: byId.version,
          incoming_version: record.version ?? null,
          current_updated_at: byId.updated_at,
          incoming_updated_at: incomingTimestamp,
        });
      }
    } else {
      items.push({
        action: 'create',
        id: record.id,
        slug: record.slug,
        current_version: null,
        incoming_version: record.version ?? null,
        current_updated_at: null,
        incoming_updated_at:
          record.updated_at === undefined ? null : normalizeTimestamp(record.updated_at),
      });
    }

    // Soft duplicate warnings against other existing bookstores.
    const incomingNameKeys = new Set(
      [record.name_zh, record.name_en, record.name_original]
        .map((name) => normalizeName(name))
        .filter((key) => key.length > 0),
    );
    const incomingCoords = primaryCoordinates(record);
    const incomingDistrict = primaryDistrict(record);
    for (const other of current) {
      if (other.id === record.id) continue;
      const otherNames = [other.name_zh, other.name_en]
        .map((name) => normalizeName(name))
        .filter((key) => key.length > 0);
      const nameMatch = otherNames.some((key) => incomingNameKeys.has(key));
      if (!nameMatch) continue;

      let reason: string | null = null;
      if (
        incomingCoords &&
        other.latitude !== null &&
        other.longitude !== null &&
        haversineMeters(incomingCoords, {
          latitude: other.latitude,
          longitude: other.longitude,
        }) <= 50
      ) {
        reason = 'same normalized name and coordinates within 50 m';
      } else if (incomingDistrict && other.district === incomingDistrict) {
        reason = 'same normalized name and district';
      }
      if (reason) {
        warnings.push({
          code: 'POSSIBLE_DUPLICATE',
          message: `Possible duplicate of existing bookstore ${other.id} (${other.slug}): ${reason}`,
          path,
          ...identity,
        });
      }
    }
  });

  const sourceFingerprint = sha256Tagged(canonicalStringify(batch.records));
  const identityPayload = {
    format_version: 1 as const,
    schema_version: batch.schema_version,
    data_version: options.dataVersion ?? null,
    source_fingerprint: sourceFingerprint,
    items,
    conflicts,
    warnings,
  };
  const planId = sha256Tagged(canonicalStringify(identityPayload));

  return {
    plan_id: planId,
    ...identityPayload,
    created_at: (options.now ?? new Date()).toISOString(),
    summary: {
      create: items.filter((item) => item.action === 'create').length,
      update: items.filter((item) => item.action === 'update').length,
    },
  };
}

export function previewImport(
  batch: ImportBatch,
  current: CurrentBookstore[],
  options: ImportOptions = {},
): ImportPreviewResult {
  const validation = validateImportBatchData(batch);
  if (!validation.valid) {
    return {
      valid: false,
      errors: validation.issues.map((issue) => ({
        code: issue.code,
        message: issue.message,
        path: issue.path,
      })),
      warnings: [],
      plan: null,
    };
  }
  const plan = buildImportPlan(batch, current, options);
  return {
    valid: plan.conflicts.length === 0,
    errors: plan.conflicts,
    warnings: plan.warnings,
    plan,
  };
}

// ---------------------------------------------------------------------------
// PostgreSQL integration
// ---------------------------------------------------------------------------
interface CurrentRow extends QueryResultRow {
  id: string;
  slug: string;
  version: number;
  updated_at: Date | string;
  name_zh: string | null;
  name_en: string | null;
  district: string | null;
  latitude: number | string | null;
  longitude: number | string | null;
}

export async function getCurrentBookstores(client: Pool | PoolClient): Promise<CurrentBookstore[]> {
  const result = await client.query<CurrentRow>(`
    select
      b.id,
      b.slug,
      b.version,
      b.updated_at,
      b.name_zh,
      b.name_en,
      loc.district,
      loc.latitude,
      loc.longitude
    from public.bookstores b
    left join lateral (
      select l.district, l.latitude, l.longitude
      from public.bookstore_locations l
      where l.bookstore_id = b.id
      order by l.is_primary desc, l.id
      limit 1
    ) loc on true
    order by b.slug
  `);
  return result.rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    version: row.version,
    updated_at: normalizeTimestamp(row.updated_at) ?? String(row.updated_at),
    name_zh: row.name_zh,
    name_en: row.name_en,
    district: (row.district as DistrictCode | null) ?? null,
    latitude: row.latitude === null ? null : Number(row.latitude),
    longitude: row.longitude === null ? null : Number(row.longitude),
  }));
}

export async function previewImportAgainstDatabase(
  client: Pool | PoolClient,
  batch: ImportBatch,
  options: ImportOptions = {},
): Promise<ImportPreviewResult> {
  const validation = validateImportBatchData(batch);
  if (!validation.valid) {
    return {
      valid: false,
      errors: validation.issues.map((issue) => ({
        code: issue.code,
        message: issue.message,
        path: issue.path,
      })),
      warnings: [],
      plan: null,
    };
  }
  const current = await getCurrentBookstores(client);
  return previewImport(batch, current, options);
}

async function loadCategoryIds(client: PoolClient): Promise<Map<string, string>> {
  const result = await client.query<{ id: string; code: string }>(
    'select id, code from public.categories',
  );
  return new Map(result.rows.map((row) => [row.code, row.id]));
}

async function insertChildren(
  client: PoolClient,
  recordId: string,
  record: ImportBookstoreRecord,
  categoryIds: Map<string, string>,
): Promise<void> {
  for (const location of record.locations) {
    await client.query(
      `insert into public.bookstore_locations (
         id, bookstore_id, branch_name, district, address_zh, address_en,
         latitude, longitude, google_maps_place_id, location_note, is_primary
       ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        location.id,
        recordId,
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

  for (const category of record.categories as CategoryCode[]) {
    const categoryId = categoryIds.get(category);
    if (!categoryId) {
      throw new Error(`Unknown category "${category}" — controlled dictionary is incomplete`);
    }
    await client.query(
      `insert into public.bookstore_categories (bookstore_id, category_id)
       values ($1, $2) on conflict do nothing`,
      [recordId, categoryId],
    );
  }

  for (const hour of record.opening_hours as SnapshotOpeningHours[]) {
    await client.query(
      `insert into public.opening_hours (
         id, bookstore_id, location_id, day_of_week, specific_date,
         is_closed, is_24_hours, opens_at, closes_at, closes_next_day,
         valid_from, valid_until, note
       ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        hour.id,
        recordId,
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
}

async function insertProvenance(
  client: PoolClient,
  recordId: string,
  planId: string,
  dataVersion: string | null,
): Promise<void> {
  await client.query(
    `insert into public.data_sources (
       bookstore_id, field_name, source_type, source_title, collected_at,
       verified_at, trust_level, notes
     ) values ($1, '*', 'BULK_IMPORT', $2, now(), now(), 4, $3)`,
    [
      recordId,
      `Bulk import${dataVersion ? ` ${dataVersion}` : ''}`,
      `Applied with data-tools plan ${planId}`,
    ],
  );
}

function bookstoreScalarParams(record: ImportBookstoreRecord): unknown[] {
  return [
    record.id,
    record.slug,
    record.name_zh,
    record.name_en,
    record.name_original,
    record.description,
    record.operator_name,
    record.official_website,
    record.contact_phone,
    record.status,
    record.established_at,
  ];
}

async function applyCreate(
  client: PoolClient,
  record: ImportBookstoreRecord,
  categoryIds: Map<string, string>,
  planId: string,
  dataVersion: string | null,
): Promise<number> {
  const result = await client.query<{ version: number }>(
    `insert into public.bookstores (
       id, slug, name_zh, name_en, name_original, description, operator_name,
       official_website, contact_phone, status, established_at,
       created_at, updated_at, verified_at, version
     ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now(), now(), now(), 1)
     returning version`,
    bookstoreScalarParams(record),
  );
  // A newly created bookstore starts at version 1; child inserts are part of
  // creation and must not bump the parent version.
  await client.query("select set_config('app.suppress_bookstore_touch', 'on', true)");
  await insertChildren(client, record.id, record, categoryIds);
  await client.query("select set_config('app.suppress_bookstore_touch', '', true)");
  await insertProvenance(client, record.id, planId, dataVersion);
  return result.rows[0]?.version ?? 1;
}

async function applyUpdate(
  client: PoolClient,
  record: ImportBookstoreRecord,
  item: ImportPlanItem,
  categoryIds: Map<string, string>,
  planId: string,
  dataVersion: string | null,
): Promise<number> {
  const result = await client.query<{ version: number }>(
    `update public.bookstores
     set slug = $2,
         name_zh = $3,
         name_en = $4,
         name_original = $5,
         description = $6,
         operator_name = $7,
         official_website = $8,
         contact_phone = $9,
         status = $10,
         established_at = $11,
         verified_at = now()
     where id = $1
       and version = $12
       -- Snapshots carry millisecond precision (JavaScript ISO timestamps),
       -- while PostgreSQL stores microseconds. Compare at millisecond precision;
       -- the version pin guards against any sub-millisecond ambiguity.
       and date_trunc('milliseconds', updated_at) = $13::timestamptz
     returning version`,
    [...bookstoreScalarParams(record), item.current_version, item.current_updated_at],
  );

  if (result.rowCount !== 1) {
    throw new Error(
      `Concurrent modification detected for bookstore ${record.id}; no rows were imported`,
    );
  }

  // The parent UPDATE above already advanced version once. Child rewrites are
  // part of the same import operation and must not bump it again.
  await client.query("select set_config('app.suppress_bookstore_touch', 'on', true)");
  await client.query('delete from public.opening_hours where bookstore_id = $1', [record.id]);
  await client.query('delete from public.bookstore_categories where bookstore_id = $1', [
    record.id,
  ]);
  await client.query('delete from public.bookstore_locations where bookstore_id = $1', [record.id]);
  await insertChildren(client, record.id, record, categoryIds);
  await client.query("select set_config('app.suppress_bookstore_touch', '', true)");
  await insertProvenance(client, record.id, planId, dataVersion);
  return result.rows[0]?.version ?? (item.current_version ?? 0) + 1;
}

/**
 * Validate, re-plan under a transaction-scoped advisory lock, require the
 * confirmed plan id to match exactly, then apply every create/update. Any
 * failure rolls the whole batch back, so a partial import can never be left in
 * the database.
 */
export async function executeImport(
  pool: Pool,
  batch: ImportBatch,
  confirmedPlanId: string,
  options: ImportOptions = {},
): Promise<ImportExecutionResult> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query(`select pg_advisory_xact_lock(hashtext('hkb-bookstore-import'))`);

    const validation = validateImportBatchData(batch);
    if (!validation.valid) {
      throw new ImportValidationError(
        validation.issues.map((issue) => ({
          code: issue.code,
          message: issue.message,
          path: issue.path,
        })),
      );
    }

    const current = await getCurrentBookstores(client);
    const plan = buildImportPlan(batch, current, options);
    if (plan.conflicts.length > 0) {
      throw new ImportPlanConflictError(plan);
    }
    if (plan.plan_id !== confirmedPlanId) {
      throw new ImportPlanMismatchError(confirmedPlanId, plan.plan_id);
    }

    const categoryIds = await loadCategoryIds(client);
    const recordById = new Map(batch.records.map((record) => [record.id, record]));
    const applied = { create: 0, update: 0 };
    const bookstores: ImportExecutionResult['bookstores'] = [];
    const dataVersion = options.dataVersion ?? null;

    for (const item of plan.items) {
      const record = recordById.get(item.id);
      if (!record) {
        throw new Error(`Plan item ${item.id} has no matching record`);
      }
      const version =
        item.action === 'create'
          ? await applyCreate(client, record, categoryIds, plan.plan_id, dataVersion)
          : await applyUpdate(client, record, item, categoryIds, plan.plan_id, dataVersion);
      applied[item.action] += 1;
      bookstores.push({ id: record.id, slug: record.slug, action: item.action, version });
    }

    await client.query('commit');
    return { plan_id: plan.plan_id, applied, bookstores };
  } catch (error) {
    try {
      await client.query('rollback');
    } catch {
      // Preserve the original error.
    }
    throw error;
  } finally {
    client.release();
  }
}

// Re-exported to keep the public location type discoverable for callers.
export type { SnapshotLocation };
