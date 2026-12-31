import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  loadRepoContext,
  runGitExclusionCheck,
  runHealthCheck,
  runMarkdownCheck,
  runPathsCheck,
  runSecretsCheck,
} from './checks';
import { REQUIRED_TRACKED_FILES } from './policy';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tempDirs: string[] = [];

function makeRepo(options: { copyGitignore?: boolean } = {}): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'hkb-repo-check-'));
  tempDirs.push(dir);
  execFileSync('git', ['init', '-q'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 'fixture@example.test'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'Fixture'], { cwd: dir });
  if (options.copyGitignore !== false) {
    copyFileSync(path.join(rootDir, '.gitignore'), path.join(dir, '.gitignore'));
  }
  return dir;
}

function writeFixture(dir: string, file: string, content: string): void {
  const full = path.join(dir, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content, 'utf8');
}

function git(dir: string, args: string[]): void {
  execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
}

function makeHealthyRepo(): string {
  const dir = makeRepo();
  for (const file of REQUIRED_TRACKED_FILES) {
    const content = file.endsWith('.json') ? '{}\n' : `# fixture ${path.posix.basename(file)}\n`;
    writeFixture(dir, file, content);
  }
  writeFixture(dir, 'apps/web/src/fixture.test.tsx', '// fixture test placeholder\n');
  writeFixture(dir, 'packages/data-tools/tests/fixture.test.ts', '// fixture\n');
  writeFixture(dir, 'packages/submissions/tests/fixture.test.ts', '// fixture\n');
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'fixture']);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('repo-check git exclusion and sensitive files', () => {
  it('flags tracked .env files even when .gitignore matches them, but allows blank env templates', () => {
    const dir = makeRepo();
    writeFixture(dir, '.env', 'VITE_SUPABASE_URL=\n');
    writeFixture(dir, '.env.example', 'VITE_SUPABASE_URL=\n');
    writeFixture(dir, '.env.template', 'VITE_SUPABASE_URL=\n');
    git(dir, ['add', '-f', '.env', '.env.example', '.env.template']);
    const ctx = loadRepoContext(dir);
    const secretFindings = runSecretsCheck(ctx).findings;
    expect(secretFindings.some((f) => f.file === '.env')).toBe(true);
    expect(secretFindings.some((f) => f.file === '.env.example')).toBe(false);
    expect(secretFindings.some((f) => f.file === '.env.template')).toBe(false);
    const ignoreFindings = runGitExclusionCheck(ctx).findings;
    expect(ignoreFindings.some((f) => f.file === '.env' && /tracked file/.test(f.message))).toBe(
      true,
    );
  });

  it('flags untracked non-ignored sensitive files and ignores untracked env files excluded by .gitignore', () => {
    const dir = makeRepo({ copyGitignore: false });
    writeFixture(dir, '.gitignore', '.env\n.env.local\n.env.*\n');
    writeFixture(dir, '.env', 'VITE_SUPABASE_URL=\n');
    let ctx = loadRepoContext(dir);
    expect(ctx.untracked).not.toContain('.env');
    expect(runSecretsCheck(ctx).findings).toEqual([]);

    writeFixture(dir, '.env.production', 'VITE_SUPABASE_URL=\n');
    // Deliberately broken .gitignore: the production env file is no longer excluded.
    writeFixture(dir, '.gitignore', '.env\n.env.local\n');
    ctx = loadRepoContext(dir);
    expect(ctx.untracked).toContain('.env.production');
    const findings = runSecretsCheck(ctx).findings;
    expect(findings.some((f) => f.file === '.env.production')).toBe(true);
  });

  it('requires ignore coverage and protects snapshots, workflows, migrations, tests and docs', () => {
    const good = makeRepo();
    expect(runGitExclusionCheck(loadRepoContext(good)).findings).toEqual([]);

    const bad = makeRepo({ copyGitignore: false });
    writeFixture(bad, '.gitignore', '*.json\n*.yml\n*.md\n');
    const findings = runGitExclusionCheck(loadRepoContext(bad)).findings;
    expect(findings.some((f) => f.message.includes('must exclude') && f.message.includes('.env')));
    expect(
      findings.some(
        (f) =>
          f.message.includes('must NOT exclude protected') &&
          f.message.includes('data/snapshots/bookstores.json'),
      ),
    ).toBe(true);
    expect(
      findings.some(
        (f) =>
          f.message.includes('must NOT exclude protected') &&
          f.message.includes('.github/workflows/ci.yml'),
      ),
    ).toBe(true);
    expect(
      findings.some(
        (f) => f.message.includes('must NOT exclude protected') && f.message.includes('README.md'),
      ),
    ).toBe(true);
  });

  it('flags tracked local process/audit files and untracked non-ignored local process files', () => {
    const dir = makeRepo();
    writeFixture(dir, 'maintenance/local/report.md', 'raw notes\n');
    git(dir, ['add', '-f', 'maintenance/local/report.md']);
    let findings = runGitExclusionCheck(loadRepoContext(dir)).findings;
    expect(findings.some((f) => f.file === 'maintenance/local/report.md')).toBe(true);

    const other = makeRepo({ copyGitignore: false });
    writeFixture(other, '.gitignore', '');
    writeFixture(other, 'maintenance/local/scratch.md', 'scratch\n');
    findings = runGitExclusionCheck(loadRepoContext(other)).findings;
    expect(findings.some((f) => f.file === 'maintenance/local/scratch.md')).toBe(true);
  });
});

