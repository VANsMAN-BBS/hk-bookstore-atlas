import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  deriveCategoryHints,
  extractAddressFromText,
  normalizeOperatingStatusFromText,
  parseRegionFromName,
  resolveDistrict,
  toTraditional,
  traditionalizeDistrictCode,
} from './normalize';
import type {
  OperatingStatus,
  SourceFileInventoryRow,
  SourceRecordInput,
  SourceType,
} from './types';

interface TranscriptionRow {
  row: number;
  region: string;
  raw_name: string;
  name: string;
  hours: string;
  remarks: string;
  star?: boolean;
}
interface TranscriptionSource {
  file_name: string;
  kind: string;
  rows: TranscriptionRow[];
}
interface TranscriptionFile {
  note?: string;
  sources: TranscriptionSource[];
}

export interface ExtractedSourceData {
  files: SourceFileInventoryRow[];
  records: SourceRecordInput[];
}

const TEXT_EXTENSIONS = new Set(['.txt', '.md', '.csv', '.json', '.html', '.htm']);

function decodeText(buffer: Buffer): { text: string; encoding: string } {
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(buffer), encoding: 'utf-8' };
  } catch {
    return { text: new TextDecoder('gb18030').decode(buffer), encoding: 'gb18030' };
  }
}

function fileTypeOf(fileName: string): string {
  return path.extname(fileName).replace(/^\./, '').toLowerCase() || 'unknown';
}

function cleanLine(value: string): string {
  return value
    .replace(/[\u200b\u200c\ufeff\ue000-\uf8ff]/g, '')
    .split('\u200d')
    .join('')
    .trim();
}

function parsePersonalText(fileName: string): SourceRecordInput[] {
  const lines = readFileSync(fileName, 'utf8')
    .split(/\r?\n/)
    .map(cleanLine)
    .filter((line) => line.length > 0);
  const starts: number[] = [];
  lines.forEach((line, index) => {
    if (/^\d+\.\s+/.test(line)) starts.push(index);
  });
  const out: SourceRecordInput[] = [];
  for (let i = 0; i < starts.length; i += 1) {
    const start = starts[i]!;
    const end = i + 1 < starts.length ? starts[i + 1]! : lines.length;
    const block = lines.slice(start, end);
    const first = block[0]!;
    const match = /^(\d+)\.\s+(.+)$/.exec(first);
    if (!match) continue;
    const itemNumber = Number(match[1]);
    const rawName = cleanLine(match[2]!);
    let cursor = 1;
    let rating = '';
    const ratingMatch = /^(\d+(?:\.\d+)?)\((\d[\d,]*)\)$/.exec(block[cursor] ?? '');
    if (ratingMatch) {
      rating = `${ratingMatch[1]} (${ratingMatch[2]})`;
      cursor += 1;
    }
    const remaining = block
      .slice(cursor)
      .map(cleanLine)
      .filter((line) => line && line !== '备注');
    const typeHint = remaining[0] && remaining[0].length <= 20 ? remaining[0] : '';
    const descriptionLines = typeHint ? remaining.slice(1) : remaining;
    const description = descriptionLines.join(' ').trim();
    const context = block.join('\n');

    // Special case: personal list entry #42 names a building address with the
    // bookstore inside ("1301 书式生活书店"). Preserve the building context but
    // make the candidate bookstore explicit.
    if (itemNumber === 42 && /书式生活书店|書式生活書店/.test(context)) {
      const name = '書式生活書店';
      const address = '觀塘成業街19-21號成業工業大廈1301室';
      const desc = `個人清單第42項原列「成業工業大廈」：觀塘成業街19-21號1301 書式生活書店（到訪時沒開門）`;
      out.push({
        source_file: fileName,
        source_file_id: '',
        source_type: 'personal_text',
        original_name: rawName,
        raw_name: rawName,
        name_override: name,
        region_text: '觀塘',
        district: 'KWUN_TONG',
        original_address: address,
        original_description: desc,
        extracted_text: `#${itemNumber} ${rawName} | 觀塘成業街19-21號1301 書式生活書店 沒開門`,
        source_context: context,
        status_hint: 'UNKNOWN',
        category_hints: [],
        entity_hint: '獨立書店',
        bucket: 'personal_list',
        notes: `rating=${rating || 'none'}; parsed from building name entry; original entry #42`,
        extracted_by: 'personal_text_regex_v1',
      });
      continue;
    }

    const parsedRegion = parseRegionFromName(rawName);
    let name = parsedRegion.name;
    let regionHint: string | null = null;
    let branchHint = '';
    let district: SourceRecordInput['district'] = parsedRegion.region;
    const branchSuffix = /\s*[-－]\s*(.+?店)\s*$/.exec(name);
    if (branchSuffix?.[1]) {
      branchHint = toTraditional(branchSuffix[1].trim());
      name = name.slice(0, branchSuffix.index).trim();
      if (!district) district = resolveDistrict(branchHint);
    }
    if (district) regionHint = traditionalizeDistrictCode(district);
    const nameWithoutRegion = name;
    const fullText = `${typeHint} ${description}`;
    const status = normalizeOperatingStatusFromText(fullText, 'personal_text');
    const categoryHints = deriveCategoryHints(fullText, `personal_list ${rawName} ${typeHint}`);
    const address = extractAddressFromText(description);
    out.push({
      source_file: fileName,
      source_file_id: '',
      source_type: 'personal_text',
      original_name: rawName,
      raw_name: rawName,
      name_override: toTraditional(nameWithoutRegion),
      region_text: regionHint,
      district,
      original_address: address,
      original_description: [typeHint, description].filter(Boolean).join('；') || null,
      extracted_text: `#${itemNumber} ${rawName} | rating ${rating || 'none'} | ${typeHint}`,
      source_context: context,
      status_hint: status.status,
      category_hints: categoryHints,
      entity_hint: typeHint || undefined,
      bucket: 'personal_list',
      notes: [
        `item=#${itemNumber}`,
        rating ? `rating=${rating}` : '',
        branchHint ? `branch_suffix=${branchHint}` : '',
        'hours=not provided',
      ]
        .filter(Boolean)
        .join('; '),
      extracted_by: 'personal_text_regex_v1',
    });
  }
  return out;
}

