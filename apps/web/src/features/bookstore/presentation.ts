import type { OpeningHoursView } from '@/types/views';

const WEEKDAY_LABELS: Record<number, string> = {
  1: '星期一',
  2: '星期二',
  3: '星期三',
  4: '星期四',
  5: '星期五',
  6: '星期六',
  7: '星期日',
};

export function weekdayLabel(dayOfWeek: number | null): string {
  if (dayOfWeek === null) return '';
  return WEEKDAY_LABELS[dayOfWeek] ?? `星期 ${dayOfWeek}`;
}

/** PostgreSQL time "HH:MM:SS" → "HH:MM" for display. */
export function shortTime(value: string | null): string {
  if (!value) return '';
  return value.slice(0, 5);
}

export function formatHoursRange(rule: OpeningHoursView): string {
  if (rule.isClosed) return '休息';
  if (rule.is24Hours) return '24 小時營業';
  if (!rule.opensAt || !rule.closesAt) return '時間待確認';
  const range = `${shortTime(rule.opensAt)}–${shortTime(rule.closesAt)}`;
  return rule.closesNextDay ? `${range}（翌日）` : range;
}

export function formatHoursSelector(rule: OpeningHoursView): string {
  if (rule.specificDate) {
    return `${rule.specificDate}（特別安排）`;
  }
  return weekdayLabel(rule.dayOfWeek);
}

export function formatHoursValidity(rule: OpeningHoursView): string {
  if (rule.validFrom && rule.validUntil) {
    return `${rule.validFrom} 至 ${rule.validUntil} 生效`;
  }
  if (rule.validFrom) {
    return `${rule.validFrom} 起生效`;
  }
  if (rule.validUntil) {
    return `至 ${rule.validUntil} 生效`;
  }
  return '';
}
