import { HK_COORDINATE_BOUNDS } from '@hkb/shared';

/**
 * Normalisation helpers for untrusted GitHub Issue Form input.
 *
 * Rules:
 *  - Unicode NFKC + zero-width/control character removal + whitespace cleanup.
 *  - Never change the meaning of user supplied names/addresses (only normalise
 *    representation such as full-width characters and redundant whitespace).
 *  - URLs must be absolute http(s) URLs without embedded credentials.
 */

const ZERO_WIDTH = /[\u200b-\u200d\u2060\ufeff]/g;
// eslint-disable-next-line no-control-regex -- intentionally strips ASCII control characters from user input
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

export function normalizeUnicodeText(input: string): string {
  return (input ?? '')
    .normalize('NFKC')
    .replace(ZERO_WIDTH, '')
    .replace(/\r\n?/g, '\n')
    .replace(CONTROL, '');
}

export function cleanSingleLine(input: string): string {
  return normalizeUnicodeText(input).replace(/\s+/g, ' ').trim();
}

export function cleanMultiline(input: string): string {
  const lines = normalizeUnicodeText(input)
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trimEnd());
  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export type UrlNormalizeFailure =
  'URL_EMPTY' | 'URL_TOO_LONG' | 'URL_SCHEME' | 'URL_SYNTAX' | 'URL_CREDENTIALS' | 'URL_HOST';

export type UrlNormalizeResult =
  { ok: true; url: string } | { ok: false; reason: UrlNormalizeFailure };

export function normalizeUrl(
  raw: string,
  options: { maxLength?: number } = {},
): UrlNormalizeResult {
  const trimmed = cleanSingleLine(raw);
  if (!trimmed) return { ok: false, reason: 'URL_EMPTY' };
  if (trimmed.length > (options.maxLength ?? 2048)) return { ok: false, reason: 'URL_TOO_LONG' };
  if (!/^https?:\/\//i.test(trimmed)) return { ok: false, reason: 'URL_SCHEME' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: 'URL_SYNTAX' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'URL_SCHEME' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'URL_CREDENTIALS' };
  }
  if (!parsed.hostname || (!parsed.hostname.includes('.') && parsed.hostname !== 'localhost')) {
    return { ok: false, reason: 'URL_HOST' };
  }
  parsed.hash = '';
  if (parsed.pathname === '/' && !parsed.search) {
    return { ok: true, url: parsed.origin };
  }
  if (parsed.pathname.length > 1) {
    parsed.pathname = parsed.pathname.replace(/\/+$/, '');
  }
  return { ok: true, url: parsed.toString() };
}

export type CoordinatesResult =
  | { ok: true; latitude: number; longitude: number }
  | { ok: false; reason: 'COORDINATES_EMPTY' | 'COORDINATES_FORMAT' | 'COORDINATES_OUT_OF_BOUNDS' };

/** Parse "22.2819, 114.1582" (also accepts full-width punctuation / whitespace). */
export function parseCoordinatePair(raw: string): CoordinatesResult {
  const text = normalizeUnicodeText(raw).trim();
  if (!text) return { ok: false, reason: 'COORDINATES_EMPTY' };
  const tokens = text
    .split(/[,，;；\s]+/)
    .map((token) => token.trim())
    .filter(Boolean);
  if (tokens.length !== 2) return { ok: false, reason: 'COORDINATES_FORMAT' };
  const [latToken, lngToken] = tokens;
  if (
    !/^-?\d{1,3}(?:\.\d+)?$/.test(latToken ?? '') ||
    !/^-?\d{1,3}(?:\.\d+)?$/.test(lngToken ?? '')
  ) {
    return { ok: false, reason: 'COORDINATES_FORMAT' };
  }
  const latitude = Number(latToken);
  const longitude = Number(lngToken);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { ok: false, reason: 'COORDINATES_FORMAT' };
  }
  if (
    latitude < HK_COORDINATE_BOUNDS.minLatitude ||
    latitude > HK_COORDINATE_BOUNDS.maxLatitude ||
    longitude < HK_COORDINATE_BOUNDS.minLongitude ||
    longitude > HK_COORDINATE_BOUNDS.maxLongitude
  ) {
    return { ok: false, reason: 'COORDINATES_OUT_OF_BOUNDS' };
  }
  return { ok: true, latitude, longitude };
}

export function phoneDigits(raw: string): string {
  return normalizeUnicodeText(raw).replace(/\D+/g, '');
}

/** True when a phone string only contains plausible phone characters and 6–15 digits. */
export function isValidPhone(raw: string): boolean {
  const cleaned = cleanSingleLine(raw);
  const digits = phoneDigits(cleaned);
  return /^\+?[0-9][0-9()\-.\s]*$/.test(cleaned) && digits.length >= 6 && digits.length <= 15;
}

