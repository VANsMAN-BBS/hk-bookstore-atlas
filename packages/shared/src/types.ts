import type {
  APP_ROLES,
  BOOKSTORE_STATUSES,
  CATEGORIES,
  CONTRIBUTION_STATUSES,
  CONTRIBUTION_TYPES,
  COPYRIGHT_STATUSES,
  DATA_SOURCE_TYPES,
  DISTRICTS,
  IMAGE_REVIEW_STATUSES,
  IMAGE_SOURCE_TYPES,
  IMAGE_TYPES,
  PUBLIC_DISPLAY_COPYRIGHT_STATUSES,
  WEEKDAYS,
} from './constants';

export type AppRole = (typeof APP_ROLES)[number];
export type BookstoreStatus = (typeof BOOKSTORE_STATUSES)[number];
export type DistrictCode = (typeof DISTRICTS)[number]['code'];
export type CategoryCode = (typeof CATEGORIES)[number]['code'];
export type ContributionType = (typeof CONTRIBUTION_TYPES)[number];
export type ContributionStatus = (typeof CONTRIBUTION_STATUSES)[number];
export type ImageType = (typeof IMAGE_TYPES)[number];
export type ImageSourceType = (typeof IMAGE_SOURCE_TYPES)[number];
export type CopyrightStatus = (typeof COPYRIGHT_STATUSES)[number];
export type PublicDisplayCopyrightStatus = (typeof PUBLIC_DISPLAY_COPYRIGHT_STATUSES)[number];
export type ImageReviewStatus = (typeof IMAGE_REVIEW_STATUSES)[number];
export type DataSourceType = (typeof DATA_SOURCE_TYPES)[number];
export type Weekday = (typeof WEEKDAYS)[number];

export interface SnapshotLocation {
  id: string;
  branch_name: string | null;
  district: DistrictCode;
  address_zh: string | null;
  address_en: string | null;
  latitude: number;
  longitude: number;
  google_maps_place_id: string | null;
  location_note: string | null;
  is_primary: boolean;
}

export interface SnapshotOpeningHours {
  id: string;
  location_id: string | null;
  day_of_week: Weekday | null;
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

export interface SnapshotImage {
  id: string;
  location_id: string | null;
  image_type: ImageType;
  storage_path: string;
  source_type: ImageSourceType;
  source_url: string | null;
  copyright_status: Exclude<CopyrightStatus, 'PENDING' | 'REJECTED'>;
  caption: string | null;
  alt_text_zh: string | null;
  alt_text_en: string | null;
  attribution: string | null;
  license_note: string | null;
  is_cover: boolean;
  created_at: string;
}

export interface SnapshotSource {
  id: string;
  location_id: string | null;
  field_name: string;
  source_type: DataSourceType;
  source_url: string | null;
  source_title: string | null;
  publisher: string | null;
  collected_at: string;
  verified_at: string | null;
  trust_level: number;
  notes: string | null;
}

export interface SnapshotBookstore {
  id: string;
  slug: string;
  name_zh: string | null;
  name_en: string | null;
  name_original: string | null;
  description: string | null;
  operator_name: string | null;
  official_website: string | null;
  contact_phone: string | null;
  status: BookstoreStatus;
  established_at: string | null;
  verified_at: string | null;
  created_at: string;
  updated_at: string;
  version: number;
  locations: SnapshotLocation[];
  categories: CategoryCode[];
  opening_hours: SnapshotOpeningHours[];
  images: SnapshotImage[];
  sources: SnapshotSource[];
}

export interface BookstoreSnapshot {
  schema_version: string;
  data_version: string;
  generated_at: string;
  generator: string;
  content_hash: string;
  bookstores: SnapshotBookstore[];
}

/**
 * Import records are the mutable part of a snapshot plus optional optimistic
 * concurrency pins. `version` and `updated_at` must match the database row
 * before an existing bookstore can be updated.
 */
export interface ImportBookstoreRecord {
  id: string;
  slug: string;
  name_zh: string | null;
  name_en: string | null;
  name_original: string | null;
  description: string | null;
  operator_name: string | null;
  official_website: string | null;
  contact_phone: string | null;
  status: BookstoreStatus;
  established_at: string | null;
  version?: number;
  updated_at?: string;
  locations: SnapshotLocation[];
  categories: CategoryCode[];
  opening_hours: SnapshotOpeningHours[];
}

export interface ImportBatch {
  schema_version: string;
  source?: string;
  generated_at?: string;
  records: ImportBookstoreRecord[];
}

export type ImportAction = 'create' | 'update';

export interface ImportPlanItem {
  action: ImportAction;
  id: string;
  slug: string;
  current_version: number | null;
  incoming_version: number | null;
  current_updated_at: string | null;
  incoming_updated_at: string | null;
}

export interface ImportIssue {
  code: string;
  message: string;
  path?: string;
  record_id?: string;
  record_slug?: string;
}

export interface ImportPlan {
  plan_id: string;
  format_version: 1;
  schema_version: string;
  data_version: string | null;
  created_at: string;
  source_fingerprint: string;
  summary: { create: number; update: number };
  items: ImportPlanItem[];
  conflicts: ImportIssue[];
  warnings: ImportIssue[];
}

export interface ImportExecutionResult {
  plan_id: string;
  applied: { create: number; update: number };
  bookstores: Array<{ id: string; slug: string; action: ImportAction; version: number | null }>;
}

export interface ImportPreviewResult {
  valid: boolean;
  errors: ImportIssue[];
  warnings: ImportIssue[];
  plan: ImportPlan | null;
}

export interface ValidationIssue {
  code: string;
  message: string;
  path?: string;
}
