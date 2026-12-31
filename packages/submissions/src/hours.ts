import { normalizeUnicodeText } from './normalize';

/**
 * Deterministic parser for the free-text `營業時間` field.
 *
 * Supported examples (one rule per line or separated by `;` / `；`):
 *   星期一至五 10:00-19:00
 *   星期六 10:00-18:00；星期日休息
 *   每日 11:00-21:00
 *   星期二 休息
 *   Mon-Fri 10:00-19:00; Sat 10:00-18:00; Sun closed
 *   每日 24小時
 *   每日 10:00-14:00, 15:00-19:00
 *   星期五 22:00-02:00   (cross-midnight)
 *
 * Explicit "未知 / 不確定 / unknown" is accepted for new bookstores. Anything
 * that cannot be mapped deterministically to the structured opening_hours
 * schema is rejected with an actionable message instead of being guessed.
 */

export interface ParsedHoursRule {
  day_of_week: number;
  is_closed: boolean;
  is_24_hours: boolean;
  opens_at: string | null;
  closes_at: string | null;
  closes_next_day: boolean;
}

export type HoursParseKind = 'empty' | 'unknown' | 'rules' | 'invalid';

export interface HoursParseResult {
  kind: HoursParseKind;
  rules: ParsedHoursRule[];
  errors: string[];
  warnings: string[];
}

const DAY_NAMES_ZH: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  日: 7,
  天: 7,
};

const DAY_NAMES_EN: Record<string, number> = {
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  weds: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
  sun: 7,
  sunday: 7,
};

const UNKNOWN_HOURS =
  /^(?:未知|不確定|不詳|待確認|不清楚|未知營業時間|unknown|not sure|n\/a|na|tbd)/i;
const CLOSED_SPEC = /^(?:休息|休店|休息日|店休|closed)$/i;
const ALL_DAY_SPEC =
  /^(?:24\s*小時(?:營業)?|全日(?:營業)?|24\s*hours?|24\s*hrs?|open\s*24\s*hours?)$/i;
const PERIOD_LIST_SPEC =
  /^(?:\d{1,2}(?::\d{2})?\s*(?:-|~|to)\s*\d{1,2}(?::\d{2})?)(?:\s*[,，、/]\s*\d{1,2}(?::\d{2})?\s*(?:-|~|to)\s*\d{1,2}(?::\d{2})?)*$/i;
const TRAILING_SPEC = new RegExp(
  `^(.*?)\\s*((?:休息|休店|休息日|店休|closed|24\\s*小時(?:營業)?|全日(?:營業)?|24\\s*hours?|24\\s*hrs?|open\\s*24\\s*hours?|${PERIOD_LIST_SPEC.source.slice(1, -1)}))$`,
  'i',
);

const HOLIDAY_HINT = /(公眾假期|公众假期|公休|假期|public\s*holiday|holidays?)/i;

function normalizeHoursText(text: string): string {
  return normalizeUnicodeText(text)
    .replace(/[–—−‐‑]/g, '-')
    .replace(/[～~]/g, '-')
    .replace(/[至到]/g, '-')
    .replace(/[：]/g, ':');
}

export function isUnknownHours(raw: string): boolean {
  const cleaned = normalizeUnicodeText(raw)
    .trim()
    .replace(/[。.，,；;]+$/g, '');
  return cleaned.length > 0 && UNKNOWN_HOURS.test(cleaned);
}

function parseDayToken(token: string): number | null {
  const cleaned = token.trim().toLowerCase();
  if (!cleaned) return null;
  const zh = /^(?:星期|週|周|禮拜)([一二三四五六日天])$/.exec(cleaned);
  if (zh?.[1]) return DAY_NAMES_ZH[zh[1]] ?? null;
  if (/^[一二三四五六日天]$/.test(cleaned)) return DAY_NAMES_ZH[cleaned] ?? null;
  const en = DAY_NAMES_EN[cleaned.replace(/\.$/, '')];
  return en ?? null;
}

