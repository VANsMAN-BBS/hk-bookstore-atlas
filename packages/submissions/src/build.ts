import { v5 as uuidv5 } from 'uuid';
import {
  ATLAS_UUID_NAMESPACE,
  CATEGORIES,
  SNAPSHOT_SCHEMA_VERSION,
  type BookstoreSnapshot,
  type BookstoreStatus,
  type CategoryCode,
  type SnapshotBookstore,
  type SnapshotLocation,
  type SnapshotOpeningHours,
  type SnapshotSource,
  type Weekday,
} from '@hkb/shared';
import {
  canonicalStringify,
  computeSnapshotContentHash,
  sha256Tagged,
  validateSnapshotData,
} from '@hkb/data-tools';
import { VERIFICATION_OPTIONS } from './forms';
import type { ParsedHoursRule } from './hours';
import { cleanSingleLine, slugify, toTitleText } from './normalize';
import type {
  NewBookstoreInput,
  PendingImageInfo,
  SubmissionValidationResult,
  UpdateBookstoreInput,
} from './validation';

export interface SubmissionMeta {
  issueNumber: number;
  issueUrl: string;
  actor: string;
  now: Date;
}

export interface SubmissionChangeSummary {
  action: 'new-bookstore' | 'update-bookstore';
  issueNumber: number;
  bookstoreId: string;
  slug: string;
  name: string;
  changedFields: string[];
  addedLocationId: string | null;
  addedOpeningHoursCount: number;
  addedSourcesCount: number;
  pendingImages: PendingImageInfo[];
  version: number;
  closing: boolean;
  relocation: boolean;
}

export interface BuildResult {
  snapshot: BookstoreSnapshot;
  summary: SubmissionChangeSummary;
  fingerprint: string;
}

/** Deterministic UUID (uuid v5) so retries of the same issue produce identical ids. */
export function stableUuid(name: string): string {
  return uuidv5(name, ATLAS_UUID_NAMESPACE);
}

export function submissionGenerator(issueNumber: number): string {
  return `hk-bookstore-atlas submission-tools/0.1.0 (GitHub issue #${issueNumber})`;
}

function iso(date: Date): string {
  return date.toISOString();
}

function appendNote(existing: string | null, addition: string): string {
  const base = cleanSingleLine(existing ?? '');
  if (!base) return addition;
  if (base.includes(addition)) return base;
  return `${base} / ${addition}`;
}

function verificationLabels(methods: string[]): string {
  return methods
    .map((code) => VERIFICATION_OPTIONS.find((option) => option.value === code)?.label ?? code)
    .join('、');
}

const IMAGE_KIND_LABEL: Record<PendingImageInfo['kind'], string> = {
  github_attachment: 'GitHub 臨時附件連結',
  direct_image: '直接圖片連結',
  other_url: '未確認是否為圖片的連結',
};

interface CompanionSourceInput {
  prefix: string;
  meta: SubmissionMeta;
  verificationMethods: string[];
  sourceUrls: string[];
  sourcesText: string;
  socialLinks: string[];
  pendingImages: PendingImageInfo[];
  hoursNote: string | null;
  notes: string | null;
  extraLines: string[];
}

