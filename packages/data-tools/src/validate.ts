import { SNAPSHOT_SCHEMA_VERSION, type ImportBatch, type ValidationIssue } from '@hkb/shared';
import { canonicalStringify, sha256Tagged } from './canonical';
import { validateAgainstImportSchema, validateAgainstSnapshotSchema } from './schema';

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function asRecord(value: unknown): UnknownRecord {
  return isRecord(value) ? value : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function computeSnapshotContentHash(bookstores: unknown): string {
  return sha256Tagged(canonicalStringify(bookstores));
}

function parseTimeSeconds(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(value);
  if (!match) {
    return null;
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3] ?? '0');
  return hours * 3600 + minutes * 60 + seconds;
}

function dateRangeOverlaps(
  aFrom: string | null,
  aUntil: string | null,
  bFrom: string | null,
  bUntil: string | null,
): boolean {
  // ISO YYYY-MM-DD strings compare chronologically; null = unbounded.
  const aStart = aFrom ?? '-infinity';
  const aEnd = aUntil ?? 'infinity';
  const bStart = bFrom ?? '-infinity';
  const bEnd = bUntil ?? 'infinity';
  return aStart <= bEnd && bStart <= aEnd;
}

interface ParsedHour {
  index: number;
  locationId: string | null;
  selectorKey: string | null;
  validFrom: string | null;
  validUntil: string | null;
  marker: boolean;
  start: number | null;
  end: number | null;
  isClosed: boolean;
  is24: boolean;
}

function addIssue(issues: ValidationIssue[], code: string, message: string, path?: string): void {
  issues.push(path ? { code, message, path } : { code, message });
}

export interface GlobalEntityIds {
  bookstoreIds: Set<string>;
  slugs: Set<string>;
  locationIds: Set<string>;
  openingHourIds: Set<string>;
  imageIds: Set<string>;
  sourceIds: Set<string>;
}

export function createGlobalEntityIds(): GlobalEntityIds {
  return {
    bookstoreIds: new Set<string>(),
    slugs: new Set<string>(),
    locationIds: new Set<string>(),
    openingHourIds: new Set<string>(),
    imageIds: new Set<string>(),
    sourceIds: new Set<string>(),
  };
}

/**
 * Semantic checks that complement JSON Schema: cross references, opening-hour
 * interval rules, duplicate nested ids, cover uniqueness and global id
 * uniqueness. Used for snapshots and import records alike.
 */
