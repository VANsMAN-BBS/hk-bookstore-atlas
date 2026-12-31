import type { BookstoreSnapshot, SnapshotBookstore } from '@hkb/shared';
import { cleanSingleLine, normalizeUnicodeText, normalizeUrl, phoneDigits } from './normalize';
import type { NewBookstoreInput } from './validation';

/**
 * Candidate duplicate detection. This is advisory only: it never blocks a
 * submission and never replaces human judgement. Results are classified as
 * DEFINITE (exact identifiers) or SUSPECTED (similar names / addresses), plus
 * NONE when there is nothing to report.
 */
export type DuplicateLevel = 'DEFINITE' | 'SUSPECTED';

export interface DuplicateCandidate {
  level: DuplicateLevel;
  source: 'snapshot' | 'open-issue';
  /** Snapshot slug or `issue #N` reference. */
  reference: string;
  label: string;
  score: number;
  reasons: string[];
  issueNumber?: number;
  slug?: string;
}

export interface DuplicateResult {
  highest: DuplicateLevel | 'NONE';
  candidates: DuplicateCandidate[];
}

export interface DuplicateProfile {
  source: 'snapshot' | 'open-issue';
  reference: string;
  label: string;
  issueNumber?: number;
  slug?: string;
  zhNames: string[];
  enNames: string[];
  aliases: string[];
  addresses: Array<{ text: string; district: string | null }>;
  websites: string[];
  socials: string[];
  phones: string[];
}

export interface NewSubmissionCandidate {
  issueNumber: number;
  label: string;
  input: NewBookstoreInput;
}

export const DUPLICATE_THRESHOLDS = {
  zhNameSimilarity: 0.65,
  enNameSimilarity: 0.56,
  addressSimilarity: 0.8,
} as const;

