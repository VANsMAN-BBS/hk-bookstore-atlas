import type { CategoryCode, DistrictCode } from '@hkb/shared';
import { DISTRICTS } from '@hkb/shared';
import type { NameFeatures, OperatingStatus } from './types';

const SIMPLIFIED_TO_TRADITIONAL: Record<string, string> = Object.fromEntries(
  [
    '乐樂',
    '书書',
    '旧舊',
    '园園',
    '华華',
    '国國',
    '际際',
    '龙龍',
    '汉漢',
    '团團',
    '艺藝',
    '术術',
    '馆館',
    '报報',
    '处處',
    '务務',
    '动動',
    '风風',
    '读讀',
    '阅閱',
    '览覽',
    '学學',
    '经經',
    '济濟',
    '长長',
    '梦夢',
    '诗詩',
    '画畫',
    '绘繪',
    '杂雜',
    '货貨',
    '综綜',
    '类類',
    '别別',
    '传傳',
    '体體',
    '资資',
    '讯訊',
    '网網',
    '页頁',
    '点點',
    '题題',
    '铁鐵',
    '摊攤',
    '楼樓',
    '阁閣',
    '飞飛',
    '云雲',
    '发發',
    '现現',
    '电電',
    '视視',
    '广廣',
    '场場',
    '买買',
    '卖賣',
    '价價',
    '钱錢',
    '银銀',
    '门門',
    '铺鋪',
    '号號',
    '码碼',
    '线線',
    '区區',
    '湾灣',
    '环環',
    '铜銅',
    '锣鑼',
    '东東',
    '观觀',
    '贡貢',
    '锦錦',
    '屿嶼',
    '窝窩',
    '鱼魚',
    '树樹',
    '选選',
    '兽獸',
    '独獨',
    '络絡',
    '来來',
    '个個',
    '图圖',
    '记記',
    '录錄',
    '详詳',
    '细細',
    '备備',
    '签簽',
    '层層',
    '话話',
    '联聯',
    '营營',
    '业業',
    '时時',
    '间間',
    '状狀',
    '态態',
    '暂暫',
    '结結',
    '闭閉',
    '关關',
    '开開',
    '启啟',
    '复復',
    '评評',
    '论論',
    '购購',
    '这這',
    '与與',
    '为為',
    '台臺',
    '万萬',
    '档檔',
    '说說',
    '见見',
    '实實',
    '简簡',
    '单单',
    '双双',
    '边邊',
    '过過',
    '还還',
    '里裡',
    '么麼',
    '陈陳',
    '岛島',
    '无無',
    '鹄鵠',
    '范範',
    '钟鐘',
    '尝嘗',
    '标標',
    '组組',
    '织織',
    '协協',
    '会會',
    '议議',
    '纸紙',
    '邮郵',
    '递遞',
    '鲗鰂',
  ].map((pair) => [pair[0]!, pair[1]!]),
);

export function toTraditional(value: string): string {
  return [...value.normalize('NFKC')].map((ch) => SIMPLIFIED_TO_TRADITIONAL[ch] ?? ch).join('');
}

export const REGION_TO_DISTRICT: Record<string, DistrictCode> = {
  深水埗: 'SHAM_SHUIPO',
  旺角: 'YAU_TSIM_MONG',
  油麻地: 'YAU_TSIM_MONG',
  佐敦: 'YAU_TSIM_MONG',
  尖沙咀: 'YAU_TSIM_MONG',
  土瓜灣: 'KOWLOON_CITY',
  九龍塘: 'KOWLOON_CITY',
  九龍城: 'KOWLOON_CITY',
  西營盤: 'CENTRAL_AND_WESTERN',
  中環: 'CENTRAL_AND_WESTERN',
  中上環: 'CENTRAL_AND_WESTERN',
  上環: 'CENTRAL_AND_WESTERN',
  西環: 'CENTRAL_AND_WESTERN',
  灣仔: 'WAN_CHAI',
  銅鑼灣: 'WAN_CHAI',
  北角: 'EASTERN',
  鰂魚涌: 'EASTERN',
  柴灣: 'EASTERN',
  黃竹坑: 'SOUTHERN',
  觀塘: 'KWUN_TONG',
  沙田: 'SHA_TIN',
  大埔: 'TAI_PO',
  西貢: 'SAI_KUNG',
  屯門: 'TUEN_MUN',
  錦田: 'YUEN_LONG',
  元朗: 'YUEN_LONG',
  坪洲島: 'ISLANDS',
  坪洲: 'ISLANDS',
  長洲島: 'ISLANDS',
  長洲: 'ISLANDS',
  大嶼山: 'ISLANDS',
  梅窩: 'ISLANDS',
  香港仔: 'SOUTHERN',
};