export function validateBookstoreSemantics(
  record: UnknownRecord,
  path: string,
  issues: ValidationIssue[],
  globals: GlobalEntityIds = createGlobalEntityIds(),
): void {
  const id = asString(record.id);
  if (id) {
    if (globals.bookstoreIds.has(id)) {
      addIssue(issues, 'DUPLICATE_BOOKSTORE_ID', `Duplicate bookstore id "${id}"`, `${path}.id`);
    }
    globals.bookstoreIds.add(id);
  }
  const slug = asString(record.slug);
  if (slug) {
    if (globals.slugs.has(slug)) {
      addIssue(issues, 'DUPLICATE_SLUG', `Duplicate bookstore slug "${slug}"`, `${path}.slug`);
    }
    globals.slugs.add(slug);
  }

  // --- locations -----------------------------------------------------------
  const locationIds = new Set<string>();
  let primaryCount = 0;
  const locations = asArray(record.locations);
  locations.forEach((rawLocation, index) => {
    const location = asRecord(rawLocation);
    const locationPath = `${path}.locations[${index}]`;
    const locationId = asString(location.id);
    if (locationId) {
      if (locationIds.has(locationId)) {
        addIssue(
          issues,
          'DUPLICATE_LOCATION_ID',
          `Location id "${locationId}" is repeated`,
          `${locationPath}.id`,
        );
      }
      locationIds.add(locationId);
      if (globals.locationIds.has(locationId)) {
        addIssue(
          issues,
          'DUPLICATE_LOCATION_ID',
          `Location id "${locationId}" is already used by another bookstore`,
          `${locationPath}.id`,
        );
      }
      globals.locationIds.add(locationId);
    }
    if (location.is_primary === true) {
      primaryCount += 1;
    }
    const hasAddress =
      isNonEmptyString(location.address_zh) ||
      isNonEmptyString(location.address_en) ||
      isNonEmptyString(location.branch_name);
    if (!hasAddress) {
      addIssue(
        issues,
        'LOCATION_ADDRESS_REQUIRED',
        'A location needs at least one of address_zh, address_en or branch_name',
        locationPath,
      );
    }
  });
  if (primaryCount > 1) {
    addIssue(
      issues,
      'MULTIPLE_PRIMARY_LOCATIONS',
      'At most one location may be marked is_primary',
      `${path}.locations`,
    );
  }

  // --- categories ----------------------------------------------------------
  const seenCategories = new Set<string>();
  asArray(record.categories).forEach((rawCategory, index) => {
    if (typeof rawCategory === 'string') {
      if (seenCategories.has(rawCategory)) {
        addIssue(
          issues,
          'DUPLICATE_CATEGORY',
          `Category "${rawCategory}" is listed more than once`,
          `${path}.categories[${index}]`,
        );
      }
      seenCategories.add(rawCategory);
    }
  });
  if (seenCategories.size === 0) {
    addIssue(
      issues,
      'CATEGORY_REQUIRED',
      'At least one category from the controlled dictionary is required',
      `${path}.categories`,
    );
  }

  // --- opening hours -------------------------------------------------------
  const parsedHours: ParsedHour[] = [];
  asArray(record.opening_hours).forEach((rawHour, index) => {
    const hour = asRecord(rawHour);
    const hourPath = `${path}.opening_hours[${index}]`;
    const hourId = asString(hour.id);
    if (hourId) {
      if (globals.openingHourIds.has(hourId)) {
        addIssue(
          issues,
          'DUPLICATE_OPENING_HOURS_ID',
          `Opening-hours id "${hourId}" is repeated`,
          `${hourPath}.id`,
        );
      }
      globals.openingHourIds.add(hourId);
    }

    const locationId = asString(hour.location_id);
    if (locationId !== null && !locationIds.has(locationId)) {
      addIssue(
        issues,
        'UNKNOWN_HOURS_LOCATION',
        `opening_hours.location_id "${locationId}" does not belong to this bookstore`,
        `${hourPath}.location_id`,
      );
    }

    const isClosed = hour.is_closed === true;
    const is24 = hour.is_24_hours === true;
    const dayOfWeek = asNumber(hour.day_of_week);
    const specificDate = asString(hour.specific_date);
    const hasDay = dayOfWeek !== null;
    const hasDate = specificDate !== null;
    let selectorKey: string | null = null;
    if (hasDay === hasDate) {
      addIssue(
        issues,
        'INVALID_HOURS_SELECTOR',
        'Exactly one of day_of_week (weekly rule) or specific_date (special date) is required',
        hourPath,
      );
    } else if (hasDay) {
      if (!Number.isInteger(dayOfWeek) || dayOfWeek < 1 || dayOfWeek > 7) {
        addIssue(
          issues,
          'INVALID_DAY_OF_WEEK',
          'day_of_week must be 1 (Mon) through 7 (Sun)',
          hourPath,
        );
      } else {
        selectorKey = `dow:${dayOfWeek}`;
      }
    } else if (hasDate) {
      selectorKey = `date:${specificDate}`;
    }

    const validFrom = asString(hour.valid_from);
    const validUntil = asString(hour.valid_until);
    if (validFrom && validUntil && validUntil < validFrom) {
      addIssue(
        issues,
        'INVALID_VALIDITY_RANGE',
        'valid_until must not be earlier than valid_from',
        hourPath,
      );
    }

    const opensAt = asString(hour.opens_at);
    const closesAt = asString(hour.closes_at);
    const closesNextDay = hour.closes_next_day === true;

    let start: number | null = null;
    let end: number | null = null;

    if (isClosed && is24) {
      addIssue(
        issues,
        'INVALID_HOURS_STATE',
        'A rule cannot be both is_closed and is_24_hours',
        hourPath,
      );
    } else if (isClosed || is24) {
      if (opensAt !== null || closesAt !== null || closesNextDay) {
        addIssue(
          issues,
          'INVALID_HOURS_STATE',
          'Closed and 24-hour markers must not define times or closes_next_day',
          hourPath,
        );
      }
    } else if (opensAt === null || closesAt === null) {
      addIssue(
        issues,
        'INVALID_HOURS_STATE',
        'A regular period needs both opens_at and closes_at (or mark it closed / 24 hours)',
        hourPath,
      );
    } else {
      const openSeconds = parseTimeSeconds(opensAt);
      const closeSeconds = parseTimeSeconds(closesAt);
      if (openSeconds === null || closeSeconds === null) {
        addIssue(
          issues,
          'INVALID_HOURS_TIME',
          'Opening hours must use HH:MM or HH:MM:SS',
          hourPath,
        );
      } else if (closeSeconds === openSeconds) {
        addIssue(
          issues,
          'INVALID_HOURS_PERIOD',
          'opens_at and closes_at cannot be equal; use is_24_hours for all-day opening',
          hourPath,
        );
      } else if (!closesNextDay && closeSeconds < openSeconds) {
        addIssue(
          issues,
          'CROSS_MIDNIGHT_FLAG_REQUIRED',
          'closes_at is earlier than opens_at; set closes_next_day=true for a cross-midnight period',
          hourPath,
        );
      } else if (closesNextDay && closeSeconds > openSeconds) {
        addIssue(
          issues,
          'INVALID_CROSS_MIDNIGHT_FLAG',
          'closes_next_day=true requires closes_at to be earlier than opens_at',
          hourPath,
        );
      } else {
        start = openSeconds;
        end = closeSeconds + (closesNextDay ? 86400 : 0);
      }
    }

    parsedHours.push({
      index,
      locationId: locationId ?? null,
      selectorKey,
      validFrom,
      validUntil,
      marker: isClosed || is24,
      start,
      end,
      isClosed,
      is24,
    });
  });

  // Pairwise overlap check within the same location scope, selector and
  // overlapping effective window.
  for (let i = 0; i < parsedHours.length; i += 1) {
    const a = parsedHours[i];
    if (!a || !a.selectorKey) continue;
    for (let j = i + 1; j < parsedHours.length; j += 1) {
      const b = parsedHours[j];
      if (!b || !b.selectorKey) continue;
      if (a.locationId !== b.locationId || a.selectorKey !== b.selectorKey) continue;
      if (!dateRangeOverlaps(a.validFrom, a.validUntil, b.validFrom, b.validUntil)) continue;
      const pairPath = `${path}.opening_hours[${a.index}]`;
      if (a.marker || b.marker) {
        addIssue(
          issues,
          'OPENING_HOURS_OVERLAP',
          'A closed/24-hour marker cannot overlap another rule for the same day/date and validity window',
          pairPath,
        );
      } else if (a.start !== null && a.end !== null && b.start !== null && b.end !== null) {
        if (a.start < b.end && b.start < a.end) {
          addIssue(
            issues,
            'OPENING_HOURS_OVERLAP',
            'Opening periods overlap for the same day/date and validity window',
            pairPath,
          );
        }
      }
    }
  }

  // --- images (snapshots only) --------------------------------------------
  const imageIds = new Set<string>();
  const imagePaths = new Set<string>();
  let coverCount = 0;
  asArray(record.images).forEach((rawImage, index) => {
    const image = asRecord(rawImage);
    const imagePath = `${path}.images[${index}]`;
    const imageId = asString(image.id);
    if (imageId) {
      if (imageIds.has(imageId)) {
        addIssue(
          issues,
          'DUPLICATE_IMAGE_ID',
          `Image id "${imageId}" is repeated`,
          `${imagePath}.id`,
        );
      }
      imageIds.add(imageId);
      if (globals.imageIds.has(imageId)) {
        addIssue(
          issues,
          'DUPLICATE_IMAGE_ID',
          `Image id "${imageId}" is already used by another bookstore`,
          `${imagePath}.id`,
        );
      }
      globals.imageIds.add(imageId);
    }
    const storagePath = asString(image.storage_path);
    if (storagePath) {
      if (imagePaths.has(storagePath)) {
        addIssue(
          issues,
          'DUPLICATE_IMAGE_PATH',
          `Image storage path "${storagePath}" is repeated`,
          `${imagePath}.storage_path`,
        );
      }
      imagePaths.add(storagePath);
    }
    const imageLocationId = asString(image.location_id);
    if (imageLocationId !== null && !locationIds.has(imageLocationId)) {
      addIssue(
        issues,
        'UNKNOWN_IMAGE_LOCATION',
        `Image location_id "${imageLocationId}" does not belong to this bookstore`,
        `${imagePath}.location_id`,
      );
    }
    if (image.is_cover === true) {
      coverCount += 1;
    }
  });
  if (coverCount > 1) {
    addIssue(
      issues,
      'MULTIPLE_COVER_IMAGES',
      'At most one public image may be marked is_cover',
      `${path}.images`,
    );
  }

  // --- sources (snapshots only) -------------------------------------------
  asArray(record.sources).forEach((rawSource, index) => {
    const source = asRecord(rawSource);
    const sourcePath = `${path}.sources[${index}]`;
    const sourceId = asString(source.id);
    if (sourceId) {
      if (globals.sourceIds.has(sourceId)) {
        addIssue(
          issues,
          'DUPLICATE_SOURCE_ID',
          `Data source id "${sourceId}" is repeated`,
          `${sourcePath}.id`,
        );
      }
      globals.sourceIds.add(sourceId);
    }
    const sourceLocationId = asString(source.location_id);
    if (sourceLocationId !== null && !locationIds.has(sourceLocationId)) {
      addIssue(
        issues,
        'UNKNOWN_SOURCE_LOCATION',
        `Data source location_id "${sourceLocationId}" does not belong to this bookstore`,
        `${sourcePath}.location_id`,
      );
    }
  });
}