describe('repo-check privacy, paths and secrets detectors', () => {
  it('detects local absolute paths, personal e-mail addresses and non-standard local ports', () => {
    const dir = makeRepo();
    const windowsPath = ['E', ':', '\\', 'work', '\\', 'repo', '\\', 'file.txt'].join('');
    const unixPath = ['/', 'Users', '/', 'alice', '/', 'repo'].join('');
    const email = ['alice', '@', 'personal-mailbox.dev'].join('');
    const localPort = ['127.0.0.1', '8765'].join(':');
    writeFixture(
      dir,
      'docs/leaks.md',
      [
        `path ${windowsPath}`,
        `path ${unixPath}`,
        `mail ${email}`,
        `url http://${localPort}/`,
        'allowed user@example.test and 127.0.0.1:55432',
      ].join('\n'),
    );
    git(dir, ['add', '-A']);
    const findings = runPathsCheck(loadRepoContext(dir)).findings;
    expect(findings.filter((f) => f.message.includes('local absolute path')).length).toBe(2);
    expect(findings.filter((f) => f.message.includes('personal e-mail')).length).toBe(1);
    expect(findings.filter((f) => f.message.includes('localhost port')).length).toBe(1);
    // Findings never echo the matched sensitive value into logs.
    const text = JSON.stringify(findings);
    expect(text).not.toContain(windowsPath);
    expect(text).not.toContain(email);
  });

  it('detects token-like values and generic credential assignments but allows placeholders', () => {
    const dir = makeRepo();
    const githubToken = ['gh', 'p_', 'A'.repeat(32)].join('');
    const jwt = [
      ['ey', 'J', 'hbGciOiJIUzI1NiJ9'].join(''),
      ['ey', 'J', 'zdWIiOiIxMjM0NTY3ODkwIn0'].join(''),
      'signature123',
    ].join('.');
    const privateKey = ['-----BE', 'GIN PRIVATE KEY-----'].join('');
    const generic = ['API', '_KEY', '=', 'z9Y8x7W6v5U4t3S2'].join('');
    writeFixture(
      dir,
      'docs/leaks.md',
      [
        `token ${githubToken}`,
        `jwt ${jwt}`,
        privateKey,
        generic,
        'VITE_SUPABASE_URL=https://example.supabase.co',
        'DATABASE_URL=<DB_PASSWORD>',
        'PASSWORD=changeme',
      ].join('\n'),
    );
    git(dir, ['add', '-A']);
    const findings = runSecretsCheck(loadRepoContext(dir)).findings;
    const kinds = findings.map((f) => f.message);
    expect(kinds.some((m) => m.includes('github-token'))).toBe(true);
    expect(kinds.some((m) => m.includes('jwt-like-token'))).toBe(true);
    expect(kinds.some((m) => m.includes('private-key-block'))).toBe(true);
    expect(kinds.some((m) => m.includes('credential-assignment'))).toBe(true);
    const text = JSON.stringify(findings);
    expect(text).not.toContain(githubToken);
    expect(text).not.toContain(jwt);
    expect(text).not.toContain('z9Y8x7W6v5U4t3S2');
    // The placeholder-only repo should produce zero findings.
    const clean = makeRepo();
    writeFixture(clean, '.env.example', 'VITE_SUPABASE_URL=\nDATABASE_URL=\n');
    writeFixture(clean, 'docs/config.md', 'PASSWORD=<DB_PASSWORD>\nAPI_KEY=changeme\n');
    git(clean, ['add', '-A']);
    expect(runSecretsCheck(loadRepoContext(clean)).findings).toEqual([]);
  });
});

