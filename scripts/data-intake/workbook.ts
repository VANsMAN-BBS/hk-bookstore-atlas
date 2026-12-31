import ExcelJS from 'exceljs';
import type { IntakeDataset } from './types';
import { DISTRICT_LABEL_BY_CODE, REGION_TO_DISTRICT } from './normalize';
import { DISTRICTS, CATEGORIES } from '@hkb/shared';

export const MASTER_COLUMNS = [
  'intake_id',
  'bookstore_id',
  'brand_id',
  'name_zh',
  'name_en',
  'aliases',
  'district',
  'address',
  'latitude',
  'longitude',
  'phone',
  'website',
  'instagram',
  'facebook',
  'category',
  'description',
  'specialties',
  'branch_name',
  'operating_status',
  'business_hours',
  'entity_type',
  'verification_status',
  'duplicate_status',
  'image_folder',
  'source_count',
  'source_refs',
  'last_verified_at',
  'notes',
  'submission_status',
] as const;

export const SOURCE_COLUMNS = [
  'source_id',
  'source_file',
  'source_type',
  'source_url',
  'original_name',
  'original_address',
  'original_description',
  'extracted_text',
  'collected_at',
  'parse_status',
  'related_intake_id',
  'notes',
] as const;

export const DUPLICATE_COLUMNS = [
  'candidate_group_id',
  'record_a',
  'record_b',
  'match_reason',
  'match_score',
  'conflicting_fields',
  'suggested_action',
  'review_status',
  'reviewer_notes',
] as const;

export const DATA_DICTIONARY_COLUMNS = [
  'sheet',
  'field',
  'meaning',
  'data_type',
  'allowed_values',
  'fill_rule',
  'formal_json_field',
] as const;

export const CHANGE_LOG_COLUMNS = [
  'intake_id',
  'change_time',
  'changed_field',
  'old_value',
  'new_value',
  'change_reason',
  'change_source',
  'operator',
  'review_status',
] as const;

export const SUBMISSION_QUEUE_COLUMNS = [
  'intake_id',
  'name_zh',
  'readiness_status',
  'missing_required_fields',
  'unresolved_conflicts',
  'image_status',
  'target_operation',
  'submission_notes',
  'last_exported_at',
] as const;

export const ALLOWED_VALUES = {
  operating_status: ['OPEN', 'TEMPORARILY_CLOSED', 'PERMANENTLY_CLOSED', 'MOVED', 'UNKNOWN'],
  verification_status: ['UNVERIFIED', 'VERIFIED', 'REJECTED'],
  duplicate_status: [
    'UNREVIEWED',
    'LIKELY_DUPLICATE',
    'CONFIRMED_DUPLICATE',
    'DISTINCT_BRANCH',
    'RELATED_ENTITY',
    'UNRESOLVED',
    'MERGED',
  ],
  submission_status: [
    'NOT_READY',
    'READY_FOR_INTAKE',
    'SUBMITTED',
    'IN_REVIEW',
    'MERGED',
    'ON_HOLD',
    'EXCLUDED_NON_BOOKSTORE',
  ],
  entity_type: [
    '獨立書店',
    '獨立新書店',
    '獨立舊書店',
    '二手書店',
    '連鎖書店',
    '連鎖分店',
    '出版社書店',
    '書店（待分類）',
    '相關場所（非書店）',
  ],
  review_status: ['UNREVIEWED', 'CONFIRMED', 'REJECTED', 'MERGED', 'DEFERRED'],
  readiness_status: [
    'READY_FOR_SUBMISSION',
    'NEEDS_ENRICHMENT',
    'NEEDS_VERIFICATION',
    'BLOCKED_UNRESOLVED_CONFLICT',
    'EXCLUDED_NON_BOOKSTORE',
  ],
  target_operation: [
    'CREATE_NEW',
    'UPDATE_EXISTING',
    'RELOCATE',
    'CLOSE',
    'DEACTIVATE',
    'IMAGE_UPDATE',
    'NONE',
  ],
  parse_status: [
    'extracted',
    'manual_transcription',
    'unsupported_format',
    'unsupported_structure',
    'unsupported_image',
  ],
} as const;

