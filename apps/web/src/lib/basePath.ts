/**
 * Normalize a Vite base path. GitHub Pages project sites are served from
 * "/<repository>/", so both asset URLs and router links must carry the prefix.
 */
export function normalizeBasePath(rawBase: string | undefined): string {
  const trimmed = (rawBase ?? '').trim();
  if (!trimmed || trimmed === '/') {
    return '/';
  }
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

export const BASE_PATH = normalizeBasePath(import.meta.env.BASE_URL || '/');
export const ROUTER_BASENAME = BASE_PATH === '/' ? '/' : BASE_PATH.replace(/\/+$/, '');

/** Build an application URL that respects the configured Vite base. */
export function appPath(relativePath = ''): string {
  const clean = relativePath.replace(/^\/+/, '');
  return clean ? `${BASE_PATH}${clean}` : BASE_PATH;
}

/**
 * Only allow same-origin relative redirects after login/registration.
 * Rejects protocol-relative and absolute URLs (open-redirect protection).
 */
export function safeNextPath(value: string | null | undefined, fallback = '/'): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
    return fallback;
  }
  return value;
}