/** Build COMMUNITY_SUBMISSION provenance rows plus social/source link rows. */
export function buildCompanionSources(input: CompanionSourceInput): SnapshotSource[] {
  const nowIso = iso(input.meta.now);
  const lines: string[] = [
    `GitHub Issue #${input.meta.issueNumber} (${input.meta.issueUrl})`,
    `提交者：@${input.meta.actor}（透過 GitHub Issue Form）`,
    `信息核實方式：${verificationLabels(input.verificationMethods)}`,
    ...input.extraLines,
  ];
  if (input.hoursNote) lines.push(`營業時間備註：${input.hoursNote}`);
  lines.push(`信息來源原文：${cleanSingleLine(input.sourcesText).slice(0, 1200)}`);
  if (input.pendingImages.length > 0) {
    lines.push('待審核圖片（未經內容及版權審核，不會成為正式圖片，亦不可視為永久連結或已授權）：');
    for (const image of input.pendingImages) {
      lines.push(`- ${image.url}（${IMAGE_KIND_LABEL[image.kind]}）`);
    }
  }
  if (input.notes) lines.push(`提交者補充：${input.notes}`);

  const sources: SnapshotSource[] = [
    {
      id: stableUuid(`${input.prefix}:source:main`),
      location_id: null,
      field_name: '*',
      source_type: 'COMMUNITY_SUBMISSION',
      source_url: input.sourceUrls[0] ?? null,
      source_title: `GitHub Issue #${input.meta.issueNumber}`,
      publisher: null,
      collected_at: nowIso,
      verified_at: null,
      trust_level: 2,
      notes: lines.join('\n'),
    },
  ];
  input.sourceUrls.slice(1).forEach((url, index) => {
    sources.push({
      id: stableUuid(`${input.prefix}:source:url:${index}`),
      location_id: null,
      field_name: '*',
      source_type: 'COMMUNITY_SUBMISSION',
      source_url: url,
      source_title: `GitHub Issue #${input.meta.issueNumber} 來源連結`,
      publisher: null,
      collected_at: nowIso,
      verified_at: null,
      trust_level: 1,
      notes: '提交者在「信息來源」欄提供的額外連結（未獨立核實）。',
    });
  });
  input.socialLinks.forEach((url, index) => {
    sources.push({
      id: stableUuid(`${input.prefix}:source:social:${index}`),
      location_id: null,
      field_name: '*',
      source_type: 'SOCIAL_MEDIA',
      source_url: url,
      source_title: `GitHub Issue #${input.meta.issueNumber} 社交媒體連結`,
      publisher: null,
      collected_at: nowIso,
      verified_at: null,
      trust_level: 1,
      notes: '提交者在表單提供的社交媒體連結（未獨立核實）。',
    });
  });
  return sources;
}

export function buildOpeningHours(
  rules: ParsedHoursRule[],
  idPrefix: string,
  locationId: string | null,
): SnapshotOpeningHours[] {
  return rules.map((rule, index) => ({
    id: stableUuid(`${idPrefix}:hours:${index}:${rule.day_of_week}`),
    location_id: locationId,
    day_of_week: rule.day_of_week as Weekday,
    specific_date: null,
    is_closed: rule.is_closed,
    is_24_hours: rule.is_24_hours,
    opens_at: rule.opens_at,
    closes_at: rule.closes_at,
    closes_next_day: rule.closes_next_day,
    valid_from: null,
    valid_until: null,
    note: null,
  }));
}

function sortCategoriesCanonical(codes: CategoryCode[]): CategoryCode[] {
  const set = new Set(codes);
  return CATEGORIES.map((category) => category.code as CategoryCode).filter((code) =>
    set.has(code),
  );
}

/** Deterministic, collision-free slug derived from the English name (or fallback). */
export function chooseUniqueSlug(
  input: NewBookstoreInput,
  issueNumber: number,
  existingSlugs: Iterable<string>,
): string {
  const taken = new Set(existingSlugs);
  const rawBase =
    (input.name_en ? slugify(input.name_en) : '') ||
    (input.name_zh ? slugify(input.name_zh) : '') ||
    '';
  const base = rawBase || `bookstore-${issueNumber}`;
  const candidates: string[] = [base];
  const withIssue = `${base.slice(0, 110)}-${issueNumber}`.replace(/-{2,}/g, '-');
  candidates.push(withIssue);
  for (let counter = 2; counter < 1000; counter += 1) {
    candidates.push(`${base.slice(0, 100)}-${issueNumber}-${counter}`.replace(/-{2,}/g, '-'));
  }
  const chosen = candidates.find((candidate) => !taken.has(candidate));
  if (!chosen) {
    throw new Error('Unable to allocate a unique slug for the new bookstore');
  }
  return chosen;
}

export function computeSubmissionFingerprint(params: {
  issueNumber: number;
  template: 'new-bookstore' | 'update-bookstore';
  input: NewBookstoreInput | UpdateBookstoreInput;
  baseContentHash: string;
}): string {
  return sha256Tagged(canonicalStringify(params));
}

function assertSnapshotValid(snapshot: BookstoreSnapshot): void {
  const validation = validateSnapshotData(snapshot);
  if (!validation.valid) {
    throw new Error(
      `Generated snapshot failed validation: ${validation.issues
        .map((issue) => `${issue.code}${issue.path ? ` at ${issue.path}` : ''}: ${issue.message}`)
        .join('; ')}`,
    );
  }
}

function withUpdatedSnapshot(
  base: BookstoreSnapshot,
  bookstores: SnapshotBookstore[],
  meta: SubmissionMeta,
): BookstoreSnapshot {
  return {
    schema_version: SNAPSHOT_SCHEMA_VERSION,
    data_version: base.data_version,
    generated_at: iso(meta.now),
    generator: submissionGenerator(meta.issueNumber),
    content_hash: computeSnapshotContentHash(bookstores),
    bookstores,
  };
}