const REGION_HEADER_RE = /^\[星R\]\s*(.+)$/;

function parseNetworkText(fileName: string, sourceLabel: string): SourceRecordInput[] {
  const lines = readFileSync(fileName, 'utf8')
    .split(/\r?\n/)
    .map(cleanLine)
    .filter((line) => line.length > 0);
  let currentRegion = '';
  const out: SourceRecordInput[] = [];
  const pushEntry = (
    rawName: string,
    regionText: string,
    description: string,
    emoji: string,
    lineNumber: number,
    relationNote = '',
  ): void => {
    const cleanedName = rawName.replace(/^(?:📚|📖)\s*/, '').trim();
    if (!cleanedName) return;
    const district = resolveDistrict(regionText);
    const status = normalizeOperatingStatusFromText(description, 'network_text');
    const categoryHints = deriveCategoryHints(description, emoji === '📖' ? '舊書' : '新書');
    const isNonBookstore = /不是書店|不是书店|建築|建筑/.test(description);
    out.push({
      source_file: fileName,
      source_file_id: '',
      source_type: 'network_text',
      original_name: cleanedName,
      raw_name: cleanedName,
      name_override: toTraditional(cleanedName),
      region_text: regionText || null,
      district: district ?? null,
      original_address: extractAddressFromText(description),
      original_description: description,
      extracted_text: `${emoji} ${cleanedName}（${regionText}）：${description}`,
      source_context: `${sourceLabel} 第 ${lineNumber} 行${relationNote ? `；${relationNote}` : ''}`,
      status_hint: status.status,
      category_hints: categoryHints,
      entity_hint: isNonBookstore
        ? '相關場所（非書店）'
        : emoji === '📖'
          ? '二手書店'
          : emoji === '📚'
            ? '書店'
            : undefined,
      bucket: emoji === '📖' ? 'network_old' : emoji === '📚' ? 'network_new' : 'network_unmarked',
      notes: [status.note, relationNote].filter(Boolean).join('; '),
      extracted_by: `${sourceLabel}_regex_v1`,
    });
  };

  lines.forEach((line, index) => {
    const lineNumber = index + 1;
    if (line === '图例' || line === '圖例' || line.startsWith('📚：') || line.startsWith('📖：'))
      return;
    const regionHeader = REGION_HEADER_RE.exec(line);
    if (regionHeader?.[1]) {
      currentRegion = regionHeader[1].trim();
      return;
    }
    if (!/(?:📚|📖)/.test(line) && !/[（(][^）)]+[）)]\s*[：:]/.test(line)) return;

    // Co-located tenants in the same building/line.
    if (/富德樓|富德楼/.test(line) && /藝鵠|艺鹄|一坪半|TBC/.test(line)) {
      const region = currentRegion || '灣仔';
      pushEntry(
        '富德樓',
        region,
        line
          .replace(/^(?:📚|📖)\s*/, '')
          .split(/[：:]/)
          .slice(1)
          .join('：'),
        '📚',
        lineNumber,
      );
      const parts = line.replace(/^(?:📚|📖)\s*/, '').split(/[；;。]/);
      for (const part of parts) {
        const match = /^(藝鵠|艺鹄|一坪半|TBC)\s*[：:]\s*(.*)$/i.exec(part.trim());
        if (match?.[1] && match[2]) {
          const name = match[1].toUpperCase() === 'TBC' ? 'TBC' : toTraditional(match[1]);
          pushEntry(
            name,
            region,
            match[2].trim(),
            '📚',
            lineNumber,
            'same paragraph as 富德樓（同址租戶，不是同一書店）',
          );
        }
      }
      return;
    }

    // A comma-separated reading note without colons (中上環 line): keep each
    // bookstore as its own candidate; options the author had not visited stay
    // marked as reference-only in the description.
    if (/上海印書館|上海印书馆/.test(line) && /這些我要麼去過|这些我要么去过/.test(line)) {
      const region = currentRegion || '中上環';
      const rawSegments = line.replace(/^(?:📚|📖)\s*/, '').split('、');
      rawSegments.forEach((segment, segmentIndex) => {
        const emoji = /📖/.test(segment) ? '📖' : /📚/.test(segment) ? '📚' : '';
        const cleaned = segment.replace(/(?:📚|📖)\s*/g, '').trim();
        const marker = cleaned.indexOf('这些我要么去过') >= 0 ? '这些我要么去过' : '這些我要麼去過';
        const markerIndex = cleaned.indexOf(marker);
        let name = cleaned;
        let description = '中上環清單：作者表示部分未到訪或未詳，僅供參考，日後或再補充。';
        if (markerIndex > 0) {
          name = cleaned.slice(0, markerIndex).trim();
          description = `${cleaned.slice(markerIndex).trim()}（中上環清單，作者未全部到訪）`;
        } else if (rawSegments.length > 1) {
          description = '中上環清單：作者表示部分未到訪或未詳，僅供參考，日後或再補充。';
        }
        if (name) pushEntry(name, region, description, emoji, lineNumber);
        void segmentIndex;
      });
      return;
    }

    // A line can contain multiple entries separated by 、.
    const segments =
      line.includes('、') && /(?:📚|📖)[^、]*、(?:📚|📖)/.test(line) ? line.split('、') : [line];
    for (const segment of segments) {
      const cleaned = segment.replace(/^(?:📚|📖)\s*/, '').trim();
      if (!cleaned) continue;
      const match = /^([^：:]+?)\s*(?:[（(]([^）)]+)[）)])?\s*[：:]\s*(.*)$/.exec(cleaned);
      if (!match) continue;
      const entryName = match[1]!.trim();
      const parenRegion = match[2]?.trim() ?? '';
      const description = match[3]!.trim();
      const emoji = /📖/.test(segment) ? '📖' : /📚/.test(segment) ? '📚' : '';
      let regionText = parenRegion || currentRegion;
      const regionFromParen = resolveDistrict(parenRegion);
      if (!parenRegion && currentRegion) regionText = currentRegion;
      if (regionFromParen) regionText = parenRegion;
      if (/中上環/.test(regionText)) regionText = '中上環';
      pushEntry(entryName, regionText, description, emoji, lineNumber);

      if (/梅窩好老土|梅窝好老土/.test(entryName)) {
        const vibeMatch = /vibe\s*是書店也是唱片店|vibe\s*是书店也是唱片店/i.exec(description);
        if (vibeMatch) {
          pushEntry(
            'vibe',
            regionText,
            '碼頭附近的 bookstore + record shop（與梅窩好老土同一段描述，歸屬未確認）',
            '📚',
            lineNumber,
            'sibling mention in 梅窩好老土 paragraph; not confirmed bookstore identity',
          );
        }
      }
    }
  });
  return out;
}

