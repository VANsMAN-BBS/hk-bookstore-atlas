import { describe, expect, it } from 'vitest';
import { buildImportPlan, previewImport, type CurrentBookstore } from '../src/import-plan';
import { snapshotToImportBatch, validateImportBatchData } from '../src/validate';
import { IDS, makeBookstore, makeImportBatch, makeImportRecord, makeSnapshot } from './fixtures';

const CURRENT_VERSION_2: CurrentBookstore = {
  id: IDS.bookstore,
  slug: 'sample-bookshop',
  version: 2,
  updated_at: '2026-12-01T00:00:00.000Z',
  name_zh: '示例書店',
  name_en: 'Sample Bookshop',
  district: 'CENTRAL_AND_WESTERN',
  latitude: 22.2819,
  longitude: 114.1582,
};

function issueCodes(issues: Array<{ code: string }>): string[] {
  return issues.map((issue) => issue.code);
}

describe('import planning (pure)', () => {
  it('plans creates for new bookstores and returns a deterministic sha256 plan id', () => {
    const record = makeImportRecord(makeBookstore(), {
      id: '11111111-1111-4111-8111-111111111199',
      slug: 'brand-new-bookshop',
    });
    const batch = makeImportBatch([record]);

    const planA = buildImportPlan(batch, [], {
      dataVersion: '2026.12.31.1',
      now: new Date('2026-12-31T01:00:00.000Z'),
    });
    const planB = buildImportPlan(batch, [], {
      dataVersion: '2026.12.31.1',
      now: new Date('2027-01-01T05:00:00.000Z'),
    });

    expect(planA.items).toEqual([
      {
        action: 'create',
        id: record.id,
        slug: record.slug,
        current_version: null,
        incoming_version: 2,
        current_updated_at: null,
        incoming_updated_at: '2026-12-01T00:00:00.000Z',
      },
    ]);
    expect(planA.summary).toEqual({ create: 1, update: 0 });
    expect(planA.conflicts).toEqual([]);
    expect(planA.plan_id).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(planA.plan_id).toBe(planB.plan_id);
    expect(planA.created_at).not.toBe(planB.created_at);

    const changed = buildImportPlan(
      makeImportBatch([{ ...record, description: 'changed content' }]),
      [],
      { dataVersion: '2026.12.31.1' },
    );
    expect(changed.plan_id).not.toBe(planA.plan_id);

    const otherDataVersion = buildImportPlan(batch, [], { dataVersion: '2026.12.31.2' });
    expect(otherDataVersion.plan_id).not.toBe(planA.plan_id);
  });

  it('plans an update only when version and updated_at pins match the database row', () => {
    const batch = makeImportBatch([
      makeImportRecord(makeBookstore({ description: 'a reviewed update' })),
    ]);
    const plan = buildImportPlan(batch, [CURRENT_VERSION_2], { dataVersion: 'v2' });
    expect(plan.conflicts).toEqual([]);
    expect(plan.items).toHaveLength(1);
    expect(plan.items[0]).toMatchObject({
      action: 'update',
      current_version: 2,
      incoming_version: 2,
      current_updated_at: '2026-12-01T00:00:00.000Z',
      incoming_updated_at: '2026-12-01T00:00:00.000Z',
    });

    const preview = previewImport(batch, [CURRENT_VERSION_2]);
    expect(preview.valid).toBe(true);
    expect(preview.errors).toEqual([]);
  });

  it('treats unchanged content with valid pins as an update request (no hidden no-op overwrite)', () => {
    const plan = buildImportPlan(makeImportBatch(), [CURRENT_VERSION_2]);
    expect(plan.items[0]?.action).toBe('update');
    expect(plan.conflicts).toEqual([]);
  });

  it('blocks unpinned or stale updates to existing bookstores', () => {
    const unpinned = makeImportRecord();
    delete unpinned.version;
    delete unpinned.updated_at;
    const unpinnedPlan = buildImportPlan(makeImportBatch([unpinned]), [CURRENT_VERSION_2]);
    expect(unpinnedPlan.items).toEqual([]);
    expect(issueCodes(unpinnedPlan.conflicts)).toEqual(
      expect.arrayContaining(['MISSING_VERSION_PIN', 'MISSING_UPDATED_AT_PIN']),
    );

    const staleRecord = makeImportRecord(makeBookstore(), {
      version: 1,
      updated_at: '2026-11-01T00:00:00.000Z',
    });
    const stalePlan = buildImportPlan(makeImportBatch([staleRecord]), [CURRENT_VERSION_2]);
    expect(stalePlan.items).toEqual([]);
    expect(issueCodes(stalePlan.conflicts)).toEqual(
      expect.arrayContaining(['STALE_VERSION', 'STALE_UPDATED_AT']),
    );

    const zeroPin = makeImportRecord(makeBookstore(), { version: 0 });
    const zeroPlan = buildImportPlan(makeImportBatch([zeroPin]), [CURRENT_VERSION_2]);
    expect(issueCodes(zeroPlan.conflicts)).toContain('MISSING_VERSION_PIN');
  });

  it('blocks identity conflicts: slug owned by another id, id/slug mismatch and duplicate records', () => {
    const sameSlugOtherId = makeImportRecord(makeBookstore(), {
      id: '11111111-1111-4111-8111-111111111177',
      slug: 'sample-bookshop',
    });
    const slugConflict = buildImportPlan(makeImportBatch([sameSlugOtherId]), [CURRENT_VERSION_2]);
    expect(issueCodes(slugConflict.conflicts)).toContain('SLUG_OWNED_BY_OTHER_ID');

    const other: CurrentBookstore = {
      ...CURRENT_VERSION_2,
      id: '11111111-1111-4111-8111-111111111188',
      slug: 'other-bookshop',
      name_zh: '另一書店',
      name_en: 'Other Bookshop',
    };
    const crossed = makeImportRecord(makeBookstore(), { slug: 'other-bookshop' });
    const mismatch = buildImportPlan(makeImportBatch([crossed]), [CURRENT_VERSION_2, other]);
    expect(issueCodes(mismatch.conflicts)).toContain('ID_SLUG_MISMATCH');

    const duplicateSlugBatch = makeImportBatch([
      makeImportRecord(),
      makeImportRecord(makeBookstore(), { id: '11111111-1111-4111-8111-111111111189' }),
    ]);
    const duplicateSlugs = buildImportPlan(duplicateSlugBatch, [CURRENT_VERSION_2]);
    expect(issueCodes(duplicateSlugs.conflicts)).toContain('DUPLICATE_INCOMING_SLUG');

    const duplicateIdBatch = makeImportBatch([
      makeImportRecord(),
      makeImportRecord(makeBookstore(), { slug: 'another-slug' }),
    ]);
    const duplicateIds = buildImportPlan(duplicateIdBatch, [CURRENT_VERSION_2]);
    expect(issueCodes(duplicateIds.conflicts)).toContain('DUPLICATE_INCOMING_ID');

    expect(validateImportBatchData(duplicateSlugBatch).valid).toBe(false);
  });

  it('warns about likely duplicates by normalised name and district without blocking the plan', () => {
    const possibleDuplicate = makeImportRecord(makeBookstore(), {
      id: '11111111-1111-4111-8111-111111111166',
      slug: 'sample-bookshop-central-copy',
    });
    const plan = buildImportPlan(makeImportBatch([possibleDuplicate]), [CURRENT_VERSION_2]);
    expect(plan.conflicts).toEqual([]);
    expect(plan.items[0]?.action).toBe('create');
    expect(issueCodes(plan.warnings)).toContain('POSSIBLE_DUPLICATE');
    expect(plan.warnings[0]?.message).toContain(CURRENT_VERSION_2.id);
  });

  it('preview returns schema/semantic validation errors and no plan for an invalid batch', () => {
    const invalid = makeImportBatch();
    invalid.records[0]!.categories = ['NOT_ALLOWED' as never];
    const preview = previewImport(invalid, []);
    expect(preview.valid).toBe(false);
    expect(preview.plan).toBeNull();
    expect(issueCodes(preview.errors)).toContain('SCHEMA_ENUM');
  });

  it('converts a snapshot into import records without image/source payloads', () => {
    const snapshot = makeSnapshot([makeBookstore()]);
    const batch = snapshotToImportBatch(snapshot);
    expect(batch.records).toHaveLength(1);
    const record = batch.records[0]! as unknown as Record<string, unknown>;
    expect(record.images).toBeUndefined();
    expect(record.sources).toBeUndefined();
    expect(record.created_at).toBeUndefined();
    expect(record.verified_at).toBeUndefined();
    expect(record).toMatchObject({
      id: IDS.bookstore,
      slug: 'sample-bookshop',
      version: 2,
      updated_at: '2026-12-01T00:00:00.000Z',
    });
    expect(validateImportBatchData(batch).valid).toBe(true);
  });
});
