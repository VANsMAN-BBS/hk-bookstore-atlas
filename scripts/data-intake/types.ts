import type { CategoryCode, DistrictCode } from '@hkb/shared';

export type SourceType = 'personal_text' | 'network_text' | 'image_screenshot';
export type DuplicateStatus =
  | 'UNREVIEWED'
  | 'LIKELY_DUPLICATE'
  | 'CONFIRMED_DUPLICATE'
  | 'DISTINCT_BRANCH'
  | 'RELATED_ENTITY'
  | 'UNRESOLVED'
  | 'MERGED';

export type OperatingStatus =
  '' | 'OPEN' | 'TEMPORARILY_CLOSED' | 'PERMANENTLY_CLOSED' | 'MOVED' | 'UNKNOWN';

export interface SourceFileInventoryRow {
  source_file_id: string;
  file_path: string;
  file_name: string;
  file_type: string;
  file_size: number;
  encoding: string;
  extracted_items: number;
  parse_status: string;
  notes: string;
}

export interface SourceRecordInput {
  source_file_id: string;
  source_file: string;
  source_type: SourceType;
  original_name: string;
  raw_name?: string;
  name_override?: string;
  region_text?: string | null;
  district?: DistrictCode | null;
  original_address?: string | null;
  original_description?: string | null;
  original_hours?: string | null;
  extracted_text: string;
  source_context: string;
  status_hint?: OperatingStatus;
  category_hints?: CategoryCode[];
  entity_hint?: string;
  bucket?: string;
  star?: boolean;
  notes?: string;
  extracted_by?: string;
}

export interface RawRecord extends SourceRecordInput {
  rowIndex: number;
  raw_id: string;
  features: NameFeatures;
  status_hint: OperatingStatus;
  status_note: string;
}

export interface NameFeatures {
  displayRaw: string;
  zhFull: string;
  zhCore: string;
  zhRuns: string[];
  enFull: string;
  enTokens: string[];
  latinLeading: string;
  latinTrailing: string;
}

export interface IntakeSourceRow {
  source_id: string;
  source_file: string;
  source_file_id: string;
  source_type: string;
  source_url: string;
  original_name: string;
  original_address: string;
  original_description: string;
  extracted_text: string;
  collected_at: string;
  parse_status: string;
  related_intake_id: string;
  notes: string;
  region: string;
  original_hours: string;
  status_hint: string;
}

export interface DuplicateReviewRow {
  candidate_group_id: string;
  record_a: string;
  record_b: string;
  match_reason: string;
  match_score: number;
  conflicting_fields: string;
  suggested_action: string;
  review_status: string;
  reviewer_notes: string;
  raw_a: string;
  raw_b: string;
  intake_a: string;
  intake_b: string;
  candidate_status: DuplicateStatus;
}

export interface IntakeMasterRow {
  intake_id: string;
  bookstore_id: string;
  brand_id: string;
  name_zh: string;
  name_en: string;
  aliases: string;
  district: string;
  address: string;
  latitude: string;
  longitude: string;
  phone: string;
  website: string;
  instagram: string;
  facebook: string;
  category: string;
  description: string;
  specialties: string;
  branch_name: string;
  operating_status: string;
  business_hours: string;
  entity_type: string;
  verification_status: string;
  duplicate_status: string;
  image_folder: string;
  source_count: number;
  source_refs: string;
  last_verified_at: string;
  notes: string;
  submission_status: string;
  raw_ids: string[];
  region_text: string;
}

export interface IntakeChangeRow {
  intake_id: string;
  change_time: string;
  changed_field: string;
  old_value: string;
  new_value: string;
  change_reason: string;
  change_source: string;
  operator: string;
  review_status: string;
}

export interface SubmissionQueueRow {
  intake_id: string;
  name_zh: string;
  readiness_status: string;
  missing_required_fields: string;
  unresolved_conflicts: string;
  image_status: string;
  target_operation: string;
  submission_notes: string;
  last_exported_at: string;
}

export interface IntakeDataset {
  generated_at: string;
  source_root_label: string;
  files: SourceFileInventoryRow[];
  rawRecords: RawRecord[];
  sources: IntakeSourceRow[];
  masters: IntakeMasterRow[];
  duplicates: DuplicateReviewRow[];
  submissionQueue: SubmissionQueueRow[];
  changeLog: IntakeChangeRow[];
  stats: Record<string, number>;
}

export interface ImageManifestEntry {
  image_id: string;
  intake_id: string;
  bookstore_id: string;
  file_path: string;
  original_filename: string;
  file_hash: string;
  file_size: number;
  mime_type: string;
  image_category: string;
  source: string;
  photographer: string;
  collected_at: string;
  copyright_status: string;
  permission_status: string;
  review_status: string;
  upload_status: string;
  storage_path: string;
}