export function validateSnapshotData(input: unknown): ValidationResult {
  const issues: ValidationIssue[] = [];
  const root = asRecord(input);

  if (
    isRecord(input) &&
    typeof root.schema_version === 'string' &&
    root.schema_version !== SNAPSHOT_SCHEMA_VERSION
  ) {
    addIssue(
      issues,
      'UNSUPPORTED_SCHEMA_VERSION',
      `Unsupported snapshot schema_version "${root.schema_version}"; this tool supports ${SNAPSHOT_SCHEMA_VERSION}`,
      'schema_version',
    );
  }

  issues.push(...validateAgainstSnapshotSchema(input));

  const bookstores = asArray(root.bookstores);
  if (isRecord(input) && typeof root.content_hash === 'string') {
    const expected = computeSnapshotContentHash(bookstores);
    if (root.content_hash !== expected) {
      addIssue(
        issues,
        'CONTENT_HASH_MISMATCH',
        `content_hash does not match the canonical bookstores payload (expected ${expected})`,
        'content_hash',
      );
    }
  }

  const globals = createGlobalEntityIds();
  bookstores.forEach((rawBookstore, index) => {
    if (isRecord(rawBookstore)) {
      validateBookstoreSemantics(rawBookstore, `bookstores[${index}]`, issues, globals);
    }
  });

  return { valid: issues.length === 0, issues };
}

