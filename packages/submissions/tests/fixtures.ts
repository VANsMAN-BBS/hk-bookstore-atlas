import type { BookstoreSnapshot, SnapshotBookstore } from '@hkb/shared';
import { canonicalStringify, sha256Tagged } from '@hkb/data-tools';
import {
  CATEGORY_OPTIONS,
  CHANGE_TYPE_OPTIONS,
  DISTRICT_OPTIONS,
  FORM_TEMPLATES,
  MODIFIED_FIELD_OPTIONS,
  VERIFICATION_OPTIONS,
  type FormOptionSpec,
  type SubmissionTemplate,
} from '../src/forms';

const OPTION_LISTS: Record<string, readonly FormOptionSpec[]> = {
  district: DISTRICT_OPTIONS,
  categories: CATEGORY_OPTIONS,
  verification: VERIFICATION_OPTIONS,
  change_types: CHANGE_TYPE_OPTIONS,
  modified_fields: MODIFIED_FIELD_OPTIONS,
};

export function optionLabels(fieldId: string, codes: string[]): string[] {
  const options = OPTION_LISTS[fieldId] ?? [];
  return codes.map((code) => options.find((option) => option.value === code)?.label ?? code);
}

export interface IssueInput {
  text?: Record<string, string>;
  options?: Record<string, string[]>;
  omit?: string[];
}

/** Render an Issue Form body exactly like GitHub does (headings + values). */
export function renderIssueBody(template: SubmissionTemplate, input: IssueInput = {}): string {
  const spec = FORM_TEMPLATES[template];
  const omit = new Set(input.omit ?? []);
  const parts: string[] = [];
  for (const field of spec.fields) {
    if (omit.has(field.id)) continue;
    let content = '_No response_';
    if (field.kind === 'checkboxes') {
      const selected = input.options?.[field.id] ?? [];
      if (selected.length > 0) {
        content = selected.map((label) => `- [X] ${label}`).join('\n');
      }
    } else {
      const value = (input.text?.[field.id] ?? '').trim();
      if (value) content = value;
    }
    parts.push(`### ${field.label}\n\n${content}`);
  }
  return `${parts.join('\n\n')}\n`;
}

export function newSubmissionInput(overrides: IssueInput = {}): IssueInput {
  return {
    text: {
      name_zh: '田園書屋',
      name_en: 'Garden Bookshop',
      name_original: '田園書店（舊名）',
      address: '香港中環皇后大道中 100 號 1 樓',
      district: optionLabels('district', ['CENTRAL_AND_WESTERN'])[0] ?? '',
      coordinates: '22.2819, 114.1582',
      official_website: 'https://garden-bookshop.example.test/',
      social_links: 'https://www.instagram.com/gardenbookshop',
      contact_phone: '+852 2123 4567',
      opening_hours: '星期一至五 10:00-19:00\n星期六 10:00-18:00\n星期日休息',
      description: '一間位於中環的示例書店，只用作自動化測試資料。',
      images: '',
      sources: '書店官方網站及實地到訪觀察：https://garden-bookshop.example.test/about',
      notes: '',
      ...overrides.text,
    },
    options: {
      categories: optionLabels('categories', ['INDEPENDENT', 'SECOND_HAND']),
      verification: optionLabels('verification', ['OFFICIAL_WEBSITE', 'FIELD_VISIT']),
      ...overrides.options,
    },
    omit: overrides.omit,
  };
}

export function fixedBookstore(): SnapshotBookstore {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    slug: 'sample-bookshop',
    name_zh: '示例書店',
    name_en: 'Sample Bookshop',
    name_original: null,
    description: '原有簡介',
    operator_name: '示例營運者',
    official_website: 'https://sample-bookshop.example.test/',
    contact_phone: '+852 2000 0001',
    status: 'OPEN',
    established_at: '2018-06-01',
    verified_at: '2026-12-01T00:00:00.000Z',
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
    version: 2,
    locations: [
      {
        id: '22222222-2222-4222-8222-222222222221',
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
        id: '22222222-2222-4222-8222-222222222222',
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
        id: '33333333-3333-4333-8333-333333333331',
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
    ],
    images: [
      {
        id: '44444444-4444-4444-8444-444444444441',
        location_id: '22222222-2222-4222-8222-222222222221',
        image_type: 'EXTERIOR',
        storage_path:
          '11111111-1111-4111-8111-111111111111/44444444-4444-4444-8444-444444444441/storefront.jpg',
        source_type: 'ADMIN_UPLOAD',
        source_url: null,
        copyright_status: 'AUTHORIZED',
        caption: '示例門面',
        alt_text_zh: '示例書店門面',
        alt_text_en: 'Sample Bookshop storefront',
        attribution: '示例',
        license_note: '示例授權',
        is_cover: true,
        created_at: '2026-12-01T00:00:00.000Z',
      },
    ],
    sources: [
      {
        id: '55555555-5555-4555-8555-555555555551',
        location_id: null,
        field_name: '*',
        source_type: 'FIELD_VISIT',
        source_url: 'https://sample-bookshop.example.test/source',
        source_title: '原有來源',
        publisher: 'Fixture',
        collected_at: '2026-11-20T00:00:00.000Z',
        verified_at: '2026-12-01T00:00:00.000Z',
        trust_level: 5,
        notes: null,
      },
    ],
  };
}

export function makeSnapshot(
  bookstores: SnapshotBookstore[] = [fixedBookstore()],
): BookstoreSnapshot {
  return {
    schema_version: '1.0.0',
    data_version: '2026.12.31.0',
    generated_at: '2026-12-31T00:00:00.000Z',
    generator: 'hk-bookstore-atlas data-tools/0.1.0',
    content_hash: sha256Tagged(canonicalStringify(bookstores)),
    bookstores,
  };
}

export function emptySnapshot(): BookstoreSnapshot {
  return makeSnapshot([]);
}
