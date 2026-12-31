import { CATEGORIES, DISTRICTS, SUBMISSION_LABELS } from '@hkb/shared';

/**
 * Canonical field specifications for the two GitHub Issue Forms.
 *
 * The YAML templates in `.github/ISSUE_TEMPLATE/` and the parser in this
 * package must agree on field labels and option labels. Tests parse the real
 * YAML files and compare them with these constants, so a template edit that is
 * not reflected here fails CI.
 */
export type SubmissionTemplate = 'new-bookstore' | 'update-bookstore';

export interface FormFieldSpec {
  id: string;
  label: string;
  kind: 'input' | 'textarea' | 'dropdown' | 'checkboxes';
  required: boolean;
}

export interface FormOptionSpec {
  value: string;
  label: string;
}

export interface FormTemplateSpec {
  template: SubmissionTemplate;
  fileName: string;
  name: string;
  description: string;
  titlePrefix: string;
  labels: readonly string[];
  fields: readonly FormFieldSpec[];
}

export function optionLabel(nameZh: string, code: string): string {
  return `${nameZh}（${code}）`;
}

export const DISTRICT_OPTIONS: readonly FormOptionSpec[] = DISTRICTS.map((district) => ({
  value: district.code,
  label: optionLabel(district.name_zh, district.code),
}));

export const CATEGORY_OPTIONS: readonly FormOptionSpec[] = CATEGORIES.map((category) => ({
  value: category.code,
  label: optionLabel(category.name_zh, category.code),
}));

export const VERIFICATION_OPTIONS: readonly FormOptionSpec[] = [
  { value: 'OFFICIAL_WEBSITE', label: '官方網站或官方頁面' },
  { value: 'SOCIAL_MEDIA', label: '官方社交媒體帳號' },
  { value: 'GOVERNMENT_REGISTRY', label: '政府或機構登記資料' },
  { value: 'PUBLICATION', label: '公開出版物或新聞報導' },
  { value: 'FIELD_VISIT', label: '實地到訪' },
  { value: 'OTHER', label: '其他（請於補充說明註明）' },
];

export const CHANGE_TYPE_OPTIONS: readonly FormOptionSpec[] = [
  { value: 'BASIC_INFO', label: '基礎信息修正' },
  { value: 'ADDRESS_CHANGE', label: '地址變更' },
  { value: 'HOURS_CHANGE', label: '營業時間變更' },
  { value: 'CATEGORIES_CHANGE', label: '經營類別變更' },
  { value: 'RELOCATION', label: '門店搬遷' },
  { value: 'ADD_LOCATION', label: '新增門店' },
  { value: 'CLOSE_LOCATION', label: '門店關閉' },
  { value: 'IMAGE_UPDATE', label: '圖片更新' },
  { value: 'DESCRIPTION_UPDATE', label: '書店介紹更新' },
  { value: 'OTHER', label: '其他' },
];

export const MODIFIED_FIELD_OPTIONS: readonly FormOptionSpec[] = [
  { value: 'NAME', label: '名稱（name_zh / name_en / name_original）' },
  { value: 'DESCRIPTION', label: '書店介紹（description）' },
  { value: 'OPERATOR', label: '營運者（operator_name）' },
  { value: 'OFFICIAL_WEBSITE', label: '官方網站（official_website）' },
  { value: 'CONTACT_PHONE', label: '聯絡電話（contact_phone）' },
  { value: 'STATUS', label: '營業狀態（status）' },
  {
    value: 'LOCATION',
    label:
      '地址／門店資料（district / branch_name / address_zh / address_en / coordinates / new_*）',
  },
  { value: 'OPENING_HOURS', label: '營業時間（opening_hours）' },
  { value: 'CATEGORIES', label: '經營類別（categories）' },
  { value: 'IMAGES', label: '書店圖片（僅登記待審核資料，不改正式 images）' },
];

