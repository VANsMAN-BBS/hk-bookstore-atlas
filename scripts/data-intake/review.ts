import { CATEGORIES, DISTRICTS, type BookstoreSnapshot, type SnapshotBookstore } from '@hkb/shared';
import { validateSnapshotData } from '@hkb/data-tools';
import { ALLOWED_VALUES, MASTER_COLUMNS, type ReadWorkbookResult } from './workbook';
import { toTraditional } from './normalize';

export type MasterRecord = Record<string, string>;

export interface IntakeValidationIssue {
  severity: 'error' | 'warning';
  code: string;
  intake_id: string;
  field: string;
  message: string;
}

export interface IntakeValidationResult {
  ok: boolean;
  errorCount: number;
  warningCount: number;
  issues: IntakeValidationIssue[];
  summary: {
    masters: number;
    sources: number;
    duplicates: number;
    queue: number;
    readyForSubmission: number;
  };
}

export interface CandidateChange {
  intake_id: string;
  action:
    | 'CREATE_NEW'
    | 'UPDATE'
    | 'RELOCATE'
    | 'CLOSE'
    | 'DEACTIVATE'
    | 'REACTIVATE'
    | 'UNCHANGED'
    | 'EXCLUDED'
    | 'BLOCKED';
  target_bookstore_id: string;
  name_zh: string;
  eligible_for_export: boolean;
  blockers: string[];
  changes: Array<{ path: string; from: unknown; to: unknown }>;
  source_refs: string[];
  image_folder: string;
  verification_status: string;
  duplicate_status: string;
  submission_status: string;
}

export interface IntakeDiff {
  format: 'hkb-intake-diff-v1';
  generated_at: string;
  snapshot_data_version: string;
  snapshot_hash: string;
  snapshot_store_count: number;
  candidates: CandidateChange[];
  snapshot_only: Array<{ id: string; slug: string; name_zh: string | null }>;
  summary: {
    eligible: number;
    createNew: number;
    update: number;
    relocate: number;
    close: number;
    deactivate: number;
    reactivate: number;
    unchanged: number;
    blocked: number;
    excluded: number;
    snapshotOnly: number;
  };
}

const DISTRICT_CODES = new Set<string>(DISTRICTS.map((district) => district.code));
const CATEGORY_CODES = new Set<string>(CATEGORIES.map((category) => category.code));
const ENTITY_TYPES = new Set(ALLOWED_VALUES.entity_type);
const OPERATING_STATUSES = new Set(ALLOWED_VALUES.operating_status);
const VERIFICATION_STATUSES = new Set(ALLOWED_VALUES.verification_status);
const DUPLICATE_STATUSES = new Set(ALLOWED_VALUES.duplicate_status);
const SUBMISSION_STATUSES = new Set(ALLOWED_VALUES.submission_status);
const READINESS_STATUSES = new Set(ALLOWED_VALUES.readiness_status);
const REVIEW_STATUSES = new Set(ALLOWED_VALUES.review_status);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INTAKE_ID_RE = /^HKBA-\d{6}$/;
const BLOCKED_DUPLICATE_STATUSES = new Set(['UNRESOLVED', 'LIKELY_DUPLICATE']);

function inEnum(value: string, allowed: Set<string>): boolean {
  return value === '' || allowed.has(value);
}

function requiredEnum(value: string, allowed: Set<string>): boolean {
  return value !== '' && allowed.has(value);
}

function validLatitude(value: string): boolean {
  if (value === '') return true;
  const n = Number(value);
  return Number.isFinite(n) && n >= 22.1 && n <= 22.6;
}

function validLongitude(value: string): boolean {
  if (value === '') return true;
  const n = Number(value);
  return Number.isFinite(n) && n >= 113.8 && n <= 114.5;
}

