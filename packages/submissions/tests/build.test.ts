import { describe, expect, it } from 'vitest';
import { validateSnapshotData } from '@hkb/data-tools';
import {
  buildApprovedSubmission,
  buildNewBookstoreSnapshot,
  buildUpdatedBookstoreSnapshot,
  chooseUniqueSlug,
  computeSubmissionFingerprint,
  parseSubmissionBranchName,
  planPublish,
  stableUuid,
  submissionBranchName,
  type PullSummary,
  type SubmissionMeta,
} from '../src/build';
import { parseIssueFormBody } from '../src/issueBody';
import {
  validateNewSubmission,
  validateUpdateSubmission,
  type NewBookstoreInput,
  type UpdateBookstoreInput,
} from '../src/validation';
import {
  emptySnapshot,
  fixedBookstore,
  makeSnapshot,
  newSubmissionInput,
  optionLabels,
  renderIssueBody,
  type IssueInput,
} from './fixtures';

const meta: SubmissionMeta = {
  issueNumber: 42,
  issueUrl: 'https://github.com/VANsMAN-BBS/hk-bookstore-atlas/issues/42',
  actor: 'maintainer',
  now: new Date('2027-01-02T03:04:05.000Z'),
};

function newInput(overrides: IssueInput = {}): NewBookstoreInput {
  const result = validateNewSubmission(
    parseIssueFormBody(renderIssueBody('new-bookstore', newSubmissionInput(overrides))),
  );
  if (!result.normalized) {
    throw new Error(
      `fixture invalid: ${result.errors.map((issue) => `${issue.code}:${issue.field}`).join(', ')}`,
    );
  }
  return result.normalized;
}

function updateInput(
  text: Record<string, string>,
  changeTypes: string[],
  modifiedFields: string[],
  snapshot = makeSnapshot(),
): UpdateBookstoreInput {
  const result = validateUpdateSubmission(
    parseIssueFormBody(
      renderIssueBody('update-bookstore', {
        text: {
          bookstore_name: '示例書店',
          bookstore_ref: 'sample-bookshop',
          reason: '更正資料',
          sources: '官方公告：https://sample-bookshop.example.test/notice',
          ...text,
        },
        options: {
          change_types: optionLabels('change_types', changeTypes),
          modified_fields: optionLabels('modified_fields', modifiedFields),
        },
      }),
    ),
    snapshot,
  );
  if (!result.normalized) {
    throw new Error(
      `update fixture invalid: ${result.errors.map((issue) => `${issue.code}:${issue.field}:${issue.message}`).join(' | ')}`,
    );
  }
  return result.normalized;
}

