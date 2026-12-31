/**
 * Controlled dictionaries shared by the database snapshots, data tools and web UI.
 * The SQL enum types in supabase/migrations/20261231000100_domain_types.sql and
 * data/dictionaries/*.json must stay in sync with these lists (guarded by tests).
 */

export const SNAPSHOT_SCHEMA_VERSION = '1.0.0' as const;

export const APP_ROLES = ['MEMBER', 'MODERATOR', 'ADMIN'] as const;

export const BOOKSTORE_STATUSES = [
  'OPEN',
  'TEMPORARILY_CLOSED',
  'MOVED',
  'PERMANENTLY_CLOSED',
  'UNKNOWN',
] as const;

export const DISTRICTS = [
  { code: 'CENTRAL_AND_WESTERN', name_zh: '中西區', name_en: 'Central and Western District' },
  { code: 'WAN_CHAI', name_zh: '灣仔區', name_en: 'Wan Chai District' },
  { code: 'EASTERN', name_zh: '東區', name_en: 'Eastern District' },
  { code: 'SOUTHERN', name_zh: '南區', name_en: 'Southern District' },
  { code: 'YAU_TSIM_MONG', name_zh: '油尖旺區', name_en: 'Yau Tsim Mong District' },
  { code: 'SHAM_SHUIPO', name_zh: '深水埗區', name_en: 'Sham Shui Po District' },
  { code: 'KOWLOON_CITY', name_zh: '九龍城區', name_en: 'Kowloon City District' },
  { code: 'WONG_TAI_SIN', name_zh: '黃大仙區', name_en: 'Wong Tai Sin District' },
  { code: 'KWUN_TONG', name_zh: '觀塘區', name_en: 'Kwun Tong District' },
  { code: 'KWAI_TSING', name_zh: '葵青區', name_en: 'Kwai Tsing District' },
  { code: 'TSUEN_WAN', name_zh: '荃灣區', name_en: 'Tsuen Wan District' },
  { code: 'TUEN_MUN', name_zh: '屯門區', name_en: 'Tuen Mun District' },
  { code: 'YUEN_LONG', name_zh: '元朗區', name_en: 'Yuen Long District' },
  { code: 'NORTH', name_zh: '北區', name_en: 'North District' },
  { code: 'TAI_PO', name_zh: '大埔區', name_en: 'Tai Po District' },
  { code: 'SHA_TIN', name_zh: '沙田區', name_en: 'Sha Tin District' },
  { code: 'SAI_KUNG', name_zh: '西貢區', name_en: 'Sai Kung District' },
  { code: 'ISLANDS', name_zh: '離島區', name_en: 'Islands District' },
] as const;

export const CATEGORIES = [
  { code: 'GENERAL', name_zh: '綜合書店', name_en: 'General Bookstore', sort_order: 10 },
  {
    code: 'INDEPENDENT',
    name_zh: '獨立書店',
    name_en: 'Independent Bookstore',
    sort_order: 20,
  },
  { code: 'SECOND_HAND', name_zh: '二手書店', name_en: 'Second-hand Bookstore', sort_order: 30 },
  {
    code: 'FOREIGN_LANGUAGE',
    name_zh: '外文書店',
    name_en: 'Foreign-language Bookstore',
    sort_order: 40,
  },
  { code: 'ACADEMIC', name_zh: '學術書店', name_en: 'Academic Bookstore', sort_order: 50 },
  { code: 'ART_DESIGN', name_zh: '藝術設計', name_en: 'Art & Design', sort_order: 60 },
  { code: 'PHOTOGRAPHY', name_zh: '攝影', name_en: 'Photography', sort_order: 70 },
  { code: 'CHILDREN', name_zh: '兒童書店', name_en: "Children's Bookstore", sort_order: 80 },
  { code: 'COMIC', name_zh: '漫畫店', name_en: 'Comics', sort_order: 90 },
  { code: 'RELIGIOUS', name_zh: '宗教書店', name_en: 'Religious Bookstore', sort_order: 100 },
  { code: 'RARE_BOOKS', name_zh: '珍稀古籍', name_en: 'Rare Books', sort_order: 110 },
  {
    code: 'USED_COLLECTIBLES',
    name_zh: '舊物收藏',
    name_en: 'Used & Collectibles',
    sort_order: 120,
  },
  {
    code: 'ONLINE_WITH_PHYSICAL_STORE',
    name_zh: '線上線下書店',
    name_en: 'Online with Physical Store',
    sort_order: 130,
  },
] as const;

export const CONTRIBUTION_TYPES = [
  'NEW_BOOKSTORE',
  'UPDATE_BOOKSTORE',
  'ADD_LOCATION',
  'UPDATE_LOCATION',
  'ADD_IMAGE',
  'REPORT_ERROR',
] as const;

export const CONTRIBUTION_STATUSES = [
  'PENDING',
  'IN_REVIEW',
  'APPROVED',
  'REJECTED',
  'NEEDS_REVISION',
] as const;

export const IMAGE_TYPES = [
  'EXTERIOR',
  'INTERIOR',
  'SHELVES',
  'SIGNAGE',
  'BOOK_COLLECTION',
  'OTHER',
] as const;

export const IMAGE_SOURCE_TYPES = [
  'USER_UPLOAD',
  'ADMIN_UPLOAD',
  'OFFICIAL_WEBSITE',
  'SOCIAL_MEDIA',
  'OTHER',
] as const;

export const COPYRIGHT_STATUSES = [
  'PENDING',
  'AUTHORIZED',
  'PUBLIC_DOMAIN',
  'LICENSED',
  'REJECTED',
  'UNKNOWN',
] as const;

