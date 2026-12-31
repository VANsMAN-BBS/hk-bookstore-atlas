import {
  BOOKSTORE_STATUSES,
  CATEGORIES,
  CATEGORY_CODES,
  DISTRICT_CODES,
  type BookstoreSnapshot,
  type BookstoreStatus,
  type CategoryCode,
  type DistrictCode,
  type SnapshotBookstore,
} from '@hkb/shared';
import {
  CATEGORY_OPTIONS,
  CHANGE_TYPE_OPTIONS,
  DISTRICT_OPTIONS,
  MODIFIED_FIELD_OPTIONS,
  UPDATE_FIELD_GROUPS,
  VERIFICATION_OPTIONS,
  type ChangeTypeCode,
  type FormOptionSpec,
  type ModifiedFieldCode,
  type VerificationMethodCode,
} from './forms';
import { parseOpeningHoursText, type ParsedHoursRule } from './hours';
import { parseIssueFormBody, type ParsedIssueForm } from './issueBody';
import {
  cleanMultiline,
  cleanSingleLine,
  extractImageLinks,
  extractUrls,
  isValidPhone,
  normalizeUrl,
  parseCoordinatePair,
  type ImageLink,
} from './normalize';

export type IssueSeverity = 'error' | 'warning';

export interface SubmissionIssue {
  code: string;
  field: string;
  message: string;
  severity: IssueSeverity;
}

export const FIELD_LIMITS = {
  name_zh: 120,
  name_en: 120,
  name_original: 200,
  address: 400,
  official_website: 500,
  social_links: 800,
  contact_phone: 40,
  opening_hours: 800,
  description: 2000,
  images: 2000,
  sources: 2000,
  notes: 1000,
  proposed_changes: 2000,
  reason: 1000,
  current_info: 1500,
  bookstore_name: 160,
  bookstore_ref: 500,
} as const;

export interface PendingImageInfo {
  url: string;
  kind: ImageLink['kind'];
  host: string;
}

export interface NewBookstoreInput {
  name_zh: string;
  name_en: string | null;
  name_original: string | null;
  address: string;
  district: DistrictCode;
  categories: CategoryCode[];
  latitude: number;
  longitude: number;
  official_website: string | null;
  social_links: string[];
  contact_phone: string | null;
  opening_hours: ParsedHoursRule[];
  opening_hours_raw: string | null;
  description: string | null;
  pending_images: PendingImageInfo[];
  sources_text: string;
  source_urls: string[];
  verification_methods: VerificationMethodCode[];
  notes: string | null;
}

export interface UpdatePrimaryLocationChanges {
  district?: DistrictCode;
  branch_name?: string | null;
  address_zh?: string | null;
  address_en?: string | null;
  latitude?: number;
  longitude?: number;
}

export interface NewLocationInput {
  branch_name: string | null;
  district: DistrictCode;
  address_zh: string | null;
  address_en: string | null;
  latitude: number;
  longitude: number;
}

export interface UpdateBookstoreFields {
  name_zh?: string;
  name_en?: string | null;
  name_original?: string | null;
  description?: string | null;
  operator_name?: string | null;
  official_website?: string | null;
  contact_phone?: string | null;
  status?: BookstoreStatus;
  categories?: CategoryCode[];
  opening_hours?: ParsedHoursRule[];
  opening_hours_raw?: string | null;
  primary_location?: UpdatePrimaryLocationChanges;
}

export interface UpdateBookstoreInput {
  target: { id: string; slug: string; name: string };
  fields: UpdateBookstoreFields;
  new_location: NewLocationInput | null;
  change_types: ChangeTypeCode[];
  modified_fields: ModifiedFieldCode[];
  closing: boolean;
  relocation: boolean;
  pending_images: PendingImageInfo[];
  sources_text: string;
  source_urls: string[];
  verification_methods: VerificationMethodCode[];
  reason: string;
  current_info: string | null;
  notes: string | null;
}

export interface NewValidationResult {
  template: 'new-bookstore';
  valid: boolean;
  errors: SubmissionIssue[];
  warnings: SubmissionIssue[];
  normalized: NewBookstoreInput | null;
}

export interface UpdateValidationResult {
  template: 'update-bookstore';
  valid: boolean;
  errors: SubmissionIssue[];
  warnings: SubmissionIssue[];
  normalized: UpdateBookstoreInput | null;
}

export type SubmissionValidationResult = NewValidationResult | UpdateValidationResult;

class Collector {
  readonly issues: SubmissionIssue[] = [];

  error(code: string, field: string, message: string): void {
    this.issues.push({ code, field, message, severity: 'error' });
  }

  warn(code: string, field: string, message: string): void {
    this.issues.push({ code, field, message, severity: 'warning' });
  }

  get errors(): SubmissionIssue[] {
    return this.issues.filter((issue) => issue.severity === 'error');
  }

  get warnings(): SubmissionIssue[] {
    return this.issues.filter((issue) => issue.severity === 'warning');
  }
}

function checkLength(
  collector: Collector,
  field: string,
  label: string,
  value: string,
  max: number,
): void {
  if (value.length > max) {
    collector.error(
      'FIELD_TOO_LONG',
      field,
      `「${label}」超過 ${max} 字元上限（目前 ${value.length} 字元）。`,
    );
  }
}

