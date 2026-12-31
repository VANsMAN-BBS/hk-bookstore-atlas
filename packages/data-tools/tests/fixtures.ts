import type { BookstoreSnapshot, ImportBookstoreRecord, SnapshotBookstore } from '@hkb/shared';
import { canonicalStringify, sha256Tagged } from '../src/canonical';

export const IDS = {
  bookstore: '11111111-1111-4111-8111-111111111111',
  location1: '22222222-2222-4222-8222-222222222221',
  location2: '22222222-2222-4222-8222-222222222222',
  hourMonday: '33333333-3333-4333-8333-333333333331',
  hourTuesday: '33333333-3333-4333-8333-333333333332',
  hourWednesday: '33333333-3333-4333-8333-333333333333',
  hourThursday: '33333333-3333-4333-8333-333333333334',
  hourSpecial: '33333333-3333-4333-8333-333333333335',
  image: '44444444-4444-4444-8444-444444444441',
  source: '55555555-5555-4555-8555-555555555551',
} as const;

export function makeBookstore(overrides: Partial<SnapshotBookstore> = {}): SnapshotBookstore {
  const base: SnapshotBookstore = {
    id: IDS.bookstore,
    slug: 'sample-bookshop',
    name_zh: '示例書店',
    name_en: 'Sample Bookshop',
    name_original: null,
    description: '這是一筆只用於自動化測試的虛構書店資料，并非真實店鋪。',
    operator_name: '示例營運者',
    official_website: 'https://example.test/bookshop',
    contact_phone: '+852 2000 0001',
    status: 'OPEN',
    established_at: '2018-06-01',
    verified_at: '2026-12-01T00:00:00.000Z',
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
    version: 2,
    locations: [
      {
        id: IDS.location1,
        branch_name: '中環店',
        district: 'CENTRAL_AND_WESTERN',
        address_zh: '香港中環示例街 1 號',
        address_en: '1 Example Street, Central, Hong Kong',
        latitude: 22.2819,
        longitude: 114.1582,
        google_maps_place_id: 'ChIJ-sample-place-1',
        location_note: '港鐵站步行約五分鐘',
        is_primary: true,
      },
      {
        id: IDS.location2,
        branch_name: '沙田店',
        district: 'SHA_TIN',
        address_zh: '香港沙田示例路 2 號',
        address_en: '2 Example Road, Sha Tin, Hong Kong',
        latitude: 22.382,
        longitude: 114.188,
        google_maps_place_id: null,
        location_note: null,
        is_primary: false,
      },
    ],
    categories: ['INDEPENDENT', 'SECOND_HAND'],
    opening_hours: [
      {
        id: IDS.hourMonday,
        location_id: null,
        day_of_week: 1,
        specific_date: null,
        is_closed: false,
        is_24_hours: false,
        opens_at: '10:00',
        closes_at: '19:00',
        closes_next_day: false,
        valid_from: null,
        valid_until: null,
        note: null,
      },
      {
        id: IDS.hourTuesday,
        location_id: null,
        day_of_week: 2,
        specific_date: null,
        is_closed: true,
        is_24_hours: false,
        opens_at: null,
        closes_at: null,
        closes_next_day: false,
        valid_from: null,
        valid_until: null,
        note: '例行休息',
      },
      {
        id: IDS.hourWednesday,
        location_id: IDS.location1,
        day_of_week: 3,
        specific_date: null,
        is_closed: false,
        is_24_hours: true,
        opens_at: null,
        closes_at: null,
        closes_next_day: false,
        valid_from: null,
        valid_until: null,
        note: null,
      },
      {
        id: IDS.hourThursday,
        location_id: null,
        day_of_week: 4,
        specific_date: null,
        is_closed: false,
        is_24_hours: false,
        opens_at: '22:00',
        closes_at: '02:00',
        closes_next_day: true,
        valid_from: null,
        valid_until: null,
        note: '午夜書店時段',
      },
      {
        id: IDS.hourSpecial,
        location_id: null,
        day_of_week: null,
        specific_date: '2027-01-01',
        is_closed: true,
        is_24_hours: false,
        opens_at: null,
        closes_at: null,
        closes_next_day: false,
        valid_from: null,
        valid_until: null,
        note: '公眾假期休息',
      },
    ],
    images: [
      {
        id: IDS.image,
        location_id: IDS.location1,
        image_type: 'EXTERIOR',
        storage_path: `${IDS.bookstore}/${IDS.image}/storefront.jpg`,
        source_type: 'USER_UPLOAD',
        source_url: null,
        copyright_status: 'AUTHORIZED',
        caption: '示例門面',
        alt_text_zh: '示例書店門面',
        alt_text_en: 'Sample Bookshop storefront',
        attribution: '測試用虛構圖片',
        license_note: '測試授權',
        is_cover: true,
        created_at: '2026-12-01T00:00:00.000Z',
      },
    ],
    sources: [
      {
        id: IDS.source,
        location_id: null,
        field_name: '*',
        source_type: 'FIELD_VISIT',
        source_url: 'https://example.test/source',
        source_title: '虛構測試來源',
        publisher: 'Test Fixture',
        collected_at: '2026-11-20T00:00:00.000Z',
        verified_at: '2026-12-01T00:00:00.000Z',
        trust_level: 5,
        notes: null,
      },
    ],
  };
  return { ...base, ...overrides };
}

export function makeSnapshot(
  bookstores: SnapshotBookstore[] = [makeBookstore()],
  overrides: Partial<BookstoreSnapshot> = {},
): BookstoreSnapshot {
  return {
    schema_version: '1.0.0',
    data_version: '2026.12.31.1',
    generated_at: '2026-12-31T00:00:00.000Z',
    generator: 'hk-bookstore-atlas data-tools/test',
    content_hash: sha256Tagged(canonicalStringify(bookstores)),
    bookstores,
    ...overrides,
  };
}

export function makeImportRecord(
  bookstore: SnapshotBookstore = makeBookstore(),
  overrides: Partial<ImportBookstoreRecord> = {},
): ImportBookstoreRecord {
  return {
    id: bookstore.id,
    slug: bookstore.slug,
    name_zh: bookstore.name_zh,
    name_en: bookstore.name_en,
    name_original: bookstore.name_original,
    description: bookstore.description,
    operator_name: bookstore.operator_name,
    official_website: bookstore.official_website,
    contact_phone: bookstore.contact_phone,
    status: bookstore.status,
    established_at: bookstore.established_at,
    ...(bookstore.version !== undefined ? { version: bookstore.version } : {}),
    ...(bookstore.updated_at !== undefined ? { updated_at: bookstore.updated_at } : {}),
    locations: structuredClone(bookstore.locations),
    categories: [...bookstore.categories],
    opening_hours: structuredClone(bookstore.opening_hours),
    ...overrides,
  };
}

export function makeImportBatch(records: ImportBookstoreRecord[] = [makeImportRecord()]): {
  schema_version: string;
  source: string;
  generated_at: string;
  records: ImportBookstoreRecord[];
} {
  return {
    schema_version: '1.0.0',
    source: 'unit-test',
    generated_at: '2026-12-31T00:00:00.000Z',
    records,
  };
}
