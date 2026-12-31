import { describe, expect, it } from 'vitest';
import { buildSyncPlan, computeSyncSemanticHash, validateSyncSnapshot } from '../src/sync';
import { makeBookstore, makeSnapshot, IDS } from './fixtures';
import type { BookstoreSnapshot, SnapshotBookstore } from '@hkb/shared';

const COMMIT_A = 'a'.repeat(64);
const COMMIT_B = 'b'.repeat(40);

function baseBookstore(overrides: Partial<SnapshotBookstore> = {}): SnapshotBookstore {
  return makeBookstore({ images: [], ...overrides });
}

function metaFor(snapshot: BookstoreSnapshot, commit = COMMIT_A, env = 'local') {
  const validated = validateSyncSnapshot(snapshot, {
    gitCommitSha: commit,
    targetEnvironment: env,
    snapshotPath: 'data/snapshots/bookstores.json',
  });
  expect(validated.valid).toBe(true);
  return validated.meta!;
}

describe('sync snapshot validation', () => {
  it('accepts 64-char (SHA-256 repo) and 40-char commits and rejects production, bad hashes and bad commits', () => {
    const snapshot = makeSnapshot();
    expect(metaFor(snapshot, COMMIT_A).gitCommitSha).toBe(COMMIT_A);
    expect(metaFor(snapshot, COMMIT_B).gitCommitSha).toBe(COMMIT_B);

    const production = validateSyncSnapshot(snapshot, {
      gitCommitSha: COMMIT_A,
      targetEnvironment: 'production',
    });
    expect(production.valid).toBe(false);
    expect(production.issues.map((i) => i.code)).toContain('TARGET_ENVIRONMENT_FORBIDDEN');

    const shortCommit = validateSyncSnapshot(snapshot, {
      gitCommitSha: 'abc123',
      targetEnvironment: 'local',
    });
    expect(shortCommit.valid).toBe(false);
    expect(shortCommit.issues.map((i) => i.code)).toContain('INVALID_COMMIT_SHA');

    const tampered = makeSnapshot(undefined, { content_hash: `sha256:${'0'.repeat(64)}` });
    const badHash = validateSyncSnapshot(tampered, {
      gitCommitSha: COMMIT_A,
      targetEnvironment: 'local',
    });
    expect(badHash.valid).toBe(false);
    expect(badHash.issues.map((i) => i.code)).toContain('CONTENT_HASH_MISMATCH');
  });

  it('normalizes volatile bookstore version/updated_at out of the semantic hash', () => {
    const original = makeSnapshot([baseBookstore()]);
    const bumped = makeSnapshot([
      baseBookstore({ version: 99, updated_at: '2030-01-01T00:00:00.000Z' }),
    ]);
    expect(computeSyncSemanticHash(original)).toBe(computeSyncSemanticHash(bumped));
    const renamed = makeSnapshot([baseBookstore({ name_zh: '另一間書店' })]);
    expect(computeSyncSemanticHash(original)).not.toBe(computeSyncSemanticHash(renamed));
  });
});