export function columnLetter(index: number): string {
  let value = index;
  let out = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    out = String.fromCharCode(65 + remainder) + out;
    value = Math.floor((value - 1) / 26);
  }
  return out;
}

function listFormula(values: readonly string[]): string {
  return `"${values.join(',')}"`;
}

function tableRows(columns: readonly string[], rows: Array<Record<string, unknown>>): unknown[][] {
  return rows.map((row) => columns.map((column) => row[column] ?? ''));
}

function styleTable(
  worksheet: ExcelJS.Worksheet,
  tableName: string,
  columns: readonly string[],
  rows: Array<Record<string, unknown>>,
  options: {
    widths?: Record<string, number>;
    wrapColumns?: string[];
    dateColumns?: string[];
  } = {},
): void {
  const ref = `A1:${columnLetter(columns.length)}${Math.max(1, rows.length + 1)}`;
  worksheet.addTable({
    name: tableName,
    ref,
    headerRow: true,
    totalsRow: false,
    style: { theme: 'TableStyleMedium2', showRowStripes: true },
    columns: columns.map((name) => ({ name })),
    rows: tableRows(columns, rows),
  });
  worksheet.views = [{ state: 'frozen', ySplit: 1 }];
  columns.forEach((name, index) => {
    const width = options.widths?.[name] ?? 18;
    worksheet.getColumn(index + 1).width = width;
  });
  for (let rowIndex = 2; rowIndex <= rows.length + 1; rowIndex += 1) {
    columns.forEach((name, columnIndex) => {
      const cell = worksheet.getCell(rowIndex, columnIndex + 1);
      if (options.dateColumns?.includes(name) && cell.value instanceof Date) {
        cell.numFmt = 'yyyy-mm-dd hh:mm:ss';
      }
      if (options.wrapColumns?.includes(name)) {
        cell.alignment = { wrapText: true, vertical: 'top' };
      } else {
        cell.alignment = { vertical: 'top' };
      }
    });
  }
  worksheet.autoFilter = ref;
}

function addDropdown(
  worksheet: ExcelJS.Worksheet,
  columnLetter: string,
  values: readonly string[],
  lastRow = 500,
): void {
  for (let row = 2; row <= lastRow; row += 1) {
    const cell = worksheet.getCell(`${columnLetter}${row}`);
    cell.dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: [listFormula(values)],
      showErrorMessage: true,
      errorTitle: 'Invalid value',
      error: `Allowed values: ${values.join(', ')}`,
    };
  }
}

function addConditional(
  worksheet: ExcelJS.Worksheet,
  ref: string,
  rules: Array<{ value: string; bg: string; color: string }>,
): void {
  worksheet.addConditionalFormatting({
    ref,
    rules: rules.map((rule, index) => ({
      type: 'cellIs' as const,
      operator: 'equal' as const,
      priority: index + 1,
      formulae: [`"${rule.value}"`],
      style: {
        fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: rule.bg } },
        font: { color: { argb: rule.color }, bold: true },
      },
    })),
  });
}

