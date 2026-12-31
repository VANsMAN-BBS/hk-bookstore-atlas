import { stringify } from 'csv-stringify/sync';
import { describe, expect, it } from 'vitest';
import { CSV_COLUMNS, csvToImportBatch, snapshotToCsv } from '../src/csv';
import { validateImportBatchData } from '../src/validate';
import { makeSnapshot } from './fixtures';

type CsvRow = Record<string, string | number | undefined>;

function makeCsv(rows: CsvRow[], columns: readonly string[] = CSV_COLUMNS): string {
  return stringify(rows, { header: true, columns: [...columns] });
}

const HOURS_JSON = JSON.stringify([
  { day_of_week: 1, opens_at: '9:00', closes_at: '19:00' },
  { day_of_week: 2, is_closed: true },
  { day_of_week: 3, is_24_hours: true },
  { specific_date: '2027-01-01', is_closed: true },
]);

function validRows(): CsvRow[] {
  const base: CsvRow = {
    id: '',
    slug: 'csv-bookshop',
    name_zh: '轉換書店',
    name_en: 'CSV Bookshop',
    name_original: '',
    description: '由 CSV 轉換的測試書店',
    operator_name: '',
    official_website: 'https://example.test/csv',
    contact_phone: '',
    status: 'OPEN',
    established_at: '2019-02-03',
    version: '',
    updated_at: '',
    categories: 'INDEPENDENT|SECOND_HAND',
    location_id: '',
    district: 'CENTRAL_AND_WESTERN',
    branch_name: '中環店',
    address_zh: '香港中環示例街 1 號',
    address_en: '',
    latitude: 22.2819,
    longitude: 114.1582,
    google_maps_place_id: '',
    location_note: '',
    is_primary: 'true',
    opening_hours: HOURS_JSON,
  };
  return [
    base,
    {
      ...base,
      categories: 'SECOND_HAND|ART_DESIGN',
      district: 'SHA_TIN',
      branch_name: '沙田店',
      address_zh: '香港沙田示例路 2 號',
      latitude: 22.382,
      longitude: 114.188,
      is_primary: 'false',
    },
  ];
}