export const DISTRICT_LABEL_BY_CODE: Record<string, string> = Object.fromEntries(
  DISTRICTS.map((district) => [district.code, toTraditional(district.name_zh)]),
);

export function resolveDistrict(text: string | null | undefined): DistrictCode | null {
  if (!text) return null;
  const key = toTraditional(text).replace(/[（）()\s]/g, '');
  for (const [label, code] of Object.entries(REGION_TO_DISTRICT)) {
    if (key.includes(label)) return code;
  }
  return null;
}

export function traditionalizeDistrictCode(code: DistrictCode): string {
  return DISTRICT_LABEL_BY_CODE[code] ?? code;
}

export function parseRegionFromName(rawName: string): {
  name: string;
  region: DistrictCode | null;
} {
  const match = /[（(]([^）)]+)[）)]\s*$/.exec(rawName);
  if (!match?.[1]) return { name: toTraditional(rawName.trim()), region: null };
  const region = resolveDistrict(match[1]);
  if (!region) return { name: toTraditional(rawName.trim()), region: null };
  return { name: toTraditional(rawName.slice(0, match.index).trim()), region };
}

export function stripBranchPrefix(name: string): string {
  const cleaned = name.trim();
  for (const prefix of [
    '銅鑼灣',
    '灣仔',
    '北角',
    '旺角',
    '中環',
    '西環',
    '柴灣',
    '佐敦',
    '沙田',
    '大埔',
  ]) {
    if (cleaned.startsWith(prefix) && cleaned.length > prefix.length + 1) {
      return cleaned.slice(prefix.length);
    }
  }
  return cleaned;
}