function parseTranscriptions(
  transcriptionsPath: string | undefined,
  fileName: string,
): TranscriptionSource | null {
  if (!transcriptionsPath) return null;
  const parsed = JSON.parse(readFileSync(transcriptionsPath, 'utf8')) as TranscriptionFile;
  return parsed.sources.find((source) => source.file_name === fileName) ?? null;
}

function parseImageScreenshot(fileName: string, source: TranscriptionSource): SourceRecordInput[] {
  return source.rows.map((row) => {
    const status = normalizeOperatingStatusFromText(
      `${row.hours} ${row.remarks}`,
      'image_screenshot',
    );
    const name = toTraditional(row.name);
    const descriptionParts = [row.hours, row.remarks].filter(Boolean);
    const text = `row ${row.row}: 區域=${row.region}; 店名=${row.raw_name}; 營業時間=${row.hours}; 備註=${row.remarks}${row.star ? '; ★' : ''}`;
    const categoryHints = deriveCategoryHints(
      `${source.kind} ${row.hours} ${row.remarks}`,
      source.kind === 'independent_old_bookstore' ? '二手舊書' : '',
    );
    let entityHint = '獨立書店';
    if (source.kind === 'independent_old_bookstore') entityHint = '獨立舊書店';
    else if (source.kind === 'independent_new_bookstore') entityHint = '獨立新書店';
    else if (source.kind === 'chain_or_publisher_bookstore') {
      entityHint = /出版社/.test(name) ? '出版社書店' : '連鎖書店';
    }
    return {
      source_file: fileName,
      source_file_id: '',
      source_type: 'image_screenshot' as SourceType,
      original_name: row.raw_name,
      raw_name: row.raw_name,
      name_override: name,
      region_text: row.region,
      district: resolveDistrict(row.region),
      original_address: null,
      original_description: descriptionParts.join('；') || null,
      original_hours: row.hours,
      extracted_text: text,
      source_context: `manual transcription row ${row.row} (${source.kind})`,
      status_hint: status.status,
      category_hints: categoryHints,
      entity_hint: entityHint,
      bucket: source.kind,
      star: row.star,
      notes: [
        status.note,
        `screenshot row=${row.row}`,
        row.star ? 'starred' : '',
        'hours inferred from merged cells',
      ]
        .filter(Boolean)
        .join('; '),
      extracted_by: 'manual_screenshot_transcription_v1',
    };
  });
}