describe('CSV mapping', () => {
  it('groups rows by bookstore, unions categories, parses locations/hours and generates stable UUIDs', () => {
    const csv = makeCsv(validRows());
    const first = csvToImportBatch(csv, { now: new Date('2026-12-31T00:00:00.000Z') });
    const second = csvToImportBatch(csv);

    expect(first.errors).toEqual([]);
    expect(first.batch).not.toBeNull();
    expect(first.batch!.records).toHaveLength(1);
    const record = first.batch!.records[0]!;
    expect(record.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(record.id).toBe(second.batch!.records[0]!.id);
    expect(record.slug).toBe('csv-bookshop');
    expect(record.version).toBeUndefined();
    expect(record.updated_at).toBeUndefined();
    expect(record.categories).toEqual(['INDEPENDENT', 'SECOND_HAND', 'ART_DESIGN']);
    expect(record.locations).toHaveLength(2);
    expect(record.locations[0]).toMatchObject({
      district: 'CENTRAL_AND_WESTERN',
      branch_name: '中環店',
      latitude: 22.2819,
      longitude: 114.1582,
      is_primary: true,
    });
    expect(record.locations[1]).toMatchObject({
      district: 'SHA_TIN',
      is_primary: false,
    });
    expect(record.locations[0]!.id).toBe(second.batch!.records[0]!.locations[0]!.id);
    expect(record.opening_hours).toHaveLength(4);
    expect(record.opening_hours[0]).toMatchObject({
      day_of_week: 1,
      opens_at: '09:00',
      closes_at: '19:00',
      is_closed: false,
      is_24_hours: false,
    });
    expect(record.opening_hours[1]).toMatchObject({ day_of_week: 2, is_closed: true });
    expect(record.opening_hours[2]).toMatchObject({ day_of_week: 3, is_24_hours: true });
    expect(record.opening_hours[3]).toMatchObject({ specific_date: '2027-01-01', is_closed: true });

    const validation = validateImportBatchData(first.batch);
    expect(validation.issues).toEqual([]);
    expect(first.batch!.generated_at).toBe('2026-12-31T00:00:00.000Z');
  });

  it('preserves concurrency pins and rejects non-numeric versions', () => {
    const rows = validRows();
    for (const row of rows) {
      row.version = '3';
      row.updated_at = '2026-12-01T00:00:00.000Z';
    }
    const result = csvToImportBatch(makeCsv(rows));
    expect(result.errors).toEqual([]);
    expect(result.batch!.records[0]).toMatchObject({
      version: 3,
      updated_at: '2026-12-01T00:00:00.000Z',
    });

    const bad = validRows();
    bad[0]!.version = 'abc';
    const badResult = csvToImportBatch(makeCsv(bad));
    expect(badResult.errors.map((issue) => issue.code)).toContain('INVALID_VERSION_PIN');
  });

  it('reports structural CSV errors: empty file, missing columns, unknown columns and malformed rows', () => {
    expect(csvToImportBatch('').errors.map((issue) => issue.code)).toContain('EMPTY_CSV');
    expect(csvToImportBatch('slug,name_zh\nfoo,Bar\n').errors.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(['MISSING_CSV_COLUMN']),
    );

    const withUnknown = makeCsv(
      [{ ...validRows()[0]!, typo_column: 'x' }],
      [...CSV_COLUMNS, 'typo_column'],
    );
    expect(csvToImportBatch(withUnknown).errors.map((issue) => issue.code)).toContain(
      'UNKNOWN_CSV_COLUMN',
    );

    const badQuotes = `${CSV_COLUMNS.join(',')}\n"unterminated,field\n`;
    expect(csvToImportBatch(badQuotes).errors.map((issue) => issue.code)).toContain(
      'CSV_PARSE_ERROR',
    );
  });

  it('reports row-level mapping and validation errors', () => {
    const badCoords = validRows();
    badCoords[0]!.latitude = 51.5;
    const badCoordResult = csvToImportBatch(makeCsv(badCoords));
    expect(badCoordResult.errors.map((issue) => issue.code)).toContain('INVALID_LATITUDE');

    const noLocation = validRows();
    noLocation[0]!.district = '';
    noLocation[0]!.branch_name = '';
    noLocation[0]!.address_zh = '';
    noLocation[0]!.address_en = '';
    noLocation[0]!.latitude = '';
    noLocation[0]!.longitude = '';
    noLocation[0]!.is_primary = '';
    noLocation[0]!.location_id = '';
    noLocation[0]!.google_maps_place_id = '';
    noLocation[0]!.location_note = '';
    const noLocationCodes = csvToImportBatch(makeCsv(noLocation)).errors.map((issue) => issue.code);
    expect(noLocationCodes).toContain('LOCATION_REQUIRED');

    const missingDistrict = validRows();
    missingDistrict[0]!.district = '';
    expect(csvToImportBatch(makeCsv(missingDistrict)).errors.map((issue) => issue.code)).toContain(
      'DISTRICT_REQUIRED',
    );

    const badHours = validRows();
    badHours[0]!.opening_hours = '[not json';
    expect(csvToImportBatch(makeCsv(badHours)).errors.map((issue) => issue.code)).toContain(
      'INVALID_OPENING_HOURS_JSON',
    );

    const conflicting = validRows();
    conflicting[1]!.name_zh = '不同的中文名';
    expect(csvToImportBatch(makeCsv(conflicting)).errors.map((issue) => issue.code)).toContain(
      'CONFLICTING_BOOKSTORE_COLUMNS',
    );

    const unknownCategory = validRows();
    unknownCategory[0]!.categories = 'NOT_REAL';
    unknownCategory[1]!.categories = 'NOT_REAL';
    const categoryResult = csvToImportBatch(makeCsv(unknownCategory));
    expect(categoryResult.errors).toEqual([]);
    const validation = validateImportBatchData(categoryResult.batch);
    expect(validation.issues.map((issue) => issue.code)).toContain('SCHEMA_ENUM');
  });
});

describe('snapshot → CSV → import batch round trip', () => {
  it('flattens one row per location and keeps pins, categories and opening hours', () => {
    const snapshot = makeSnapshot();
    const csv = snapshotToCsv(snapshot);
    const lines = csv.trim().split(/\r?\n/);
    expect(lines).toHaveLength(3); // header + 2 locations
    expect(lines[0]).toBe(CSV_COLUMNS.join(','));

    const converted = csvToImportBatch(csv);
    expect(converted.errors).toEqual([]);
    const validation = validateImportBatchData(converted.batch);
    expect(validation.issues).toEqual([]);

    const record = converted.batch!.records[0]!;
    const original = snapshot.bookstores[0]!;
    expect(record.id).toBe(original.id);
    expect(record.slug).toBe(original.slug);
    expect(record.version).toBe(original.version);
    expect(record.updated_at).toBe(original.updated_at);
    expect(record.categories).toEqual(original.categories);
    expect(record.locations).toHaveLength(original.locations.length);
    expect(record.locations.map((location) => location.id)).toEqual(
      original.locations.map((location) => location.id),
    );
    expect(record.opening_hours).toEqual(original.opening_hours);
    expect(converted.batch!.records).toHaveLength(1);
  });
});