export function parseNameFeatures(rawName: string): NameFeatures {
  const displayRaw = rawName.normalize('NFKC').trim();
  const trad = toTraditional(displayRaw);
  const zhRuns = (trad.match(/[\u3040-\u30ff\u3400-\u9fff]+/g) ?? []).filter(
    (run) => run.length > 0,
  );
  const zhFullRaw = zhRuns.join('');
  const zhCore = stripBranchPrefix(zhFullRaw).replace(/[^\u3400-\u9fff]/g, '');
  const latinLeadingMatch = /^([A-Za-z][A-Za-z0-9&.'-]*(?:\s+[A-Za-z0-9&.'-]+)*)/.exec(displayRaw);
  const latinTrailingMatch = /([A-Za-z][A-Za-z0-9&.'-]*(?:\s+[A-Za-z0-9&.'-]+)*)\s*$/.exec(
    displayRaw,
  );
  const latinLeading =
    /[\u3400-\u9fff]/.test(displayRaw) && latinLeadingMatch?.[1] ? latinLeadingMatch[1].trim() : '';
  const latinTrailing =
    /[\u3400-\u9fff]/.test(displayRaw) && latinTrailingMatch?.[1]
      ? latinTrailingMatch[1].trim()
      : '';
  const latinOnly = !/[\u3400-\u9fff]/.test(displayRaw);
  const enFull = latinOnly ? displayRaw.replace(/\s+/g, ' ').trim() : latinLeading || latinTrailing;
  const rawTokens = (enFull.match(/[A-Za-z][A-Za-z0-9&.'-]*/g) ?? [])
    .map((token) => token.toLowerCase().replace(/[^a-z0-9]/g, ''))
    .filter((token) => token.length >= 2);
  const generic = new Set([
    'the',
    'and',
    'of',
    'in',
    'at',
    'book',
    'books',
    'bookshop',
    'bookstore',
    'store',
    'shop',
    'co',
    'company',
    'limited',
    'ltd',
    'hong',
    'kong',
    'hk',
    'mr',
    'daniel',
    'x',
    'house',
    'press',
    'university',
    'literature',
    'publishing',
    'publishers',
    'village',
  ]);
  const enTokens = [
    ...new Set(rawTokens.filter((token) => !generic.has(token) && token.length >= 2)),
  ];
  return {
    displayRaw,
    zhFull: zhFullRaw,
    zhCore,
    zhRuns,
    enFull,
    enTokens,
    latinLeading,
    latinTrailing,
  };
}

export function normalizeLatinKey(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

export function normalizeZhKey(value: string): string {
  return toTraditional(value)
    .toLowerCase()
    .replace(/[^\u3400-\u9fff0-9]/g, '');
}

export function bigramDice(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const grams = (value: string): string[] => {
    const out: string[] = [];
    for (let i = 0; i < value.length - 1; i += 1) out.push(value.slice(i, i + 2));
    return out;
  };
  const ga = grams(a);
  const gb = grams(b);
  const map = new Map<string, number>();
  for (const gram of ga) map.set(gram, (map.get(gram) ?? 0) + 1);
  let overlap = 0;
  for (const gram of gb) {
    const count = map.get(gram) ?? 0;
    if (count > 0) {
      overlap += 1;
      map.set(gram, count - 1);
    }
  }
  return (2 * overlap) / (ga.length + gb.length);
}

export function normalizeOperatingStatusFromText(
  text: string | null | undefined,
  sourceType: string,
): { status: OperatingStatus; note: string } {
  const value = (text ?? '').normalize('NFKC');
  if (
    /永久停[業业]|永久停业|已經停業|已经停业|已停業|已停业|已結業|已结业|結束營業|结束营业|8\.31\s*結業|8\.31\s*结业/.test(
      value,
    )
  ) {
    return { status: 'PERMANENTLY_CLOSED', note: '來源明示永久停業／已結業' };
  }
  if (/營業中|营业中|正常營業|正常营业/.test(value)) {
    return { status: 'OPEN', note: '來源明示營業中' };
  }
  if (/暫停營業|暂停营业|已暫停營業|已暂停营业/.test(value)) {
    return { status: 'TEMPORARILY_CLOSED', note: '來源明示暫停營業' };
  }
  if (/即將停業|即将停业/.test(value)) {
    return { status: 'OPEN', note: '來源標示即將停業（仍列為營業中，附停業日期）' };
  }
  if (/已經關門|已经关门|關門|关门/.test(value)) {
    return { status: 'UNKNOWN', note: '來源用語「關門」未明確永久或暫時，待人工確認' };
  }
  if (/沒開門|没开门|未營業|未营业/.test(value)) {
    return { status: 'UNKNOWN', note: '到訪時未開門（不代表永久停業）' };
  }
  if (sourceType === 'image_screenshot') {
    return { status: 'OPEN', note: '截圖營業時間表列為營業中（無停業備註）' };
  }
  return { status: 'UNKNOWN', note: '來源未明示營業狀態' };
}

export function deriveCategoryHints(text: string, bucket?: string): CategoryCode[] {
  const hints = new Set<CategoryCode>();
  const content = `${toTraditional(text)} ${bucket ?? ''}`;
  if (/二手|舊書|旧书/.test(content)) hints.add('SECOND_HAND');
  if (/漫畫|漫画/.test(content)) hints.add('COMIC');
  if (/英文|法文|日文|外文/.test(content)) hints.add('FOREIGN_LANGUAGE');
  if (/神學|神学|宗教/.test(content)) hints.add('RELIGIOUS');
  if (/藝術|艺术|繪本|绘本/.test(content)) hints.add('ART_DESIGN');
  if (/學術|学术|大學出版社|大学出版社/.test(content)) hints.add('ACADEMIC');
  if (/獨立|独立/.test(content)) hints.add('INDEPENDENT');
  if (/兒童|儿童|童書|童书/.test(content)) hints.add('CHILDREN');
  if (/珍本|Rare Books/i.test(content)) hints.add('RARE_BOOKS');
  if (/攝影|摄影/.test(content)) hints.add('PHOTOGRAPHY');
  if (/線上|线上/.test(content)) hints.add('ONLINE_WITH_PHYSICAL_STORE');
  return [...hints].sort();
}

export function detectUrls(text: string): { websites: string[]; social: string[] } {
  const urls = text.match(/https?:\/\/[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]+/g) ?? [];
  const websites = urls.filter((url) => !/instagram\.com|facebook\.com|fb\.com/i.test(url));
  const social = urls.filter((url) => /instagram\.com|facebook\.com|fb\.com/i.test(url));
  return { websites: [...new Set(websites)], social: [...new Set(social)] };
}

export function extractAddressFromText(text: string): string | null {
  const match =
    /(?:香港)?[^\s，。；;]{0,12}(?:街|道|路|里|巷)[^\s，。；;]{0,24}(?:號|号)[^\s，。；;]{0,20}/.exec(
      text,
    );
  if (match?.[0] && /(?:號|号)/.test(match[0])) return match[0].trim();
  return null;
}

export function isLikelyNonBookstore(name: string, description: string, bucket?: string): boolean {
  if (bucket === 'independent_new_bookstore' || bucket === 'independent_old_bookstore')
    return false;
  if (bucket === 'chain_or_publisher_bookstore') return false;
  const text = toTraditional(`${name} ${description}`);
  if (/圖書館|非營利組織|社區中心|度假村|大廈|富德樓/.test(text)) {
    if (/書店|书店|書屋|书屋|書房|书房|書室|书室|書館|书馆/.test(name)) return false;
    return true;
  }
  if (/不是書店|不是书店/.test(description)) return true;
  return false;
}