function buildDictionaryRows(): unknown[][] {
  const rows: string[][] = [];
  const add = (
    sheet: string,
    field: string,
    meaning: string,
    type: string,
    allowed: string,
    rule: string,
    json: string,
  ): void => {
    rows.push([sheet, field, meaning, type, allowed, rule, json]);
  };

  const masterMap: Record<string, [string, string, string, string, string]> = {
    intake_id: [
      '本地資料記錄唯一 ID（HKBA-000001 …），永不因改名而變',
      'string',
      '',
      '由 build 生成；不可手改',
      '（本地，不進正式 JSON）',
    ],
    bookstore_id: [
      '正式 UUID（准入後才填；UUID v5 由 submissions build 產生）',
      'uuid / blank',
      '',
      '只在正式資料核准後由橋接流程填寫',
      'bookstores[].id',
    ],
    brand_id: [
      '品牌 ID（連鎖／出版社／多分店品牌）',
      'string',
      '',
      '由 build 依同一品牌名稱生成；單店可空',
      '（本地，不進正式 JSON）',
    ],
    name_zh: ['繁體中文書店名稱', 'string', '', '來源證據優先；不得臆造', 'bookstores[].name_zh'],
    name_en: ['英文名稱', 'string', '', '來源證據優先；可空', 'bookstores[].name_en'],
    aliases: [
      '別名／舊名／其他語言名稱，以 ｜ 分隔',
      'string',
      '',
      '只用來源出現過的名稱',
      'bookstores[].name_original（可整理）',
    ],
    district: [
      '香港 18 區代碼',
      'enum',
      Object.keys(REGION_TO_DISTRICT).length ? DISTRICTS.map((d) => d.code).join(', ') : '',
      '下拉選單；來源只到區域時可先填對應區',
      'bookstore_locations[].district',
    ],
    address: [
      '地址（原文）',
      'string',
      '',
      '需人工核實；衝突時以 ｜ 保留各來源',
      'bookstore_locations[].address_zh（經核實）',
    ],
    latitude: [
      '緯度（18.0–22.6）',
      'number',
      '',
      '無可靠座標留空，不得猜測',
      'bookstore_locations[].latitude',
    ],
    longitude: [
      '經度（113.8–114.5）',
      'number',
      '',
      '無可靠座標留空，不得猜測',
      'bookstore_locations[].longitude',
    ],
    phone: ['可公開電話', 'string', '', '來源有才填', 'bookstores[].contact_phone'],
    website: [
      '官方網站 URL',
      'string',
      '',
      'https URL；來源有才填',
      'bookstores[].official_website',
    ],
    instagram: [
      'Instagram URL/帳號',
      'string',
      '',
      '來源有才填',
      'bookstore_locations? / sources[]',
    ],
    facebook: ['Facebook URL', 'string', '', '來源有才填', 'sources[]'],
    category: [
      '書店類別（13 類別代碼，逗號分隔）',
      'string',
      '',
      '只填有證據的類別；見 Data Dictionary 說明',
      'bookstores[].categories[]',
    ],
    description: [
      '書店介紹／來源描述彙整',
      'string',
      '',
      '保留來源，不加臆測',
      'bookstores[].description',
    ],
    specialties: [
      '經營特色（若來源有結構化資料）',
      'string',
      '',
      '無證據留空',
      'sources[].notes / description',
    ],
    branch_name: ['分店名稱', 'string', '', '多分店品牌才填', 'bookstore_locations[].branch_name'],
    operating_status: [
      '營業狀態',
      'enum',
      ALLOWED_VALUES.operating_status.join(', '),
      '下拉選單；衝突時保留 UNKNOWN 與衝突備註',
      'bookstores[].status',
    ],
    business_hours: [
      '營業時間（來源原文；截圖推讀會註明）',
      'string',
      '',
      '不確定留空或註明；正式值需再核實',
      'opening_hours[]',
    ],
    entity_type: [
      '實體類型',
      'enum',
      ALLOWED_VALUES.entity_type.join(', '),
      '下拉選單',
      '（本地，不進正式 JSON）',
    ],
    verification_status: [
      '人工核實狀態',
      'enum',
      ALLOWED_VALUES.verification_status.join(', '),
      '預設 UNVERIFIED；人工核實後才改 VERIFIED',
      '（本地）',
    ],
    duplicate_status: [
      '去重審核狀態',
      'enum',
      ALLOWED_VALUES.duplicate_status.join(', '),
      '自動只選候選；人工確認後才可 MERGED',
      '（本地）',
    ],
    image_folder: [
      '本地圖片檔案夾（INTAKE_ID__slug）',
      'string',
      '',
      '由 build 生成，與 bookstore-images 對應',
      '（本地）',
    ],
    source_count: ['原始記錄數', 'number', '', '自動填入', '（本地）'],
    source_refs: ['原始來源記錄 ID（逗號分隔）', 'string', '', '可反查 Sources 表', '（本地）'],
    last_verified_at: [
      '最後人工核實時間（ISO 日期時間）',
      'datetime',
      '',
      '人工核實時填',
      'bookstores[].verified_at',
    ],
    notes: ['人工備註、衝突與警示', 'string', '', '衝突不得靜默刪除', 'sources[].notes'],
    submission_status: [
      '後續提交狀態',
      'enum',
      ALLOWED_VALUES.submission_status.join(', '),
      '下拉選單',
      '（本地流程狀態）',
    ],
  };
  for (const field of MASTER_COLUMNS) {
    const info = masterMap[field];
    if (info) add('Master', field, ...info);
    else add('Master', field, field, 'string', '', '', '');
  }
  const sourceMap: Record<string, [string, string, string, string, string]> = {
    source_id: ['原始來源記錄 ID（SRC-###-R##）', 'string', '', '自動生成', '（本地）'],
    source_file: ['原始檔名（相對原始資料目錄）', 'string', '', '自動填入', '（本地）'],
    source_type: [
      '來源類型',
      'enum',
      'personal_text, network_text, image_screenshot',
      '自動填入',
      '（本地）',
    ],
    source_url: ['來源 URL', 'string', '', '來源有才填', 'sources[].source_url'],
    original_name: ['來源原文店名', 'string', '', '不改寫原文', '（本地）'],
    original_address: ['來源原文地址（如有）', 'string', '', '不改寫原文', '（本地）'],
    original_description: ['來源原文描述', 'string', '', '不改寫原文', '（本地）'],
    extracted_text: ['擷取上下文／原始列', 'string', '', '可追溯，不刪除', '（本地）'],
    collected_at: ['來源採集時間', 'datetime', '', '有才填', 'sources[].collected_at'],
    parse_status: ['解析狀態', 'enum', ALLOWED_VALUES.parse_status.join(', '), '', '（本地）'],
    related_intake_id: ['對應候選書店主檔 ID', 'string', '', '自動填入', '（本地）'],
    notes: ['來源備註', 'string', '', '', '（本地）'],
  };
  for (const field of SOURCE_COLUMNS) {
    const info = sourceMap[field];
    if (info) add('Sources', field, ...info);
  }
  const dupMap: Record<string, [string, string, string, string, string]> = {
    candidate_group_id: ['重複候選組 ID', 'string', '', '自動生成', '（本地）'],
    record_a: ['來源記錄 A（raw_id）', 'string', '', '', '（本地）'],
    record_b: ['來源記錄 B（raw_id）', 'string', '', '', '（本地）'],
    match_reason: ['匹配依據', 'string', '', '', '（本地）'],
    match_score: ['相似度分數 0–1', 'number', '', '自動；非事實認定', '（本地）'],
    conflicting_fields: ['衝突欄位', 'string', '', '保留衝突，待人工裁決', '（本地）'],
    suggested_action: [
      '建議動作',
      'string',
      '',
      '例如 merge_candidate_into / keep_separate_distinct_branch / manual_review_required',
      '（本地）',
    ],
    review_status: [
      '人工審核狀態',
      'enum',
      ALLOWED_VALUES.review_status.join(', '),
      '下拉選單',
      '（本地）',
    ],
    reviewer_notes: ['審核備註', 'string', '', '', '（本地）'],
  };
  for (const field of DUPLICATE_COLUMNS) {
    const info = dupMap[field];
    if (info) add('Duplicates', field, ...info);
  }
  for (const field of CHANGE_LOG_COLUMNS) {
    add(
      'Change Log',
      field,
      '本地工作簿變更追蹤',
      field === 'change_time' ? 'datetime' : 'string',
      '',
      field === 'review_status' ? 'AUTO / PENDING / REVIEWED' : '',
      '（本地）',
    );
  }
  const queueMap: Record<string, [string, string, string, string, string]> = {
    intake_id: ['候選書店主檔 ID', 'string', '', '', '（本地）'],
    name_zh: ['候選名稱', 'string', '', '', ''],
    readiness_status: [
      '提交準備狀態',
      'enum',
      ALLOWED_VALUES.readiness_status.join(', '),
      '下拉選單；未核實不可 READY',
      '（本地）',
    ],
    missing_required_fields: ['尚欠正式提交必填欄位', 'string', '', '', '（本地）'],
    unresolved_conflicts: ['未解決衝突', 'string', '', '', '（本地）'],
    image_status: ['圖片狀態', 'string', '', '', '（本地）'],
    target_operation: [
      '建議操作',
      'enum',
      ALLOWED_VALUES.target_operation.join(', '),
      '下拉選單',
      '（本地）',
    ],
    submission_notes: ['提交備註', 'string', '', '', '（本地）'],
    last_exported_at: ['最後輸出時間', 'datetime', '', '由 export 寫入', '（本地）'],
  };
  for (const field of SUBMISSION_QUEUE_COLUMNS) {
    const info = queueMap[field];
    if (info) add('Submission Queue', field, ...info);
  }
  add(
    '注意',
    'workbook_boundary',
    '工作簿是本地資料管理入口，不是正式 JSON Schema 的替代品',
    '說明',
    '',
    '不得把工作簿內容無條件覆蓋 data/snapshots/bookstores.json；正式變更必須經 data:intake:validate/diff/export → 人工確認 → GitHub PR → Stage 2 審核流程',
    'data/snapshots/bookstores.json（schema 1.0.0）',
  );
  add(
    '注意',
    'id_mapping',
    'intake_id 與正式 bookstore_id 分離；正式 ID 由 @hkb/submissions build 使用 UUID v5 產生，只在核准後寫入 bookstore_id',
    '說明',
    '',
    'bookstore_id 空白代表尚未准入；不要手動把 intake_id 當正式 ID',
    'bookstores[].id',
  );
  add(
    '注意',
    'data_boundary',
    '本地圖片目錄在 maintenance/local/bookstore-images（Git ignored）；未審核圖片不得公開或上傳 Storage',
    '說明',
    '',
    '見 docs/DATA_INTAKE.md',
    'images[] 只在 Stage 5 審核後更新',
  );
  return rows;
}