/** ASCII URL slug; returns '' when the input has no ASCII alphanumerics. */
export function slugify(input: string, maxLength = 72): string {
  const ascii = cleanSingleLine(input)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const slug = ascii
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!slug) return '';
  return slug.slice(0, maxLength).replace(/-+$/g, '');
}

const URL_PATTERN = /https?:\/\/[^\s<>"'`）】」』，。；]+/gi;
const TRAILING_URL_PUNCTUATION = /[),.;:!?，。；：！？、]+$/;

/** Extract http(s) URLs from free text, trimming trailing sentence punctuation. */
export function extractUrls(text: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const match of normalizeUnicodeText(text).matchAll(URL_PATTERN)) {
    const raw = (match[0] ?? '').replace(TRAILING_URL_PUNCTUATION, '');
    if (!raw || seen.has(raw)) continue;
    seen.add(raw);
    found.push(raw);
  }
  return found;
}

export type ImageLinkKind = 'github_attachment' | 'direct_image' | 'other_url';

export interface ImageLink {
  url: string;
  /** `github_attachment` links are short-lived GitHub-hosted uploads; never permanent. */
  kind: ImageLinkKind;
  host: string;
}

const IMAGE_EXTENSION = /\.(?:jpe?g|png|webp|avif|gif)(?:$|[?#])/i;
// Captures the target of `![alt](target)`; tolerates balanced parentheses in
// the target by requiring the closing paren to be followed by whitespace/EOL.
const MARKDOWN_IMAGE = /!\[[^\]]*\]\(([^\n]+?)\)(?=\s|$)/g;

function classifyImageHost(parsed: URL): ImageLinkKind {
  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname.toLowerCase();
  if (
    (host === 'github.com' && path.startsWith('/user-attachments/assets/')) ||
    host === 'user-images.githubusercontent.com' ||
    host === 'private-user-images.githubusercontent.com' ||
    (host.endsWith('.githubusercontent.com') && path.includes('/assets/')) ||
    (host.endsWith('.s3.amazonaws.com') && host.startsWith('github-production-user-asset'))
  ) {
    return 'github_attachment';
  }
  return IMAGE_EXTENSION.test(parsed.pathname) ? 'direct_image' : 'other_url';
}

/**
 * Identify image attachments / image links in free text. Accepts markdown
 * images and bare URLs. Non-http(s) markdown image targets are reported in
 * `invalid` and never fetched or embedded.
 */
export function extractImageLinks(text: string): { links: ImageLink[]; invalid: string[] } {
  const normalized = normalizeUnicodeText(text);
  const links: ImageLink[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();

  for (const match of normalized.matchAll(MARKDOWN_IMAGE)) {
    const target = (match[1] ?? '').trim();
    if (!/^https?:\/\//i.test(target)) {
      if (target && !invalid.includes(target)) invalid.push(target);
      continue;
    }
    const result = normalizeUrl(target);
    if (!result.ok) {
      const key = target.slice(0, 200);
      if (!invalid.includes(key)) invalid.push(key);
      continue;
    }
    if (seen.has(result.url)) continue;
    seen.add(result.url);
    const parsed = new URL(result.url);
    links.push({ url: result.url, kind: classifyImageHost(parsed), host: parsed.hostname });
  }

  for (const raw of extractUrls(normalized)) {
    const result = normalizeUrl(raw);
    if (!result.ok) continue;
    if (seen.has(result.url)) continue;
    seen.add(result.url);
    const parsed = new URL(result.url);
    links.push({ url: result.url, kind: classifyImageHost(parsed), host: parsed.hostname });
  }

  return { links, invalid };
}

/** Escape arbitrary text for safe inclusion in Markdown comments and PR bodies. */
export function escapeMarkdown(input: string, maxLength = 400): string {
  const flat = cleanSingleLine(input);
  const clipped = flat.length > maxLength ? `${flat.slice(0, maxLength - 1)}…` : flat;
  // HTML-escape angle brackets/ampersands first (no raw HTML tags can survive),
  // then backslash-escape Markdown punctuation.
  return clipped
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/[\\`*_{}[\]()#+\-.!|~]/g, '\\$&');
}

/** Render a value as an inline code span (backticks/newlines neutralised). */
export function codeSpan(input: string, maxLength = 200): string {
  const flat = cleanSingleLine(input).replace(/`/g, "'");
  const clipped = flat.length > maxLength ? `${flat.slice(0, maxLength - 1)}…` : flat;
  if (!clipped) return '``';
  return clipped.includes('`') ? `\`\` ${clipped} \`\`` : `\`${clipped}\``;
}

/** Remove characters that could break a single-line commit/PR title. */
export function toTitleText(input: string, maxLength = 100): string {
  const flat = cleanSingleLine(input).replace(/[`<>]/g, '');
  return flat.length > maxLength ? `${flat.slice(0, maxLength - 1)}…` : flat;
}
