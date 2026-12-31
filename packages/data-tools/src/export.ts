import type { Pool, PoolClient, QueryResultRow } from 'pg';
import {
  SNAPSHOT_SCHEMA_VERSION,
  type BookstoreSnapshot,
  type CategoryCode,
  type CopyrightStatus,
  type DataSourceType,
  type DistrictCode,
  type ImageSourceType,
  type ImageType,
  type SnapshotBookstore,
  type SnapshotImage,
  type SnapshotLocation,
  type SnapshotOpeningHours,
  type SnapshotSource,
  type Weekday,
} from '@hkb/shared';
import { computeSnapshotContentHash, validateSnapshotData } from './validate';

export interface ExportOptions {
  dataVersion?: string;
  generatedAt?: Date;
  generator?: string;
}

export function defaultDataVersion(date: Date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}.${month}.${day}`;
}

function toIso(value: Date | string): string {
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid timestamp encountered during export: ${String(value)}`);
  }
  return parsed.toISOString();
}

function toIsoOrNull(value: Date | string | null): string | null {
  return value === null ? null : toIso(value);
}

interface BookstoreRow extends QueryResultRow {
  id: string;
  slug: string;
  name_zh: string | null;
  name_en: string | null;
  name_original: string | null;
  description: string | null;
  operator_name: string | null;
  official_website: string | null;
  contact_phone: string | null;
  status: string;
  established_at: string | null;
  verified_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
  version: number;
}

interface LocationRow extends QueryResultRow {
  id: string;
  bookstore_id: string;
  branch_name: string | null;
  district: string;
  address_zh: string | null;
  address_en: string | null;
  latitude: number;
  longitude: number;
  google_maps_place_id: string | null;
  location_note: string | null;
  is_primary: boolean;
}

interface CategoryRow extends QueryResultRow {
  bookstore_id: string;
  code: string;
}

interface OpeningHoursRow extends QueryResultRow {
  id: string;
  bookstore_id: string;
  location_id: string | null;
  day_of_week: number | null;
  specific_date: string | null;
  is_closed: boolean;
  is_24_hours: boolean;
  opens_at: string | null;
  closes_at: string | null;
  closes_next_day: boolean;
  valid_from: string | null;
  valid_until: string | null;
  note: string | null;
}

interface ImageRow extends QueryResultRow {
  id: string;
  bookstore_id: string;
  location_id: string | null;
  image_type: string;
  storage_path: string;
  source_type: string;
  source_url: string | null;
  copyright_status: string;
  caption: string | null;
  alt_text_zh: string | null;
  alt_text_en: string | null;
  attribution: string | null;
  license_note: string | null;
  is_cover: boolean;
  created_at: Date | string;
}

interface SourceRow extends QueryResultRow {
  id: string;
  bookstore_id: string;
  location_id: string | null;
  field_name: string;
  source_type: string;
  source_url: string | null;
  source_title: string | null;
  publisher: string | null;
  collected_at: Date | string;
  verified_at: Date | string | null;
  trust_level: number;
  notes: string | null;
}

function groupByBookstore<T extends { bookstore_id: string }>(rows: T[]): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    const list = grouped.get(row.bookstore_id);
    if (list) {
      list.push(row);
    } else {
      grouped.set(row.bookstore_id, [row]);
    }
  }
  return grouped;
}

/**
 * Export approved formal data as a canonical snapshot. Runs inside a
 * REPEATABLE READ, READ ONLY transaction so every table comes from the same
 * database snapshot. Only publicly approved images are included; pending,
 * rejected or copyright-uncleared images never leave the database.
 */
