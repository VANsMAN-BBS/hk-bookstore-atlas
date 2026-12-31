import { parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';
import { v5 as uuidv5 } from 'uuid';
import {
  ATLAS_UUID_NAMESPACE,
  HK_COORDINATE_BOUNDS,
  SNAPSHOT_SCHEMA_VERSION,
  type ImportBatch,
  type ImportBookstoreRecord,
  type SnapshotBookstore,
  type SnapshotLocation,
  type SnapshotOpeningHours,
  type ValidationIssue,
} from '@hkb/shared';

export const CSV_COLUMNS = [
  'id',
  'slug',
  'name_zh',
  'name_en',
  'name_original',
  'description',
  'operator_name',
  'official_website',
  'contact_phone',
  'status',
  'established_at',
  'version',
  'updated_at',
  'categories',
  'location_id',
  'district',
  'branch_name',
  'address_zh',
  'address_en',
  'latitude',
  'longitude',
  'google_maps_place_id',
  'location_note',
  'is_primary',
  'opening_hours',
] as const;

type CsvColumn = (typeof CSV_COLUMNS)[number];
type CsvRecord = Record<CsvColumn, string>;

const REQUIRED_CSV_HEADERS: CsvColumn[] = [
  'slug',
  'status',
  'categories',
  'district',
  'latitude',
  'longitude',
];

const SCALAR_COLUMNS: CsvColumn[] = [
  'id',
  'slug',
  'name_zh',
  'name_en',
  'name_original',
  'description',
  'operator_name',
  'official_website',
  'contact_phone',
  'status',
  'established_at',
  'version',
  'updated_at',
];

const LOCATION_COLUMNS: CsvColumn[] = [
  'location_id',
  'district',
  'branch_name',
  'address_zh',
  'address_en',
  'latitude',
  'longitude',
  'google_maps_place_id',
  'location_note',
  'is_primary',
];

const ALLOWED_HOUR_KEYS = new Set([
  'id',
  'location_id',
  'day_of_week',
  'specific_date',
  'is_closed',
  'is_24_hours',
  'opens_at',
  'closes_at',
  'closes_next_day',
  'valid_from',
  'valid_until',
  'note',
]);

export interface CsvConversionResult {
  batch: ImportBatch | null;
  errors: ValidationIssue[];
}

function nullable(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function pushError(errors: ValidationIssue[], code: string, message: string, path?: string): void {
  errors.push(path ? { code, message, path } : { code, message });
}

function normalizeTime(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (!match) {
    return trimmed;
  }
  const hours = Number(match[1]);
  if (hours > 23) {
    return trimmed;
  }
  return `${String(hours).padStart(2, '0')}:${match[2]}${match[3] ? `:${match[3]}` : ''}`;
}

function parseBooleanCell(value: string, path: string, errors: ValidationIssue[]): boolean {
  const normalized = value.trim().toLowerCase();
  if (normalized === '' || ['false', '0', 'no', 'n'].includes(normalized)) {
    return false;
  }
  if (['true', '1', 'yes', 'y'].includes(normalized)) {
    return true;
  }
  pushError(errors, 'INVALID_BOOLEAN', `Expected true/false, got "${value}"`, path);
  return false;
}

function stableUuid(...parts: string[]): string {
  return uuidv5(parts.join('|'), ATLAS_UUID_NAMESPACE);
}

function normalizeOpeningHour(
  raw: unknown,
  index: number,
  bookstoreId: string,
  errors: ValidationIssue[],
  path: string,
): SnapshotOpeningHours {
  const value =
    raw !== null && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  for (const key of Object.keys(value)) {
    if (!ALLOWED_HOUR_KEYS.has(key)) {
      pushError(
        errors,
        'UNKNOWN_OPENING_HOURS_FIELD',
        `Unknown opening_hours field "${key}"`,
        path,
      );
    }
  }
  const rawId = typeof value.id === 'string' ? value.id.trim() : '';
  const id =
    rawId ||
    stableUuid(
      'opening-hours',
      bookstoreId,
      String(index),
      String(value.day_of_week ?? ''),
      String(value.specific_date ?? ''),
      String(value.opens_at ?? ''),
      String(value.closes_at ?? ''),
    );
  const fallbackNullable = (key: string): unknown => (key in value ? value[key] : null);
  return {
    id,
    location_id: (fallbackNullable('location_id') as string | null) ?? null,
    day_of_week: (fallbackNullable('day_of_week') as SnapshotOpeningHours['day_of_week']) ?? null,
    specific_date: (fallbackNullable('specific_date') as string | null) ?? null,
    is_closed: ('is_closed' in value ? value.is_closed : false) as boolean,
    is_24_hours: ('is_24_hours' in value ? value.is_24_hours : false) as boolean,
    opens_at:
      ('opens_at' in value ? (normalizeTime(value.opens_at) as string | null) : null) ?? null,
    closes_at:
      ('closes_at' in value ? (normalizeTime(value.closes_at) as string | null) : null) ?? null,
    closes_next_day: ('closes_next_day' in value ? value.closes_next_day : false) as boolean,
    valid_from: (fallbackNullable('valid_from') as string | null) ?? null,
    valid_until: (fallbackNullable('valid_until') as string | null) ?? null,
    note: (fallbackNullable('note') as string | null) ?? null,
  };
}

function parseOpeningHoursCell(
  cell: string,
  bookstoreId: string,
  errors: ValidationIssue[],
  path: string,
): SnapshotOpeningHours[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(cell);
  } catch {
    pushError(errors, 'INVALID_OPENING_HOURS_JSON', 'opening_hours must be a JSON array', path);
    return [];
  }
  if (!Array.isArray(parsed)) {
    pushError(errors, 'INVALID_OPENING_HOURS_JSON', 'opening_hours must be a JSON array', path);
    return [];
  }
  return parsed.map((item, index) =>
    normalizeOpeningHour(item, index, bookstoreId, errors, `${path}[${index}]`),
  );
}

/**
 * Convert mapped CSV rows into an ImportBatch.
 *
 * One row = one location. Rows sharing an id (or, when id is blank, a slug)
 * are grouped into one bookstore. `categories` is pipe-separated; every row
 * in a group is unioned. `opening_hours` is a JSON array cell and must agree
 * across rows of the same bookstore. Missing ids receive deterministic UUIDv5
 * values derived from the slug (stable across imports). `version` and
 * `updated_at` are optimistic-concurrency pins; leave blank only for new rows.
 */
export function csvToImportBatch(
  csvText: string,
  options: { now?: Date; source?: string } = {},
): CsvConversionResult {
  const errors: ValidationIssue[] = [];

  if (csvText.trim().length === 0) {
    return { batch: null, errors: [{ code: 'EMPTY_CSV', message: 'CSV file is empty' }] };
  }

  let rows: string[][];
  try {
    rows = parse(csvText, {
      bom: true,
      skip_empty_lines: true,
      trim: true,
      relax_column_count: false,
    }) as string[][];
  } catch (error) {
    return {
      batch: null,
      errors: [
        {
          code: 'CSV_PARSE_ERROR',
          message: error instanceof Error ? error.message : 'CSV could not be parsed',
        },
      ],
    };
  }

  const headerRow = rows[0];
  if (!headerRow || headerRow.length === 0) {
    return { batch: null, errors: [{ code: 'EMPTY_CSV', message: 'CSV header is missing' }] };
  }

  const headers = headerRow.map((header) => header.replace(/^\uFEFF/, '').trim());
  const knownHeaders = new Set<string>(CSV_COLUMNS);
  for (const header of headers) {
    if (!knownHeaders.has(header)) {
      pushError(errors, 'UNKNOWN_CSV_COLUMN', `Unknown CSV column "${header}"`);
    }
  }
  for (const required of REQUIRED_CSV_HEADERS) {
    if (!headers.includes(required)) {
      pushError(errors, 'MISSING_CSV_COLUMN', `Missing required CSV column "${required}"`);
    }
  }
  if (errors.length > 0) {
    return { batch: null, errors };
  }

  const dataRows = rows.slice(1);
  if (dataRows.length === 0) {
    return { batch: null, errors: [{ code: 'EMPTY_CSV', message: 'CSV has no data rows' }] };
  }

  interface Group {
    line: number;
    id: string;
    slug: string;
    rows: Array<{ record: CsvRecord; line: number }>;
    categories: string[];
    openingHours: SnapshotOpeningHours[] | null;
    openingHoursCell: string | null;
    locationCount: number;
  }

  const groups = new Map<string, Group>();
  const headerIndex = new Map(headers.map((header, index) => [header, index]));

  dataRows.forEach((row, rowIndex) => {
    const line = rowIndex + 2;
    const record = {} as CsvRecord;
    for (const column of CSV_COLUMNS) {
      const index = headerIndex.get(column);
      record[column] = index === undefined ? '' : (row[index] ?? '').trim();
    }

    const slug = record.slug;
    const id = record.id.toLowerCase();
    const groupKey = id ? `id:${id}` : slug ? `slug:${slug}` : `line:${line}`;
    let group = groups.get(groupKey);
    if (!group) {
      group = {
        line,
        id: record.id,
        slug,
        rows: [],
        categories: [],
        openingHours: null,
        openingHoursCell: null,
        locationCount: 0,
      };
      groups.set(groupKey, group);
    }
    group.rows.push({ record, line });
  });

  const records: ImportBookstoreRecord[] = [];

  groups.forEach((group, groupKey) => {
    const first = group.rows[0]!.record;
    const path = `row ${group.line}`;
    const groupId =
      group.id || (group.slug ? stableUuid('bookstore', group.slug) : `line-${group.line}`);

    // Scalar consistency across grouped rows.
    for (const { record, line } of group.rows.slice(1)) {
      for (const column of SCALAR_COLUMNS) {
        if (record[column] !== first[column]) {
          pushError(
            errors,
            'CONFLICTING_BOOKSTORE_COLUMNS',
            `Rows for ${groupKey} disagree on "${column}" (first value "${first[column]}", row ${line} has "${record[column]}")`,
            `row ${line}`,
          );
        }
      }
    }

    const slug = first.slug || `missing-slug-row-${group.line}`;
    if (!first.slug) {
      pushError(errors, 'SLUG_REQUIRED', 'slug is required', path);
    }
    if (!first.status) {
      pushError(errors, 'STATUS_REQUIRED', 'status is required', path);
    }

    const locations: SnapshotLocation[] = [];
    let lastAddressKey = '';
    for (const { record, line } of group.rows) {
      const hasLocationData = LOCATION_COLUMNS.some((column) => record[column] !== '');
      const locationPath = `row ${line}`;
      if (!hasLocationData) {
        pushError(errors, 'LOCATION_REQUIRED', 'Every row must contain one location', locationPath);
        continue;
      }

      const categories = record.categories
        .split('|')
        .map((category) => category.trim())
        .filter((category) => category.length > 0);
      for (const category of categories) {
        if (!group.categories.includes(category)) {
          group.categories.push(category);
        }
      }

      if (record.opening_hours !== '') {
        if (group.openingHoursCell !== null && record.opening_hours !== group.openingHoursCell) {
          pushError(
            errors,
            'CONFLICTING_OPENING_HOURS',
            'Rows for the same bookstore must use the same opening_hours JSON',
            locationPath,
          );
        } else if (group.openingHoursCell === null) {
          group.openingHoursCell = record.opening_hours;
          group.openingHours = parseOpeningHoursCell(
            record.opening_hours,
            groupId,
            errors,
            `${locationPath}.opening_hours`,
          );
        }
      }

      const latitude = Number(record.latitude);
      const longitude = Number(record.longitude);
      if (record.latitude === '' || !Number.isFinite(latitude)) {
        pushError(errors, 'INVALID_LATITUDE', 'latitude must be a number', locationPath);
      } else if (
        latitude < HK_COORDINATE_BOUNDS.minLatitude ||
        latitude > HK_COORDINATE_BOUNDS.maxLatitude
      ) {
        pushError(
          errors,
          'INVALID_LATITUDE',
          `latitude must be within Hong Kong bounds (${HK_COORDINATE_BOUNDS.minLatitude}–${HK_COORDINATE_BOUNDS.maxLatitude})`,
          locationPath,
        );
      }
      if (record.longitude === '' || !Number.isFinite(longitude)) {
        pushError(errors, 'INVALID_LONGITUDE', 'longitude must be a number', locationPath);
      } else if (
        longitude < HK_COORDINATE_BOUNDS.minLongitude ||
        longitude > HK_COORDINATE_BOUNDS.maxLongitude
      ) {
        pushError(
          errors,
          'INVALID_LONGITUDE',
          `longitude must be within Hong Kong bounds (${HK_COORDINATE_BOUNDS.minLongitude}–${HK_COORDINATE_BOUNDS.maxLongitude})`,
          locationPath,
        );
      }
      if (!record.district) {
        pushError(errors, 'DISTRICT_REQUIRED', 'district is required', locationPath);
      }

      const addressKey =
        nullable(record.address_zh) ??
        nullable(record.address_en) ??
        nullable(record.branch_name) ??
        '';
      if (addressKey === '') {
        pushError(
          errors,
          'LOCATION_ADDRESS_REQUIRED',
          'Provide address_zh, address_en or branch_name for the location',
          locationPath,
        );
      }
      if (addressKey === lastAddressKey && record.location_id === '' && group.locationCount > 0) {
        pushError(
          errors,
          'DUPLICATE_LOCATION_ROW',
          'Two rows resolve to the same location; give each branch a distinct address or explicit location_id',
          locationPath,
        );
      }
      lastAddressKey = addressKey;

      const locationId =
        record.location_id ||
        stableUuid(
          'location',
          groupId,
          record.district,
          addressKey,
          nullable(record.branch_name) ?? '',
        );
      locations.push({
        id: locationId,
        branch_name: nullable(record.branch_name),
        district: record.district as SnapshotLocation['district'],
        address_zh: nullable(record.address_zh),
        address_en: nullable(record.address_en),
        latitude: Number.isFinite(latitude) ? latitude : 0,
        longitude: Number.isFinite(longitude) ? longitude : 0,
        google_maps_place_id: nullable(record.google_maps_place_id),
        location_note: nullable(record.location_note),
        is_primary: parseBooleanCell(record.is_primary, `${locationPath}.is_primary`, errors),
      });
      group.locationCount += 1;
    }

    if (locations.length === 0) {
      pushError(errors, 'LOCATION_REQUIRED', 'At least one location row is required', path);
    }

    if (group.categories.length === 0) {
      pushError(errors, 'CATEGORY_REQUIRED', 'At least one category is required', path);
    }

    let version: number | undefined;
    if (first.version !== '') {
      const parsedVersion = Number(first.version);
      if (!Number.isInteger(parsedVersion) || parsedVersion < 0) {
        pushError(errors, 'INVALID_VERSION_PIN', 'version must be a non-negative integer', path);
        version = -1;
      } else {
        version = parsedVersion;
      }
    }

    const record: ImportBookstoreRecord = {
      id: first.id || groupId,
      slug,
      name_zh: nullable(first.name_zh),
      name_en: nullable(first.name_en),
      name_original: nullable(first.name_original),
      description: nullable(first.description),
      operator_name: nullable(first.operator_name),
      official_website: nullable(first.official_website),
      contact_phone: nullable(first.contact_phone),
      status: first.status as ImportBookstoreRecord['status'],
      established_at: nullable(first.established_at),
      ...(version !== undefined ? { version } : {}),
      ...(first.updated_at ? { updated_at: first.updated_at } : {}),
      locations,
      categories: group.categories as ImportBookstoreRecord['categories'],
      opening_hours: group.openingHours ?? [],
    };
    records.push(record);
  });

  return {
    batch: {
      schema_version: SNAPSHOT_SCHEMA_VERSION,
      source: options.source ?? 'csv-import',
      generated_at: (options.now ?? new Date()).toISOString(),
      records,
    },
    errors,
  };
}

/**
 * Flatten a snapshot to mapped CSV: one row per location, categories joined
 * with "|", opening hours serialized as JSON. The exported `version` and
 * `updated_at` columns serve as concurrency pins if the file is re-imported.
 */
export function snapshotToCsv(snapshot: { bookstores: SnapshotBookstore[] }): string {
  const rows: Array<Record<CsvColumn, string | number>> = [];
  for (const bookstore of snapshot.bookstores) {
    const locations: SnapshotLocation[] =
      bookstore.locations.length > 0
        ? bookstore.locations
        : [
            {
              id: '',
              branch_name: null,
              district: '' as SnapshotLocation['district'],
              address_zh: null,
              address_en: null,
              latitude: 0,
              longitude: 0,
              google_maps_place_id: null,
              location_note: null,
              is_primary: false,
            },
          ];
    for (const location of locations) {
      rows.push({
        id: bookstore.id,
        slug: bookstore.slug,
        name_zh: bookstore.name_zh ?? '',
        name_en: bookstore.name_en ?? '',
        name_original: bookstore.name_original ?? '',
        description: bookstore.description ?? '',
        operator_name: bookstore.operator_name ?? '',
        official_website: bookstore.official_website ?? '',
        contact_phone: bookstore.contact_phone ?? '',
        status: bookstore.status,
        established_at: bookstore.established_at ?? '',
        version: bookstore.version,
        updated_at: bookstore.updated_at,
        categories: bookstore.categories.join('|'),
        location_id: location.id,
        district: location.district,
        branch_name: location.branch_name ?? '',
        address_zh: location.address_zh ?? '',
        address_en: location.address_en ?? '',
        latitude: location.latitude,
        longitude: location.longitude,
        google_maps_place_id: location.google_maps_place_id ?? '',
        location_note: location.location_note ?? '',
        is_primary: location.is_primary ? 'true' : 'false',
        opening_hours: JSON.stringify(bookstore.opening_hours),
      });
    }
  }
  return stringify(rows, { header: true, columns: [...CSV_COLUMNS] });
}