/** Match selected option labels against a form option list. */
export function mapOptionLabels(
  selected: string[],
  options: readonly FormOptionSpec[],
): { values: string[]; unknown: string[] } {
  const values: string[] = [];
  const unknown: string[] = [];
  for (const raw of selected) {
    // NFKC normalisation may turn full-width punctuation in option labels into ASCII.
    const label = cleanSingleLine(raw);
    if (!label) continue;
    const exact = options.find((option) => cleanSingleLine(option.label) === label);
    if (exact) {
      if (!values.includes(exact.value)) values.push(exact.value);
      continue;
    }
    const codeInBrackets = /[（(]\s*([A-Za-z0-9_]+)\s*[）)]\s*$/.exec(label)?.[1]?.toUpperCase();
    const byCode = codeInBrackets
      ? options.find((option) => option.value.toUpperCase() === codeInBrackets)
      : undefined;
    if (byCode) {
      if (!values.includes(byCode.value)) values.push(byCode.value);
      continue;
    }
    const byPrefix = options.find((option) => {
      const optionLabel = cleanSingleLine(option.label);
      const optionName = optionLabel.replace(/[（(][^）)]*[）)]\s*$/, '').trim();
      return optionName.length > 0 && (label === optionName || label.startsWith(optionName));
    });
    if (byPrefix) {
      if (!values.includes(byPrefix.value)) values.push(byPrefix.value);
      continue;
    }
    if (options.some((option) => option.value.toUpperCase() === label.toUpperCase())) {
      const code = label.toUpperCase();
      if (!values.includes(code)) values.push(code);
      continue;
    }
    unknown.push(label);
  }
  return { values, unknown };
}

function resolveDistrict(raw: string): DistrictCode | null {
  const text = cleanSingleLine(raw);
  if (!text) return null;
  const { values } = mapOptionLabels([text], DISTRICT_OPTIONS);
  const value = values[0];
  return value && (DISTRICT_CODES as readonly string[]).includes(value)
    ? (value as DistrictCode)
    : null;
}

function sortCategories(values: string[]): CategoryCode[] {
  const unique = new Set(values);
  return CATEGORIES.map((category) => category.code)
    .filter((code) => unique.has(code))
    .map((code) => code as CategoryCode);
}

function parseCategoriesFromTokens(tokens: string[]): { codes: CategoryCode[]; unknown: string[] } {
  const codes: string[] = [];
  const unknown: string[] = [];
  for (const token of tokens) {
    const cleaned = cleanSingleLine(token);
    if (!cleaned) continue;
    const upper = cleaned.toUpperCase();
    if ((CATEGORY_CODES as readonly string[]).includes(upper)) {
      codes.push(upper);
      continue;
    }
    const { values, unknown: missing } = mapOptionLabels([cleaned], CATEGORY_OPTIONS);
    if (values[0]) codes.push(values[0]);
    else unknown.push(missing[0] ?? cleaned);
  }
  return { codes: sortCategories(codes), unknown };
}

function parseImageField(collector: Collector, raw: string, field = 'images'): PendingImageInfo[] {
  const text = cleanMultiline(raw);
  if (!text) return [];
  checkLength(collector, field, '圖片附件', text, FIELD_LIMITS.images);
  const { links, invalid } = extractImageLinks(text);
  for (const bad of invalid) {
    collector.error(
      'IMAGE_LINK_INVALID',
      field,
      `圖片連結「${bad.slice(0, 120)}」不是有效的 http(s) 圖片網址，已忽略。`,
    );
  }
  if (links.length === 0 && invalid.length === 0) {
    collector.error(
      'IMAGE_LINK_INVALID',
      field,
      '未能識別任何 http(s) 圖片或附件連結。請貼上 GitHub 上載後產生的連結或圖片 URL。',
    );
  }
  if (links.some((link) => link.kind === 'github_attachment')) {
    collector.warn(
      'IMAGE_ATTACHMENT_EPHEMERAL',
      field,
      'GitHub 附件連結（github.com/user-attachments 或 user-images.githubusercontent.com）屬臨時連結，只作待審核線索，不會成為正式圖片或永久 URL。',
    );
  }
  if (links.some((link) => link.kind === 'other_url')) {
    collector.warn(
      'IMAGE_LINK_UNVERIFIED',
      field,
      '部分連結沒有常見圖片副檔名，未能確認是否為圖片；只會作為待審核線索保留。',
    );
  }
  return links.map((link) => ({ url: link.url, kind: link.kind, host: link.host }));
}

function parseSourcesField(
  collector: Collector,
  raw: string,
  field = 'sources',
): { text: string; urls: string[] } {
  const text = cleanMultiline(raw);
  if (!text) {
    collector.error(
      'REQUIRED_FIELD',
      field,
      '缺少必填欄位「信息來源」：請提供至少一項可查證的依據。',
    );
    return { text: '', urls: [] };
  }
  checkLength(collector, field, '信息來源', text, FIELD_LIMITS.sources);
  const urls: string[] = [];
  for (const candidate of extractUrls(text)) {
    const normalized = normalizeUrl(candidate);
    if (!normalized.ok) {
      collector.error(
        'INVALID_URL',
        field,
        `信息來源中的網址「${candidate.slice(0, 120)}」格式無效。`,
      );
      continue;
    }
    if (!urls.includes(normalized.url)) urls.push(normalized.url);
  }
  return { text, urls };
}

function parseVerificationField(
  collector: Collector,
  selected: string[],
  required: boolean,
): VerificationMethodCode[] {
  const { values, unknown } = mapOptionLabels(selected, VERIFICATION_OPTIONS);
  if (required && selected.length === 0) {
    collector.error('REQUIRED_FIELD', 'verification', '缺少必填欄位「信息核實方式」。');
  }
  for (const label of unknown) {
    collector.error('INVALID_OPTION', 'verification', `信息核實方式「${label}」不在允許選項內。`);
  }
  return values as VerificationMethodCode[];
}

