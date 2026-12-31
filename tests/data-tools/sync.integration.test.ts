import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import {
  computeSyncSemanticHash,
  diffSync,
  executeSync,
  exportSnapshot,
  getSyncStatus,
  validateSyncSnapshot,
  verifySync,
} from '@hkb/data-tools';
import type { BookstoreSnapshot, SnapshotBookstore } from '@hkb/shared';
import { TEST_DATABASE_URL } from '../helpers/db';
import { IDS, makeBookstore, makeSnapshot } from '../../packages/data-tools/tests/fixtures';

const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });
const COMMIT_A = '1'.repeat(64);
const COMMIT_B = '2'.repeat(64);
const COMMIT_C = '3'.repeat(64);
const COMMIT_D = '4'.repeat(64);
const COMMIT_E = '5'.repeat(64);

async function cleanSyncData(): Promise<void> {
  await pool.query(`
    truncate table
      public.sync_state,
      public.sync_runs,
      public.audit_logs,
      public.data_sources,
      public.bookstore_images,
      public.opening_hours,
      public.bookstore_categories,
      public.bookstore_locations,
      public.bookstores,
      public.contributions,
      public.profiles,
      auth.users,
      storage.objects
    restart identity cascade
  `);
}

function meta(commit = COMMIT_A, environment = 'local') {
  return {
    gitCommitSha: commit,
    snapshotPath: 'data/snapshots/bookstores.json',
    targetEnvironment: environment,
  };
}

function store(overrides: Partial<SnapshotBookstore> = {}): SnapshotBookstore {
  return makeBookstore({ images: [], ...overrides });
}

function snapshotOf(
  bookstores: SnapshotBookstore[],
  dataVersion = '2027.01.01.1',
): BookstoreSnapshot {
  return makeSnapshot(bookstores, {
    data_version: dataVersion,
    generated_at: '2027-01-01T00:00:00.000Z',
  });
}

async function exportDb(): Promise<BookstoreSnapshot> {
  return exportSnapshot(pool, {
    dataVersion: '2027.01.01.1',
    generatedAt: new Date('2027-01-01T00:00:00.000Z'),
  });
}

async function addApprovedImageRow(bookstoreId: string): Promise<string> {
  const user = await pool.query<{ id: string }>(
    `insert into auth.users (email, raw_user_meta_data, aud, role)
     values ($1, '{}'::jsonb, 'authenticated', 'authenticated') returning id`,
    [`sync-fixture-${randomUUID()}@example.test`],
  );
  const userId = user.rows[0]!.id;
  await pool.query(
    `insert into public.bookstore_images (
       id, bookstore_id, location_id, storage_bucket, storage_path, image_type,
       source_type, copyright_status, review_status, is_public, is_cover,
       caption, alt_text_zh, mime_type, size_bytes, uploaded_by, reviewed_by,
       reviewed_at, created_at
     ) values (
       $1, $2, $3, 'bookstore-public', $4, 'EXTERIOR',
       'ADMIN_UPLOAD', 'AUTHORIZED', 'APPROVED', true, true,
       'fixture caption', 'fixture', 'image/jpeg', 1234, $5, $5,
       now(), '2027-01-01T00:00:00.000Z'
     )`,
    [IDS.image, bookstoreId, IDS.location1, `${bookstoreId}/${IDS.image}/storefront.jpg`, userId],
  );
  return userId;
}

beforeAll(async () => {
  await pool.query('select 1');
});

beforeEach(async () => {
  await cleanSyncData();
});

afterAll(async () => {
  await cleanSyncData();
  await pool.end();
});