function parseDays(rawDayPart: string): number[] | null {
  const part = rawDayPart
    .trim()
    .toLowerCase()
    .replace(/\bto\b/g, '-')
    .replace(/\s+/g, ' ');
  if (!part) return null;
  if (/^(?:每日|每天|每一天|every\s*day|everyday|daily)$/.test(part)) {
    return [1, 2, 3, 4, 5, 6, 7];
  }
  if (/^(?:平日|weekdays?|工作日)$/.test(part)) {
    return [1, 2, 3, 4, 5];
  }
  if (/^(?:週末|周末|weekends?)$/.test(part)) {
    return [6, 7];
  }
  const pieces = part
    .split(/\s*(?:[,，、]|及|和|與|and|&)\s*/)
    .map((piece) => piece.trim())
    .filter(Boolean);
  if (pieces.length === 0) return null;
  const days = new Set<number>();
  for (const piece of pieces) {
    const range = /^(.+?)\s*-\s*(.+)$/.exec(piece);
    if (range) {
      const start = parseDayToken(range[1] ?? '');
      const end = parseDayToken(range[2] ?? '');
      if (start === null || end === null || start > end) return null;
      for (let day = start; day <= end; day += 1) days.add(day);
    } else {
      const single = parseDayToken(piece);
      if (single === null) return null;
      days.add(single);
    }
  }
  return days.size === 0 ? null : [...days].sort((a, b) => a - b);
}

function parseClock(token: string): number | null {
  const cleaned = token.trim().toLowerCase();
  const colon = /^(\d{1,2}):(\d{2})$/.exec(cleaned);
  if (colon) {
    const hours = Number(colon[1]);
    const minutes = Number(colon[2]);
    if (minutes > 59) return null;
    if (hours === 24 && minutes === 0) return 24 * 60;
    if (hours > 23) return null;
    return hours * 60 + minutes;
  }
  const bareHour = /^(\d{1,2})$/.exec(cleaned);
  if (bareHour) {
    const hours = Number(bareHour[1]);
    if (hours > 24) return null;
    return hours * 60;
  }
  return null;
}