function splitCategories(value: string): string[] {
  return value
    .split(/[,;，、]\s*/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function addIssue(
  issues: IntakeValidationIssue[],
  severity: 'error' | 'warning',
  code: string,
  intakeId: string,
  field: string,
  message: string,
): void {
  issues.push({ severity, code, intake_id: intakeId, field, message });
}

export function validateIntakeWorkbook(workbook: ReadWorkbookResult): IntakeValidationResult {
  const issues: IntakeValidationIssue[] = [];
  const seen = new Set<string>();
  const sourceIds = new Set(workbook.sources.map((row) => row.source_id));
  const queueById = new Map(workbook.submissionQueue.map((row) => [row.intake_id, row]));
  const masterIds = new Set<string>();

  for (const master of workbook.masters) {
    const id = master.intake_id ?? '';
    if (!INTAKE_ID_RE.test(id)) {
      addIssue(
        issues,
        'error',
        'INVALID_INTAKE_ID',
        id,
        'intake_id',
        'intake_id must match HKBA-000000',
      );
    }
    if (seen.has(id)) {
      addIssue(
        issues,
        'error',
        'DUPLICATE_INTAKE_ID',
        id,
        'intake_id',
        `duplicate intake_id ${id}`,
      );
    }
    seen.add(id);
    masterIds.add(id);

    if (!master.name_zh?.trim() && !master.name_en?.trim()) {
      addIssue(
        issues,
        'error',
        'MISSING_NAME',
        id,
        'name_zh',
        'at least one of name_zh or name_en is required',
      );
    }
    if (master.district && !DISTRICT_CODES.has(master.district)) {
      addIssue(
        issues,
        'error',
        'INVALID_DISTRICT',
        id,
        'district',
        `unknown district code ${master.district}`,
      );
    }
    if (!requiredEnum(master.operating_status ?? '', OPERATING_STATUSES)) {
      addIssue(
        issues,
        'error',
        'INVALID_OPERATING_STATUS',
        id,
        'operating_status',
        `invalid operating_status ${master.operating_status}`,
      );
    }
    if (!requiredEnum(master.verification_status ?? '', VERIFICATION_STATUSES)) {
      addIssue(
        issues,
        'error',
        'INVALID_VERIFICATION_STATUS',
        id,
        'verification_status',
        `invalid verification_status ${master.verification_status}`,
      );
    }
    if (!requiredEnum(master.duplicate_status ?? '', DUPLICATE_STATUSES)) {
      addIssue(
        issues,
        'error',
        'INVALID_DUPLICATE_STATUS',
        id,
        'duplicate_status',
        `invalid duplicate_status ${master.duplicate_status}`,
      );
    }
    if (!requiredEnum(master.submission_status ?? '', SUBMISSION_STATUSES)) {
      addIssue(
        issues,
        'error',
        'INVALID_SUBMISSION_STATUS',
        id,
        'submission_status',
        `invalid submission_status ${master.submission_status}`,
      );
    }
    if (!requiredEnum(master.entity_type ?? '', ENTITY_TYPES)) {
      addIssue(
        issues,
        'error',
        'INVALID_ENTITY_TYPE',
        id,
        'entity_type',
        `invalid entity_type ${master.entity_type}`,
      );
    }
    if (!validLatitude(master.latitude ?? '')) {
      addIssue(
        issues,
        'error',
        'INVALID_LATITUDE',
        id,
        'latitude',
        `latitude out of Hong Kong range: ${master.latitude}`,
      );
    }
    if (!validLongitude(master.longitude ?? '')) {
      addIssue(
        issues,
        'error',
        'INVALID_LONGITUDE',
        id,
        'longitude',
        `longitude out of Hong Kong range: ${master.longitude}`,
      );
    }
    if ((master.latitude && !master.longitude) || (!master.latitude && master.longitude)) {
      addIssue(
        issues,
        'warning',
        'PARTIAL_COORDINATES',
        id,
        'latitude',
        'latitude and longitude should be filled together',
      );
    }
    if (master.bookstore_id && !UUID_RE.test(master.bookstore_id)) {
      addIssue(
        issues,
        'error',
        'INVALID_BOOKSTORE_ID',
        id,
        'bookstore_id',
        'bookstore_id must be a UUID or blank',
      );
    }
    for (const category of splitCategories(master.category ?? '')) {
      if (!CATEGORY_CODES.has(category)) {
        addIssue(
          issues,
          'warning',
          'UNKNOWN_CATEGORY',
          id,
          'category',
          `category ${category} is not in the shared category dictionary`,
        );
      }
    }
    for (const ref of (master.source_refs ?? '')
      .split(/[,;]\s*/)
      .map((v) => v.trim())
      .filter(Boolean)) {
      if (!sourceIds.has(ref)) {
        addIssue(
          issues,
          'error',
          'UNKNOWN_SOURCE_REF',
          id,
          'source_refs',
          `source_refs entry ${ref} not found in Sources sheet`,
        );
      }
    }

    const verified = master.verification_status === 'VERIFIED';
    const ready = master.submission_status === 'READY_FOR_INTAKE';
    if (verified || ready) {
      const required: Array<[string, string]> = [
        ['name_zh', master.name_zh || master.name_en || ''],
        ['district', master.district ?? ''],
        ['address', master.address ?? ''],
        ['category', master.category ?? ''],
        ['latitude', master.latitude ?? ''],
        ['longitude', master.longitude ?? ''],
        [
          'operating_status',
          master.operating_status && master.operating_status !== 'UNKNOWN'
            ? master.operating_status
            : '',
        ],
        ['last_verified_at', master.last_verified_at ?? ''],
      ];
      for (const [field, value] of required) {
        if (!value?.trim()) {
          addIssue(
            issues,
            'error',
            'VERIFIED_MISSING_FIELD',
            id,
            field,
            `${field} is required before verification/readiness`,
          );
        }
      }
      if (Number(master.source_count ?? '0') < 1) {
        addIssue(
          issues,
          'error',
          'VERIFIED_MISSING_FIELD',
          id,
          'source_count',
          'source_count must be at least 1',
        );
      }
      if (BLOCKED_DUPLICATE_STATUSES.has(master.duplicate_status ?? '')) {
        addIssue(
          issues,
          'error',
          'VERIFIED_DUPLICATE_CONFLICT',
          id,
          'duplicate_status',
          `duplicate_status ${master.duplicate_status} must be resolved before readiness`,
        );
      }
      const queue = queueById.get(id);
      if (ready && queue && queue.readiness_status !== 'READY_FOR_SUBMISSION') {
        addIssue(
          issues,
          'warning',
          'QUEUE_NOT_READY',
          id,
          'submission_status',
          `Submission Queue readiness is ${queue.readiness_status}`,
        );
      }
    }
    if (ready && !verified) {
      addIssue(
        issues,
        'error',
        'READY_BUT_UNVERIFIED',
        id,
        'verification_status',
        'READY_FOR_INTAKE requires verification_status VERIFIED',
      );
    }
  }

  for (const row of workbook.duplicates) {
    if (!inEnum(row.review_status ?? '', REVIEW_STATUSES)) {
      addIssue(
        issues,
        'error',
        'INVALID_REVIEW_STATUS',
        row.candidate_group_id ?? '',
        'review_status',
        `invalid duplicate review_status ${row.review_status}`,
      );
    }
    for (const key of ['intake_a', 'intake_b'] as const) {
      const ref = row[key] ?? '';
      if (ref && !masterIds.has(ref)) {
        addIssue(
          issues,
          'warning',
          'DUPLICATE_REF_UNKNOWN',
          row.candidate_group_id ?? '',
          key,
          `${key} ${ref} not found in Master sheet`,
        );
      }
    }
  }
  for (const row of workbook.submissionQueue) {
    if (!inEnum(row.readiness_status ?? '', READINESS_STATUSES)) {
      addIssue(
        issues,
        'error',
        'INVALID_READINESS_STATUS',
        row.intake_id ?? '',
        'readiness_status',
        `invalid readiness_status ${row.readiness_status}`,
      );
    }
    if (!inEnum(row.target_operation ?? '', new Set(ALLOWED_VALUES.target_operation))) {
      addIssue(
        issues,
        'error',
        'INVALID_TARGET_OPERATION',
        row.intake_id ?? '',
        'target_operation',
        `invalid target_operation ${row.target_operation}`,
      );
    }
    if (!masterIds.has(row.intake_id ?? '')) {
      addIssue(
        issues,
        'error',
        'QUEUE_UNKNOWN_MASTER',
        row.intake_id ?? '',
        'intake_id',
        'Submission Queue row has no matching Master row',
      );
    }
  }
  for (const id of masterIds) {
    if (!queueById.has(id)) {
      addIssue(
        issues,
        'warning',
        'QUEUE_ROW_MISSING',
        id,
        'intake_id',
        'Master row has no Submission Queue row',
      );
    }
  }

  const errorCount = issues.filter((issue) => issue.severity === 'error').length;
  const warningCount = issues.filter((issue) => issue.severity === 'warning').length;
  return {
    ok: errorCount === 0,
    errorCount,
    warningCount,
    issues,
    summary: {
      masters: workbook.masters.length,
      sources: workbook.sources.length,
      duplicates: workbook.duplicates.length,
      queue: workbook.submissionQueue.length,
      readyForSubmission: workbook.masters.filter((m) => m.submission_status === 'READY_FOR_INTAKE')
        .length,
    },
  };
}

export function parseSnapshotForDiff(raw: unknown): BookstoreSnapshot {
  const validation = validateSnapshotData(raw);
  if (!validation.valid) {
    throw new Error(
      `Formal snapshot is invalid: ${validation.issues
        .map((issue) => `${issue.code}${issue.path ? ` at ${issue.path}` : ''}`)
        .join('; ')}`,
    );
  }
  return raw as BookstoreSnapshot;
}

function normalizedName(value: string): string {
  return toTraditional(value).replace(/\s+/g, '').toLowerCase();
}

function normalizeField(value: string | null | undefined): string {
  return (value ?? '').trim();
}

function numberOrNull(value: string): number | null {
  if (value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function primaryLocation(bookstore: SnapshotBookstore) {
  return (
    bookstore.locations.find((location) => location.is_primary) ?? bookstore.locations[0] ?? null
  );
}

function fieldChange(
  changes: CandidateChange['changes'],
  path: string,
  from: unknown,
  to: unknown,
): void {
  if (JSON.stringify(from) === JSON.stringify(to)) return;
  changes.push({ path, from, to });
}

export function buildIntakeDiff(
  workbook: ReadWorkbookResult,
  snapshot: BookstoreSnapshot,
  options: { now?: Date } = {},
): IntakeDiff {
  const queueById = new Map(workbook.submissionQueue.map((row) => [row.intake_id, row]));
  const snapshotById = new Map(snapshot.bookstores.map((bookstore) => [bookstore.id, bookstore]));
  const nameOwners = new Map<string, SnapshotBookstore>();
  for (const bookstore of snapshot.bookstores) {
    if (bookstore.name_zh) nameOwners.set(`zh:${normalizedName(bookstore.name_zh)}`, bookstore);
    if (bookstore.name_en) nameOwners.set(`en:${normalizedName(bookstore.name_en)}`, bookstore);
  }

  const referencedIds = new Set<string>();
  const candidates: CandidateChange[] = [];
  for (const master of workbook.masters) {
    const id = master.intake_id ?? '';
    const blockers: string[] = [];
    const changes: CandidateChange['changes'] = [];
    const sourceRefs = (master.source_refs ?? '')
      .split(/[,;]\s*/)
      .map((value) => value.trim())
      .filter(Boolean);
    const base = {
      intake_id: id,
      target_bookstore_id: master.bookstore_id ?? '',
      name_zh: master.name_zh ?? '',
      blockers,
      changes,
      source_refs: sourceRefs,
      image_folder: master.image_folder ?? '',
      verification_status: master.verification_status ?? '',
      duplicate_status: master.duplicate_status ?? '',
      submission_status: master.submission_status ?? '',
    };

    if (
      master.entity_type === '相關場所（非書店）' ||
      master.verification_status === 'REJECTED' ||
      master.submission_status === 'EXCLUDED_NON_BOOKSTORE'
    ) {
      candidates.push({ ...base, action: 'EXCLUDED', eligible_for_export: false });
      continue;
    }

    if (master.verification_status !== 'VERIFIED') blockers.push('UNVERIFIED');
    if (BLOCKED_DUPLICATE_STATUSES.has(master.duplicate_status ?? '')) {
      blockers.push(`DUPLICATE_${master.duplicate_status}`);
    }
    const queue = queueById.get(id);
    if (queue && queue.readiness_status !== 'READY_FOR_SUBMISSION') {
      blockers.push(`READINESS_${queue.readiness_status}`);
    }
    const required: Array<[string, string]> = [
      ['name_zh', master.name_zh || master.name_en || ''],
      ['district', master.district ?? ''],
      ['address', master.address ?? ''],
      ['category', master.category ?? ''],
      ['latitude', master.latitude ?? ''],
      ['longitude', master.longitude ?? ''],
      [
        'operating_status',
        master.operating_status && master.operating_status !== 'UNKNOWN'
          ? master.operating_status
          : '',
      ],
      ['last_verified_at', master.last_verified_at ?? ''],
    ];
    for (const [field, value] of required) {
      if (!value.trim()) blockers.push(`MISSING_${field.toUpperCase()}`);
    }

    const existing = master.bookstore_id ? snapshotById.get(master.bookstore_id) : undefined;
    if (master.bookstore_id && !existing) {
      blockers.push('BOOKSTORE_ID_NOT_IN_SNAPSHOT');
    }

    if (!existing) {
      const zhKey = normalizedName(master.name_zh ?? '');
      const enKey = master.name_en ? normalizedName(master.name_en) : '';
      const duplicate =
        nameOwners.get(`zh:${zhKey}`) ?? (enKey ? nameOwners.get(`en:${enKey}`) : undefined);
      if (duplicate) {
        blockers.push(`POSSIBLE_DUPLICATE_OF_${duplicate.id}`);
      }
      if (!master.bookstore_id) {
        changes.push({
          path: 'bookstore',
          from: null,
          to: 'create_new_bookstore_via_stage2_submission_flow',
        });
      }
      const eligible = blockers.length === 0;
      candidates.push({
        ...base,
        action: eligible ? 'CREATE_NEW' : 'BLOCKED',
        eligible_for_export: eligible,
      });
      continue;
    }

    referencedIds.add(existing.id);
    fieldChange(changes, 'name_zh', existing.name_zh, normalizeField(master.name_zh));
    if (normalizeField(master.name_en)) {
      fieldChange(changes, 'name_en', existing.name_en, normalizeField(master.name_en));
    }
    if (normalizeField(master.description)) {
      fieldChange(changes, 'description', existing.description, normalizeField(master.description));
    }
    if (normalizeField(master.website)) {
      fieldChange(
        changes,
        'official_website',
        existing.official_website,
        normalizeField(master.website),
      );
    }
    if (normalizeField(master.phone)) {
      fieldChange(changes, 'contact_phone', existing.contact_phone, normalizeField(master.phone));
    }
    if (master.operating_status) {
      fieldChange(changes, 'status', existing.status, master.operating_status);
    }
    const categories = splitCategories(master.category ?? '').sort();
    if (categories.length > 0) {
      fieldChange(changes, 'categories', [...existing.categories].sort(), categories);
    }
    const location = primaryLocation(existing);
    if (location) {
      if (master.district)
        fieldChange(changes, 'primary_location.district', location.district, master.district);
      if (master.address)
        fieldChange(changes, 'primary_location.address_zh', location.address_zh, master.address);
      if (master.latitude) {
        fieldChange(
          changes,
          'primary_location.latitude',
          location.latitude,
          numberOrNull(master.latitude),
        );
      }
      if (master.longitude) {
        fieldChange(
          changes,
          'primary_location.longitude',
          location.longitude,
          numberOrNull(master.longitude),
        );
      }
    } else if (master.district || master.address) {
      blockers.push('SNAPSHOT_LOCATION_MISSING');
    }

    let action: CandidateChange['action'] = 'UNCHANGED';
    if (changes.length > 0) {
      const statusChange = changes.find((change) => change.path === 'status');
      const relocated = changes.some((change) => change.path.startsWith('primary_location.'));
      if (statusChange) {
        if (statusChange.to === 'PERMANENTLY_CLOSED') action = 'CLOSE';
        else if (existing.status !== 'OPEN' && statusChange.to === 'OPEN') action = 'REACTIVATE';
        else if (['TEMPORARILY_CLOSED', 'MOVED', 'UNKNOWN'].includes(String(statusChange.to))) {
          action = 'DEACTIVATE';
        } else action = 'UPDATE';
      }
      if (relocated && (action === 'UNCHANGED' || action === 'UPDATE')) action = 'RELOCATE';
      if (action === 'UNCHANGED') action = 'UPDATE';
    }

    const eligible = blockers.length === 0 && action !== 'UNCHANGED';
    candidates.push({
      ...base,
      action: blockers.length > 0 ? 'BLOCKED' : action,
      eligible_for_export: eligible,
      changes: blockers.length > 0 ? changes : changes,
    });
  }

  const snapshotOnly = snapshot.bookstores
    .filter((bookstore) => !referencedIds.has(bookstore.id))
    .map((bookstore) => ({ id: bookstore.id, slug: bookstore.slug, name_zh: bookstore.name_zh }));

  const eligibleCandidates = candidates.filter((candidate) => candidate.eligible_for_export);
  const countAction = (action: CandidateChange['action']): number =>
    eligibleCandidates.filter((candidate) => candidate.action === action).length;

  return {
    format: 'hkb-intake-diff-v1',
    generated_at: (options.now ?? new Date()).toISOString(),
    snapshot_data_version: snapshot.data_version,
    snapshot_hash: snapshot.content_hash,
    snapshot_store_count: snapshot.bookstores.length,
    candidates,
    snapshot_only: snapshotOnly,
    summary: {
      eligible: eligibleCandidates.length,
      createNew: countAction('CREATE_NEW'),
      update: countAction('UPDATE'),
      relocate: countAction('RELOCATE'),
      close: countAction('CLOSE'),
      deactivate: countAction('DEACTIVATE'),
      reactivate: countAction('REACTIVATE'),
      unchanged: candidates.filter((candidate) => candidate.action === 'UNCHANGED').length,
      blocked: candidates.filter((candidate) => candidate.action === 'BLOCKED').length,
      excluded: candidates.filter((candidate) => candidate.action === 'EXCLUDED').length,
      snapshotOnly: snapshotOnly.length,
    },
  };
}

export interface CandidateExportOptions {
  confirmed: boolean;
  reviewer?: string;
  workbookPath: string;
  now?: Date;
}

export interface CandidateExportResult {
  format: 'hkb-intake-candidate-export-v1';
  generated_at: string;
  source_workbook: string;
  snapshot_data_version: string;
  snapshot_hash: string;
  human_confirmation: {
    confirmed: true;
    confirmed_by: string;
    confirmed_at: string;
  };
  formal_snapshot_modified: false;
  candidates: Array<{
    intake_id: string;
    action: CandidateChange['action'];
    target_bookstore_id: string;
    name_zh: string;
    changes: CandidateChange['changes'];
    evidence: { source_refs: string[]; image_folder: string };
    note: string;
  }>;
  not_exported: {
    blocked: number;
    excluded: number;
    unchanged: number;
  };
}

export function createCandidateExport(
  _workbook: ReadWorkbookResult,
  validation: IntakeValidationResult,
  diff: IntakeDiff,
  options: CandidateExportOptions,
): CandidateExportResult {
  if (!validation.ok) {
    throw new Error(
      `Workbook validation failed with ${validation.errorCount} error(s); fix validation errors before export`,
    );
  }
  if (!options.confirmed) {
    throw new Error(
      'Candidate export requires explicit human confirmation (--confirm) after reviewing the diff',
    );
  }
  const reviewer = options.reviewer?.trim();
  if (!reviewer) {
    throw new Error('Candidate export requires --reviewer <name> to record human confirmation');
  }
  const now = (options.now ?? new Date()).toISOString();
  const eligible = diff.candidates.filter((candidate) => candidate.eligible_for_export);
  return {
    format: 'hkb-intake-candidate-export-v1',
    generated_at: now,
    source_workbook: options.workbookPath.replace(/\\/g, '/'),
    snapshot_data_version: diff.snapshot_data_version,
    snapshot_hash: diff.snapshot_hash,
    human_confirmation: {
      confirmed: true,
      confirmed_by: reviewer,
      confirmed_at: now,
    },
    formal_snapshot_modified: false,
    candidates: eligible.map((candidate) => ({
      intake_id: candidate.intake_id,
      action: candidate.action,
      target_bookstore_id: candidate.target_bookstore_id,
      name_zh: candidate.name_zh,
      changes: candidate.changes,
      evidence: { source_refs: candidate.source_refs, image_folder: candidate.image_folder },
      note: 'Candidate only; submit through the reviewed Stage 2 GitHub PR flow. This export never writes data/snapshots/bookstores.json.',
    })),
    not_exported: {
      blocked: diff.summary.blocked,
      excluded: diff.summary.excluded,
      unchanged: diff.summary.unchanged,
    },
  };
}

export { MASTER_COLUMNS };