export const PUBLIC_DISPLAY_COPYRIGHT_STATUSES = [
  'AUTHORIZED',
  'PUBLIC_DOMAIN',
  'LICENSED',
] as const;

export const IMAGE_REVIEW_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;

export const DATA_SOURCE_TYPES = [
  'OFFICIAL_WEBSITE',
  'SOCIAL_MEDIA',
  'GOVERNMENT_REGISTRY',
  'PUBLICATION',
  'FIELD_VISIT',
  'COMMUNITY_SUBMISSION',
  'BULK_IMPORT',
  'OTHER',
] as const;

export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

/** Database-enforced Hong Kong coordinate check (inclusive). */
export const HK_COORDINATE_BOUNDS = {
  minLatitude: 18.0,
  maxLatitude: 22.6,
  minLongitude: 113.8,
  maxLongitude: 114.5,
} as const;

/** Visual centre used by the Stage 1 Leaflet overview before markers are added. */
export const HK_MAP_CENTER = { latitude: 22.3193, longitude: 114.1694, zoom: 11 } as const;

export const IMAGE_LIMITS = {
  maxBytes: 5 * 1024 * 1024,
  mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/avif'] as const,
  extensions: ['jpg', 'jpeg', 'png', 'webp', 'avif'] as const,
  buckets: {
    pending: 'bookstore-pending',
    public: 'bookstore-public',
  },
} as const;

/** Fixed namespace for deterministic, stable UUIDs generated for CSV imports. */
export const ATLAS_UUID_NAMESPACE = '7c1e3a52-9b4d-4f3e-8a61-2d5c7e9f0b14' as const;

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const DISTRICT_CODES = DISTRICTS.map((district) => district.code);
export const CATEGORY_CODES = CATEGORIES.map((category) => category.code);

export const DISTRICT_LABELS: Record<(typeof DISTRICTS)[number]['code'], string> =
  Object.fromEntries(DISTRICTS.map((district) => [district.code, district.name_zh])) as Record<
    (typeof DISTRICTS)[number]['code'],
    string
  >;

export const CATEGORY_LABELS: Record<(typeof CATEGORIES)[number]['code'], string> =
  Object.fromEntries(CATEGORIES.map((category) => [category.code, category.name_zh])) as Record<
    (typeof CATEGORIES)[number]['code'],
    string
  >;

export const BOOKSTORE_STATUS_LABELS: Record<(typeof BOOKSTORE_STATUSES)[number], string> = {
  OPEN: '營業中',
  TEMPORARILY_CLOSED: '暫時休業',
  MOVED: '已搬遷',
  PERMANENTLY_CLOSED: '已結業',
  UNKNOWN: '狀態待確認',
};

export const CONTRIBUTION_TYPE_LABELS: Record<(typeof CONTRIBUTION_TYPES)[number], string> = {
  NEW_BOOKSTORE: '新增書店',
  UPDATE_BOOKSTORE: '更新書店資料',
  ADD_LOCATION: '新增門店',
  UPDATE_LOCATION: '更新門店位置',
  ADD_IMAGE: '新增門店照片',
  REPORT_ERROR: '回報資料錯誤',
};

export const CONTRIBUTION_STATUS_LABELS: Record<(typeof CONTRIBUTION_STATUSES)[number], string> = {
  PENDING: '待審核',
  IN_REVIEW: '審核中',
  APPROVED: '已通過',
  REJECTED: '已退回',
  NEEDS_REVISION: '需要修訂',
};

// ---------------------------------------------------------------------------
// Stage 2: GitHub-native submission & moderation workflow
// ---------------------------------------------------------------------------

/** Public repository that hosts the authoritative JSON data and review flow. */
export const GITHUB_REPOSITORY = 'VANsMAN-BBS/hk-bookstore-atlas' as const;
export const GITHUB_REPOSITORY_URL = `https://github.com/${GITHUB_REPOSITORY}` as const;

/** Public entry points for submitting data through GitHub Issue Forms. */
export const GITHUB_SUBMISSION_URLS = {
  chooser: `${GITHUB_REPOSITORY_URL}/issues/new/choose`,
  newBookstore: `${GITHUB_REPOSITORY_URL}/issues/new?template=new-bookstore.yml`,
  updateBookstore: `${GITHUB_REPOSITORY_URL}/issues/new?template=update-bookstore.yml`,
  issues: `${GITHUB_REPOSITORY_URL}/issues`,
  contributing: `${GITHUB_REPOSITORY_URL}/blob/main/CONTRIBUTING.md`,
} as const;

/** The complete Stage 2 label taxonomy (issue forms and workflows rely on it). */
export const SUBMISSION_LABELS = {
  submissionNew: 'submission:new',
  submissionUpdate: 'submission:update',
  reviewPending: 'review:pending',
  reviewNeedsInfo: 'review:needs-info',
  reviewApproved: 'review:approved',
  reviewRejected: 'review:rejected',
  validationPassed: 'validation:passed',
  validationFailed: 'validation:failed',
  duplicateSuspected: 'duplicate:suspected',
  syncPending: 'sync:pending',
} as const;

export const SUBMISSION_LABEL_NAMES = [
  SUBMISSION_LABELS.submissionNew,
  SUBMISSION_LABELS.submissionUpdate,
  SUBMISSION_LABELS.reviewPending,
  SUBMISSION_LABELS.reviewNeedsInfo,
  SUBMISSION_LABELS.reviewApproved,
  SUBMISSION_LABELS.reviewRejected,
  SUBMISSION_LABELS.validationPassed,
  SUBMISSION_LABELS.validationFailed,
  SUBMISSION_LABELS.duplicateSuspected,
  SUBMISSION_LABELS.syncPending,
] as const;

export type SubmissionLabel = (typeof SUBMISSION_LABEL_NAMES)[number];