function formatClock(minutes: number): string {
  const normalized = minutes % (24 * 60);
  const hours = Math.floor(normalized / 60);
  const mins = normalized % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

function emptyResult(kind: HoursParseKind): HoursParseResult {
  return { kind, rules: [], errors: [], warnings: [] };
}

export function parseOpeningHoursText(raw: string): HoursParseResult {
  const cleaned = normalizeUnicodeText(raw).trim();
  if (!cleaned) {
    return emptyResult('empty');
  }
  if (isUnknownHours(cleaned)) {
    return emptyResult('unknown');
  }

  const normalized = normalizeHoursText(cleaned);
  const segments = normalized
    .split(/[\n;；]+/)
    .map((segment) => segment.trim())
    .filter(Boolean);
  const errors: string[] = [];
  const warnings: string[] = [];
  const rules: ParsedHoursRule[] = [];

  segments.forEach((segment, index) => {
    if (HOLIDAY_HINT.test(segment)) {
      warnings.push(
        `「${segment}」屬公眾假期或特別安排，沒有固定每週規則；已保留在提交備註，不會成為結構化營業時間。`,
      );
      return;
    }
    const match = TRAILING_SPEC.exec(segment);
    const dayPart = match?.[1]?.trim() ?? '';
    const spec = match?.[2]?.trim() ?? '';
    if (!match || !dayPart || !spec) {
      errors.push(
        `第 ${index + 1} 段「${segment}」無法解析。請使用 24 小時制，例如「星期一至五 10:00-19:00；星期六 10:00-18:00；星期日休息」。`,
      );
      return;
    }
    const days = parseDays(dayPart);
    if (!days) {
      errors.push(
        `第 ${index + 1} 段「${segment}」的星期無法識別（例如：星期一至五、每日、星期六日、Mon-Fri）。`,
      );
      return;
    }
    if (CLOSED_SPEC.test(spec)) {
      for (const day of days) {
        rules.push({
          day_of_week: day,
          is_closed: true,
          is_24_hours: false,
          opens_at: null,
          closes_at: null,
          closes_next_day: false,
        });
      }
      return;
    }
    if (ALL_DAY_SPEC.test(spec)) {
      for (const day of days) {
        rules.push({
          day_of_week: day,
          is_closed: false,
          is_24_hours: true,
          opens_at: null,
          closes_at: null,
          closes_next_day: false,
        });
      }
      return;
    }
    if (!PERIOD_LIST_SPEC.test(spec)) {
      errors.push(
        `第 ${index + 1} 段「${segment}」的時間格式無法解析，請使用 24 小時制 HH:MM-HH:MM。`,
      );
      return;
    }
    let segmentHadError = false;
    for (const period of spec.split(/\s*[,，、/]\s*/).filter(Boolean)) {
      const [openToken, closeToken] = period.split(/\s*(?:-|~|to)\s*/i);
      const opens = parseClock(openToken ?? '');
      const closes = parseClock(closeToken ?? '');
      if (opens === null || closes === null || opens >= 24 * 60) {
        errors.push(
          `第 ${index + 1} 段「${segment}」的時間「${period}」無效，請使用 24 小時制（例如 10:00-19:00）。`,
        );
        segmentHadError = true;
        continue;
      }
      if (opens === closes) {
        errors.push(
          `第 ${index + 1} 段「${segment}」的開始與結束時間相同；全天營業請寫「24小時」。`,
        );
        segmentHadError = true;
        continue;
      }
      const closesNextDay = closes < opens || closes === 24 * 60;
      const closesDisplay = closes === 24 * 60 ? '00:00' : formatClock(closes);
      for (const day of days) {
        rules.push({
          day_of_week: day,
          is_closed: false,
          is_24_hours: false,
          opens_at: formatClock(opens),
          closes_at: closesDisplay,
          closes_next_day: closesNextDay,
        });
      }
    }
    if (segmentHadError) return;
  });

  // Conflicts: the same weekday cannot have a marker plus another rule, or
  // overlapping time periods (mirrors the snapshot / database invariant).
  for (let day = 1; day <= 7; day += 1) {
    const dayRules = rules.filter((rule) => rule.day_of_week === day);
    if (dayRules.length <= 1) continue;
    const markers = dayRules.filter((rule) => rule.is_closed || rule.is_24_hours);
    if (markers.length > 0) {
      errors.push(
        `星期${'一二三四五六日'[day - 1]}同時有「休息／24小時」與其他時段規則，請只保留一種。`,
      );
      continue;
    }
    const timed = dayRules
      .map((rule) => ({
        start: parseClock(rule.opens_at ?? '') ?? 0,
        end: (parseClock(rule.closes_at ?? '') ?? 0) + (rule.closes_next_day ? 24 * 60 : 0),
      }))
      .sort((a, b) => a.start - b.start);
    for (let i = 0; i < timed.length - 1; i += 1) {
      const current = timed[i];
      const next = timed[i + 1];
      if (current && next && next.start < current.end) {
        errors.push(`星期${'一二三四五六日'[day - 1]}的營業時段互相重疊，請合併或修正。`);
        break;
      }
    }
  }

  if (errors.length > 0) {
    return { kind: 'invalid', rules: [], errors, warnings };
  }
  rules.sort((a, b) => {
    if (a.day_of_week !== b.day_of_week) return a.day_of_week - b.day_of_week;
    if (a.is_closed !== b.is_closed) return a.is_closed ? -1 : 1;
    if (a.is_24_hours !== b.is_24_hours) return a.is_24_hours ? -1 : 1;
    return (a.opens_at ?? '').localeCompare(b.opens_at ?? '');
  });
  return { kind: rules.length > 0 ? 'rules' : 'empty', rules, errors, warnings };
}