function stripBrackets(name: string): string {
  return name
    .replace(/[（(][^）)]*[）)]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeZhName(name: string): string {
  return normalizeUnicodeText(name)
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}

function normalizeEnName(name: string): string {
  return normalizeUnicodeText(name)
    .toLowerCase()
    .replace(/^the\s+/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeAddress(address: string): string {
  return normalizeUnicodeText(address)
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}

function splitAliases(raw: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(/[,，、;；/|]+/)
    .map((part) => cleanSingleLine(part))
    .filter((part) => part.length > 0);
}

function socialHandle(url: string): string | null {
  const normalized = normalizeUrl(url);
  if (!normalized.ok) return null;
  let parsed: URL;
  try {
    parsed = new URL(normalized.url);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const first = parsed.pathname.split('/').filter(Boolean)[0]?.toLowerCase() ?? '';
  if (!first) return null;
  if (host === 'instagram.com' || host.endsWith('.instagram.com')) return `instagram:${first}`;
  if (host === 'facebook.com' || host.endsWith('.facebook.com')) return `facebook:${first}`;
  if (host === 'threads.net' || host.endsWith('.threads.net')) return `threads:${first}`;
  return null;
}

function websiteKey(url: string): string | null {
  const normalized = normalizeUrl(url);
  if (!normalized.ok) return null;
  let parsed: URL;
  try {
    parsed = new URL(normalized.url);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const path = parsed.pathname.replace(/\/+$/, '').toLowerCase();
  return `${host}${path}`;
}

export function profileFromSnapshotBookstore(bookstore: SnapshotBookstore): DuplicateProfile {
  const socials: string[] = [];
  for (const source of bookstore.sources) {
    if (source.source_type === 'SOCIAL_MEDIA' && source.source_url) socials.push(source.source_url);
  }
  return {
    source: 'snapshot',
    reference: bookstore.slug,
    slug: bookstore.slug,
    label: bookstore.name_zh ?? bookstore.name_en ?? bookstore.slug,
    zhNames: bookstore.name_zh ? [bookstore.name_zh] : [],
    enNames: bookstore.name_en ? [bookstore.name_en] : [],
    aliases: splitAliases(bookstore.name_original),
    addresses: bookstore.locations.map((location) => ({
      text: [location.address_zh, location.address_en].filter(Boolean).join(' '),
      district: location.district,
    })),
    websites: bookstore.official_website ? [bookstore.official_website] : [],
    socials,
    phones: bookstore.contact_phone ? [bookstore.contact_phone] : [],
  };
}

export function profileFromNewInput(
  input: NewBookstoreInput,
  meta: { issueNumber: number; label?: string },
): DuplicateProfile {
  return {
    source: 'open-issue',
    reference: `issue #${meta.issueNumber}`,
    issueNumber: meta.issueNumber,
    label: meta.label ?? input.name_zh,
    zhNames: [input.name_zh],
    enNames: input.name_en ? [input.name_en] : [],
    aliases: splitAliases(input.name_original),
    addresses: [{ text: input.address, district: input.district }],
    websites: input.official_website ? [input.official_website] : [],
    socials: input.social_links,
    phones: input.contact_phone ? [input.contact_phone] : [],
  };
}

function bigrams(value: string): string[] {
  const chars = [...value];
  if (chars.length < 2) return chars;
  const out: string[] = [];
  for (let i = 0; i < chars.length - 1; i += 1) out.push(`${chars[i]}${chars[i + 1]}`);
  return out;
}

function diceCoefficient(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const counts = new Map<string, number>();
  for (const gram of bigrams(a)) counts.set(gram, (counts.get(gram) ?? 0) + 1);
  let overlap = 0;
  for (const gram of bigrams(b)) {
    const remaining = counts.get(gram) ?? 0;
    if (remaining > 0) {
      overlap += 1;
      counts.set(gram, remaining - 1);
    }
  }
  return (2 * overlap) / (bigrams(a).length + bigrams(b).length);
}

function maxPairScore(a: string[], b: string[], fn: (x: string, y: string) => number): number {
  let best = 0;
  for (const x of a) {
    for (const y of b) {
      const score = fn(x, y);
      if (score > best) best = score;
    }
  }
  return best;
}

function intersectionSize(a: string[], b: string[]): number {
  const setB = new Set(b);
  return new Set(a.filter((item) => setB.has(item))).size;
}

export function compareProfiles(
  subject: DuplicateProfile,
  candidate: DuplicateProfile,
): DuplicateCandidate | null {
  const reasons: string[] = [];
  let definite = false;
  let suspected = false;
  let score = 0;

  const subjectZh = subject.zhNames.map(normalizeZhName).filter(Boolean);
  const candidateZh = candidate.zhNames.map(normalizeZhName).filter(Boolean);
  const subjectEn = subject.enNames.map(normalizeEnName).filter(Boolean);
  const candidateEn = candidate.enNames.map(normalizeEnName).filter(Boolean);
  const subjectAliases = subject.aliases.map(normalizeZhName).filter(Boolean);
  const candidateAliases = candidate.aliases.map(normalizeZhName).filter(Boolean);

  // Exact zh name against zh name / alias.
  if (intersectionSize(subjectZh, candidateZh) > 0) {
    definite = true;
    score = 1;
    reasons.push('中文名稱正規化後完全相同');
  } else if (
    intersectionSize(subjectZh, candidateAliases) > 0 ||
    intersectionSize(subjectAliases, candidateZh) > 0 ||
    intersectionSize(subjectAliases, candidateAliases) > 0
  ) {
    definite = true;
    score = Math.max(score, 1);
    reasons.push('名稱或別名正規化後完全相同');
  }

  // Exact English name / alias (lowercase, leading "the" stripped, punctuation → spaces).
  const subjectEnAll = [...subject.enNames, ...subject.aliases]
    .map(normalizeEnName)
    .filter(Boolean);
  const candidateEnAll = [...candidate.enNames, ...candidate.aliases]
    .map(normalizeEnName)
    .filter(Boolean);
  if (intersectionSize(subjectEnAll, candidateEnAll) > 0) {
    definite = true;
    score = 1;
    if (!reasons.includes('名稱或別名正規化後完全相同')) {
      reasons.push('英文名稱或別名正規化後完全相同');
    }
  }

  // Shared website / social handle.
  const subjectWebsites = subject.websites
    .map(websiteKey)
    .filter((value): value is string => Boolean(value));
  const candidateWebsites = candidate.websites
    .map(websiteKey)
    .filter((value): value is string => Boolean(value));
  const subjectSocials = subject.socials
    .map(socialHandle)
    .filter((value): value is string => Boolean(value));
  const candidateSocials = candidate.socials
    .map(socialHandle)
    .filter((value): value is string => Boolean(value));
  if (intersectionSize(subjectWebsites, candidateWebsites) > 0) {
    definite = true;
    score = 1;
    reasons.push('官方網站相同');
  }
  if (intersectionSize(subjectSocials, candidateSocials) > 0) {
    definite = true;
    score = 1;
    reasons.push('社交媒體帳號相同');
  }

  // Phone match (shared shop phones can exist across branches → suspected).
  const subjectPhones = subject.phones.map(phoneDigits).filter((value) => value.length >= 6);
  const candidatePhones = candidate.phones.map(phoneDigits).filter((value) => value.length >= 6);
  if (intersectionSize(subjectPhones, candidatePhones) > 0) {
    suspected = true;
    score = Math.max(score, 0.9);
    reasons.push('聯絡電話相同');
  }

  // Addresses: exact within the same district → definite; high similarity → suspected.
  let addressSimilarity = 0;
  let sameAddressExact = false;
  for (const a of subject.addresses) {
    for (const b of candidate.addresses) {
      if (!a.district || !b.district || a.district !== b.district) continue;
      const na = normalizeAddress(a.text);
      const nb = normalizeAddress(b.text);
      if (!na || !nb) continue;
      if (na === nb) {
        sameAddressExact = true;
      } else {
        addressSimilarity = Math.max(addressSimilarity, diceCoefficient(na, nb));
      }
    }
  }
  if (sameAddressExact) {
    definite = true;
    score = 1;
    reasons.push('同一地區內地址正規化後完全相同');
  } else if (addressSimilarity >= DUPLICATE_THRESHOLDS.addressSimilarity) {
    suspected = true;
    score = Math.max(score, Number(addressSimilarity.toFixed(2)));
    reasons.push(`同一地區內地址高度相似（${Math.round(addressSimilarity * 100)}%）`);
  }

  // Name similarity (suspected only).
  // Strip bracketed branch suffixes from the raw names before punctuation removal.
  const subjectZhCore = subject.zhNames.map(stripBrackets).map(normalizeZhName).filter(Boolean);
  const candidateZhCore = candidate.zhNames.map(stripBrackets).map(normalizeZhName).filter(Boolean);
  const zhSimilarity = maxPairScore(subjectZhCore, candidateZhCore, diceCoefficient);
  if (zhSimilarity >= DUPLICATE_THRESHOLDS.zhNameSimilarity && !definite) {
    suspected = true;
    score = Math.max(score, Number(zhSimilarity.toFixed(2)));
    if (zhSimilarity >= 0.999) {
      reasons.push('同一品牌／核心名稱相同但分店或名稱後綴不同（可能為多門店）');
    } else {
      reasons.push(`中文名稱高度相似（${Math.round(zhSimilarity * 100)}%）`);
    }
  }

  const subjectEnCore = subjectEn.map((name) =>
    name.replace(/\b(branch|shop|store)\b/g, '').trim(),
  );
  const candidateEnCore = candidateEn.map((name) =>
    name.replace(/\b(branch|shop|store)\b/g, '').trim(),
  );
  const enCharSimilarity = maxPairScore(
    subjectEn.map((name) => name.replace(/\s+/g, '')),
    candidateEn.map((name) => name.replace(/\s+/g, '')),
    diceCoefficient,
  );
  const enTokenDice = (() => {
    const tokensA = subjectEn.join(' ').split(' ').filter(Boolean);
    const tokensB = candidateEn.join(' ').split(' ').filter(Boolean);
    if (tokensA.length === 0 || tokensB.length === 0) return 0;
    const overlap = intersectionSize(tokensA, tokensB);
    return (2 * overlap) / (tokensA.length + tokensB.length);
  })();
  const enSimilarity = Math.max(enCharSimilarity, enTokenDice);
  if (enSimilarity >= DUPLICATE_THRESHOLDS.enNameSimilarity && !definite) {
    suspected = true;
    score = Math.max(score, Number(enSimilarity.toFixed(2)));
    if (maxPairScore(subjectEnCore, candidateEnCore, (a, b) => (a === b ? 1 : 0)) >= 1) {
      reasons.push('同一英文品牌名稱但分店或後綴不同（可能為多門店）');
    } else {
      reasons.push(`英文名稱高度相似（${Math.round(enSimilarity * 100)}%）`);
    }
  }

  if (!definite && !suspected) return null;
  const uniqueReasons = [...new Set(reasons)];
  return {
    level: definite ? 'DEFINITE' : 'SUSPECTED',
    source: candidate.source,
    reference: candidate.reference,
    label: candidate.label,
    score: Number(score.toFixed(2)),
    reasons: uniqueReasons,
    ...(candidate.issueNumber !== undefined ? { issueNumber: candidate.issueNumber } : {}),
    ...(candidate.slug !== undefined ? { slug: candidate.slug } : {}),
  };
}

function summarize(candidates: DuplicateCandidate[]): DuplicateResult {
  const sorted = [...candidates].sort((a, b) => {
    if (a.level !== b.level) return a.level === 'DEFINITE' ? -1 : 1;
    return b.score - a.score;
  });
  return {
    highest: sorted[0]?.level ?? 'NONE',
    candidates: sorted,
  };
}

/** Compare a validated new-bookstore submission with the snapshot and other open submissions. */
export function findNewSubmissionDuplicates(
  input: NewBookstoreInput,
  issueNumber: number,
  snapshot: BookstoreSnapshot,
  otherSubmissions: NewSubmissionCandidate[],
): DuplicateResult {
  const subject = profileFromNewInput(input, { issueNumber });
  const candidates: DuplicateCandidate[] = [];
  for (const bookstore of snapshot.bookstores) {
    const candidate = compareProfiles(subject, profileFromSnapshotBookstore(bookstore));
    if (candidate) candidates.push(candidate);
  }
  for (const other of otherSubmissions) {
    if (other.issueNumber === issueNumber) continue;
    const candidate = compareProfiles(
      subject,
      profileFromNewInput(other.input, { issueNumber: other.issueNumber, label: other.label }),
    );
    if (candidate) candidates.push(candidate);
  }
  return summarize(candidates);
}

/** Open update submissions that target the same bookstore. */
export function findUpdateConflictCandidates(
  targetId: string,
  currentIssueNumber: number,
  otherUpdates: Array<{ issueNumber: number; targetId: string; label: string; slug: string }>,
): DuplicateResult {
  const candidates: DuplicateCandidate[] = otherUpdates
    .filter((other) => other.targetId === targetId && other.issueNumber !== currentIssueNumber)
    .map((other) => ({
      level: 'SUSPECTED' as const,
      source: 'open-issue' as const,
      reference: `issue #${other.issueNumber}`,
      label: other.label,
      score: 0.5,
      reasons: ['另一個待審 Issue 也在修改同一間書店，合併前請先協調'],
      issueNumber: other.issueNumber,
      slug: other.slug,
    }));
  return summarize(candidates);
}
