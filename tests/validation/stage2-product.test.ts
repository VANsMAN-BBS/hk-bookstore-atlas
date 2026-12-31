import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const webSrc = path.join(rootDir, 'apps', 'web', 'src');

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

const sourceFiles = walk(webSrc).filter(
  (file) =>
    /\.(ts|tsx)$/.test(file) &&
    !/\.test\.tsx?$/.test(file) &&
    !file.includes(`${path.sep}test${path.sep}`),
);

describe('Stage 2 product change: account and on-site submission UI removed', () => {
  it('deletes the registration, login, contribution and auth/contribution service modules', () => {
    const removed = [
      'features/auth/AuthProvider.tsx',
      'features/auth/LoginPage.tsx',
      'features/auth/RegisterPage.tsx',
      'features/auth/validation.ts',
      'features/contribution/ContributionPage.tsx',
      'services/contributions.ts',
      'test/auth.ts',
    ];
    for (const relative of removed) {
      expect(existsSync(path.join(webSrc, relative)), `${relative} should be removed`).toBe(false);
    }
    expect(readdirSync(path.join(webSrc, 'features')).sort()).toEqual([
      'bookstore',
      'home',
      'map',
      'search',
    ]);
  });

  it('has no login, registration or contribution routes in the router', () => {
    const app = readFileSync(path.join(webSrc, 'App.tsx'), 'utf8');
    expect(app).not.toMatch(/path=["'](login|register|contribute)/);
    expect(app).not.toMatch(/LoginPage|RegisterPage|ContributionPage|AuthProvider/);
    expect(app).toContain('<Route path="bookstores" element={<BookstoreListPage />} />');
    expect(app).toContain('<Route path="bookstores/:slug" element={<BookstoreDetailPage />} />');
    expect(app).toContain('<Route path="*" element={<NotFoundPage />} />');
    const main = readFileSync(path.join(webSrc, 'main.tsx'), 'utf8');
    expect(main).not.toContain('AuthProvider');
  });

  it('never calls Supabase Auth flows or links to removed in-app routes from production source', () => {
    const forbiddenAuth =
      /\b(signInWithPassword|signUp\s*\(|signInWithOtp|getSession\s*\(|onAuthStateChange|resetPasswordForEmail|useAuth|AuthProvider)\b/;
    const forbiddenLinks =
      /(?:to|href)=["'`]\/(?:contribute|login|register)\b|["'`]\/(?:contribute|login|register)(?:[?"'`]|$)/;
    const violations: string[] = [];
    for (const file of sourceFiles) {
      const text = readFileSync(file, 'utf8');
      if (forbiddenAuth.test(text))
        violations.push(`${path.relative(rootDir, file)} calls a removed auth flow`);
      if (forbiddenLinks.test(text))
        violations.push(`${path.relative(rootDir, file)} links to a removed route`);
    }
    expect(violations).toEqual([]);
  });

  it('keeps the Supabase client for public data reads but disables browser session persistence', () => {
    const supabase = readFileSync(path.join(webSrc, 'lib', 'supabase.ts'), 'utf8');
    expect(supabase).toContain('createClient(');
    expect(supabase).toContain('persistSession: false');
    expect(supabase).toContain('autoRefreshToken: false');
    expect(supabase).toContain('detectSessionInUrl: false');
    expect(supabase).not.toContain('flowType');
    // The public catalogue services still exist and read from Supabase.
    const bookstores = readFileSync(
      path.join(rootDir, 'apps', 'web', 'src', 'services', 'bookstores.ts'),
      'utf8',
    );
    expect(bookstores).toContain("from('bookstores')");
    expect(bookstores).toContain('getSupabaseClient');
  });

  it('replaces every community-submission entry point with GitHub Issue Form URLs', () => {
    const files = sourceFiles.map(
      (file) => [path.relative(rootDir, file), readFileSync(file, 'utf8')] as const,
    );
    const combined = files.map(([, text]) => text).join('\n');
    expect(combined).toContain('GITHUB_SUBMISSION_URLS.newBookstore');
    expect(combined).toContain('GITHUB_SUBMISSION_URLS.updateBookstore');
    expect(combined).toContain('GITHUB_SUBMISSION_URLS.chooser');
    expect(combined).toMatch(/Issue Forms/i);
    // No page still tells visitors to register an account before contributing.
    expect(combined).not.toMatch(/註冊.*提交|登入.*投稿|註冊帳戶/);
  });

  it('does not add unreviewed client dependencies and keeps the official snapshot well-formed', () => {
    const pkg = JSON.parse(
      readFileSync(path.join(rootDir, 'apps', 'web', 'package.json'), 'utf8'),
    ) as {
      dependencies: Record<string, string>;
    };
    expect(Object.keys(pkg.dependencies).sort()).toEqual([
      '@hkb/shared',
      '@supabase/supabase-js',
      'leaflet',
      'react',
      'react-dom',
      'react-router-dom',
    ]);
    const snapshotPath = path.join(rootDir, 'data', 'snapshots', 'bookstores.json');
    expect(statSync(snapshotPath).isFile()).toBe(true);
    const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8')) as {
      schema_version: string;
      bookstores: unknown[];
    };
    // Approved PR branches legitimately add bookstores here; schema/hash and
    // business rules are enforced by `pnpm validate:data`, not by this test.
    expect(snapshot.schema_version).toBe('1.0.0');
    expect(Array.isArray(snapshot.bookstores)).toBe(true);
  });
});