function parseSocialLinksField(collector: Collector, raw: string): string[] {
  const text = cleanMultiline(raw);
  if (!text) return [];
  checkLength(collector, 'social_links', 'Instagram / Facebook', text, FIELD_LIMITS.social_links);
  const urls: string[] = [];
  for (const candidate of extractUrls(text)) {
    const normalized = normalizeUrl(candidate);
    if (!normalized.ok) {
      collector.error(
        'INVALID_URL',
        'social_links',
        `社交媒體網址「${candidate.slice(0, 120)}」格式無效。`,
      );
      continue;
    }
    if (!urls.includes(normalized.url)) urls.push(normalized.url);
  }
  if (urls.length === 0) {
    collector.warn(
      'SOCIAL_LINKS_UNRECOGNIZED',
      'social_links',
      '「Instagram / Facebook」欄位沒有可識別的 http(s) 連結；只會保留在 Issue 原文，不會寫入正式資料。',
    );
  }
  return urls;
}

// ---------------------------------------------------------------------------
// New bookstore
// ---------------------------------------------------------------------------

export function validateNewSubmission(parsed: ParsedIssueForm): NewValidationResult {
  const collector = new Collector();
  const fields = parsed.fields;
  const checkboxes = parsed.checkboxes;

  const nameZh = cleanSingleLine(fields.name_zh ?? '');
  if (!nameZh) {
    collector.error('REQUIRED_FIELD', 'name_zh', '缺少必填欄位「書店中文名稱」。');
  }
  checkLength(collector, 'name_zh', '書店中文名稱', nameZh, FIELD_LIMITS.name_zh);

  const nameEn = cleanSingleLine(fields.name_en ?? '') || null;
  if (nameEn) checkLength(collector, 'name_en', '書店英文名稱', nameEn, FIELD_LIMITS.name_en);

  const nameOriginal = cleanSingleLine(fields.name_original ?? '') || null;
  if (nameOriginal) {
    checkLength(collector, 'name_original', '其他名稱', nameOriginal, FIELD_LIMITS.name_original);
  }

  const address = cleanSingleLine(fields.address ?? '');
  if (!address) {
    collector.error('REQUIRED_FIELD', 'address', '缺少必填欄位「書店地址」。');
  }
  checkLength(collector, 'address', '書店地址', address, FIELD_LIMITS.address);

  const rawDistrict = cleanSingleLine(fields.district ?? '');
  const district = resolveDistrict(rawDistrict);
  if (!rawDistrict) {
    collector.error('REQUIRED_FIELD', 'district', '缺少必填欄位「所屬香港地區」。');
  } else if (!district) {
    collector.error('INVALID_DISTRICT', 'district', `「${rawDistrict}」不是有效的香港十八區選項。`);
  }

  const categorySelection = checkboxes.categories ?? [];
  const mappedCategories = mapOptionLabels(categorySelection, CATEGORY_OPTIONS);
  if (categorySelection.length === 0) {
    collector.error('REQUIRED_FIELD', 'categories', '缺少必填欄位「經營類別」，請至少選一項。');
  }
  for (const label of mappedCategories.unknown) {
    collector.error('INVALID_CATEGORY', 'categories', `經營類別「${label}」不在受控類別清單內。`);
  }
  const categories = sortCategories(mappedCategories.values);
  if (
    categorySelection.length > 0 &&
    categories.length === 0 &&
    mappedCategories.unknown.length === 0
  ) {
    collector.error('REQUIRED_FIELD', 'categories', '請至少選擇一個有效的經營類別。');
  }

  const rawCoordinates = cleanSingleLine(fields.coordinates ?? '');
  const coordinates = parseCoordinatePair(rawCoordinates);
  if (!rawCoordinates) {
    collector.error('REQUIRED_FIELD', 'coordinates', '缺少必填欄位「位置座標（緯度, 經度）」。');
  } else if (!coordinates.ok) {
    collector.error(
      coordinates.reason === 'COORDINATES_OUT_OF_BOUNDS'
        ? 'COORDINATES_OUT_OF_BOUNDS'
        : 'INVALID_COORDINATES',
      'coordinates',
      coordinates.reason === 'COORDINATES_OUT_OF_BOUNDS'
        ? '座標不在香港範圍內（緯度 18.0–22.6、經度 113.8–114.5）。'
        : '位置座標格式無效；請填寫「緯度, 經度」，例如 22.2819, 114.1582。',
    );
  }

  const rawWebsite = cleanSingleLine(fields.official_website ?? '');
  let officialWebsite: string | null = null;
  if (rawWebsite) {
    if (rawWebsite.length > FIELD_LIMITS.official_website) {
      collector.error('FIELD_TOO_LONG', 'official_website', '「官方網站」超過 500 字元上限。');
    } else {
      const normalized = normalizeUrl(rawWebsite);
      if (normalized.ok) officialWebsite = normalized.url;
      else
        collector.error(
          'INVALID_URL',
          'official_website',
          '「官方網站」必須是有效的 http(s) 網址，且不可包含帳號密碼。',
        );
    }
  }

  const socialLinks = parseSocialLinksField(collector, fields.social_links ?? '');

  const contactPhone = cleanSingleLine(fields.contact_phone ?? '') || null;
  if (contactPhone) {
    checkLength(collector, 'contact_phone', '聯絡電話', contactPhone, FIELD_LIMITS.contact_phone);
    if (!isValidPhone(contactPhone)) {
      collector.error(
        'INVALID_PHONE',
        'contact_phone',
        '「聯絡電話」格式無效（只接受數字、空格、+、-、括號，6–15 位數字）。',
      );
    }
  }

  const rawHours = cleanMultiline(fields.opening_hours ?? '');
  let openingHours: ParsedHoursRule[] = [];
  let hoursRawForNotes: string | null = null;
  if (rawHours) {
    checkLength(collector, 'opening_hours', '營業時間', rawHours, FIELD_LIMITS.opening_hours);
    const parsedHours = parseOpeningHoursText(rawHours);
    for (const message of parsedHours.errors) {
      collector.error('INVALID_OPENING_HOURS', 'opening_hours', message);
    }
    for (const message of parsedHours.warnings) {
      collector.warn('HOURS_NOTE', 'opening_hours', message);
    }
    if (parsedHours.kind === 'unknown') {
      collector.warn(
        'HOURS_UNKNOWN',
        'opening_hours',
        '營業時間標示為未知：不會建立結構化營業時間，網站詳情頁會顯示「尚未提供營業時間」。',
      );
      hoursRawForNotes = '未知';
    } else if (parsedHours.kind === 'rules') {
      openingHours = parsedHours.rules;
    } else if (parsedHours.kind === 'empty' && parsedHours.warnings.length > 0) {
      hoursRawForNotes = rawHours;
    }
  }

  const description = cleanMultiline(fields.description ?? '') || null;
  if (description) {
    checkLength(collector, 'description', '書店介紹', description, FIELD_LIMITS.description);
  }

  const pendingImages = parseImageField(collector, fields.images ?? '');
  const sources = parseSourcesField(collector, fields.sources ?? '');
  const verificationMethods = parseVerificationField(
    collector,
    checkboxes.verification ?? [],
    true,
  );

  const notes = cleanMultiline(fields.notes ?? '') || null;
  if (notes) checkLength(collector, 'notes', '補充說明', notes, FIELD_LIMITS.notes);

  const errors = collector.errors;
  const warnings = collector.warnings;
  const valid = errors.length === 0;
  const normalized: NewBookstoreInput | null =
    valid && district && coordinates.ok
      ? {
          name_zh: nameZh,
          name_en: nameEn,
          name_original: nameOriginal,
          address,
          district,
          categories,
          latitude: coordinates.latitude,
          longitude: coordinates.longitude,
          official_website: officialWebsite,
          social_links: socialLinks,
          contact_phone: contactPhone,
          opening_hours: openingHours,
          opening_hours_raw: hoursRawForNotes,
          description,
          pending_images: pendingImages,
          sources_text: sources.text,
          source_urls: sources.urls,
          verification_methods: verificationMethods,
          notes,
        }
      : null;

  return { template: 'new-bookstore', valid, errors, warnings, normalized };
}

