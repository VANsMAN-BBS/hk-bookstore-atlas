import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CATEGORIES,
  CATEGORY_CODES,
  DISTRICT_CODES,
  DISTRICTS,
  SNAPSHOT_SCHEMA_VERSION,
} from '@hkb/shared';
import {
  computeSnapshotContentHash,
  validateImportBatchData,
  validateSnapshotData,
} from '../src/validate';
import { IDS, makeBookstore, makeImportBatch, makeImportRecord, makeSnapshot } from './fixtures';

function codes(issues: Array<{ code: string }>): string[] {
  return issues.map((issue) => issue.code);
}

describe('snapshot validation (JSON Schema + semantics)', () => {
  it('accepts a complete canonical snapshot', () => {
    const result = validateSnapshotData(makeSnapshot());
    expect(result.issues).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it('accepts the empty repository snapshot and rejects a tampered content hash', () => {
    const empty = JSON.parse(
      readFileSync(new URL('../../../data/snapshots/bookstores.json', import.meta.url), 'utf8'),
    ) as Record<string, unknown>;
    expect(validateSnapshotData(empty).valid).toBe(true);

    const tampered = makeSnapshot();
    tampered.bookstores[0]!.description = '被改動但沒有更新雜湊';
    const result = validateSnapshotData(tampered);
    expect(result.valid).toBe(false);
    expect(codes(result.issues)).toContain('CONTENT_HASH_MISMATCH');
  });

  it('rejects missing required fields, bad UUIDs, bad coordinates, unknown category/district and bad schema versions', () => {
    const snapshot = makeSnapshot();
    const record = snapshot.bookstores[0]!;
    delete (record as Partial<typeof record>).slug;
    snapshot.content_hash = computeSnapshotContentHash(snapshot.bookstores);
    expect(codes(validateSnapshotData(snapshot).issues)).toEqual(
      expect.arrayContaining(['SCHEMA_REQUIRED']),
    );

    const badUuid = makeSnapshot([makeBookstore({ id: 'not-a-uuid' })]);
    expect(codes(validateSnapshotData(badUuid).issues)).toEqual(
      expect.arrayContaining(['SCHEMA_PATTERN', 'SCHEMA_FORMAT']),
    );

    const badCoords = makeSnapshot([
      makeBookstore({
        locations: [
          {
            ...makeBookstore().locations[0]!,
            latitude: 51.5,
            longitude: 0.1,
          },
        ],
      }),
    ]);
    const coordIssues = codes(validateSnapshotData(badCoords).issues);
    expect(coordIssues).toContain('SCHEMA_MAXIMUM');
    expect(coordIssues).toContain('SCHEMA_MINIMUM');

    const unknownCategory = makeSnapshot([
      makeBookstore({ categories: ['INDEPENDENT', 'NOT_A_CATEGORY' as never] }),
    ]);
    expect(codes(validateSnapshotData(unknownCategory).issues)).toContain('SCHEMA_ENUM');

    const unknownDistrict = makeSnapshot();
    unknownDistrict.bookstores[0]!.locations[0]!.district = 'TIN_SHUI_WAI' as never;
    unknownDistrict.content_hash = computeSnapshotContentHash(unknownDistrict.bookstores);
    expect(codes(validateSnapshotData(unknownDistrict).issues)).toContain('SCHEMA_ENUM');

    for (const unsupported of ['1.1.0', '2.0.0']) {
      const versioned = makeSnapshot([], { schema_version: unsupported });
      expect(codes(validateSnapshotData(versioned).issues)).toContain('UNSUPPORTED_SCHEMA_VERSION');
    }
  });

  it('enforces semantic hour, reference, primary and image rules that JSON Schema cannot express', () => {
    const crossMidnight = makeSnapshot();
    crossMidnight.bookstores[0]!.opening_hours[3]!.closes_next_day = false;
    crossMidnight.content_hash = computeSnapshotContentHash(crossMidnight.bookstores);
    expect(codes(validateSnapshotData(crossMidnight).issues)).toContain(
      'CROSS_MIDNIGHT_FLAG_REQUIRED',
    );

    const overlap = makeSnapshot();
    overlap.bookstores[0]!.opening_hours.push({
      id: '33333333-3333-4333-8333-333333333339',
      location_id: null,
      day_of_week: 1,
      specific_date: null,
      is_closed: false,
      is_24_hours: false,
      opens_at: '18:00',
      closes_at: '21:00',
      closes_next_day: false,
      valid_from: null,
      valid_until: null,
      note: null,
    });
    overlap.content_hash = computeSnapshotContentHash(overlap.bookstores);
    expect(codes(validateSnapshotData(overlap).issues)).toContain('OPENING_HOURS_OVERLAP');

    const unknownLocation = makeSnapshot();
    unknownLocation.bookstores[0]!.opening_hours[0]!.location_id =
      '99999999-9999-4999-8999-999999999999';
    unknownLocation.content_hash = computeSnapshotContentHash(unknownLocation.bookstores);
    expect(codes(validateSnapshotData(unknownLocation).issues)).toContain('UNKNOWN_HOURS_LOCATION');

    const twoPrimaries = makeSnapshot();
    twoPrimaries.bookstores[0]!.locations[1]!.is_primary = true;
    twoPrimaries.content_hash = computeSnapshotContentHash(twoPrimaries.bookstores);
    expect(codes(validateSnapshotData(twoPrimaries).issues)).toContain(
      'MULTIPLE_PRIMARY_LOCATIONS',
    );

    const twoCovers = makeSnapshot();
    twoCovers.bookstores[0]!.images.push({
      ...twoCovers.bookstores[0]!.images[0]!,
      id: '44444444-4444-4444-8444-444444444442',
      storage_path: `${IDS.bookstore}/44444444-4444-4444-8444-444444444442/second.jpg`,
    });
    twoCovers.content_hash = computeSnapshotContentHash(twoCovers.bookstores);
    expect(codes(validateSnapshotData(twoCovers).issues)).toContain('MULTIPLE_COVER_IMAGES');

    const unknownImageLocation = makeSnapshot();
    unknownImageLocation.bookstores[0]!.images[0]!.location_id =
      '99999999-9999-4999-8999-999999999999';
    unknownImageLocation.content_hash = computeSnapshotContentHash(unknownImageLocation.bookstores);
    expect(codes(validateSnapshotData(unknownImageLocation).issues)).toContain(
      'UNKNOWN_IMAGE_LOCATION',
    );
  });

  it('rejects duplicate bookstore slugs/ids across records', () => {
    const second = makeBookstore({
      id: '11111111-1111-4111-8111-111111111112',
      slug: 'sample-bookshop',
      locations: [
        {
          ...makeBookstore().locations[0]!,
          id: '22222222-2222-4222-8222-222222222223',
        },
      ],
      opening_hours: [],
      images: [],
      sources: [],
    });
    const duplicateSlug = validateSnapshotData(makeSnapshot([makeBookstore(), second]));
    expect(codes(duplicateSlug.issues)).toContain('DUPLICATE_SLUG');

    const duplicate = validateSnapshotData(makeSnapshot([makeBookstore(), makeBookstore()]));
    expect(codes(duplicate.issues)).toEqual(
      expect.arrayContaining(['DUPLICATE_BOOKSTORE_ID', 'DUPLICATE_SLUG', 'DUPLICATE_LOCATION_ID']),
    );
  });
});

describe('import batch validation', () => {
  it('accepts valid JSON records and rejects missing fields, invalid coordinates and unknown categories', () => {
    expect(validateImportBatchData(makeImportBatch()).valid).toBe(true);

    const missing = makeImportBatch();
    delete (missing.records[0] as Partial<(typeof missing.records)[0]>).slug;
    expect(codes(validateImportBatchData(missing).issues)).toEqual(
      expect.arrayContaining(['SCHEMA_REQUIRED']),
    );

    const coords = makeImportBatch();
    coords.records[0]!.locations[0]!.latitude = 30.2;
    coords.records[0]!.locations[0]!.longitude = 200;
    const coordIssues = codes(validateImportBatchData(coords).issues);
    expect(coordIssues).toContain('SCHEMA_MAXIMUM');

    const category = makeImportBatch();
    category.records[0]!.categories = ['UNKNOWN_CATEGORY' as never];
    expect(codes(validateImportBatchData(category).issues)).toContain('SCHEMA_ENUM');
  });

  it('rejects duplicate incoming ids/slugs and cross-record duplicate nested ids', () => {
    const duplicateSlugBatch = makeImportBatch([
      makeImportRecord(),
      makeImportRecord(makeBookstore(), { id: '11111111-1111-4111-8111-111111111113' }),
    ]);
    const slugIssues = validateImportBatchData(duplicateSlugBatch);
    expect(slugIssues.valid).toBe(false);
    expect(codes(slugIssues.issues)).toContain('DUPLICATE_SLUG');

    const duplicateIdBatch = makeImportBatch([
      makeImportRecord(),
      makeImportRecord(makeBookstore(), { slug: 'another-bookshop' }),
    ]);
    expect(codes(validateImportBatchData(duplicateIdBatch).issues)).toContain(
      'DUPLICATE_BOOKSTORE_ID',
    );

    const duplicateLocationBatch = makeImportBatch([
      makeImportRecord(),
      makeImportRecord(
        makeBookstore({
          id: '11111111-1111-4111-8111-111111111114',
          slug: 'another-bookshop',
        }),
        {
          id: '11111111-1111-4111-8111-111111111114',
          slug: 'another-bookshop',
          categories: ['GENERAL'],
          opening_hours: [],
        },
      ),
    ]);
    const locationIssues = codes(validateImportBatchData(duplicateLocationBatch).issues);
    expect(locationIssues).toContain('DUPLICATE_LOCATION_ID');
  });
});

describe('dictionaries stay aligned with shared constants', () => {
  it('districts.json, categories.json and statuses.json mirror @hkb/shared', () => {
    const districts = JSON.parse(
      readFileSync(new URL('../../../data/dictionaries/districts.json', import.meta.url), 'utf8'),
    ) as { items: Array<{ code: string; name_zh: string; name_en: string }> };
    expect(districts.items).toEqual(DISTRICTS.map((district) => ({ ...district })));
    expect(districts.items).toHaveLength(18);

    const categories = JSON.parse(
      readFileSync(new URL('../../../data/dictionaries/categories.json', import.meta.url), 'utf8'),
    ) as { items: Array<{ code: string; name_zh: string; name_en: string; sort_order: number }> };
    expect(categories.items).toEqual(CATEGORIES.map((category) => ({ ...category })));
    expect(categories.items.map((item) => item.code)).toEqual([...CATEGORY_CODES]);

    const statuses = JSON.parse(
      readFileSync(new URL('../../../data/dictionaries/statuses.json', import.meta.url), 'utf8'),
    ) as { items: Record<string, string[]> };
    expect(statuses.items.bookstore_statuses).toEqual([
      'OPEN',
      'TEMPORARILY_CLOSED',
      'MOVED',
      'PERMANENTLY_CLOSED',
      'UNKNOWN',
    ]);
    expect(statuses.items.contribution_statuses).toEqual([
      'PENDING',
      'IN_REVIEW',
      'APPROVED',
      'REJECTED',
      'NEEDS_REVISION',
    ]);
    expect(statuses.items.roles).toEqual(['MEMBER', 'MODERATOR', 'ADMIN']);
    expect(DISTRICT_CODES).toHaveLength(18);
    expect(SNAPSHOT_SCHEMA_VERSION).toBe('1.0.0');
  });
});