export async function writeIntakeWorkbook(filePath: string, dataset: IntakeDataset): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'HK Bookstore Atlas intake pipeline';
  workbook.created = new Date(dataset.generated_at);
  workbook.modified = new Date(dataset.generated_at);
  workbook.title = '香港書店資料管理';
  workbook.subject = 'Local bookstore intake workbook (not the formal snapshot)';
  workbook.description =
    'Local management workbook; formal changes must go through validate/diff/export and GitHub PR review.';

  const masterSheet = workbook.addWorksheet('Master');
  const masterRows = dataset.masters.map((master) => master as unknown as Record<string, unknown>);
  styleTable(masterSheet, 'MasterTable', MASTER_COLUMNS, masterRows, {
    widths: {
      intake_id: 14,
      bookstore_id: 38,
      brand_id: 20,
      name_zh: 24,
      name_en: 28,
      aliases: 30,
      district: 22,
      address: 30,
      latitude: 10,
      longitude: 12,
      phone: 16,
      website: 26,
      instagram: 24,
      facebook: 24,
      category: 24,
      description: 48,
      specialties: 24,
      branch_name: 14,
      operating_status: 20,
      business_hours: 38,
      entity_type: 18,
      verification_status: 18,
      duplicate_status: 20,
      image_folder: 30,
      source_count: 10,
      source_refs: 26,
      last_verified_at: 18,
      notes: 44,
      submission_status: 24,
    },
    wrapColumns: [
      'name_zh',
      'name_en',
      'aliases',
      'address',
      'description',
      'business_hours',
      'notes',
      'source_refs',
      'website',
      'instagram',
      'facebook',
      'image_folder',
    ],
  });
  // Dropdowns: map column names to letters.
  const colLetter = (columns: readonly string[], name: string): string =>
    columnLetter(columns.indexOf(name) + 1);
  addDropdown(
    masterSheet,
    colLetter(MASTER_COLUMNS, 'district'),
    DISTRICTS.map((d) => d.code),
  );
  addDropdown(
    masterSheet,
    colLetter(MASTER_COLUMNS, 'operating_status'),
    ALLOWED_VALUES.operating_status,
  );
  addDropdown(masterSheet, colLetter(MASTER_COLUMNS, 'entity_type'), ALLOWED_VALUES.entity_type);
  addDropdown(
    masterSheet,
    colLetter(MASTER_COLUMNS, 'verification_status'),
    ALLOWED_VALUES.verification_status,
  );
  addDropdown(
    masterSheet,
    colLetter(MASTER_COLUMNS, 'duplicate_status'),
    ALLOWED_VALUES.duplicate_status,
  );
  addDropdown(
    masterSheet,
    colLetter(MASTER_COLUMNS, 'submission_status'),
    ALLOWED_VALUES.submission_status,
  );
  for (let row = 2; row <= 500; row += 1) {
    const lat = masterSheet.getCell(`${colLetter(MASTER_COLUMNS, 'latitude')}${row}`);
    lat.dataValidation = {
      type: 'decimal',
      operator: 'between',
      allowBlank: true,
      formulae: [18, 22.6],
      showErrorMessage: true,
      errorTitle: 'Invalid latitude',
      error: 'Hong Kong latitude must be 18.0–22.6',
    };
    const lng = masterSheet.getCell(`${colLetter(MASTER_COLUMNS, 'longitude')}${row}`);
    lng.dataValidation = {
      type: 'decimal',
      operator: 'between',
      allowBlank: true,
      formulae: [113.8, 114.5],
      showErrorMessage: true,
      errorTitle: 'Invalid longitude',
      error: 'Hong Kong longitude must be 113.8–114.5',
    };
  }
  const dupCol = colLetter(MASTER_COLUMNS, 'duplicate_status');
  addConditional(masterSheet, `${dupCol}2:${dupCol}1000`, [
    { value: 'UNRESOLVED', bg: 'FFFFC7CE', color: 'FF9C0006' },
    { value: 'LIKELY_DUPLICATE', bg: 'FFFFEB9C', color: 'FF9C5700' },
    { value: 'DISTINCT_BRANCH', bg: 'FFDDEBF7', color: 'FF1F4E79' },
    { value: 'RELATED_ENTITY', bg: 'FFEDEDED', color: 'FF404040' },
  ]);
  const verifyCol = colLetter(MASTER_COLUMNS, 'verification_status');
  addConditional(masterSheet, `${verifyCol}2:${verifyCol}1000`, [
    { value: 'UNVERIFIED', bg: 'FFFFF2CC', color: 'FF7F6000' },
    { value: 'VERIFIED', bg: 'FFC6EFCE', color: 'FF006100' },
  ]);
  const statusCol = colLetter(MASTER_COLUMNS, 'operating_status');
  addConditional(masterSheet, `${statusCol}2:${statusCol}1000`, [
    { value: 'PERMANENTLY_CLOSED', bg: 'FFFFC7CE', color: 'FF9C0006' },
    { value: 'TEMPORARILY_CLOSED', bg: 'FFFFEB9C', color: 'FF9C5700' },
  ]);
  const subCol = colLetter(MASTER_COLUMNS, 'submission_status');
  addConditional(masterSheet, `${subCol}2:${subCol}1000`, [
    { value: 'ON_HOLD', bg: 'FFFFC7CE', color: 'FF9C0006' },
    { value: 'EXCLUDED_NON_BOOKSTORE', bg: 'FFEDEDED', color: 'FF595959' },
  ]);
  // Column notes / input hints on a few cells of the header row.
  masterSheet.getCell('A1').note =
    '本地唯一 ID；請勿手動改 intake_id。正式 bookstore_id 准入後才填。';
  masterSheet.getCell(`${colLetter(MASTER_COLUMNS, 'district')}1`).note =
    '18 區代碼；請由下拉選單選擇。';
  masterSheet.getCell(`${colLetter(MASTER_COLUMNS, 'latitude')}1`).note =
    '無可靠經緯度時留空，不要猜測。';
  masterSheet.getCell(`${colLetter(MASTER_COLUMNS, 'duplicate_status')}1`).note =
    '自動只標示候選；CONFIRMED_DUPLICATE/MERGED 必須人工確認。';

  const sourceSheet = workbook.addWorksheet('Sources');
  const sourceRows = dataset.sources.map((s) => ({
    source_id: s.source_id,
    source_file: s.source_file,
    source_type: s.source_type,
    source_url: s.source_url,
    original_name: s.original_name,
    original_address: s.original_address,
    original_description: s.original_description,
    extracted_text: s.extracted_text,
    collected_at: s.collected_at,
    parse_status: s.parse_status,
    related_intake_id: s.related_intake_id,
    notes: s.notes,
  }));
  styleTable(sourceSheet, 'SourcesTable', SOURCE_COLUMNS, sourceRows, {
    widths: {
      source_id: 15,
      source_file: 30,
      source_type: 18,
      source_url: 24,
      original_name: 28,
      original_address: 30,
      original_description: 50,
      extracted_text: 64,
      collected_at: 18,
      parse_status: 22,
      related_intake_id: 15,
      notes: 40,
    },
    wrapColumns: [
      'source_file',
      'original_name',
      'original_address',
      'original_description',
      'extracted_text',
      'notes',
    ],
  });
  addDropdown(sourceSheet, colLetter(SOURCE_COLUMNS, 'source_type'), [
    'personal_text',
    'network_text',
    'image_screenshot',
  ]);
  addDropdown(sourceSheet, colLetter(SOURCE_COLUMNS, 'parse_status'), ALLOWED_VALUES.parse_status);

  const dupSheet = workbook.addWorksheet('Duplicates');
  const dupRows = dataset.duplicates.map((row) => ({ ...row }));
  styleTable(dupSheet, 'DuplicatesTable', DUPLICATE_COLUMNS, dupRows, {
    widths: {
      candidate_group_id: 15,
      record_a: 16,
      record_b: 16,
      match_reason: 46,
      match_score: 11,
      conflicting_fields: 24,
      suggested_action: 36,
      review_status: 16,
      reviewer_notes: 42,
    },
    wrapColumns: ['match_reason', 'suggested_action', 'reviewer_notes'],
  });
  addDropdown(
    dupSheet,
    colLetter(DUPLICATE_COLUMNS, 'review_status'),
    ALLOWED_VALUES.review_status,
  );
  const dupReviewCol = colLetter(DUPLICATE_COLUMNS, 'review_status');
  addConditional(dupSheet, `${dupReviewCol}2:${dupReviewCol}1000`, [
    { value: 'UNREVIEWED', bg: 'FFFFF2CC', color: 'FF7F6000' },
    { value: 'CONFIRMED', bg: 'FFC6EFCE', color: 'FF006100' },
    { value: 'REJECTED', bg: 'FFEDEDED', color: 'FF595959' },
  ]);

  const dictSheet = workbook.addWorksheet('Data Dictionary');
  const dictionaryRows = buildDictionaryRows();
  const dictHeader = DATA_DICTIONARY_COLUMNS.map((name) => ({ name }));
  dictSheet.addTable({
    name: 'DataDictionaryTable',
    ref: `A1:${columnLetter(DATA_DICTIONARY_COLUMNS.length)}${dictionaryRows.length + 1}`,
    headerRow: true,
    totalsRow: false,
    style: { theme: 'TableStyleMedium2', showRowStripes: true },
    columns: dictHeader,
    rows: dictionaryRows,
  });
  dictSheet.views = [{ state: 'frozen', ySplit: 1 }];
  [12, 24, 54, 14, 48, 48, 34].forEach((width, index) => {
    dictSheet.getColumn(index + 1).width = width;
  });
  for (let rowIndex = 2; rowIndex <= dictionaryRows.length + 1; rowIndex += 1) {
    for (let col = 1; col <= DATA_DICTIONARY_COLUMNS.length; col += 1) {
      dictSheet.getCell(rowIndex, col).alignment = { wrapText: true, vertical: 'top' };
    }
  }
  dictSheet.autoFilter = `A1:G${dictionaryRows.length + 1}`;

  const changeSheet = workbook.addWorksheet('Change Log');
  const changeRows = dataset.changeLog.map((row) => ({ ...row }));
  styleTable(changeSheet, 'ChangeLogTable', CHANGE_LOG_COLUMNS, changeRows, {
    widths: {
      intake_id: 14,
      change_time: 21,
      changed_field: 18,
      old_value: 36,
      new_value: 36,
      change_reason: 32,
      change_source: 20,
      operator: 18,
      review_status: 14,
    },
    wrapColumns: ['old_value', 'new_value', 'change_reason'],
  });
  addDropdown(changeSheet, colLetter(CHANGE_LOG_COLUMNS, 'review_status'), [
    'AUTO',
    'PENDING',
    'REVIEWED',
  ]);
  for (let row = 2; row <= Math.max(2, dataset.changeLog.length + 1); row += 1) {
    const cell = changeSheet.getCell(row, 2);
    if (cell.value instanceof Date) cell.numFmt = 'yyyy-mm-dd hh:mm:ss';
  }

  const queueSheet = workbook.addWorksheet('Submission Queue');
  const queueRows = dataset.submissionQueue.map((row) => ({ ...row }));
  styleTable(queueSheet, 'SubmissionQueueTable', SUBMISSION_QUEUE_COLUMNS, queueRows, {
    widths: {
      intake_id: 14,
      name_zh: 26,
      readiness_status: 28,
      missing_required_fields: 36,
      unresolved_conflicts: 30,
      image_status: 16,
      target_operation: 18,
      submission_notes: 44,
      last_exported_at: 20,
    },
    wrapColumns: ['missing_required_fields', 'unresolved_conflicts', 'submission_notes'],
  });
  addDropdown(
    queueSheet,
    colLetter(SUBMISSION_QUEUE_COLUMNS, 'readiness_status'),
    ALLOWED_VALUES.readiness_status,
  );
  addDropdown(
    queueSheet,
    colLetter(SUBMISSION_QUEUE_COLUMNS, 'target_operation'),
    ALLOWED_VALUES.target_operation,
  );
  const readyCol = colLetter(SUBMISSION_QUEUE_COLUMNS, 'readiness_status');
  addConditional(queueSheet, `${readyCol}2:${readyCol}1000`, [
    { value: 'READY_FOR_SUBMISSION', bg: 'FFC6EFCE', color: 'FF006100' },
    { value: 'BLOCKED_UNRESOLVED_CONFLICT', bg: 'FFFFC7CE', color: 'FF9C0006' },
    { value: 'NEEDS_VERIFICATION', bg: 'FFFFF2CC', color: 'FF7F6000' },
  ]);

  await workbook.xlsx.writeFile(filePath);
}