export function extractSourceDirectory(
  sourceDir: string,
  transcriptionsPath?: string,
): ExtractedSourceData {
  const names = readdirSync(sourceDir)
    .filter((name) => statSync(path.join(sourceDir, name)).isFile())
    .sort((a, b) => a.localeCompare(b, 'zh-Hant'));
  const files: SourceFileInventoryRow[] = [];
  const records: SourceRecordInput[] = [];
  let fileIndex = 0;
  for (const name of names) {
    fileIndex += 1;
    const fullPath = path.join(sourceDir, name);
    const stat = statSync(fullPath);
    const ext = path.extname(name).toLowerCase();
    const type = fileTypeOf(name);
    const sourceFileId = `SRC-${String(fileIndex).padStart(3, '0')}`;
    let encoding = '';
    let parseStatus = 'parsed';
    let notes = '';
    let extracted: SourceRecordInput[] = [];
    if (TEXT_EXTENSIONS.has(ext)) {
      const decoded = decodeText(readFileSync(fullPath));
      encoding = decoded.encoding;
      if (/个人来源/.test(name) && /书店原始数据/.test(name)) {
        extracted = parsePersonalText(fullPath);
      } else if (/网络来源/.test(name)) {
        extracted = parseNetworkText(fullPath, /新界/.test(name) ? '新界篇' : '港島篇');
      } else {
        parseStatus = 'unsupported_structure';
        notes =
          'Text file is not a recognised bookstore list format; kept in inventory for manual review';
      }
    } else if (ext === '.jpg' || ext === '.jpeg' || ext === '.png') {
      const transcription = parseTranscriptions(transcriptionsPath, name);
      if (transcription) {
        extracted = parseImageScreenshot(name, transcription);
        parseStatus = 'manual_transcription';
        notes =
          'Image read-only; table manually transcribed from screenshot (no OCR engine). Hours day spans inferred from merged cells; see source notes.';
      } else {
        parseStatus = 'unsupported_image';
        notes = 'Image has no local manual transcription; not parsed automatically';
      }
    } else {
      parseStatus = 'unsupported_format';
      notes = `No safe parser for .${type || 'unknown'} in this stage; file left untouched`;
    }
    extracted.forEach((record, index) => {
      record.source_file = name;
      record.source_file_id = sourceFileId;
      record.source_context = `${sourceFileId} / ${name} / record ${index + 1}: ${record.source_context}`;
      records.push(record);
    });
    files.push({
      source_file_id: sourceFileId,
      file_path: name,
      file_name: name,
      file_type: type,
      file_size: stat.size,
      encoding,
      extracted_items: extracted.length,
      parse_status: parseStatus,
      notes,
    });
  }
  return { files, records };
}

export function statusFromText(text: string, sourceType: string): OperatingStatus {
  return normalizeOperatingStatusFromText(text, sourceType).status;
}