describe('new bookstore snapshot generation', () => {
  it('creates a schema-valid bookstore with deterministic ids, slug, sources and no images', () => {
    const input = newInput({
      text: {
        images:
          'https://github.com/user-attachments/assets/abc-123\nhttps://cdn.example.test/front.jpg',
      },
    });
    const result = buildNewBookstoreSnapshot(emptySnapshot(), input, meta);
    expect(validateSnapshotData(result.snapshot)).toEqual({ valid: true, issues: [] });
    expect(result.snapshot.data_version).toBe('2026.12.31.0');
    expect(result.snapshot.generator).toContain('issue #42');
    expect(result.snapshot.bookstores).toHaveLength(1);
    const bookstore = result.snapshot.bookstores[0]!;
    expect(bookstore.id).toBe(stableUuid('github-issue:42:new:bookstore'));
    expect(bookstore.slug).toBe('garden-bookshop');
    expect(bookstore.version).toBe(1);
    expect(bookstore.status).toBe('OPEN');
    expect(bookstore.verified_at).toBe('2027-01-02T03:04:05.000Z');
    expect(bookstore.created_at).toBe('2027-01-02T03:04:05.000Z');
    expect(bookstore.categories).toEqual(['INDEPENDENT', 'SECOND_HAND']);
    expect(bookstore.locations).toEqual([
      {
        id: stableUuid('github-issue:42:new:location:primary'),
        branch_name: null,
        district: 'CENTRAL_AND_WESTERN',
        address_zh: '香港中環皇后大道中 100 號 1 樓',
        address_en: null,
        latitude: 22.2819,
        longitude: 114.1582,
        google_maps_place_id: null,
        location_note: null,
        is_primary: true,
      },
    ]);
    expect(bookstore.opening_hours).toHaveLength(7);
    expect(bookstore.opening_hours[0]?.id).toBe(stableUuid('github-issue:42:new:hours:0:1'));
    expect(bookstore.opening_hours.every((hour) => hour.location_id === null)).toBe(true);
    // Pending images are never formal images.
    expect(bookstore.images).toEqual([]);
    const mainSource = bookstore.sources[0]!;
    expect(mainSource.id).toBe(stableUuid('github-issue:42:new:source:main'));
    expect(mainSource.source_type).toBe('COMMUNITY_SUBMISSION');
    expect(mainSource.trust_level).toBe(2);
    expect(mainSource.verified_at).toBeNull();
    expect(mainSource.source_url).toBe('https://garden-bookshop.example.test/about');
    expect(mainSource.notes).toContain('GitHub Issue #42');
    expect(mainSource.notes).toContain('https://github.com/user-attachments/assets/abc-123');
    expect(mainSource.notes).toContain('不會成為正式圖片');
    const socialSource = bookstore.sources.find((source) => source.source_type === 'SOCIAL_MEDIA');
    expect(socialSource?.source_url).toBe('https://www.instagram.com/gardenbookshop');
    expect(result.summary).toMatchObject({
      action: 'new-bookstore',
      issueNumber: 42,
      slug: 'garden-bookshop',
      name: '田園書屋',
      version: 1,
      addedOpeningHoursCount: 7,
      addedSourcesCount: 2,
    });
    expect(result.summary.pendingImages).toHaveLength(2);
    expect(result.fingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it('is deterministic for the same issue/meta and changes fingerprint with input or base snapshot', () => {
    const input = newInput();
    const first = buildNewBookstoreSnapshot(emptySnapshot(), input, meta);
    const second = buildNewBookstoreSnapshot(emptySnapshot(), input, meta);
    expect(second.snapshot).toEqual(first.snapshot);
    expect(second.fingerprint).toBe(first.fingerprint);

    const otherMeta = { ...meta, issueNumber: 43 };
    expect(buildNewBookstoreSnapshot(emptySnapshot(), input, otherMeta).fingerprint).not.toBe(
      first.fingerprint,
    );
    const otherBase = makeSnapshot([{ ...fixedBookstore(), id: stableUuid('base-bookstore') }]);
    expect(buildNewBookstoreSnapshot(otherBase, input, meta).fingerprint).not.toBe(
      first.fingerprint,
    );

    const direct = computeSubmissionFingerprint({
      issueNumber: 1,
      template: 'new-bookstore',
      input: { b: 1, a: 2 } as unknown as NewBookstoreInput,
      baseContentHash: 'sha256:x',
    });
    const reordered = computeSubmissionFingerprint({
      issueNumber: 1,
      template: 'new-bookstore',
      input: { a: 2, b: 1 } as unknown as NewBookstoreInput,
      baseContentHash: 'sha256:x',
    });
    expect(direct).toBe(reordered);
  });

  it('allocates collision-free slugs and falls back for non-ASCII names', () => {
    const existing = { ...fixedBookstore(), slug: 'garden-bookshop' };
    const result = buildNewBookstoreSnapshot(makeSnapshot([existing]), newInput(), meta);
    expect(result.summary.slug).toBe('garden-bookshop-42');
    expect(chooseUniqueSlug(newInput(), 42, ['garden-bookshop', 'garden-bookshop-42'])).toBe(
      'garden-bookshop-42-2',
    );

    const chineseOnly = buildNewBookstoreSnapshot(
      emptySnapshot(),
      newInput({ text: { name_en: '' } }),
      { ...meta, issueNumber: 77 },
    );
    expect(chineseOnly.summary.slug).toBe('bookstore-77');
  });

  it('records explicitly unknown opening hours without inventing rules', () => {
    const result = buildNewBookstoreSnapshot(
      emptySnapshot(),
      newInput({ text: { opening_hours: '未知' } }),
      meta,
    );
    const bookstore = result.snapshot.bookstores[0]!;
    expect(bookstore.opening_hours).toEqual([]);
    expect(bookstore.sources[0]?.notes).toContain('營業時間');
    expect(bookstore.sources[0]?.notes).toContain('未知');
  });
});

describe('update bookstore snapshot generation', () => {
  it('changes only authorised fields, bumps version and preserves images, sources and slug', () => {
    const snapshot = makeSnapshot();
    const input = updateInput(
      {
        proposed_changes:
          'contact_phone: +852 3000 0000\nofficial_website: https://new-site.example.test/shop/',
        images: '',
      },
      ['BASIC_INFO'],
      ['CONTACT_PHONE', 'OFFICIAL_WEBSITE'],
    );
    const result = buildUpdatedBookstoreSnapshot(snapshot, input, { ...meta, issueNumber: 43 });
    expect(validateSnapshotData(result.snapshot)).toEqual({ valid: true, issues: [] });
    const before = snapshot.bookstores[0]!;
    const after = result.snapshot.bookstores[0]!;
    expect(after.contact_phone).toBe('+852 3000 0000');
    expect(after.official_website).toBe('https://new-site.example.test/shop');
    expect(after.description).toBe(before.description);
    expect(after.name_zh).toBe(before.name_zh);
    expect(after.slug).toBe(before.slug);
    expect(after.version).toBe(before.version + 1);
    expect(after.created_at).toBe(before.created_at);
    expect(after.updated_at).toBe(meta.now.toISOString());
    expect(after.verified_at).toBe(meta.now.toISOString());
    expect(after.images).toEqual(before.images);
    expect(after.locations).toEqual(before.locations);
    expect(after.opening_hours).toEqual(before.opening_hours);
    expect(after.sources.slice(0, before.sources.length)).toEqual(before.sources);
    expect(after.sources).toHaveLength(before.sources.length + 1);
    expect(after.sources.at(-1)?.source_type).toBe('COMMUNITY_SUBMISSION');
    expect(result.summary.changedFields).toEqual(['official_website', 'contact_phone']);
    expect(result.summary.version).toBe(3);
    expect(result.snapshot.content_hash).not.toBe(snapshot.content_hash);
  });

  it('closes a bookstore by status and note without deleting locations or images', () => {
    const snapshot = makeSnapshot();
    const input = updateInput({ proposed_changes: '' }, ['CLOSE_LOCATION'], ['STATUS']);
    const result = buildUpdatedBookstoreSnapshot(snapshot, input, { ...meta, issueNumber: 44 });
    const after = result.snapshot.bookstores[0]!;
    expect(after.status).toBe('PERMANENTLY_CLOSED');
    expect(after.locations).toHaveLength(2);
    expect(after.locations[0]?.location_note).toContain('門店關閉');
    expect(after.locations[0]?.location_note).toContain('Issue #44');
    expect(after.locations[0]?.location_note).toContain('港鐵站步行約五分鐘');
    expect(after.images).toHaveLength(1);
    expect(result.summary.closing).toBe(true);
    expect(validateSnapshotData(result.snapshot).valid).toBe(true);
  });

  it('relocates the primary location and appends a new non-primary location', () => {
    const snapshot = makeSnapshot();
    const relocate = updateInput(
      {
        proposed_changes:
          'address_zh: 香港中環新地址 9 號\ncoordinates: 22.2867, 114.1501\ndistrict: 中西區',
      },
      ['RELOCATION'],
      ['LOCATION'],
    );
    const relocated = buildUpdatedBookstoreSnapshot(snapshot, relocate, {
      ...meta,
      issueNumber: 45,
    });
    const afterRelocate = relocated.snapshot.bookstores[0]!;
    expect(afterRelocate.locations[0]).toMatchObject({
      address_zh: '香港中環新地址 9 號',
      district: 'CENTRAL_AND_WESTERN',
      latitude: 22.2867,
      longitude: 114.1501,
    });
    expect(afterRelocate.locations[0]?.location_note).toContain('門店搬遷');
    expect(afterRelocate.locations[1]?.address_zh).toBe('香港沙田示例路 2 號');
    expect(relocated.summary.relocation).toBe(true);

    const add = updateInput(
      {
        proposed_changes:
          'new_district: SHA_TIN\nnew_coordinates: 22.382, 114.188\nnew_branch_name: 沙田新店\nnew_address_zh: 香港沙田新街 3 號',
      },
      ['ADD_LOCATION'],
      ['LOCATION'],
    );
    const added = buildUpdatedBookstoreSnapshot(snapshot, add, { ...meta, issueNumber: 46 });
    const afterAdd = added.snapshot.bookstores[0]!;
    expect(afterAdd.locations).toHaveLength(3);
    expect(afterAdd.locations[2]).toMatchObject({
      id: stableUuid('github-issue:46:update:location:new:2'),
      branch_name: '沙田新店',
      district: 'SHA_TIN',
      address_zh: '香港沙田新街 3 號',
      latitude: 22.382,
      longitude: 114.188,
      is_primary: false,
    });
    expect(added.summary.addedLocationId).toBe(stableUuid('github-issue:46:update:location:new:2'));
    expect(validateSnapshotData(added.snapshot).valid).toBe(true);
  });

  it('replaces opening hours and categories only when explicitly provided', () => {
    const single = makeSnapshot([
      { ...fixedBookstore(), locations: [fixedBookstore().locations[0]!] },
    ]);
    const input = updateInput(
      {
        proposed_changes: 'opening_hours: 星期一至五 11:00-20:00\ncategories: GENERAL, ART_DESIGN',
      },
      ['HOURS_CHANGE', 'CATEGORIES_CHANGE'],
      ['OPENING_HOURS', 'CATEGORIES'],
      single,
    );
    const result = buildUpdatedBookstoreSnapshot(single, input, { ...meta, issueNumber: 47 });
    const after = result.snapshot.bookstores[0]!;
    expect(after.categories).toEqual(['GENERAL', 'ART_DESIGN']);
    expect(after.opening_hours).toHaveLength(5);
    expect(after.opening_hours[0]).toMatchObject({
      day_of_week: 1,
      opens_at: '11:00',
      closes_at: '20:00',
    });
    expect(after.opening_hours[0]?.id).toBe(stableUuid('github-issue:47:update:hours:0:1'));
    expect(after.images).toHaveLength(1);
    expect(validateSnapshotData(result.snapshot).valid).toBe(true);
  });

  it('handles image-only updates by appending provenance and never touching images', () => {
    const snapshot = makeSnapshot();
    const input = updateInput(
      { proposed_changes: '', images: 'https://cdn.example.test/new-front.jpg' },
      ['IMAGE_UPDATE'],
      ['IMAGES'],
    );
    const result = buildUpdatedBookstoreSnapshot(snapshot, input, { ...meta, issueNumber: 48 });
    const before = snapshot.bookstores[0]!;
    const after = result.snapshot.bookstores[0]!;
    expect(after.images).toEqual(before.images);
    expect(after.version).toBe(before.version + 1);
    expect(after.sources).toHaveLength(before.sources.length + 1);
    expect(after.sources.at(-1)?.notes).toContain('https://cdn.example.test/new-front.jpg');
    expect(after.sources.at(-1)?.notes).toContain('不會成為正式圖片');
    expect(result.summary.changedFields).toEqual([]);
    expect(result.summary.pendingImages).toHaveLength(1);
    expect(validateSnapshotData(result.snapshot).valid).toBe(true);
  });

  it('refuses to build from a missing target or an invalid validation result', () => {
    const input = updateInput(
      { proposed_changes: 'description: 新簡介' },
      ['BASIC_INFO'],
      ['DESCRIPTION'],
    );
    expect(() => buildUpdatedBookstoreSnapshot(emptySnapshot(), input, meta)).toThrow(
      /no longer exists/,
    );
    expect(() =>
      buildApprovedSubmission(
        emptySnapshot(),
        {
          template: 'new-bookstore',
          valid: false,
          errors: [],
          warnings: [],
          normalized: null,
        },
        meta,
      ),
    ).toThrow(/invalid submission/);
    const newResult = validateNewSubmission(
      parseIssueFormBody(renderIssueBody('new-bookstore', newSubmissionInput())),
    );
    expect(buildApprovedSubmission(emptySnapshot(), newResult, meta).summary.action).toBe(
      'new-bookstore',
    );
  });
});

describe('idempotency planning', () => {
  const pull = (overrides: Partial<PullSummary>): PullSummary => ({
    number: 1,
    state: 'open',
    merged: false,
    headRef: 'submission/issue-42',
    htmlUrl: 'https://github.com/o/r/pull/1',
    title: 'pr',
    ...overrides,
  });

  it('builds and parses deterministic submission branch names', () => {
    expect(submissionBranchName(42, 1)).toBe('submission/issue-42');
    expect(submissionBranchName(42, 2)).toBe('submission/issue-42-r2');
    expect(parseSubmissionBranchName('submission/issue-42')).toEqual({
      issueNumber: 42,
      revision: 1,
    });
    expect(parseSubmissionBranchName('submission/issue-42-r3')).toEqual({
      issueNumber: 42,
      revision: 3,
    });
    expect(parseSubmissionBranchName('submission/issue-42-evil')).toBeNull();
    expect(parseSubmissionBranchName('feature/issue-42')).toBeNull();
    expect(parseSubmissionBranchName('submission/issue-0')).toBeNull();
    expect(parseSubmissionBranchName('submission/issue-42-r0')).toBeNull();
  });

  it('creates the first PR only when no related pull request exists', () => {
    expect(planPublish(42, [])).toEqual({
      action: 'create-pr',
      branch: 'submission/issue-42',
      revision: 1,
    });
    expect(planPublish(42, [pull({ headRef: 'submission/issue-43' })])).toEqual({
      action: 'create-pr',
      branch: 'submission/issue-42',
      revision: 1,
    });
  });

  it('never creates a duplicate when an open PR exists', () => {
    const open = pull({ number: 7, headRef: 'submission/issue-42-r2' });
    const plan = planPublish(42, [pull({ number: 5, state: 'closed', merged: false }), open]);
    expect(plan).toEqual({ action: 'existing-open', pull: open });
  });

  it('does nothing when a PR was already merged', () => {
    const merged = pull({ number: 8, state: 'closed', merged: true });
    expect(planPublish(42, [merged])).toEqual({ action: 'already-merged', pull: merged });
  });

  it('opens a revision branch after a closed-unmerged PR', () => {
    const closed = pull({ number: 9, state: 'closed', merged: false });
    expect(planPublish(42, [closed])).toEqual({
      action: 'create-pr',
      branch: 'submission/issue-42-r2',
      revision: 2,
    });
    const closedFirst = pull({
      number: 9,
      state: 'closed',
      merged: false,
      headRef: 'submission/issue-42',
    });
    const closedSecond = pull({
      number: 10,
      state: 'closed',
      merged: false,
      headRef: 'submission/issue-42-r2',
    });
    expect(planPublish(42, [closedFirst, closedSecond])).toEqual({
      action: 'create-pr',
      branch: 'submission/issue-42-r3',
      revision: 3,
    });
  });
});