describe('repo-check Markdown placement and links', () => {
  it('checks relative links and anchors, ignoring fenced and inline code', () => {
    const dir = makeRepo();
    writeFixture(dir, 'docs/reports/stage2_5/README.md', '# Index\n');
    writeFixture(
      dir,
      'docs/reports/stage2_5/SUMMARY.md',
      [
        '# Executive Summary',
        '',
        'See [index](README.md) and [section](#executive-summary).',
        'Bad [missing](MISSING.md) and [anchor](SUMMARY.md#nope).',
        'Ignored `[code](MISSING.md)` and:',
        '```md',
        '[fenced](MISSING.md)',
        '```',
      ].join('\n'),
    );
    git(dir, ['add', '-A']);
    const findings = runMarkdownCheck(loadRepoContext(dir)).findings;
    expect(
      findings.some((f) => f.message.includes('broken Markdown link target: MISSING.md')),
    ).toBe(true);
    expect(findings.some((f) => f.message.includes('broken Markdown anchor #nope'))).toBe(true);
    expect(findings.filter((f) => f.message.includes('broken Markdown'))).toHaveLength(2);
  });

  it('rejects process-like names, Markdown outside approved locations, and untracked stray docs', () => {
    const dir = makeRepo();
    writeFixture(dir, 'NOTES.md', '# notes\n');
    writeFixture(dir, 'docs/DRAFT.md', '# draft\n');
    writeFixture(dir, 'misc/guide.md', '# guide\n');
    writeFixture(dir, 'docs/reports/stage2_5/README.md', '# valid\n');
    git(dir, ['add', '-A']);
    let findings = runMarkdownCheck(loadRepoContext(dir)).findings;
    expect(findings.some((f) => f.file === 'NOTES.md')).toBe(true);
    expect(
      findings.some((f) => f.file === 'docs/DRAFT.md' && /process\/draft/.test(f.message)),
    ).toBe(true);
    expect(
      findings.some((f) => f.file === 'misc/guide.md' && /outside approved/.test(f.message)),
    ).toBe(true);
    expect(findings.some((f) => f.file === 'docs/reports/stage2_5/README.md')).toBe(false);

    writeFixture(dir, 'stray.md', '# stray untracked\n');
    findings = runMarkdownCheck(loadRepoContext(dir)).findings;
    expect(findings.some((f) => f.file === 'stray.md')).toBe(true);
  });
});

describe('repo-check repository health and protection', () => {
  it('passes a complete fixture with all protected files and test suites present', () => {
    const dir = makeHealthyRepo();
    expect(runHealthCheck(loadRepoContext(dir)).findings).toEqual([]);
  });

  it('flags missing protected files, tracked build artifacts, oversized files and unreviewed dependencies', () => {
    const dir = makeHealthyRepo();
    // Remove a protected file from the index while leaving others in place.
    git(dir, ['rm', '-q', '--cached', 'data/snapshots/bookstores.json']);
    writeFixture(dir, 'apps/web/dist/index.js', '// build artifact\n');
    writeFixture(dir, 'docs/huge.txt', 'x'.repeat(1024 * 1024 + 10));
    git(dir, ['add', '-f', 'apps/web/dist/index.js', 'docs/huge.txt']);
    const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    pkg.devDependencies = { 'left-pad': '1.3.0' };
    writeFixture(dir, 'package.json', `${JSON.stringify(pkg, null, 2)}\n`);
    git(dir, ['add', 'package.json']);
    const findings = runHealthCheck(loadRepoContext(dir)).findings;
    const messages = findings.map((f) => `${f.file ?? ''} ${f.message}`);
    expect(
      messages.some(
        (m) => m.includes('data/snapshots/bookstores.json') && m.includes('not tracked'),
      ),
    ).toBe(true);
    expect(
      messages.some(
        (m) => m.includes('apps/web/dist/index.js') && m.includes('build/cache artifact'),
      ),
    ).toBe(true);
    expect(messages.some((m) => m.includes('docs/huge.txt') && m.includes('1 MiB'))).toBe(true);
    expect(
      messages.some((m) => m.includes('left-pad') && m.includes('unreviewed dependency')),
    ).toBe(true);
  });

  it('flags missing required test suites and workflow files', () => {
    const dir = makeHealthyRepo();
    git(dir, ['rm', '-q', 'tests/validation/workflows.test.ts']);
    const findings = runHealthCheck(loadRepoContext(dir)).findings;
    expect(
      findings.some(
        (f) => f.file === 'tests/validation/workflows.test.ts' && /not tracked/.test(f.message),
      ),
    ).toBe(true);
  });
});