describe('sync diff / plan semantics', () => {
  const empty = makeSnapshot([]);

  it('INSERT for a new bookstore and no-op for identical snapshots', () => {
    const target = makeSnapshot([baseBookstore()]);
    const plan = buildSyncPlan(target, empty, metaFor(target));
    expect(plan.valid).toBe(true);
    expect(plan.items).toHaveLength(1);
    expect(plan.items[0]).toMatchObject({
      action: 'INSERT',
      bookstoreId: IDS.bookstore,
      actions: ['INSERT'],
    });
    expect(plan.summary.inserted).toBe(1);

    const noop = buildSyncPlan(empty, empty, metaFor(empty));
    expect(noop.items).toEqual([]);
    expect(noop.valid).toBe(true);
  });

  it('classifies UPDATE, RELOCATE, CLOSE, DEACTIVATE, REACTIVATE and keeps secondary actions', () => {
    const current = makeSnapshot([baseBookstore()]);
    const meta = metaFor(current);

    const update = makeSnapshot([
      baseBookstore({ name_zh: '新名稱', categories: ['INDEPENDENT'] }),
    ]);
    const updatePlan = buildSyncPlan(update, current, meta);
    expect(updatePlan.items[0]?.action).toBe('UPDATE');
    expect(updatePlan.items[0]?.changes).toEqual(expect.arrayContaining(['name_zh', 'categories']));

    const relocatedStore = baseBookstore();
    relocatedStore.locations = relocatedStore.locations.map((loc) =>
      loc.is_primary
        ? { ...loc, address_zh: '香港中環新地址 99 號', latitude: 22.29, longitude: 114.16 }
        : loc,
    );
    const relocatePlan = buildSyncPlan(makeSnapshot([relocatedStore]), current, meta);
    expect(relocatePlan.items[0]?.action).toBe('RELOCATE');
    expect(relocatePlan.items[0]?.actions).toContain('RELOCATE');
    expect(relocatePlan.summary.relocated).toBe(1);

    const closePlan = buildSyncPlan(
      makeSnapshot([baseBookstore({ status: 'PERMANENTLY_CLOSED', name_zh: '已結業書店' })]),
      current,
      meta,
    );
    expect(closePlan.items[0]?.action).toBe('CLOSE');
    expect(closePlan.items[0]?.actions).toEqual(expect.arrayContaining(['CLOSE', 'UPDATE']));
    expect(closePlan.summary.closed).toBe(1);

    const deactivatePlan = buildSyncPlan(
      makeSnapshot([baseBookstore({ status: 'TEMPORARILY_CLOSED' })]),
      current,
      meta,
    );
    expect(deactivatePlan.items[0]?.action).toBe('DEACTIVATE');
    expect(deactivatePlan.summary.deactivated).toBe(1);

    const closedCurrent = makeSnapshot([baseBookstore({ status: 'PERMANENTLY_CLOSED' })]);
    const reactivatePlan = buildSyncPlan(
      makeSnapshot([baseBookstore({ status: 'OPEN' })]),
      closedCurrent,
      metaFor(closedCurrent),
    );
    expect(reactivatePlan.items[0]?.action).toBe('REACTIVATE');
    expect(reactivatePlan.summary.reactivated).toBe(1);
  });

  it('classifies IMAGE_REFERENCE_CHANGE and blocks unsupported image creates/removals', () => {
    const storeWithImage = makeBookstore();
    const current = makeSnapshot([storeWithImage]);
    const meta = metaFor(current);
    const changedImage = makeSnapshot([
      makeBookstore({
        images: storeWithImage.images.map((image) => ({ ...image, caption: '新 caption' })),
      }),
    ]);
    const imagePlan = buildSyncPlan(changedImage, current, meta);
    expect(imagePlan.items[0]?.action).toBe('IMAGE_REFERENCE_CHANGE');
    expect(imagePlan.summary.imageChanged).toBe(1);

    const withoutImage = makeSnapshot([baseBookstore()]);
    const addPlan = buildSyncPlan(changedImage, withoutImage, meta);
    expect(addPlan.valid).toBe(false);
    expect(addPlan.conflicts.map((c) => c.code)).toContain('IMAGE_SYNC_UNSUPPORTED');

    const removePlan = buildSyncPlan(withoutImage, current, meta);
    expect(removePlan.valid).toBe(false);
    expect(removePlan.conflicts.map((c) => c.code)).toContain('IMAGE_REMOVAL_UNSUPPORTED');
  });

  it('rejects removed bookstores and slug stealing instead of deleting', () => {
    const current = makeSnapshot([baseBookstore()]);
    const meta = metaFor(current);
    const emptyTarget = makeSnapshot([]);
    const removal = buildSyncPlan(emptyTarget, current, meta);
    expect(removal.valid).toBe(false);
    expect(removal.conflicts.map((c) => c.code)).toContain('REMOVED_BOOKSTORE_UNSUPPORTED');

    const otherId = '99999999-9999-4999-8999-999999999999';
    const stealing = makeSnapshot([
      makeBookstore({ id: otherId, slug: 'sample-bookshop', name_zh: '另一間', images: [] }),
    ]);
    const stealingPlan = buildSyncPlan(stealing, current, meta);
    expect(stealingPlan.valid).toBe(false);
    expect(stealingPlan.conflicts.map((c) => c.code)).toEqual(
      expect.arrayContaining(['SLUG_OWNED_BY_OTHER_ID', 'REMOVED_BOOKSTORE_UNSUPPORTED']),
    );
  });
});