/**
 * Build the proposed snapshot for an approved NEW_BOOKSTORE submission.
 * Pending images are recorded only in provenance notes; `images` stays empty
 * so no unreviewed image is ever represented as a formal public image.
 */
export function buildNewBookstoreSnapshot(
  snapshot: BookstoreSnapshot,
  input: NewBookstoreInput,
  meta: SubmissionMeta,
): BuildResult {
  const prefix = `github-issue:${meta.issueNumber}:new`;
  const nowIso = iso(meta.now);
  const existingSlugs = snapshot.bookstores.map((bookstore) => bookstore.slug);
  const slug = chooseUniqueSlug(input, meta.issueNumber, existingSlugs);
  const bookstoreId = stableUuid(`${prefix}:bookstore`);
  const locationId = stableUuid(`${prefix}:location:primary`);

  const location: SnapshotLocation = {
    id: locationId,
    branch_name: null,
    district: input.district,
    address_zh: input.address,
    address_en: null,
    latitude: input.latitude,
    longitude: input.longitude,
    google_maps_place_id: null,
    location_note: null,
    is_primary: true,
  };
  const openingHours = buildOpeningHours(input.opening_hours, prefix, null);
  const extraLines: string[] = [
    `提交類型：新增書店（${toTitleText(input.name_zh)}）`,
    '人工審核：由授權維護者加上 review:approved 標籤後，經自動化流程產生此資料。',
  ];
  if (input.opening_hours_raw === '未知') {
    extraLines.push('營業時間：提交者標示為未知，未建立結構化規則。');
  }
  const sources = buildCompanionSources({
    prefix,
    meta,
    verificationMethods: input.verification_methods,
    sourceUrls: input.source_urls,
    sourcesText: input.sources_text,
    socialLinks: input.social_links,
    pendingImages: input.pending_images,
    hoursNote: input.opening_hours_raw === '未知' ? '未知（提交者未能確認）' : null,
    notes: input.notes,
    extraLines,
  });

  const bookstore: SnapshotBookstore = {
    id: bookstoreId,
    slug,
    name_zh: input.name_zh,
    name_en: input.name_en,
    name_original: input.name_original,
    description: input.description,
    operator_name: null,
    official_website: input.official_website,
    contact_phone: input.contact_phone,
    status: 'OPEN',
    established_at: null,
    verified_at: nowIso,
    created_at: nowIso,
    updated_at: nowIso,
    version: 1,
    locations: [location],
    categories: sortCategoriesCanonical(input.categories),
    opening_hours: openingHours,
    images: [],
    sources,
  };

  const bookstores = [...snapshot.bookstores, bookstore];
  const updated = withUpdatedSnapshot(snapshot, bookstores, meta);
  assertSnapshotValid(updated);

  const changedFields = ['id', 'slug', 'name_zh'];
  if (input.name_en) changedFields.push('name_en');
  if (input.name_original) changedFields.push('name_original');
  if (input.description) changedFields.push('description');
  if (input.official_website) changedFields.push('official_website');
  if (input.contact_phone) changedFields.push('contact_phone');
  changedFields.push('locations', 'categories');
  if (openingHours.length > 0) changedFields.push('opening_hours');
  changedFields.push('sources');

  const summary: SubmissionChangeSummary = {
    action: 'new-bookstore',
    issueNumber: meta.issueNumber,
    bookstoreId,
    slug,
    name: input.name_zh,
    changedFields,
    addedLocationId: locationId,
    addedOpeningHoursCount: openingHours.length,
    addedSourcesCount: sources.length,
    pendingImages: input.pending_images,
    version: 1,
    closing: false,
    relocation: false,
  };
  const fingerprint = computeSubmissionFingerprint({
    issueNumber: meta.issueNumber,
    template: 'new-bookstore',
    input,
    baseContentHash: snapshot.content_hash,
  });
  return { snapshot: updated, summary, fingerprint };
}