export const NEW_BOOKSTORE_TEMPLATE: FormTemplateSpec = {
  template: 'new-bookstore',
  fileName: 'new-bookstore.yml',
  name: '新增書店',
  description: '提交一間尚未收錄於香港書店圖譜的實體書店（公開提交，經自動預檢及人工審核）。',
  titlePrefix: '[新書店] ',
  labels: [SUBMISSION_LABELS.submissionNew, SUBMISSION_LABELS.reviewPending],
  fields: [
    { id: 'name_zh', label: '書店中文名稱', kind: 'input', required: true },
    { id: 'name_en', label: '書店英文名稱', kind: 'input', required: false },
    { id: 'name_original', label: '其他名稱', kind: 'input', required: false },
    { id: 'address', label: '書店地址', kind: 'textarea', required: true },
    { id: 'district', label: '所屬香港地區', kind: 'dropdown', required: true },
    { id: 'categories', label: '經營類別', kind: 'checkboxes', required: true },
    { id: 'coordinates', label: '位置座標（緯度, 經度）', kind: 'input', required: true },
    { id: 'official_website', label: '官方網站', kind: 'input', required: false },
    { id: 'social_links', label: 'Instagram / Facebook', kind: 'textarea', required: false },
    { id: 'contact_phone', label: '聯絡電話', kind: 'input', required: false },
    { id: 'opening_hours', label: '營業時間', kind: 'textarea', required: false },
    { id: 'description', label: '書店介紹', kind: 'textarea', required: false },
    { id: 'images', label: '圖片附件', kind: 'textarea', required: false },
    { id: 'sources', label: '信息來源', kind: 'textarea', required: true },
    { id: 'verification', label: '信息核實方式', kind: 'checkboxes', required: true },
    { id: 'notes', label: '補充說明', kind: 'textarea', required: false },
  ],
};

export const UPDATE_BOOKSTORE_TEMPLATE: FormTemplateSpec = {
  template: 'update-bookstore',
  fileName: 'update-bookstore.yml',
  name: '更新書店資料',
  description: '更正或補充一間已收錄書店的資料（公開提交，經自動預檢及人工審核）。',
  titlePrefix: '[更新書店] ',
  labels: [SUBMISSION_LABELS.submissionUpdate, SUBMISSION_LABELS.reviewPending],
  fields: [
    { id: 'bookstore_name', label: '書店名稱', kind: 'input', required: true },
    { id: 'bookstore_ref', label: '書店詳情頁連結或 Bookstore ID', kind: 'input', required: true },
    { id: 'change_types', label: '修改類型', kind: 'checkboxes', required: true },
    { id: 'modified_fields', label: '需要修改的欄位', kind: 'checkboxes', required: true },
    { id: 'current_info', label: '當前信息', kind: 'textarea', required: false },
    { id: 'proposed_changes', label: '建議修改後的內容', kind: 'textarea', required: false },
    { id: 'reason', label: '修改原因', kind: 'textarea', required: true },
    { id: 'sources', label: '信息來源', kind: 'textarea', required: true },
    { id: 'images', label: '圖片附件', kind: 'textarea', required: false },
    { id: 'notes', label: '補充說明', kind: 'textarea', required: false },
  ],
};

export const FORM_TEMPLATES: Record<SubmissionTemplate, FormTemplateSpec> = {
  'new-bookstore': NEW_BOOKSTORE_TEMPLATE,
  'update-bookstore': UPDATE_BOOKSTORE_TEMPLATE,
};

export const FORM_SPECS: readonly FormTemplateSpec[] = [
  NEW_BOOKSTORE_TEMPLATE,
  UPDATE_BOOKSTORE_TEMPLATE,
];

/** Verification method codes accepted by the validation layer. */
export const VERIFICATION_METHOD_CODES = VERIFICATION_OPTIONS.map((option) => option.value);
/** Modification type codes accepted by the update form. */
export const CHANGE_TYPE_CODES = CHANGE_TYPE_OPTIONS.map((option) => option.value);
/** Declared "field being modified" groups accepted by the update form. */
export const MODIFIED_FIELD_CODES = MODIFIED_FIELD_OPTIONS.map((option) => option.value);

export type VerificationMethodCode = (typeof VERIFICATION_OPTIONS)[number]['value'];
export type ChangeTypeCode = (typeof CHANGE_TYPE_OPTIONS)[number]['value'];
export type ModifiedFieldCode = (typeof MODIFIED_FIELD_OPTIONS)[number]['value'];

/**
 * Fields that may be changed through `proposed_changes` lines (`key: value`).
 * Each key maps to the `需要修改的欄位` group that must be ticked as well.
 */
export const UPDATE_FIELD_GROUPS: Record<string, ModifiedFieldCode> = {
  name_zh: 'NAME',
  name_en: 'NAME',
  name_original: 'NAME',
  description: 'DESCRIPTION',
  operator_name: 'OPERATOR',
  official_website: 'OFFICIAL_WEBSITE',
  contact_phone: 'CONTACT_PHONE',
  status: 'STATUS',
  district: 'LOCATION',
  branch_name: 'LOCATION',
  address_zh: 'LOCATION',
  address_en: 'LOCATION',
  coordinates: 'LOCATION',
  new_branch_name: 'LOCATION',
  new_district: 'LOCATION',
  new_address_zh: 'LOCATION',
  new_address_en: 'LOCATION',
  new_coordinates: 'LOCATION',
  opening_hours: 'OPENING_HOURS',
  categories: 'CATEGORIES',
};

export const UPDATE_FIELD_KEYS = Object.keys(UPDATE_FIELD_GROUPS);