export async function exportSnapshotFromClient(
  client: PoolClient,
  options: ExportOptions = {},
): Promise<BookstoreSnapshot> {
  const now = options.generatedAt ?? new Date();
  const generatedAt = now.toISOString();
  const dataVersion = options.dataVersion ?? defaultDataVersion(now);
  const generator = options.generator ?? 'hk-bookstore-atlas data-tools/0.1.0';

  const bookstoreRows = await client.query<BookstoreRow>(`
      select
        id, slug, name_zh, name_en, name_original, description, operator_name,
        official_website, contact_phone, status,
        to_char(established_at, 'YYYY-MM-DD') as established_at,
        verified_at, created_at, updated_at, version
      from public.bookstores
      order by slug
    `);
  const locationRows = await client.query<LocationRow>(`
      select
        id, bookstore_id, branch_name, district, address_zh, address_en,
        latitude, longitude, google_maps_place_id, location_note, is_primary
      from public.bookstore_locations
      order by bookstore_id, is_primary desc, id
    `);
  const categoryRows = await client.query<CategoryRow>(`
      select bc.bookstore_id, c.code
      from public.bookstore_categories bc
      join public.categories c on c.id = bc.category_id
      order by bc.bookstore_id, c.sort_order, c.code
    `);
  const hourRows = await client.query<OpeningHoursRow>(`
      select
        id, bookstore_id, location_id, day_of_week,
        to_char(specific_date, 'YYYY-MM-DD') as specific_date,
        is_closed, is_24_hours,
        opens_at::text as opens_at, closes_at::text as closes_at,
        closes_next_day,
        to_char(valid_from, 'YYYY-MM-DD') as valid_from,
        to_char(valid_until, 'YYYY-MM-DD') as valid_until,
        note
      from public.opening_hours
      order by bookstore_id, location_id nulls first, day_of_week nulls first,
        specific_date nulls first, opens_at nulls first, id
    `);
  const imageRows = await client.query<ImageRow>(`
      select
        id, bookstore_id, location_id, image_type, storage_path, source_type,
        source_url, copyright_status, caption, alt_text_zh, alt_text_en,
        attribution, license_note, is_cover, created_at
      from public.bookstore_images
      where is_public = true
        and review_status = 'APPROVED'
        and storage_bucket = 'bookstore-public'
        and copyright_status in ('AUTHORIZED', 'PUBLIC_DOMAIN', 'LICENSED')
      order by bookstore_id, is_cover desc, id
    `);
  const sourceRows = await client.query<SourceRow>(`
      select
        id, bookstore_id, location_id, field_name, source_type, source_url,
        source_title, publisher, collected_at, verified_at, trust_level, notes
      from public.data_sources
      order by bookstore_id, field_name, collected_at, id
    `);

  await client.query('commit');

  const locationsByBookstore = groupByBookstore(locationRows.rows);
  const categoriesByBookstore = groupByBookstore(categoryRows.rows);
  const hoursByBookstore = groupByBookstore(hourRows.rows);
  const imagesByBookstore = groupByBookstore(imageRows.rows);
  const sourcesByBookstore = groupByBookstore(sourceRows.rows);

  const bookstores = bookstoreRows.rows.map((row) => {
    const locations: SnapshotLocation[] = (locationsByBookstore.get(row.id) ?? []).map((loc) => ({
      id: loc.id,
      branch_name: loc.branch_name,
      district: loc.district as DistrictCode,
      address_zh: loc.address_zh,
      address_en: loc.address_en,
      latitude: Number(loc.latitude),
      longitude: Number(loc.longitude),
      google_maps_place_id: loc.google_maps_place_id,
      location_note: loc.location_note,
      is_primary: loc.is_primary,
    }));

    const categories: CategoryCode[] = (categoriesByBookstore.get(row.id) ?? []).map(
      (category) => category.code as CategoryCode,
    );

    const openingHours: SnapshotOpeningHours[] = (hoursByBookstore.get(row.id) ?? []).map(
      (hour) => ({
        id: hour.id,
        location_id: hour.location_id,
        day_of_week: (hour.day_of_week as Weekday | null) ?? null,
        specific_date: hour.specific_date,
        is_closed: hour.is_closed,
        is_24_hours: hour.is_24_hours,
        opens_at: hour.opens_at,
        closes_at: hour.closes_at,
        closes_next_day: hour.closes_next_day,
        valid_from: hour.valid_from,
        valid_until: hour.valid_until,
        note: hour.note,
      }),
    );

    const images: SnapshotImage[] = (imagesByBookstore.get(row.id) ?? []).map((image) => ({
      id: image.id,
      location_id: image.location_id,
      image_type: image.image_type as ImageType,
      storage_path: image.storage_path,
      source_type: image.source_type as ImageSourceType,
      source_url: image.source_url,
      copyright_status: image.copyright_status as Exclude<CopyrightStatus, 'PENDING' | 'REJECTED'>,
      caption: image.caption,
      alt_text_zh: image.alt_text_zh,
      alt_text_en: image.alt_text_en,
      attribution: image.attribution,
      license_note: image.license_note,
      is_cover: image.is_cover,
      created_at: toIso(image.created_at),
    }));

    const sources: SnapshotSource[] = (sourcesByBookstore.get(row.id) ?? []).map((source) => ({
      id: source.id,
      location_id: source.location_id,
      field_name: source.field_name,
      source_type: source.source_type as DataSourceType,
      source_url: source.source_url,
      source_title: source.source_title,
      publisher: source.publisher,
      collected_at: toIso(source.collected_at),
      verified_at: toIsoOrNull(source.verified_at),
      trust_level: source.trust_level,
      notes: source.notes,
    }));

    return {
      id: row.id,
      slug: row.slug,
      name_zh: row.name_zh,
      name_en: row.name_en,
      name_original: row.name_original,
      description: row.description,
      operator_name: row.operator_name,
      official_website: row.official_website,
      contact_phone: row.contact_phone,
      status: row.status as SnapshotBookstore['status'],
      established_at: row.established_at,
      verified_at: toIsoOrNull(row.verified_at),
      created_at: toIso(row.created_at),
      updated_at: toIso(row.updated_at),
      version: row.version,
      locations,
      categories,
      opening_hours: openingHours,
      images,
      sources,
    };
  });

  const snapshot: BookstoreSnapshot = {
    schema_version: SNAPSHOT_SCHEMA_VERSION,
    data_version: dataVersion,
    generated_at: generatedAt,
    generator,
    content_hash: computeSnapshotContentHash(bookstores),
    bookstores,
  };

  const validation = validateSnapshotData(snapshot);
  if (!validation.valid) {
    throw new Error(
      `Export produced an invalid snapshot: ${validation.issues
        .map((issue) => `${issue.code}${issue.path ? ` at ${issue.path}` : ''}: ${issue.message}`)
        .join('; ')}`,
    );
  }
  return snapshot;
}

/**
 * Export approved formal data as a canonical snapshot in a repeatable-read,
 * read-only transaction. Only publicly approved images are included.
 */
export async function exportSnapshot(
  pool: Pool,
  options: ExportOptions = {},
): Promise<BookstoreSnapshot> {
  const client = await pool.connect();
  try {
    await client.query('begin transaction isolation level repeatable read read only');
    const snapshot = await exportSnapshotFromClient(client, options);
    await client.query('commit');
    return snapshot;
  } catch (error) {
    try {
      await client.query('rollback');
    } catch {
      // Preserve the original error.
    }
    throw error;
  } finally {
    client.release();
  }
}
