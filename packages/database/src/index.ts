/**
 * Hand-maintained row types mirroring supabase/migrations. These are the
 * contract used by the web data-access services; SQL migrations remain the
 * source of truth and tests verify the behaviour against real PostgreSQL.
 */
import type {
  AppRole,
  BookstoreStatus,
  CategoryCode,
  ContributionStatus,
  ContributionType,
  CopyrightStatus,
  DataSourceType,
  DistrictCode,
  ImageReviewStatus,
  ImageSourceType,
  ImageType,
} from '@hkb/shared';

export const DATABASE_TABLES = [
  'profiles',
  'bookstores',
  'bookstore_locations',
  'categories',
  'bookstore_categories',
  'opening_hours',
  'bookstore_images',
  'data_sources',
  'contributions',
  'audit_logs',
] as const;

export type DatabaseTable = (typeof DATABASE_TABLES)[number];

export interface ProfileRow {
  id: string;
  display_name: string;
  avatar_url: string | null;
  role: AppRole;
  created_at: string;
  updated_at: string;
}

export interface BookstoreRow {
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
  created_at: string;
  updated_at: string;
  verified_at: string | null;
  version: number;
}

export interface BookstoreLocationRow {
  id: string;
  bookstore_id: string;
  branch_name: string | null;
  district: DistrictCode;
  address_zh: string | null;
  address_en: string | null;
  latitude: number;
  longitude: number;
  google_maps_place_id: string | null;
  location_note: string | null;
  is_primary: boolean;
  created_at: string;
  updated_at: string;
}

export interface CategoryRow {
  id: string;
  code: CategoryCode;
  name_zh: string;
  name_en: string;
  description: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface BookstoreCategoryRow {
  bookstore_id: string;
  category_id: string;
  created_at: string;
}

export interface OpeningHoursRow {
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
  created_at: string;
  updated_at: string;
}

export interface BookstoreImageRow {
  id: string;
  bookstore_id: string;
  location_id: string | null;
  contribution_id: string | null;
  storage_bucket: 'bookstore-pending' | 'bookstore-public';
  storage_path: string;
  image_type: ImageType;
  source_type: ImageSourceType;
  source_url: string | null;
  copyright_status: CopyrightStatus;
  review_status: ImageReviewStatus;
  is_public: boolean;
  is_cover: boolean;
  caption: string | null;
  alt_text_zh: string | null;
  alt_text_en: string | null;
  attribution: string | null;
  license_note: string | null;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  sha256: string | null;
  uploaded_by: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DataSourceRow {
  id: string;
  bookstore_id: string;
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
  contribution_id: string | null;
  created_by: string | null;
  created_at: string;
}

export interface ContributionRow {
  id: string;
  contribution_type: ContributionType;
  submitted_by: string;
  target_bookstore_id: string | null;
  target_location_id: string | null;
  payload: Record<string, unknown>;
  status: ContributionStatus;
  reviewer_id: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuditLogRow {
  id: number;
  table_name: string;
  record_id: string | null;
  action: 'INSERT' | 'UPDATE' | 'DELETE';
  actor_id: string | null;
  actor_role: string;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  changed_fields: string[] | null;
  contribution_id: string | null;
  occurred_at: string;
}
