import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import {
  ImportPlanConflictError,
  ImportPlanMismatchError,
  csvToImportBatch,
  executeImport,
  exportSnapshot,
  previewImportAgainstDatabase,
  snapshotToCsv,
  snapshotToImportBatch,
  validateImportBatchData,
  validateSnapshotData,
} from '@hkb/data-tools';
import type { ImportBatch } from '@hkb/shared';
import { TEST_DATABASE_URL } from '../helpers/db';
import {
  IDS,
  makeBookstore,
  makeImportBatch,
  makeImportRecord,
  makeSnapshot,
} from '../../packages/data-tools/tests/fixtures';

const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });

async function cleanDomainData(): Promise<void> {
  await pool.query(`
    truncate table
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

beforeAll(async () => {
  await pool.query('select 1');
});

beforeEach(async () => {
  await cleanDomainData();
});

afterAll(async () => {
  await cleanDomainData();
  await pool.end();
});

async function seedSampleThroughTools(): Promise<void> {
  const batch = makeImportBatch([makeImportRecord()]);
  const preview = await previewImportAgainstDatabase(pool, batch, { dataVersion: 'seed-v1' });
  expect(preview.valid).toBe(true);
  expect(preview.plan).not.toBeNull();
  await executeImport(pool, batch, preview.plan!.plan_id, { dataVersion: 'seed-v1' });
}

async function updateBatchFromSnapshot(
  snapshot: Awaited<ReturnType<typeof exportSnapshot>>,
  mutate: (record: ImportBatch['records'][number]) => void,
): Promise<ImportBatch> {
  const batch = snapshotToImportBatch(snapshot);
  mutate(batch.records[0]!);
  return batch;
}

describe('data-tools against real PostgreSQL: export / preview / execute', () => {
  it('exports an empty, valid, canonical snapshot from an empty database', async () => {
    const snapshot = await exportSnapshot(pool, {
      dataVersion: '2026.12.31.0',
      generatedAt: new Date('2026-12-31T00:00:00.000Z'),
    });
    expect(snapshot.bookstores).toEqual([]);
    expect(snapshot.schema_version).toBe('1.0.0');
    expect(snapshot.data_version).toBe('2026.12.31.0');
    expect(snapshot.generated_at).toBe('2026-12-31T00:00:00.000Z');
    expect(validateSnapshotData(snapshot).valid).toBe(true);
  });

  it('previews without writing, rejects a mismatched confirmation, executes creates and exports deterministic snapshots', async () => {
    const batch = makeImportBatch([makeImportRecord()]);
    const preview = await previewImportAgainstDatabase(pool, batch, {
      dataVersion: '2026.12.31.7',
    });
    expect(preview.valid).toBe(true);
    expect(preview.errors).toEqual([]);
    expect(preview.plan).not.toBeNull();
    expect(preview.plan!.summary).toEqual({ create: 1, update: 0 });
    expect(preview.plan!.plan_id).toMatch(/^sha256:[0-9a-f]{64}$/);

    // Preview does not write.
    const before = await pool.query('select count(*)::int as count from public.bookstores');
    expect(before.rows[0].count).toBe(0);

    // Wrong confirmation must not write.
    await expect(
      executeImport(
        pool,
        batch,
        'sha256:0000000000000000000000000000000000000000000000000000000000000000',
        {
          dataVersion: '2026.12.31.7',
        },
      ),
    ).rejects.toBeInstanceOf(ImportPlanMismatchError);
    const afterMismatch = await pool.query('select count(*)::int as count from public.bookstores');
    expect(afterMismatch.rows[0].count).toBe(0);

    const result = await executeImport(pool, batch, preview.plan!.plan_id, {
      dataVersion: '2026.12.31.7',
    });
    expect(result.applied).toEqual({ create: 1, update: 0 });
    expect(result.plan_id).toBe(preview.plan!.plan_id);
    expect(result.bookstores).toEqual([
      { id: IDS.bookstore, slug: 'sample-bookshop', action: 'create', version: 1 },
    ]);

    const stored = await pool.query(
      `select id, slug, name_zh, name_en, status, version, verified_at,
              to_char(established_at, 'YYYY-MM-DD') as established_at
       from public.bookstores where id = $1`,
      [IDS.bookstore],
    );
    expect(stored.rows[0]).toMatchObject({
      id: IDS.bookstore,
      slug: 'sample-bookshop',
      name_zh: '示例書店',
      name_en: 'Sample Bookshop',
      status: 'OPEN',
      version: 1,
      established_at: '2018-06-01',
    });
    expect(stored.rows[0].verified_at).not.toBeNull();

    const children = await pool.query(
      `select
         (select count(*)::int from public.bookstore_locations where bookstore_id = $1) as locations,
         (select count(*)::int from public.bookstore_categories where bookstore_id = $1) as categories,
         (select count(*)::int from public.opening_hours where bookstore_id = $1) as hours,
         (select count(*)::int from public.bookstore_images where bookstore_id = $1) as images,
         (select count(*)::int from public.data_sources where bookstore_id = $1 and source_type = 'BULK_IMPORT') as sources`,
      [IDS.bookstore],
    );
    expect(children.rows[0]).toEqual({
      locations: 2,
      categories: 2,
      hours: 5,
      images: 0,
      sources: 1,
    });

    const audit = await pool.query(
      `select action, actor_role, new_data->>'slug' as slug
       from public.audit_logs where table_name = 'bookstores' and record_id = $1
       order by id desc limit 1`,
      [IDS.bookstore],
    );
    expect(audit.rows[0]).toEqual({
      action: 'INSERT',
      actor_role: 'postgres',
      slug: 'sample-bookshop',
    });

    // Re-executing the same batch is no longer valid: the exported row is v1,
    // the batch still carries pin v2, so conflict detection blocks it.
    await expect(
      executeImport(pool, batch, preview.plan!.plan_id, { dataVersion: '2026.12.31.7' }),
    ).rejects.toBeInstanceOf(ImportPlanConflictError);
    const afterReplay = await pool.query(
      'select count(*)::int as count, max(version)::int as version from public.bookstores',
    );
    expect(afterReplay.rows[0]).toEqual({ count: 1, version: 1 });

    const snapshotA = await exportSnapshot(pool, {
      dataVersion: '2026.12.31.7',
      generatedAt: new Date('2026-12-31T02:00:00.000Z'),
    });
    const snapshotB = await exportSnapshot(pool, {
      dataVersion: '2026.12.31.7',
      generatedAt: new Date('2026-12-31T02:00:00.000Z'),
    });
    expect(snapshotA).toEqual(snapshotB);
    expect(validateSnapshotData(snapshotA).valid).toBe(true);

    const exported = snapshotA.bookstores[0]!;
    expect(exported.id).toBe(IDS.bookstore);
    expect(exported.version).toBe(1);
    expect(exported.updated_at).not.toBe('2026-12-01T00:00:00.000Z');
    expect(exported.locations.map((location) => location.id)).toEqual([
      IDS.location1,
      IDS.location2,
    ]);
    expect(exported.categories).toEqual(['INDEPENDENT', 'SECOND_HAND']);
    expect(exported.opening_hours).toHaveLength(5);
    expect(exported.opening_hours.find((hour) => hour.id === IDS.hourThursday)).toMatchObject({
      opens_at: '22:00:00',
      closes_at: '02:00:00',
      closes_next_day: true,
    });
    expect(exported.images).toEqual([]);
    expect(exported.sources).toHaveLength(1);
    expect(exported.sources[0]).toMatchObject({
      field_name: '*',
      source_type: 'BULK_IMPORT',
      trust_level: 4,
    });
  });

  it('updates only with matching pins and refuses to overwrite newer Supabase changes', async () => {
    await seedSampleThroughTools();
    const snapshotV1 = await exportSnapshot(pool, {
      dataVersion: 'seed-v1',
      generatedAt: new Date('2026-12-31T01:00:00.000Z'),
    });
    expect(snapshotV1.bookstores[0]!.version).toBe(1);

    const updateBatch = await updateBatchFromSnapshot(snapshotV1, (record) => {
      record.description = '已由批量維護更新的簡介';
      record.status = 'PERMANENTLY_CLOSED';
      record.categories = ['ART_DESIGN'];
    });
    const updatePreview = await previewImportAgainstDatabase(pool, updateBatch, {
      dataVersion: 'seed-v2',
    });
    expect(updatePreview.valid).toBe(true);
    expect(updatePreview.plan!.summary).toEqual({ create: 0, update: 1 });
    expect(updatePreview.plan!.items[0]).toMatchObject({
      action: 'update',
      current_version: 1,
      incoming_version: 1,
    });

    const updateResult = await executeImport(pool, updateBatch, updatePreview.plan!.plan_id, {
      dataVersion: 'seed-v2',
    });
    expect(updateResult.applied).toEqual({ create: 0, update: 1 });
    expect(updateResult.bookstores[0]).toMatchObject({ action: 'update', version: 2 });

    const snapshotV2 = await exportSnapshot(pool, {
      dataVersion: 'seed-v2',
      generatedAt: new Date('2026-12-31T03:00:00.000Z'),
    });
    const afterUpdate = snapshotV2.bookstores[0]!;
    expect(afterUpdate.version).toBe(2);
    expect(afterUpdate.description).toBe('已由批量維護更新的簡介');
    expect(afterUpdate.status).toBe('PERMANENTLY_CLOSED');
    expect(afterUpdate.categories).toEqual(['ART_DESIGN']);
    expect(afterUpdate.locations).toHaveLength(2);
    expect(afterUpdate.opening_hours).toHaveLength(5);
    // Two import provenance rows: seed + update.
    expect(afterUpdate.sources).toHaveLength(2);
    expect(validateSnapshotData(snapshotV2).valid).toBe(true);

    // A batch built from the stale v1 export is blocked on both pins.
    const staleBatch = await updateBatchFromSnapshot(snapshotV1, (record) => {
      record.description = 'stale overwrite attempt';
    });
    const stalePreview = await previewImportAgainstDatabase(pool, staleBatch);
    expect(stalePreview.valid).toBe(false);
    expect(stalePreview.errors.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(['STALE_VERSION', 'STALE_UPDATED_AT']),
    );
    expect(stalePreview.plan!.items).toEqual([]);
    await expect(
      executeImport(pool, staleBatch, stalePreview.plan!.plan_id),
    ).rejects.toBeInstanceOf(ImportPlanConflictError);

    // Removing pins from an existing row is also blocked.
    const unpinned = snapshotToImportBatch(snapshotV2);
    delete unpinned.records[0]!.version;
    delete unpinned.records[0]!.updated_at;
    unpinned.records[0]!.description = 'unpinned overwrite attempt';
    const unpinnedPreview = await previewImportAgainstDatabase(pool, unpinned);
    expect(unpinnedPreview.valid).toBe(false);
    expect(unpinnedPreview.errors.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(['MISSING_VERSION_PIN', 'MISSING_UPDATED_AT_PIN']),
    );

    // Simulate a newer Supabase moderation edit to a child row (location).
    // The child trigger bumps the parent's version/updated_at, invalidating a
    // GitHub batch that was previewed against the old snapshot.
    const githubBatch = await updateBatchFromSnapshot(snapshotV2, (record) => {
      record.description = 'github batch overwrite';
    });
    const githubPreview = await previewImportAgainstDatabase(pool, githubBatch, {
      dataVersion: 'github-next',
    });
    expect(githubPreview.valid).toBe(true);
    expect(githubPreview.plan!.items[0]!.action).toBe('update');

    await pool.query(
      `update public.bookstore_locations
       set address_zh = '由 Supabase 審核更新的地址'
       where id = $1`,
      [IDS.location1],
    );
    const bumped = await pool.query(
      'select version, description from public.bookstores where id = $1',
      [IDS.bookstore],
    );
    expect(bumped.rows[0]).toEqual({ version: 3, description: '已由批量維護更新的簡介' });

    await expect(
      executeImport(pool, githubBatch, githubPreview.plan!.plan_id, { dataVersion: 'github-next' }),
    ).rejects.toBeInstanceOf(ImportPlanConflictError);

    const protectedRow = await pool.query(
      `select b.version, b.description, l.address_zh
       from public.bookstores b join public.bookstore_locations l on l.bookstore_id = b.id
       where b.id = $1 and l.id = $2`,
      [IDS.bookstore, IDS.location1],
    );
    expect(protectedRow.rows[0]).toEqual({
      version: 3,
      description: '已由批量維護更新的簡介',
      address_zh: '由 Supabase 審核更新的地址',
    });

    const rePreview = await previewImportAgainstDatabase(pool, githubBatch, {
      dataVersion: 'github-next',
    });
    expect(rePreview.valid).toBe(false);
    expect(rePreview.errors.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(['STALE_VERSION', 'STALE_UPDATED_AT']),
    );
  });

  it('rolls back an entire multi-record batch when a later SQL statement fails', async () => {
    await seedSampleThroughTools();

    const firstStore = makeBookstore({
      id: '11111111-1111-4111-8111-1111111111a1',
      slug: 'atomic-first-bookshop',
      locations: [
        {
          ...makeBookstore().locations[0]!,
          id: '22222222-2222-4222-8222-2222222222a1',
        },
      ],
      categories: ['GENERAL'],
      opening_hours: [],
      images: [],
      sources: [],
    });
    // Reuses the existing database location id → passes schema validation and
    // planning, but fails the location primary key after the first store insert.
    const secondStore = makeBookstore({
      id: '11111111-1111-4111-8111-1111111111a2',
      slug: 'atomic-second-bookshop',
      categories: ['GENERAL'],
      opening_hours: [],
      images: [],
      sources: [],
    });
    const batch = makeImportBatch([makeImportRecord(firstStore), makeImportRecord(secondStore)]);
    expect(validateImportBatchData(batch).valid).toBe(true);

    const preview = await previewImportAgainstDatabase(pool, batch, { dataVersion: 'atomic-test' });
    expect(preview.valid).toBe(true);
    expect(preview.plan!.summary).toEqual({ create: 2, update: 0 });

    await expect(
      executeImport(pool, batch, preview.plan!.plan_id, { dataVersion: 'atomic-test' }),
    ).rejects.toThrow(/bookstore_locations_pkey|duplicate key/);

    const state = await pool.query(
      `select
         (select count(*)::int from public.bookstores) as bookstores,
         (select count(*)::int from public.bookstore_locations) as locations,
         (select count(*)::int from public.bookstores where slug like 'atomic-%') as atomic_stores,
         (select count(*)::int from public.audit_logs where table_name = 'bookstores' and action = 'INSERT') as inserts`,
    );
    expect(state.rows[0]).toEqual({
      bookstores: 1,
      locations: 2,
      atomic_stores: 0,
      inserts: 1,
    });
  });

  it('imports a mapped CSV batch through preview and execute, then exports it', async () => {
    const csvStore = makeBookstore({
      id: '11111111-1111-4111-8111-1111111111c1',
      slug: 'csv-integration-bookshop',
      name_zh: 'CSV 整合書店',
      name_en: 'CSV Integration Bookshop',
      categories: ['GENERAL', 'ART_DESIGN'],
      locations: [
        {
          ...makeBookstore().locations[0]!,
          id: '22222222-2222-4222-8222-2222222222c1',
          district: 'WAN_CHAI',
          address_zh: '香港灣仔示例道 1 號',
          is_primary: true,
        },
        {
          ...makeBookstore().locations[1]!,
          id: '22222222-2222-4222-8222-2222222222c2',
          district: 'SAI_KUNG',
          address_zh: '香港西貢示例路 2 號',
          is_primary: false,
        },
      ],
      // Keep the location-specific Wednesday rule pointing at the new primary location.
      opening_hours: makeBookstore().opening_hours.map((hour) =>
        hour.location_id ? { ...hour, location_id: '22222222-2222-4222-8222-2222222222c1' } : hour,
      ),
    });
    const csv = snapshotToCsv(makeSnapshot([csvStore]));
    const converted = csvToImportBatch(csv, { source: 'integration.csv' });
    expect(converted.errors).toEqual([]);
    expect(validateImportBatchData(converted.batch).valid).toBe(true);
    expect(converted.batch!.records).toHaveLength(1);
    // CSV round-trip carries the fixture's version/updated_at pins; for a new
    // row the planner ignores them, while any later update would require them.
    expect(converted.batch!.records[0]!.version).toBe(2);

    const preview = await previewImportAgainstDatabase(pool, converted.batch!, {
      dataVersion: 'csv-v1',
    });
    expect(preview.valid).toBe(true);
    expect(preview.plan!.summary).toEqual({ create: 1, update: 0 });

    const result = await executeImport(pool, converted.batch!, preview.plan!.plan_id, {
      dataVersion: 'csv-v1',
    });
    expect(result.applied).toEqual({ create: 1, update: 0 });

    const snapshot = await exportSnapshot(pool, {
      dataVersion: 'csv-v1',
      generatedAt: new Date('2026-12-31T04:00:00.000Z'),
    });
    expect(snapshot.bookstores).toHaveLength(1);
    const exported = snapshot.bookstores[0]!;
    expect(exported.id).toBe('11111111-1111-4111-8111-1111111111c1');
    expect(exported.slug).toBe('csv-integration-bookshop');
    expect(exported.categories).toEqual(['GENERAL', 'ART_DESIGN']);
    expect(exported.locations.map((location) => location.district)).toEqual([
      'WAN_CHAI',
      'SAI_KUNG',
    ]);
    expect(exported.version).toBe(1);
    expect(validateSnapshotData(snapshot).valid).toBe(true);
  });
});