export interface ReadWorkbookResult {
  masters: Array<Record<string, string>>;
  sources: Array<Record<string, string>>;
  duplicates: Array<Record<string, string>>;
  changeLog: Array<Record<string, string>>;
  submissionQueue: Array<Record<string, string>>;
}

function cellToString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value === 'object' && 'text' in value)
    return String((value as { text?: unknown }).text ?? '');
  if (typeof value === 'object' && 'result' in value) {
    return String((value as { result?: unknown }).result ?? '');
  }
  return '';
}

function readSheet(
  workbook: ExcelJS.Workbook,
  sheetName: string,
  columns: readonly string[],
): Array<Record<string, string>> {
  const worksheet = workbook.getWorksheet(sheetName);
  if (!worksheet) throw new Error(`Workbook is missing sheet "${sheetName}"`);
  const headerMap = new Map<number, string>();
  worksheet.getRow(1).eachCell((cell, colNumber) => {
    const header = cellToString(cell.value).trim();
    if (header) headerMap.set(colNumber, header);
  });
  const out: Array<Record<string, string>> = [];
  const keyColumn = columns[0]!;
  for (let rowNumber = 2; rowNumber <= worksheet.rowCount; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber);
    const record: Record<string, string> = {};
    let hasKey = false;
    for (const [colNumber, header] of headerMap) {
      if (!columns.includes(header)) continue;
      const value = cellToString(row.getCell(colNumber).value).trim();
      record[header] = value;
      if (header === keyColumn && value) hasKey = true;
    }
    if (hasKey) out.push(record);
  }
  return out;
}

export async function readIntakeWorkbook(filePath: string): Promise<ReadWorkbookResult> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);
  return {
    masters: readSheet(workbook, 'Master', MASTER_COLUMNS),
    sources: readSheet(workbook, 'Sources', SOURCE_COLUMNS),
    duplicates: readSheet(workbook, 'Duplicates', DUPLICATE_COLUMNS),
    changeLog: readSheet(workbook, 'Change Log', CHANGE_LOG_COLUMNS),
    submissionQueue: readSheet(workbook, 'Submission Queue', SUBMISSION_QUEUE_COLUMNS),
  };
}

export function summarizeWorkbook(dataset: IntakeDataset): Record<string, number> {
  return {
    masters: dataset.masters.length,
    sources: dataset.sources.length,
    duplicates: dataset.duplicates.length,
    dictionaryRows: buildDictionaryRows().length,
    changeLog: dataset.changeLog.length,
    submissionQueue: dataset.submissionQueue.length,
  };
}

export { DISTRICT_LABEL_BY_CODE, CATEGORIES };