export function validateImportBatchData(input: unknown): ValidationResult {
  const issues: ValidationIssue[] = [];
  const root = asRecord(input);

  if (
    isRecord(input) &&
    typeof root.schema_version === 'string' &&
    root.schema_version !== SNAPSHOT_SCHEMA_VERSION
  ) {
    addIssue(
      issues,
      'UNSUPPORTED_SCHEMA_VERSION',
      `Unsupported import schema_version "${root.schema_version}"; this tool supports ${SNAPSHOT_SCHEMA_VERSION}`,
      'schema_version',
    );
  }

  issues.push(...validateAgainstImportSchema(input));

  if (isRecord(input) && (!Array.isArray(root.records) || root.records.length === 0)) {
    addIssue(issues, 'EMPTY_IMPORT', 'At least one import record is required', 'records');
  }

  const globals = createGlobalEntityIds();
  asArray(root.records).forEach((rawRecord, index) => {
    if (isRecord(rawRecord)) {
      validateBookstoreSemantics(rawRecord, `records[${index}]`, issues, globals);
    }
  });

  return { valid: issues.length === 0, issues };
}

/** Convert a validated snapshot into the narrower import batch shape. */
export function snapshotToImportBatch(snapshot: {
  schema_version: string;
  data_version?: string;
  bookstores: unknown[];
}): ImportBatch {
  return {
    schema_version: snapshot.schema_version,
    source: 'snapshot-json',
    generated_at: new Date().toISOString(),
    records: snapshot.bookstores.map((raw) => {
      const record = asRecord(raw);
      return {
        id: asString(record.id) ?? '',
        slug: asString(record.slug) ?? '',
        name_zh: asString(record.name_zh),
        name_en: asString(record.name_en),
        name_original: asString(record.name_original),
        description: asString(record.description),
        operator_name: asString(record.operator_name),
        official_website: asString(record.official_website),
        contact_phone: asString(record.contact_phone),
        status: (asString(record.status) ?? 'UNKNOWN') as ImportBatch['records'][number]['status'],
        established_at: asString(record.established_at),
        ...(typeof record.version === 'number' ? { version: record.version } : {}),
        ...(typeof record.updated_at === 'string' ? { updated_at: record.updated_at } : {}),
        locations: asArray(record.locations) as ImportBatch['records'][number]['locations'],
        categories: asArray(record.categories) as ImportBatch['records'][number]['categories'],
        opening_hours: asArray(
          record.opening_hours,
        ) as ImportBatch['records'][number]['opening_hours'],
      };
    }),
  };
}