// ---------------------------------------------------------------------------
// Update bookstore
// ---------------------------------------------------------------------------

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NULLISH = /^(?:null|清除|\(空\)|（空）|none)$/i;

export function resolveBookstoreRef(
  reference: string,
  snapshot: BookstoreSnapshot,
): SnapshotBookstore | null {
  const ref = cleanSingleLine(reference);
  if (!ref) return null;
  if (UUID_PATTERN.test(ref)) {
    return (
      snapshot.bookstores.find((bookstore) => bookstore.id.toLowerCase() === ref.toLowerCase()) ??
      null
    );
  }
  if (/^https?:\/\//i.test(ref)) {
    let parsed: URL;
    try {
      parsed = new URL(ref);
    } catch {
      return null;
    }
    const segments = parsed.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    const index = segments.findIndex((segment) => segment.toLowerCase() === 'bookstores');
    const slug = index >= 0 ? segments[index + 1] : undefined;
    if (!slug) return null;
    return snapshot.bookstores.find((bookstore) => bookstore.slug === slug) ?? null;
  }
  return (
    snapshot.bookstores.find(
      (bookstore) => bookstore.slug === ref || bookstore.id.toLowerCase() === ref.toLowerCase(),
    ) ?? null
  );
}

interface ProposedChangeLine {
  key: string;
  value: string;
  line: number;
}

function parseProposedChangeLines(collector: Collector, raw: string): ProposedChangeLine[] {
  const text = cleanMultiline(raw);
  // Optional for image-only updates; structural checks later reject an empty
  // list when a change type actually requires structured fields.
  if (!text) return [];
  checkLength(
    collector,
    'proposed_changes',
    '建議修改後的內容',
    text,
    FIELD_LIMITS.proposed_changes,
  );
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];
  const out: ProposedChangeLine[] = [];
  const seen = new Set<string>();
  lines.forEach((line, index) => {
    const match = /^([A-Za-z_]+)\s*:\s*(.*)$/.exec(line) ?? /^([A-Za-z_]+)\s*：(.*)$/.exec(line);
    if (!match) {
      collector.error(
        'PROPOSED_CHANGE_FORMAT',
        'proposed_changes',
        `第 ${index + 1} 行格式無效；每行請使用「欄位: 值」，例如 contact_phone: +852 1234 5678。`,
      );
      return;
    }
    const key = (match[1] ?? '').toLowerCase();
    const value = (match[2] ?? '').trim();
    if (!(key in UPDATE_FIELD_GROUPS)) {
      collector.error(
        'UNKNOWN_UPDATE_FIELD',
        `proposed_changes.${key}`,
        `不支援的欄位「${key}」；可用欄位：${Object.keys(UPDATE_FIELD_GROUPS).join(', ')}。`,
      );
      return;
    }
    if (seen.has(key)) {
      collector.error(
        'DUPLICATE_UPDATE_FIELD',
        `proposed_changes.${key}`,
        `欄位「${key}」重複出現，請只保留一行。`,
      );
      return;
    }
    seen.add(key);
    if (!value) {
      collector.error('EMPTY_VALUE', `proposed_changes.${key}`, `欄位「${key}」沒有提供新值。`);
      return;
    }
    out.push({ key, value, line: index + 1 });
  });
  return out;
}

