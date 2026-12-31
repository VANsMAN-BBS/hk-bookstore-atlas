import path from 'node:path';

export interface ContentFinding {
  kind: string;
  line: number;
}

const ALLOWED_ENV_TEMPLATES = new Set(['.env.example', '.env.template', '.env.sample']);

/** Empty, documented templates are allowed; every other env/key file is sensitive. */
export function isSensitiveFilePath(file: string): boolean {
  const normalized = file.replace(/\\/g, '/');
  const base = path.posix.basename(normalized);
  if (ALLOWED_ENV_TEMPLATES.has(base)) return false;
  if (base === '.env' || base.startsWith('.env.')) return true;
  if (/^(?:id_rsa|id_ed25519)(?:\..*)?$/.test(base)) return true;
  if (/\.(?:pem|key|p12|p8|pfx|jks|keystore|kdbx)$/i.test(base)) return true;
  if (['.npmrc', '.netrc', '.htpasswd'].includes(base)) return true;
  if (/(?:^|\/)(?:secrets|credentials)\//.test(normalized)) return true;
  return false;
}

export function isBuildArtifactPath(file: string): boolean {
  const normalized = file.replace(/\\/g, '/');
  if (/^(?:apps\/[^/]+\/)?(?:dist|build|out|coverage)\//.test(normalized)) return true;
  if (
    /(?:^|\/)(?:node_modules|\.vite|\.turbo|\.cache|playwright-report|test-results)\//.test(
      normalized,
    )
  ) {
    return true;
  }
  if (/\.tsbuildinfo$/.test(normalized)) return true;
  if (/^(?:\.import-plans|supabase\/\.temp)\//.test(normalized)) return true;
  return false;
}

export function isLocalProcessPath(file: string): boolean {
  const normalized = file.replace(/\\/g, '/');
  return /^(?:maintenance\/local|\.audit|drafts|scratch|tmp|\.tmp)\//.test(normalized);
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+\.)+[A-Za-z]{2,}/g;
const ALLOWED_EMAIL_DOMAINS = [
  'example.com',
  'example.org',
  'example.net',
  'email.com',
  'users.noreply.github.com',
  'noreply.github.com',
];
const STANDARD_LOCAL_PORTS = new Set([
  '3000',
  '4173',
  '5173',
  '5432',
  '54321',
  '54322',
  '54323',
  '55432',
]);

function isPlaceholderEmailDomain(domain: string): boolean {
  return (
    domain.endsWith('.test') ||
    domain.endsWith('.example') ||
    domain.endsWith('.invalid') ||
    domain.endsWith('.localhost') ||
    ALLOWED_EMAIL_DOMAINS.includes(domain)
  );
}

/** Privacy-sensitive content: local absolute paths, personal e-mail, unusual local ports. */
export function scanPrivacyLine(line: string): string[] {
  const kinds: string[] = [];
  const windowsDrive = /(?<![A-Za-z0-9_])[A-Za-z]:[\\/][^\s`'"<>|)]*/;
  if (windowsDrive.test(line)) kinds.push('local-absolute-path');
  if (/(?<![A-Za-z0-9_.-])\/(?:Users|home|root)\/[A-Za-z0-9._-]+\//.test(line)) {
    kinds.push('local-absolute-path');
  }
  if (/(?<![A-Za-z0-9_.-])\/mnt\/data\/[^\s`'"<>)]+/.test(line)) kinds.push('local-absolute-path');

  for (const match of line.matchAll(EMAIL_RE)) {
    const domain = (match[0].split('@')[1] ?? '').toLowerCase();
    if (!isPlaceholderEmailDomain(domain)) kinds.push('personal-email');
  }

  for (const match of line.matchAll(/(?:127\.0\.0\.1|localhost):(\d{2,5})\b/g)) {
    if (!STANDARD_LOCAL_PORTS.has(match[1] ?? '')) kinds.push('non-standard-local-port');
  }
  return kinds;
}

const SECRET_RULES: Array<{ kind: string; pattern: RegExp }> = [
  {
    kind: 'github-token',
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/,
  },
  {
    kind: 'jwt-like-token',
    pattern: /\beyJ[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{8,}\b/,
  },
  {
    kind: 'private-key-block',
    pattern: /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/,
  },
  { kind: 'aws-access-key', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { kind: 'supabase-secret-key', pattern: /\bsb_secret_[A-Za-z0-9_-]{16,}\b/ },
];

const CREDENTIAL_ASSIGNMENT =
  /(?<![A-Za-z0-9_-])([A-Za-z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|API_KEY|SERVICE_ROLE_KEY|PRIVATE_KEY))["']?\s*[:=]\s*(?:"([^"\n]{8,})"|'([^'\n]{8,})'|([A-Za-z0-9_./+:@=~!%^&*-]{8,}))/gi;

function normalizeAssignedValue(value: string): string {
  return value
    .trim()
    .replace(/^["']/, '')
    .replace(/["',;)\]}]+$/, '');
}

function looksLikePlaceholder(value: string): boolean {
  const trimmed = normalizeAssignedValue(value);
  if (!trimmed) return true;
  if (
    /^(?:postgres|password|changeme|placeholder|true|false|null|undefined|none)$/i.test(trimmed)
  ) {
    return true;
  }
  if (/^(?:test|fake|dummy|sample|mock|example)[-_]/i.test(trimmed)) return true;
  if (/^[<${]/.test(trimmed)) return true;
  if (/(?:process\.env|import\.meta\.env|secrets\.|env\.|requireEnv\()/i.test(trimmed)) return true;
  if (/^(?:requireEnv|getEnv|env)$/i.test(trimmed)) return true;
  if (/^[a-z][A-Za-z0-9_]*\.[A-Za-z0-9_]/.test(trimmed)) return true; // property access, not a literal
  if (/[()?;]/.test(trimmed)) return true; // code expression rather than a literal value
  if (trimmed.includes('...') || trimmed.includes('*') || trimmed.includes('{{')) return true;
  return false;
}

/** Secret-like values. Only the rule id is reported; matched text is never printed. */
export function scanSecretLine(line: string): string[] {
  const kinds: string[] = [];
  for (const rule of SECRET_RULES) {
    if (rule.pattern.test(line)) kinds.push(rule.kind);
  }
  CREDENTIAL_ASSIGNMENT.lastIndex = 0;
  for (const match of line.matchAll(CREDENTIAL_ASSIGNMENT)) {
    const value = match[2] ?? match[3] ?? match[4] ?? '';
    const key = (match[1] ?? '').toUpperCase();
    if (key.startsWith('VITE_')) continue;
    if (!looksLikePlaceholder(value)) {
      kinds.push('credential-assignment');
      break;
    }
  }
  return kinds;
}