/** Build the proposed snapshot for an approved UPDATE_BOOKSTORE submission. */
export function buildUpdatedBookstoreSnapshot(
  snapshot: BookstoreSnapshot,
  input: UpdateBookstoreInput,
  meta: SubmissionMeta,
): BuildResult {
  const index = snapshot.bookstores.findIndex((bookstore) => bookstore.id === input.target.id);
  const original = snapshot.bookstores[index];
  if (!original) {
    throw new Error(`Target bookstore ${input.target.id} no longer exists in the snapshot`);
  }
  const prefix = `github-issue:${meta.issueNumber}:update`;
  const nowIso = iso(meta.now);
  const target = structuredClone(original);
  const changedFields: string[] = [];
  const fields = input.fields;

  const apply = <K extends keyof SnapshotBookstore>(key: K, next: SnapshotBookstore[K]): void => {
    if (JSON.stringify(target[key]) !== JSON.stringify(next)) {
      target[key] = next;
      changedFields.push(String(key));
    }
  };

  if (fields.name_zh !== undefined) apply('name_zh', fields.name_zh);
  if (fields.name_en !== undefined) apply('name_en', fields.name_en);
  if (fields.name_original !== undefined) apply('name_original', fields.name_original);
  if (fields.description !== undefined) apply('description', fields.description);
  if (fields.operator_name !== undefined) apply('operator_name', fields.operator_name);
  if (fields.official_website !== undefined) apply('official_website', fields.official_website);
  if (fields.contact_phone !== undefined) apply('contact_phone', fields.contact_phone);
  if (fields.status !== undefined) apply('status', fields.status as BookstoreStatus);

  const primary = target.locations.find((location) => location.is_primary) ?? target.locations[0];
  if (!primary) {
    throw new Error('Target bookstore has no location to update');
  }
  if (fields.primary_location) {
    const loc = fields.primary_location;
    const pairs: Array<[keyof SnapshotLocation, unknown]> = [
      ['district', loc.district],
      ['branch_name', loc.branch_name],
      ['address_zh', loc.address_zh],
      ['address_en', loc.address_en],
      ['latitude', loc.latitude],
      ['longitude', loc.longitude],
    ];
    for (const [key, value] of pairs) {
      if (value === undefined) continue;
      if (primary[key] !== value) {
        (primary as unknown as Record<string, unknown>)[key] = value;
        changedFields.push(`locations[primary].${key}`);
      }
    }
  }

  if (fields.categories !== undefined) {
    apply('categories', sortCategoriesCanonical(fields.categories));
  }
  if (fields.opening_hours !== undefined) {
    const hours = buildOpeningHours(fields.opening_hours, prefix, null);
    target.opening_hours = hours;
    changedFields.push('opening_hours');
  }

  if (input.closing) {
    if (target.status !== 'PERMANENTLY_CLOSED') {
      target.status = 'PERMANENTLY_CLOSED';
      changedFields.push('status');
    }
    const note = `門店關閉（GitHub Issue #${meta.issueNumber} 經審核回報）`;
    const nextNote = appendNote(primary.location_note, note);
    if (nextNote !== (primary.location_note ?? '')) {
      primary.location_note = nextNote;
      changedFields.push('locations[primary].location_note');
    }
  }
  if (input.relocation) {
    const note = `門店搬遷（GitHub Issue #${meta.issueNumber} 經審核更新）`;
    const nextNote = appendNote(primary.location_note, note);
    if (nextNote !== (primary.location_note ?? '')) {
      primary.location_note = nextNote;
      changedFields.push('locations[primary].location_note');
    }
  }

  let addedLocationId: string | null = null;
  if (input.new_location) {
    const newLocation: SnapshotLocation = {
      id: stableUuid(`${prefix}:location:new:${target.locations.length}`),
      branch_name: input.new_location.branch_name,
      district: input.new_location.district,
      address_zh: input.new_location.address_zh,
      address_en: input.new_location.address_en,
      latitude: input.new_location.latitude,
      longitude: input.new_location.longitude,
      google_maps_place_id: null,
      location_note: null,
      is_primary: false,
    };
    target.locations.push(newLocation);
    addedLocationId = newLocation.id;
    changedFields.push('locations');
  }

  const extraLines: string[] = [
    `提交類型：更新書店資料（目標：${toTitleText(original.name_zh ?? original.name_en ?? original.slug)}）`,
    `修改類型：${input.change_types.join(', ')}`,
    `修改原因：${cleanSingleLine(input.reason).slice(0, 500)}`,
  ];
  if (input.current_info)
    extraLines.push(`提交者提供的當前信息：${cleanSingleLine(input.current_info).slice(0, 600)}`);
  if (changedFields.length > 0) extraLines.push(`結構化變更欄位：${changedFields.join(', ')}`);
  extraLines.push('人工審核：由授權維護者加上 review:approved 標籤後，經自動化流程產生此資料。');

  const sources = buildCompanionSources({
    prefix,
    meta,
    verificationMethods: input.verification_methods,
    sourceUrls: input.source_urls,
    sourcesText: input.sources_text,
    socialLinks: [],
    pendingImages: input.pending_images,
    hoursNote: fields.opening_hours_raw ?? null,
    notes: input.notes,
    extraLines,
  });
  target.sources = [...target.sources, ...sources];

  target.version = original.version + 1;
  target.updated_at = nowIso;
  target.verified_at = nowIso;

  const bookstores = snapshot.bookstores.map((bookstore, itemIndex) =>
    itemIndex === index ? target : bookstore,
  );
  const updated = withUpdatedSnapshot(snapshot, bookstores, meta);
  assertSnapshotValid(updated);

  const summary: SubmissionChangeSummary = {
    action: 'update-bookstore',
    issueNumber: meta.issueNumber,
    bookstoreId: target.id,
    slug: target.slug,
    name: target.name_zh ?? target.name_en ?? target.slug,
    changedFields,
    addedLocationId,
    addedOpeningHoursCount: target.opening_hours.length,
    addedSourcesCount: sources.length,
    pendingImages: input.pending_images,
    version: target.version,
    closing: input.closing,
    relocation: input.relocation,
  };
  const fingerprint = computeSubmissionFingerprint({
    issueNumber: meta.issueNumber,
    template: 'update-bookstore',
    input,
    baseContentHash: snapshot.content_hash,
  });
  return { snapshot: updated, summary, fingerprint };
}