export function validateUpdateSubmission(
  parsed: ParsedIssueForm,
  snapshot: BookstoreSnapshot,
): UpdateValidationResult {
  const collector = new Collector();
  const fields = parsed.fields;
  const checkboxes = parsed.checkboxes;

  const bookstoreName = cleanSingleLine(fields.bookstore_name ?? '');
  if (!bookstoreName) {
    collector.error('REQUIRED_FIELD', 'bookstore_name', '缺少必填欄位「書店名稱」。');
  }
  checkLength(collector, 'bookstore_name', '書店名稱', bookstoreName, FIELD_LIMITS.bookstore_name);

  const rawRef = cleanSingleLine(fields.bookstore_ref ?? '');
  let target: SnapshotBookstore | null = null;
  if (!rawRef) {
    collector.error(
      'REQUIRED_FIELD',
      'bookstore_ref',
      '缺少必填欄位「書店詳情頁連結或 Bookstore ID」。',
    );
  } else if (rawRef.length > FIELD_LIMITS.bookstore_ref) {
    collector.error(
      'FIELD_TOO_LONG',
      'bookstore_ref',
      '「書店詳情頁連結或 Bookstore ID」超過 500 字元上限。',
    );
  } else {
    target = resolveBookstoreRef(rawRef, snapshot);
    if (!target) {
      collector.error(
        'TARGET_NOT_FOUND',
        'bookstore_ref',
        `正式快照找不到對應書店「${rawRef.slice(0, 120)}」。請確認詳情頁連結、slug 或 Bookstore ID 正確；若書店尚未收錄，請改用「新增書店」表單。`,
      );
    }
  }

  const changeTypesMapped = mapOptionLabels(checkboxes.change_types ?? [], CHANGE_TYPE_OPTIONS);
  if ((checkboxes.change_types ?? []).length === 0) {
    collector.error('REQUIRED_FIELD', 'change_types', '缺少必填欄位「修改類型」。');
  }
  for (const label of changeTypesMapped.unknown) {
    collector.error('INVALID_OPTION', 'change_types', `修改類型「${label}」不在允許選項內。`);
  }
  const changeTypes = changeTypesMapped.values as ChangeTypeCode[];

  const modifiedMapped = mapOptionLabels(checkboxes.modified_fields ?? [], MODIFIED_FIELD_OPTIONS);
  if ((checkboxes.modified_fields ?? []).length === 0) {
    collector.error('REQUIRED_FIELD', 'modified_fields', '缺少必填欄位「需要修改的欄位」。');
  }
  for (const label of modifiedMapped.unknown) {
    collector.error(
      'INVALID_OPTION',
      'modified_fields',
      `需要修改的欄位「${label}」不在允許選項內。`,
    );
  }
  const modifiedFields = modifiedMapped.values as ModifiedFieldCode[];

  if (target && bookstoreName) {
    const knownNames = [target.name_zh, target.name_en, target.name_original]
      .filter((value): value is string => Boolean(value))
      .map((value) => cleanSingleLine(value).toLowerCase());
    const candidate = bookstoreName.toLowerCase();
    const matches = knownNames.some(
      (name) => name === candidate || name.includes(candidate) || candidate.includes(name),
    );
    if (!matches) {
      collector.warn(
        'TARGET_NAME_MISMATCH',
        'bookstore_name',
        `書店名稱「${bookstoreName}」與快照中的目標書店（${target.name_zh ?? target.name_en ?? target.slug}）不一致；已以詳情頁連結／ID 為準。`,
      );
    }
  }

  const changeLines = parseProposedChangeLines(collector, fields.proposed_changes ?? '');
  const updateFields: UpdateBookstoreFields = {};
  let newLocationRaw: {
    branch_name?: string | null;
    district?: DistrictCode;
    address_zh?: string | null;
    address_en?: string | null;
    latitude?: number;
    longitude?: number;
  } = {};

  for (const { key, value } of changeLines) {
    const group = UPDATE_FIELD_GROUPS[key];
    const field = `proposed_changes.${key}`;
    if (group && !modifiedFields.includes(group)) {
      collector.error(
        'FIELD_NOT_DECLARED',
        field,
        `修改了「${key}」，但未在「需要修改的欄位」勾選對應組別「${MODIFIED_FIELD_OPTIONS.find((option) => option.value === group)?.label ?? group}」。`,
      );
    }
    const isNullish = NULLISH.test(value);
    switch (key) {
      case 'name_zh': {
        if (isNullish) {
          collector.error('INVALID_VALUE', field, 'name_zh 不可設為空；書店必須保留至少一個名稱。');
          break;
        }
        const cleaned = cleanSingleLine(value);
        checkLength(collector, field, '書店中文名稱', cleaned, FIELD_LIMITS.name_zh);
        if (cleaned) updateFields.name_zh = cleaned;
        break;
      }
      case 'name_en': {
        const cleaned = isNullish ? null : cleanSingleLine(value);
        if (cleaned) checkLength(collector, field, '書店英文名稱', cleaned, FIELD_LIMITS.name_en);
        updateFields.name_en = cleaned || null;
        break;
      }
      case 'name_original': {
        const cleaned = isNullish ? null : cleanSingleLine(value);
        if (cleaned) checkLength(collector, field, '其他名稱', cleaned, FIELD_LIMITS.name_original);
        updateFields.name_original = cleaned || null;
        break;
      }
      case 'description': {
        const cleaned = isNullish ? null : cleanMultiline(value);
        if (cleaned) checkLength(collector, field, '書店介紹', cleaned, FIELD_LIMITS.description);
        updateFields.description = cleaned || null;
        break;
      }
      case 'operator_name': {
        const cleaned = isNullish ? null : cleanSingleLine(value);
        if (cleaned) checkLength(collector, field, '營運者', cleaned, 200);
        updateFields.operator_name = cleaned || null;
        break;
      }
      case 'official_website': {
        if (isNullish) {
          updateFields.official_website = null;
          break;
        }
        if (value.length > FIELD_LIMITS.official_website) {
          collector.error('FIELD_TOO_LONG', field, '官方網站超過 500 字元上限。');
          break;
        }
        const normalized = normalizeUrl(value);
        if (!normalized.ok) {
          collector.error(
            'INVALID_URL',
            field,
            '官方網站必須是有效的 http(s) 網址，且不可包含帳號密碼。',
          );
          break;
        }
        updateFields.official_website = normalized.url;
        break;
      }
      case 'contact_phone': {
        if (isNullish) {
          updateFields.contact_phone = null;
          break;
        }
        const cleaned = cleanSingleLine(value);
        if (cleaned.length > FIELD_LIMITS.contact_phone) {
          collector.error('FIELD_TOO_LONG', field, '聯絡電話超過 40 字元上限。');
          break;
        }
        if (!isValidPhone(cleaned)) {
          collector.error(
            'INVALID_PHONE',
            field,
            '聯絡電話格式無效（6–15 位數字，可含 +、空格、-、括號）。',
          );
          break;
        }
        updateFields.contact_phone = cleaned;
        break;
      }
      case 'status': {
        const cleaned = cleanSingleLine(value).toUpperCase();
        if (!(BOOKSTORE_STATUSES as readonly string[]).includes(cleaned)) {
          collector.error(
            'INVALID_STATUS',
            field,
            `狀態「${value}」無效；可用值：${BOOKSTORE_STATUSES.join(', ')}。`,
          );
          break;
        }
        updateFields.status = cleaned as BookstoreStatus;
        break;
      }
      case 'district': {
        if (isNullish) {
          collector.error('INVALID_VALUE', field, 'district 不可設為空。');
          break;
        }
        const district = resolveDistrict(value);
        if (!district) {
          collector.error('INVALID_DISTRICT', field, `「${value}」不是有效的香港十八區選項。`);
          break;
        }
        updateFields.primary_location = { ...updateFields.primary_location, district };
        break;
      }
      case 'branch_name':
      case 'address_zh':
      case 'address_en': {
        const cleaned = isNullish ? null : cleanSingleLine(value);
        const max = key === 'branch_name' ? 80 : FIELD_LIMITS.address;
        if (cleaned) checkLength(collector, field, key, cleaned, max);
        updateFields.primary_location = {
          ...updateFields.primary_location,
          [key]: cleaned || null,
        };
        break;
      }
      case 'coordinates': {
        const coordinates = parseCoordinatePair(value);
        if (!coordinates.ok) {
          collector.error(
            'INVALID_COORDINATES',
            field,
            '座標格式無效或不在香港範圍內；請填寫「緯度, 經度」，例如 22.2819, 114.1582。',
          );
          break;
        }
        updateFields.primary_location = {
          ...updateFields.primary_location,
          latitude: coordinates.latitude,
          longitude: coordinates.longitude,
        };
        break;
      }
      case 'new_branch_name':
      case 'new_address_zh':
      case 'new_address_en': {
        const cleaned = isNullish ? null : cleanSingleLine(value);
        const max = key === 'new_branch_name' ? 80 : FIELD_LIMITS.address;
        if (cleaned)
          checkLength(
            collector,
            field,
            key === 'new_branch_name' ? '新門店名稱' : key,
            cleaned,
            max,
          );
        newLocationRaw = { ...newLocationRaw, [key.replace(/^new_/, '')]: cleaned || null };
        break;
      }
      case 'new_district': {
        if (isNullish) {
          collector.error('INVALID_VALUE', field, 'new_district 不可設為空。');
          break;
        }
        const district = resolveDistrict(value);
        if (!district) {
          collector.error('INVALID_DISTRICT', field, `「${value}」不是有效的香港十八區選項。`);
          break;
        }
        newLocationRaw = { ...newLocationRaw, district };
        break;
      }
      case 'new_coordinates': {
        const coordinates = parseCoordinatePair(value);
        if (!coordinates.ok) {
          collector.error('INVALID_COORDINATES', field, '新門店座標格式無效或不在香港範圍內。');
          break;
        }
        newLocationRaw = {
          ...newLocationRaw,
          latitude: coordinates.latitude,
          longitude: coordinates.longitude,
        };
        break;
      }
      case 'categories': {
        const tokens = value.split(/[,，、/]+/);
        const parsedCategories = parseCategoriesFromTokens(tokens);
        if (parsedCategories.unknown.length > 0) {
          collector.error(
            'INVALID_CATEGORY',
            field,
            `經營類別「${parsedCategories.unknown.join('、')}」不在受控清單內。`,
          );
        }
        if (parsedCategories.codes.length === 0) {
          collector.error('REQUIRED_FIELD', field, 'categories 必須至少包含一個有效類別。');
        }
        updateFields.categories = parsedCategories.codes;
        break;
      }
      case 'opening_hours': {
        const parsedHours = parseOpeningHoursText(value);
        for (const message of parsedHours.errors)
          collector.error('INVALID_OPENING_HOURS', field, message);
        for (const message of parsedHours.warnings) collector.warn('HOURS_NOTE', field, message);
        if (parsedHours.kind === 'unknown') {
          collector.error(
            'HOURS_UPDATE_UNKNOWN',
            field,
            '更新營業時間時不可填「未知」；如不清楚新時間，請勿提交營業時間變更。',
          );
        } else if (parsedHours.kind === 'empty' && parsedHours.errors.length === 0) {
          collector.error(
            'INVALID_OPENING_HOURS',
            field,
            'opening_hours 沒有可用的結構化規則（例如只填了公眾假期安排）。',
          );
        } else if (parsedHours.kind === 'rules') {
          if (target && target.locations.length > 1) {
            collector.error(
              'HOURS_MULTI_LOCATION_UNSUPPORTED',
              field,
              '此書店有多個門店；現階段不接受透過 Issue 一次更新全店營業時間，請分開處理或由維護者手動更新。',
            );
          }
          updateFields.opening_hours = parsedHours.rules;
          updateFields.opening_hours_raw = value;
        }
        break;
      }
      default:
        break;
    }
  }

  // --- structural consistency between change types and changed fields --------
  const hasKey = (key: string): boolean => changeLines.some((line) => line.key === key);
  const hasChangeType = (code: ChangeTypeCode): boolean => changeTypes.includes(code);
  const closing = hasChangeType('CLOSE_LOCATION');
  const relocation = hasChangeType('RELOCATION');

  if (hasChangeType('HOURS_CHANGE') && !hasKey('opening_hours')) {
    collector.error(
      'HOURS_CHANGE_REQUIRED',
      'proposed_changes',
      '已勾選「營業時間變更」，但「建議修改後的內容」沒有 opening_hours 一行。',
    );
  }
  if (hasKey('opening_hours') && !hasChangeType('HOURS_CHANGE')) {
    collector.error(
      'CHANGE_TYPE_MISMATCH',
      'change_types',
      '修改了 opening_hours，但修改類型未包含「營業時間變更」。',
    );
  }
  if (hasChangeType('CATEGORIES_CHANGE') && !hasKey('categories')) {
    collector.error(
      'CATEGORIES_CHANGE_REQUIRED',
      'proposed_changes',
      '已勾選「經營類別變更」，但沒有 categories 一行。',
    );
  }
  if (hasKey('categories') && !hasChangeType('CATEGORIES_CHANGE')) {
    collector.error(
      'CHANGE_TYPE_MISMATCH',
      'change_types',
      '修改了 categories，但修改類型未包含「經營類別變更」。',
    );
  }
  if (closing && hasKey('status')) {
    collector.error(
      'CONFLICTING_CHANGES',
      'proposed_changes.status',
      '「門店關閉」會把營業狀態設為 PERMANENTLY_CLOSED，不可同時以 status 指定其他狀態。',
    );
  }

  const locationKeys = ['district', 'branch_name', 'address_zh', 'address_en', 'coordinates'];
  const hasLocationKey = locationKeys.some(hasKey);
  if (hasChangeType('ADDRESS_CHANGE') && !hasLocationKey && !hasKey('new_district')) {
    collector.error(
      'ADDRESS_CHANGE_INCOMPLETE',
      'proposed_changes',
      '已勾選「地址變更」，但沒有提供任何地址或座標欄位。',
    );
  }
  if (relocation) {
    const hasCoordinates = hasKey('coordinates') || hasKey('new_coordinates');
    const hasAddress = [
      'address_zh',
      'address_en',
      'branch_name',
      'new_address_zh',
      'new_address_en',
      'new_branch_name',
    ].some(hasKey);
    if (!hasCoordinates || !hasAddress) {
      collector.error(
        'RELOCATION_DATA_INCOMPLETE',
        'proposed_changes',
        '「門店搬遷」需要同時提供新位置的座標（coordinates 或 new_coordinates）及至少一項地址（address_zh / address_en / branch_name / new_*）。',
      );
    }
  }

  const hasNewLocationKeys = Object.keys(newLocationRaw).length > 0;
  let newLocation: NewLocationInput | null = null;
  if (hasNewLocationKeys) {
    if (!hasChangeType('ADD_LOCATION')) {
      collector.error(
        'CHANGE_TYPE_MISMATCH',
        'change_types',
        '提供了 new_* 新門店欄位，但修改類型未包含「新增門店」。',
      );
    }
    const hasNewAddress = ['branch_name', 'address_zh', 'address_en'].some((key) => {
      const value = (newLocationRaw as Record<string, unknown>)[key];
      return typeof value === 'string' && value.length > 0;
    });
    if (
      !newLocationRaw.district ||
      !newLocationRaw.latitude ||
      !newLocationRaw.longitude ||
      !hasNewAddress
    ) {
      collector.error(
        'NEW_LOCATION_INCOMPLETE',
        'proposed_changes',
        '新增門店需要 new_district、new_coordinates，以及至少一項 new_address_zh / new_address_en / new_branch_name。',
      );
    } else {
      newLocation = {
        branch_name: newLocationRaw.branch_name ?? null,
        district: newLocationRaw.district,
        address_zh: newLocationRaw.address_zh ?? null,
        address_en: newLocationRaw.address_en ?? null,
        latitude: newLocationRaw.latitude,
        longitude: newLocationRaw.longitude,
      };
    }
  } else if (hasChangeType('ADD_LOCATION')) {
    collector.error(
      'NEW_LOCATION_REQUIRED',
      'proposed_changes',
      '已勾選「新增門店」，但沒有提供 new_district / new_coordinates / new_address_* 等欄位。',
    );
  }

  // Name invariant: at least one name stays non-empty after the update.
  if (target) {
    const nextNameZh = updateFields.name_zh !== undefined ? updateFields.name_zh : target.name_zh;
    const nextNameEn = updateFields.name_en !== undefined ? updateFields.name_en : target.name_en;
    const nextNameOriginal =
      updateFields.name_original !== undefined ? updateFields.name_original : target.name_original;
    if (!nextNameZh && !nextNameEn && !nextNameOriginal) {
      collector.error(
        'NAME_REQUIRED',
        'proposed_changes.name_zh',
        '更新後書店必須保留至少一個名稱（name_zh / name_en / name_original）。',
      );
    }
  }

  // Primary location invariant after applying location changes.
  if (target && updateFields.primary_location) {
    const primary = target.locations.find((location) => location.is_primary) ?? target.locations[0];
    if (primary) {
      const nextAddressZh =
        updateFields.primary_location.address_zh !== undefined
          ? updateFields.primary_location.address_zh
          : primary.address_zh;
      const nextAddressEn =
        updateFields.primary_location.address_en !== undefined
          ? updateFields.primary_location.address_en
          : primary.address_en;
      const nextBranch =
        updateFields.primary_location.branch_name !== undefined
          ? updateFields.primary_location.branch_name
          : primary.branch_name;
      if (!nextAddressZh && !nextAddressEn && !nextBranch) {
        collector.error(
          'LOCATION_ADDRESS_REQUIRED',
          'proposed_changes',
          '門店至少需要保留 address_zh、address_en 或 branch_name 其中一項，不可全部清空。',
        );
      }
    }
  }

  const pendingImages = parseImageField(collector, fields.images ?? '');
  if (hasChangeType('IMAGE_UPDATE') && pendingImages.length === 0) {
    collector.error(
      'IMAGE_UPDATE_WITHOUT_LINKS',
      'images',
      '已勾選「圖片更新」，但「圖片附件」沒有提供任何可識別的圖片連結。',
    );
  }

  const sources = parseSourcesField(collector, fields.sources ?? '');
  // The update form does not have a separate verification-method field; it is optional there.
  const verificationMethods = parseVerificationField(
    collector,
    checkboxes.verification ?? [],
    false,
  );

  const reason = cleanMultiline(fields.reason ?? '');
  if (!reason) {
    collector.error('REQUIRED_FIELD', 'reason', '缺少必填欄位「修改原因」。');
  }
  checkLength(collector, 'reason', '修改原因', reason, FIELD_LIMITS.reason);

  const currentInfo = cleanMultiline(fields.current_info ?? '') || null;
  if (currentInfo) {
    checkLength(collector, 'current_info', '當前信息', currentInfo, FIELD_LIMITS.current_info);
  }

  const notes = cleanMultiline(fields.notes ?? '') || null;
  if (notes) checkLength(collector, 'notes', '補充說明', notes, FIELD_LIMITS.notes);

  // --- "no actual change" check against the current snapshot entry ----------
  let changesCount = 0;
  if (target) {
    const changed = (before: unknown, after: unknown): boolean =>
      JSON.stringify(before) !== JSON.stringify(after);
    if (updateFields.name_zh !== undefined && changed(target.name_zh, updateFields.name_zh))
      changesCount += 1;
    if (updateFields.name_en !== undefined && changed(target.name_en, updateFields.name_en))
      changesCount += 1;
    if (
      updateFields.name_original !== undefined &&
      changed(target.name_original, updateFields.name_original)
    )
      changesCount += 1;
    if (
      updateFields.description !== undefined &&
      changed(target.description, updateFields.description)
    )
      changesCount += 1;
    if (
      updateFields.operator_name !== undefined &&
      changed(target.operator_name, updateFields.operator_name)
    )
      changesCount += 1;
    if (
      updateFields.official_website !== undefined &&
      changed(target.official_website, updateFields.official_website)
    )
      changesCount += 1;
    if (
      updateFields.contact_phone !== undefined &&
      changed(target.contact_phone, updateFields.contact_phone)
    )
      changesCount += 1;
    if (updateFields.status !== undefined && changed(target.status, updateFields.status))
      changesCount += 1;
    if (
      updateFields.categories !== undefined &&
      changed(target.categories, updateFields.categories)
    )
      changesCount += 1;
    if (updateFields.opening_hours !== undefined) {
      if (changed(target.opening_hours.length, updateFields.opening_hours.length))
        changesCount += 1;
    }
    if (updateFields.primary_location) {
      const primary =
        target.locations.find((location) => location.is_primary) ?? target.locations[0];
      if (primary) {
        for (const key of [
          'district',
          'branch_name',
          'address_zh',
          'address_en',
          'latitude',
          'longitude',
        ] as const) {
          const next = (updateFields.primary_location as Record<string, unknown>)[key];
          if (next !== undefined && changed(primary[key], next)) changesCount += 1;
        }
      }
    }
    if (newLocation) changesCount += 1;
    if (closing && target.status !== 'PERMANENTLY_CLOSED') changesCount += 1;
    if (closing && relocation) changesCount += 1;
  }
  const onlyImageUpdate =
    pendingImages.length > 0 &&
    changeLines.length === 0 &&
    changeTypes.every((code) => code === 'IMAGE_UPDATE' || code === 'OTHER');
  if (target && changesCount === 0 && pendingImages.length === 0 && !closing) {
    collector.error(
      'NO_CHANGES',
      'proposed_changes',
      '建議修改後的內容與現有正式資料相同，且未附上待審核圖片；沒有可提交的變更。',
    );
  }
  if (
    target &&
    changesCount === 0 &&
    pendingImages.length > 0 &&
    !onlyImageUpdate &&
    changeLines.length > 0
  ) {
    collector.warn(
      'NO_STRUCTURED_CHANGE',
      'proposed_changes',
      '結構化欄位值與現有資料相同；本次提交只會新增來源記錄與待審核圖片資訊。',
    );
  }

  const errors = collector.errors;
  const warnings = collector.warnings;
  const valid = errors.length === 0;
  const normalized: UpdateBookstoreInput | null =
    valid && target
      ? {
          target: {
            id: target.id,
            slug: target.slug,
            name: target.name_zh ?? target.name_en ?? target.slug,
          },
          fields: updateFields,
          new_location: newLocation,
          change_types: changeTypes,
          modified_fields: modifiedFields,
          closing,
          relocation,
          pending_images: pendingImages,
          sources_text: sources.text,
          source_urls: sources.urls,
          verification_methods: verificationMethods,
          reason,
          current_info: currentInfo,
          notes,
        }
      : null;

  return { template: 'update-bookstore', valid, errors, warnings, normalized };
}

export interface ParsedSubmission {
  parsed: ParsedIssueForm;
  result: SubmissionValidationResult | null;
}

/**
 * Parse an issue body and validate it against the appropriate Issue Form
 * template. Returns `result: null` when the body is not one of our forms.
 */
export function validateSubmissionBody(
  body: string,
  snapshot: BookstoreSnapshot,
): ParsedSubmission {
  const parsed = parseIssueFormBody(body);
  if (parsed.template === 'new-bookstore') {
    return { parsed, result: validateNewSubmission(parsed) };
  }
  if (parsed.template === 'update-bookstore') {
    return { parsed, result: validateUpdateSubmission(parsed, snapshot) };
  }
  return { parsed, result: null };
}