describe('Stage 3 sync engine against real PostgreSQL', () => {
  it('empty snapshot: validate, diff, execute, verify, status, repeat → SYNCED then ALREADY_SYNCED', async () => {
    const empty = snapshotOf([]);
    const validation = validateSyncSnapshot(empty, meta(COMMIT_A));
    expect(validation.valid).toBe(true);
    expect(validation.meta?.targetEnvironment).toBe('local');

    const diff = await diffSync(pool, empty, meta(COMMIT_A));
    expect(diff.plan?.valid).toBe(true);
    expect(diff.plan?.items).toEqual([]);

    const first = await executeSync(pool, empty, meta(COMMIT_A));
    expect(first.status).toBe('SYNCED');
    expect(first.inserted).toBe(0);
    expect(first.plan?.planId).toMatch(/^sha256:/);

    const verify = await verifySync(pool, empty, meta(COMMIT_A));
    expect(verify.ok).toBe(true);
    expect(verify.status).toBe('VALID');

    const second = await executeSync(pool, empty, meta(COMMIT_A));
    expect(second.status).toBe('ALREADY_SYNCED');
    expect(second.syncId).not.toBe(first.syncId);

    const status = await getSyncStatus(pool, 'local');
    expect(status.state?.last_snapshot_hash).toBe(empty.content_hash);
    expect(status.state?.last_commit_sha).toBe(COMMIT_A);
    expect(status.runs.map((run) => run.status).sort()).toEqual(['ALREADY_SYNCED', 'SYNCED']);
    const runCount = await pool.query('select count(*)::int as count from public.sync_runs');
    expect(runCount.rows[0].count).toBe(2);
  });

  it('inserts a full bookstore, verifies read-back and is idempotent', async () => {
    const target = snapshotOf([store()]);
    const result = await executeSync(pool, target, meta(COMMIT_A));
    expect(result.status).toBe('SYNCED');
    expect(result.inserted).toBe(1);
    expect(result.updated).toBe(0);

    const db = await exportDb();
    expect(computeSyncSemanticHash(db)).toBe(computeSyncSemanticHash(target));
    expect(db.bookstores).toHaveLength(1);
    expect(db.bookstores[0]?.locations).toHaveLength(2);
    expect(db.bookstores[0]?.categories).toEqual(['INDEPENDENT', 'SECOND_HAND']);
    expect(db.bookstores[0]?.opening_hours).toHaveLength(5);
    expect(db.bookstores[0]?.sources).toHaveLength(1);
    const audit = await pool.query('select count(*)::int as count from public.audit_logs');
    expect(audit.rows[0].count).toBeGreaterThan(0);

    const repeat = await executeSync(pool, target, meta(COMMIT_A));
    expect(repeat.status).toBe('ALREADY_SYNCED');
    const assertVerify = await verifySync(pool, target, meta(COMMIT_A));
    expect(assertVerify.ok).toBe(true);
  });

  it('updates metadata, categories, hours, sources and relocates a primary location while retaining audit history', async () => {
    const initial = snapshotOf([store()]);
    expect((await executeSync(pool, initial, meta(COMMIT_A))).status).toBe('SYNCED');

    const current = await exportDb();
    const modified: SnapshotBookstore = {
      ...current.bookstores[0]!,
      name_zh: '示例書店（更新）',
      description: '更新後的描述',
      categories: ['INDEPENDENT'],
      opening_hours: current.bookstores[0]!.opening_hours.map((hour) =>
        hour.id === IDS.hourMonday ? { ...hour, closes_at: '20:00' } : hour,
      ),
      sources: current.bookstores[0]!.sources.map((source) => ({
        ...source,
        notes: '更新來源備註',
      })),
    };
    const updateTarget = snapshotOf([modified], '2027.01.01.2');
    const plan = await diffSync(pool, updateTarget, meta(COMMIT_B));
    expect(plan.plan?.valid).toBe(true);
    expect(plan.plan?.items[0]?.action).toBe('UPDATE');
    expect(plan.plan?.items[0]?.changes).toEqual(
      expect.arrayContaining(['name_zh', 'description', 'categories', 'opening_hours', 'sources']),
    );
    const updated = await executeSync(pool, updateTarget, meta(COMMIT_B));
    expect(updated.status).toBe('SYNCED');
    expect(updated.updated).toBe(1);
    expect(updated.inserted).toBe(0);
    expect((await verifySync(pool, updateTarget, meta(COMMIT_B))).ok).toBe(true);

    const afterUpdate = await exportDb();
    const relocatedStore: SnapshotBookstore = {
      ...afterUpdate.bookstores[0]!,
      locations: afterUpdate.bookstores[0]!.locations.map((location) =>
        location.is_primary
          ? {
              ...location,
              district: 'WAN_CHAI' as const,
              address_zh: '香港灣仔新地址 88 號',
              latitude: 22.278,
              longitude: 114.173,
            }
          : location,
      ),
    };
    const relocateTarget = snapshotOf([relocatedStore], '2027.01.01.3');
    const relocatePlan = await diffSync(pool, relocateTarget, meta(COMMIT_C));
    expect(relocatePlan.plan?.items[0]?.action).toBe('RELOCATE');
    expect(relocatePlan.plan?.items[0]?.actions).toContain('RELOCATE');
    const relocated = await executeSync(pool, relocateTarget, meta(COMMIT_C));
    expect(relocated.status).toBe('SYNCED');
    expect(relocated.relocated).toBe(1);
    expect((await verifySync(pool, relocateTarget, meta(COMMIT_C))).ok).toBe(true);

    const audit = await pool.query(
      `select old_data, new_data from public.audit_logs
       where table_name = 'bookstore_locations' and action = 'UPDATE'
       order by id desc limit 5`,
    );
    const oldAddresses = audit.rows.map(
      (row) => (row.old_data as { address_zh?: string }).address_zh,
    );
    expect(oldAddresses).toContain('香港中環示例街 1 號');
  });

  it('handles CLOSE, REACTIVATE and DEACTIVATE without deleting the bookstore or its children', async () => {
    const initial = snapshotOf([store()]);
    await executeSync(pool, initial, meta(COMMIT_A));
    const current = await exportDb();
    const closed = snapshotOf(
      [{ ...current.bookstores[0]!, status: 'PERMANENTLY_CLOSED' }],
      '2027.01.01.2',
    );
    const closePlan = await diffSync(pool, closed, meta(COMMIT_B));
    expect(closePlan.plan?.items[0]?.action).toBe('CLOSE');
    const closeResult = await executeSync(pool, closed, meta(COMMIT_B));
    expect(closeResult.status).toBe('SYNCED');
    expect(closeResult.closed).toBe(1);
    expect((await verifySync(pool, closed, meta(COMMIT_B))).ok).toBe(true);
    const closedRows = await pool.query('select id, status, version from public.bookstores');
    expect(closedRows.rows).toHaveLength(1);
    expect(closedRows.rows[0].status).toBe('PERMANENTLY_CLOSED');
    expect(closedRows.rows[0].version).toBeGreaterThanOrEqual(2);
    const children = await pool.query(
      'select count(*)::int as count from public.bookstore_locations',
    );
    expect(children.rows[0].count).toBe(2);

    const reopened = snapshotOf([store()], '2027.01.01.3');
    const reopenPlan = await diffSync(pool, reopened, meta(COMMIT_C));
    expect(reopenPlan.plan?.items[0]?.action).toBe('REACTIVATE');
    const reopenResult = await executeSync(pool, reopened, meta(COMMIT_C));
    expect(reopenResult.status).toBe('SYNCED');
    expect(reopenResult.reactivated).toBe(1);
    expect((await verifySync(pool, reopened, meta(COMMIT_C))).ok).toBe(true);

    const deactivated = snapshotOf([{ ...store(), status: 'TEMPORARILY_CLOSED' }], '2027.01.01.4');
    const deactivatePlan = await diffSync(pool, deactivated, meta(COMMIT_D));
    expect(deactivatePlan.plan?.items[0]?.action).toBe('DEACTIVATE');
    const deactivateResult = await executeSync(pool, deactivated, meta(COMMIT_D));
    expect(deactivateResult.status).toBe('SYNCED');
    expect(deactivateResult.deactivated).toBe(1);
    expect((await verifySync(pool, deactivated, meta(COMMIT_D))).ok).toBe(true);
  });

  it('updates existing image metadata (IMAGE_REFERENCE_CHANGE) and blocks new image rows', async () => {
    const initial = snapshotOf([store()]);
    const first = await executeSync(pool, initial, meta(COMMIT_A));
    expect(first.status).toBe('SYNCED');

    // Simulate a Stage 5 approved public image already present in the database.
    await addApprovedImageRow(IDS.bookstore);
    const current = await exportDb();
    expect(current.bookstores[0]?.images).toHaveLength(1);
    const currentHash = computeSyncSemanticHash(current);
    await pool.query(
      `update public.sync_state
       set last_snapshot_hash = $1, last_semantic_hash = $2, last_commit_sha = $3
       where environment = 'local'`,
      [current.content_hash, currentHash, COMMIT_A],
    );

    const changedImageStore: SnapshotBookstore = {
      ...current.bookstores[0]!,
      images: current.bookstores[0]!.images.map((image) => ({
        ...image,
        caption: '更新後的 caption',
        attribution: '更新後 attribution',
      })),
    };
    const target = snapshotOf([changedImageStore], '2027.01.01.2');
    const plan = await diffSync(pool, target, meta(COMMIT_B));
    expect(plan.plan?.valid).toBe(true);
    expect(plan.plan?.items[0]?.action).toBe('IMAGE_REFERENCE_CHANGE');
    expect(plan.plan?.summary.imageChanged).toBe(1);
    const result = await executeSync(pool, target, meta(COMMIT_B));
    expect(result.status).toBe('SYNCED');
    expect(result.imageChanged).toBe(1);
    expect((await verifySync(pool, target, meta(COMMIT_B))).ok).toBe(true);
    const image = await pool.query(
      'select caption, attribution from public.bookstore_images where id = $1',
      [IDS.image],
    );
    expect(image.rows[0].caption).toBe('更新後的 caption');

    // Adding an image that does not exist in DB requires Stage 5 metadata and is rejected.
    const current2 = await exportDb();
    const added: SnapshotBookstore = {
      ...current2.bookstores[0]!,
      images: [
        ...current2.bookstores[0]!.images,
        {
          ...current2.bookstores[0]!.images[0]!,
          id: '44444444-4444-4444-8444-444444444442',
          storage_path: `${IDS.bookstore}/44444444-4444-4444-8444-444444444442/extra.jpg`,
          is_cover: false,
        },
      ],
    };
    const addTarget = snapshotOf([added], '2027.01.01.3');
    const addPlan = await diffSync(pool, addTarget, meta(COMMIT_C));
    expect(addPlan.plan?.valid).toBe(false);
    expect(addPlan.plan?.conflicts.map((c) => c.code)).toContain('IMAGE_SYNC_UNSUPPORTED');
    const addResult = await executeSync(pool, addTarget, meta(COMMIT_C));
    expect(addResult.status).toBe('VALIDATION_FAILED');
    expect(addResult.errorCode).toBe('PLAN_CONFLICT');
    expect((await exportDb()).bookstores[0]?.images).toHaveLength(1);
  });

  it('uses an advisory lock to reject concurrent sync attempts', async () => {
    const target = snapshotOf([store()]);
    const blocker = await pool.connect();
    try {
      await blocker.query(`select pg_advisory_lock(hashtext('hkb-bookstore-sync'))`);
      const blocked = await executeSync(pool, target, meta(COMMIT_A));
      expect(blocked.status).toBe('EXECUTION_FAILED');
      expect(blocked.errorCode).toBe('SYNC_LOCKED');
      expect((await exportDb()).bookstores).toHaveLength(0);
    } finally {
      await blocker.query(`select pg_advisory_unlock(hashtext('hkb-bookstore-sync'))`);
      blocker.release();
    }
    const afterUnlock = await executeSync(pool, target, meta(COMMIT_A));
    expect(afterUnlock.status).toBe('SYNCED');
  });

  it('rolls back the entire business transaction on execution failure and records the failed run', async () => {
    const initial = snapshotOf([store()]);
    expect((await executeSync(pool, initial, meta(COMMIT_A))).status).toBe('SYNCED');

    await pool.query(`
      create or replace function public.hkb_test_fail_sync() returns trigger
      language plpgsql as $$
      begin
        if new.notes = 'FAIL_SYNC' then
          raise exception 'simulated sync failure';
        end if;
        return new;
      end;
      $$;
      drop trigger if exists hkb_test_fail_sync_trigger on public.data_sources;
      create trigger hkb_test_fail_sync_trigger
        before insert on public.data_sources
        for each row execute function public.hkb_test_fail_sync();
    `);
    try {
      const current = await exportDb();
      const failing = snapshotOf(
        [
          {
            ...current.bookstores[0]!,
            name_zh: '不應被寫入的名稱',
            sources: current.bookstores[0]!.sources.map((source) => ({
              ...source,
              notes: 'FAIL_SYNC',
            })),
          },
        ],
        '2027.01.01.2',
      );
      const result = await executeSync(pool, failing, meta(COMMIT_B));
      expect(result.status).toBe('EXECUTION_FAILED');
      expect(result.errorCode).toBe('EXECUTION_FAILED');

      const bookstore = await pool.query('select name_zh from public.bookstores where id = $1', [
        IDS.bookstore,
      ]);
      expect(bookstore.rows[0].name_zh).toBe('示例書店');
      const state = await getSyncStatus(pool, 'local');
      expect(state.state?.last_commit_sha).toBe(COMMIT_A);
      expect(state.runs[0]?.status).toBe('EXECUTION_FAILED');
      expect(state.runs[0]?.error_summary).toContain('simulated sync failure');
    } finally {
      await pool.query('drop trigger if exists hkb_test_fail_sync_trigger on public.data_sources');
      await pool.query('drop function if exists public.hkb_test_fail_sync()');
    }
  });

  it('rejects DB drift, stale commits, same-commit hash changes and plan mismatches', async () => {
    const initial = snapshotOf([store()]);
    expect((await executeSync(pool, initial, meta(COMMIT_A))).status).toBe('SYNCED');

    // Old commit (ancestor of current state commit) with different content.
    const newerTarget = snapshotOf([store({ name_zh: '第二版書店' })], '2027.01.01.2');
    const newerPlan = await diffSync(pool, newerTarget, meta(COMMIT_B));
    const newerResult = await executeSync(pool, newerTarget, meta(COMMIT_B), {
      isAncestor: (a, b) => a === COMMIT_A && b === COMMIT_B,
    });
    expect(newerResult.status).toBe('SYNCED');
    expect(newerPlan.plan?.items[0]?.action).toBe('UPDATE');

    const oldTarget = snapshotOf([store()], '2027.01.01.3');
    const oldResult = await executeSync(pool, oldTarget, meta(COMMIT_A), {
      isAncestor: (a, b) => a === COMMIT_A && b === COMMIT_B,
    });
    expect(oldResult.status).toBe('VERSION_CONFLICT');
    expect(oldResult.errorCode).toBe('OLD_COMMIT_REJECTED');
    expect((await exportDb()).bookstores[0]?.name_zh).toBe('第二版書店');

    const sameCommitDifferent = snapshotOf([store({ name_zh: '不應套用' })], '2027.01.01.4');
    const sameCommitResult = await executeSync(pool, sameCommitDifferent, meta(COMMIT_B));
    expect(sameCommitResult.status).toBe('VERSION_CONFLICT');
    expect(sameCommitResult.errorCode).toBe('COMMIT_HASH_MISMATCH');

    // Confirmed plan mismatch (different target from the last synced snapshot).
    const mismatchTarget = snapshotOf([store({ name_zh: '第四版書店' })], '2027.01.01.5');
    const mismatch = await executeSync(pool, mismatchTarget, meta(COMMIT_C), {
      expectedPlanId: `sha256:${'0'.repeat(64)}`,
    });
    expect(mismatch.errorCode).toBe('PLAN_MISMATCH');
    expect(mismatch.status).toBe('VERSION_CONFLICT');
    expect((await exportDb()).bookstores[0]?.name_zh).toBe('第二版書店');

    // Direct external DB change → DATABASE_DRIFT on the next sync.
    await pool.query(`update public.bookstores set name_zh = '外部直接修改' where id = $1`, [
      IDS.bookstore,
    ]);
    const driftTarget = snapshotOf([store({ name_zh: '第三版書店' })], '2027.01.01.6');
    const drift = await executeSync(pool, driftTarget, meta(COMMIT_D));
    expect(drift.status).toBe('VERSION_CONFLICT');
    expect(drift.errorCode).toBe('DATABASE_DRIFT');
    expect((await exportDb()).bookstores[0]?.name_zh).toBe('外部直接修改');
  });

  it('rejects invalid snapshots/production and records validation failure without touching data', async () => {
    const tampered = makeSnapshot([store()], {
      data_version: '2027.01.01.1',
      content_hash: `sha256:${'0'.repeat(64)}`,
    });
    const invalid = await executeSync(pool, tampered, meta(COMMIT_A));
    expect(invalid.status).toBe('VALIDATION_FAILED');
    expect(invalid.errorCode).toBe('VALIDATION_FAILED');
    expect((await exportDb()).bookstores).toHaveLength(0);

    const production = await executeSync(pool, snapshotOf([store()]), meta(COMMIT_A, 'production'));
    expect(production.status).toBe('VALIDATION_FAILED');
    expect(production.errorCode).toBe('VALIDATION_FAILED');
    expect((await exportDb()).bookstores).toHaveLength(0);

    expect((await executeSync(pool, snapshotOf([store()]), meta(COMMIT_A))).status).toBe('SYNCED');
    const removalTarget = snapshotOf([], '2027.01.01.2');
    const removalResult = await executeSync(pool, removalTarget, meta(COMMIT_B));
    expect(removalResult.status).toBe('VALIDATION_FAILED');
    expect(removalResult.errorCode).toBe('PLAN_CONFLICT');
    expect(removalResult.plan?.conflicts.map((c) => c.code)).toContain(
      'REMOVED_BOOKSTORE_UNSUPPORTED',
    );
    expect((await exportDb()).bookstores).toHaveLength(1);
  });

  it('marks a stale RUNNING run as INTERRUPTED and recovers on the next execute', async () => {
    const staleId = randomUUID();
    await pool.query(
      `insert into public.sync_runs (
         sync_id, git_commit_sha, data_version, schema_version, snapshot_hash,
         target_environment, snapshot_path, status, started_at, plan_hash
       ) values ($1, $2, '2026.12.31.0', '1.0.0', $3, 'local', 'data/snapshots/bookstores.json', 'RUNNING', now(), $4)`,
      [staleId, COMMIT_A, `sha256:${'a'.repeat(64)}`, `sha256:${'b'.repeat(64)}`],
    );
    const target = snapshotOf([store()]);
    const result = await executeSync(pool, target, meta(COMMIT_B));
    expect(result.status).toBe('SYNCED');
    const stale = await pool.query(
      'select status, error_code from public.sync_runs where sync_id = $1',
      [staleId],
    );
    expect(stale.rows[0].status).toBe('INTERRUPTED');
    expect(stale.rows[0].error_code).toBe('INTERRUPTED');
    const status = await getSyncStatus(pool, 'local');
    expect(status.state?.last_commit_sha).toBe(COMMIT_B);
    expect(status.runs.map((run) => run.status)).toEqual(
      expect.arrayContaining(['INTERRUPTED', 'SYNCED']),
    );
  });

  it('verify reports mismatch when DB changes after sync without sync_state update', async () => {
    const target = snapshotOf([store()]);
    expect((await executeSync(pool, target, meta(COMMIT_A))).status).toBe('SYNCED');
    const okVerify = await verifySync(pool, target, meta(COMMIT_A));
    expect(okVerify.ok).toBe(true);
    await pool.query(`update public.bookstores set name_zh = '外部修改' where id = $1`, [
      IDS.bookstore,
    ]);
    const mismatch = await verifySync(pool, target, meta(COMMIT_A));
    expect(mismatch.ok).toBe(false);
    expect(mismatch.status).toBe('MISMATCH');
    expect(mismatch.issues).toEqual([]);
    void COMMIT_E;
  });
});