export function buildApprovedSubmission(
  snapshot: BookstoreSnapshot,
  result: SubmissionValidationResult,
  meta: SubmissionMeta,
): BuildResult {
  if (!result.valid || !result.normalized) {
    throw new Error('Cannot build a snapshot from an invalid submission');
  }
  if (result.template === 'new-bookstore') {
    return buildNewBookstoreSnapshot(snapshot, result.normalized, meta);
  }
  return buildUpdatedBookstoreSnapshot(snapshot, result.normalized, meta);
}

// ---------------------------------------------------------------------------
// Idempotency helpers (branch naming + PR planning)
// ---------------------------------------------------------------------------

export interface PullSummary {
  number: number;
  state: 'open' | 'closed';
  merged: boolean;
  headRef: string;
  htmlUrl: string;
  title: string;
}

export type PublishPlan =
  | { action: 'create-pr'; branch: string; revision: number }
  | { action: 'existing-open'; pull: PullSummary }
  | { action: 'already-merged'; pull: PullSummary };

export function submissionBranchName(issueNumber: number, revision: number): string {
  return revision <= 1
    ? `submission/issue-${issueNumber}`
    : `submission/issue-${issueNumber}-r${revision}`;
}

export function parseSubmissionBranchName(
  ref: string,
): { issueNumber: number; revision: number } | null {
  const match = /^submission\/issue-(\d+)(?:-r(\d+))?$/.exec(ref);
  if (!match?.[1]) return null;
  const issueNumber = Number(match[1]);
  const revision = match[2] ? Number(match[2]) : 1;
  if (!Number.isSafeInteger(issueNumber) || issueNumber <= 0) return null;
  if (!Number.isSafeInteger(revision) || revision < 1) return null;
  return { issueNumber, revision };
}

/**
 * Decide what to do for an approved issue given every pull request that
 * touches a `submission/issue-<N>(-rK)?` branch:
 *  - an open PR exists  → never create a duplicate, point to it instead;
 *  - a merged PR exists → data already landed, do nothing;
 *  - only closed-unmerged PRs (or none) → create the next revision branch.
 */
export function planPublish(issueNumber: number, pulls: PullSummary[]): PublishPlan {
  const related = pulls.filter(
    (pull) => parseSubmissionBranchName(pull.headRef)?.issueNumber === issueNumber,
  );
  const open = related.find((pull) => pull.state === 'open');
  if (open) return { action: 'existing-open', pull: open };
  const merged = related.find((pull) => pull.merged);
  if (merged) return { action: 'already-merged', pull: merged };
  const maxRevision = related.reduce(
    (max, pull) => Math.max(max, parseSubmissionBranchName(pull.headRef)?.revision ?? 0),
    0,
  );
  const revision = maxRevision + 1;
  return { action: 'create-pr', branch: submissionBranchName(issueNumber, revision), revision };
}
