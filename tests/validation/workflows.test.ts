import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const workflowDir = path.join(rootDir, '.github', 'workflows');

interface WorkflowStep {
  name?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
}

interface WorkflowJob {
  name?: string;
  needs?: string | string[];
  env?: Record<string, string>;
  steps?: WorkflowStep[];
  uses?: string;
  with?: Record<string, unknown>;
  environment?: string | { name?: string };
  services?: Record<string, unknown>;
  permissions?: Record<string, string>;
}

interface Workflow {
  name?: string;
  on?: Record<string, unknown> | string[] | string;
  permissions?: Record<string, string>;
  env?: Record<string, string>;
  jobs?: Record<string, WorkflowJob>;
}

function loadWorkflow(name: string): { workflow: Workflow; raw: string } {
  const raw = readFileSync(path.join(workflowDir, name), 'utf8');
  return { workflow: parse(raw) as Workflow, raw };
}

function stepsText(job: WorkflowJob | undefined): string {
  return (job?.steps ?? [])
    .map((step) =>
      [step.name, step.run, step.uses, JSON.stringify(step.with ?? {})].filter(Boolean).join(' '),
    )
    .join('\n');
}

function needsList(job: WorkflowJob | undefined): string[] {
  if (!job?.needs) return [];
  return Array.isArray(job.needs) ? job.needs : [job.needs];
}

describe('GitHub Actions workflows', () => {
  it('CI runs on pull requests and enforces checks, Pages verification and real PostgreSQL tests', () => {
    const { workflow, raw } = loadWorkflow('ci.yml');
    expect(workflow.name).toBe('CI');
    expect(Object.keys(workflow.on ?? {})).toEqual(expect.arrayContaining(['pull_request']));
    expect(Object.keys(workflow.jobs ?? {})).toEqual(
      expect.arrayContaining(['quality', 'database']),
    );

    const quality = workflow.jobs?.quality;
    const qualityText = stepsText(quality);
    for (const expected of [
      'pnpm install --frozen-lockfile',
      'pnpm repo:check',
      'pnpm typecheck',
      'pnpm lint',
      'pnpm format:check',
      'pnpm validate:data',
      'pnpm test:unit',
      'pnpm test:web',
      'pnpm build',
      'pnpm verify:pages',
      'actions/checkout@',
      'pnpm/action-setup@',
      'actions/setup-node@',
    ]) {
      expect(qualityText, `quality job should run ${expected}`).toContain(expected);
    }
    expect(quality?.env?.VITE_BASE_PATH).toContain('github.event.repository.name');
    for (const job of [quality, workflow.jobs?.database]) {
      const checkout = (job?.steps ?? []).find((step) =>
        step.uses?.startsWith('actions/checkout@'),
      );
      expect(checkout?.with?.['persist-credentials']).toBe(false);
    }

    const database = workflow.jobs?.database;
    expect(JSON.stringify(database?.services)).toContain('postgres:16');
    expect(JSON.stringify(database?.services)).toContain('55432:5432');
    expect(database?.env?.TEST_DATABASE_URL).toContain('127.0.0.1:55432/atlas_test');
    const dbText = stepsText(database);
    for (const expected of ['pnpm db:test:reset', 'pnpm test:db', 'pnpm test:data:integration']) {
      expect(dbText).toContain(expected);
    }
    expect(raw).not.toContain('pull_request_target');
  });

  it('deploy workflow only runs for main/manual dispatch and gates Pages deploy on all checks', () => {
    const { workflow, raw } = loadWorkflow('deploy-pages.yml');
    expect(workflow.name).toBe('Deploy GitHub Pages');
    const trigger = workflow.on as { push?: { branches?: string[] }; workflow_dispatch?: unknown };
    expect(trigger.push?.branches).toEqual(['main']);
    expect(trigger.workflow_dispatch).toBeDefined();
    expect(workflow.permissions).toMatchObject({
      contents: 'read',
      pages: 'write',
      'id-token': 'write',
    });

    const jobs = workflow.jobs ?? {};
    expect(Object.keys(jobs).sort()).toEqual(['build', 'database', 'deploy', 'verify']);
    expect(needsList(jobs.build).sort()).toEqual(['database', 'verify']);
    expect(needsList(jobs.deploy)).toEqual(['build']);
    expect(jobs.deploy?.environment).toMatchObject({ name: 'github-pages' });
    expect(stepsText(jobs.deploy)).toContain('actions/deploy-pages@');
    expect(stepsText(jobs.build)).toContain('actions/upload-pages-artifact@');
    expect(stepsText(jobs.build)).toContain('apps/web/dist');
    expect(stepsText(jobs.build)).toContain('pnpm verify:pages');
    for (const job of [jobs.verify, jobs.database, jobs.build]) {
      const checkout = (job?.steps ?? []).find((step) =>
        step.uses?.startsWith('actions/checkout@'),
      );
      expect(checkout?.with?.['persist-credentials']).toBe(false);
    }

    expect(stepsText(jobs.verify)).toContain('pnpm repo:check');
    expect(stepsText(jobs.verify)).toContain('pnpm test:web');
    expect(stepsText(jobs.database)).toContain('pnpm test:db');
    expect(stepsText(jobs.database)).toContain('pnpm test:data:integration');

    // Deployment secrets are passed via env and only public VITE_* names are used.
    const buildEnv = jobs.build?.env ?? {};
    expect(Object.keys(buildEnv).sort()).toEqual([
      'VITE_BASE_PATH',
      'VITE_GOOGLE_MAPS_API_KEY',
      'VITE_SUPABASE_ANON_KEY',
      'VITE_SUPABASE_URL',
    ]);
    expect(raw).not.toMatch(/SUPABASE_SERVICE_ROLE|service_role/i);
    expect(raw).not.toContain('pull_request_target');
    expect(stepsText(jobs.build)).toContain('Require browser-safe Supabase deployment secrets');
  });

  it('pins every third-party action to a full commit SHA with a compatible version comment', () => {
    // 1) The remote repository uses the SHA-256 object format. actions/checkout
    //    only gained SHA-256 checkout support in v6.0.3, so every workflow must
    //    stay on a compatible major.
    // 2) Stage 2 security audit: third-party actions must be pinned to a full
    //    40-character commit SHA (with a `# vX` comment for humans) instead of a
    //    movable tag.
    const minimums: Record<string, number> = {
      'actions/checkout': 6,
      'pnpm/action-setup': 6,
      'actions/setup-node': 7,
      'actions/configure-pages': 6,
      'actions/upload-pages-artifact': 5,
      'actions/deploy-pages': 5,
    };
    const seen: Record<string, Set<number>> = {};
    const shaToMajor = new Map<string, number>();
    const pinned =
      /uses:\s+([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)@([0-9a-f]{40})\s+#\s*v(\d+)(?:\.\d+){0,2}\s*$/;
    const anyUse = /^\s*(?:-\s+)?uses:\s*(\S+)/;
    let useCount = 0;
    for (const file of readdirSync(workflowDir).filter((name) => /\.ya?ml$/.test(name))) {
      const raw = readFileSync(path.join(workflowDir, file), 'utf8');
      let fileUses = 0;
      for (const line of raw.split(/\r?\n/)) {
        const useLine = anyUse.exec(line);
        if (!useLine) continue;
        fileUses += 1;
        useCount += 1;
        const match = pinned.exec(line.trim());
        expect(
          match,
          `${file}: "${line.trim()}" must pin the action to a full SHA with a "# vX" comment`,
        ).not.toBeNull();
        if (!match) continue;
        const [, action, sha, majorText] = match;
        if (!action || !sha || !majorText) continue;
        const major = Number(majorText);
        const minimum = minimums[action];
        expect(minimum, `${file}: unexpected action ${action}`).toBeDefined();
        if (minimum === undefined) continue;
        expect(
          major,
          `${file}: ${action}@${sha.slice(0, 8)} (v${major}) must be >= v${minimum}`,
        ).toBeGreaterThanOrEqual(minimum);
        const key = `${action}@${sha}`;
        const previous = shaToMajor.get(key);
        if (previous !== undefined) {
          expect(previous, `${file}: inconsistent version comment for ${key}`).toBe(major);
        }
        shaToMajor.set(key, major);
        seen[action] ??= new Set<number>();
        seen[action].add(major);
      }
      // Every `uses:` line in workflow files is an action reference (no local composite actions in this repo).
      expect(fileUses, `${file} should use at least one pinned action`).toBeGreaterThan(0);
    }
    expect(useCount).toBeGreaterThan(0);
    for (const action of Object.keys(minimums)) {
      expect(seen[action], `${action} should be used by at least one workflow`).toBeDefined();
    }
  });

  it('controlled import workflow defaults to preview, uses a protected environment and server-only DB secret', () => {
    const { workflow, raw } = loadWorkflow('data-import.yml');
    const trigger = workflow.on as {
      workflow_dispatch?: { inputs?: Record<string, { default?: unknown; type?: string }> };
    };
    const inputs = trigger.workflow_dispatch?.inputs ?? {};
    expect(inputs.execute?.default).toBe(false);
    expect(Object.keys(inputs)).toEqual(
      expect.arrayContaining(['file', 'format', 'data_version', 'execute', 'confirm_plan']),
    );
    const job = workflow.jobs?.import;
    expect(job?.environment).toBe('data-maintenance');
    expect(job?.env?.DATABASE_URL).toContain('secrets.SUPABASE_DB_URL');
    const text = stepsText(job);
    expect(text).toContain('pnpm validate:data');
    expect(text).toContain('pnpm data:import');
    expect(text).toContain('--execute --confirm');
    const checkout = (job?.steps ?? []).find((step) => step.uses?.startsWith('actions/checkout@'));
    expect(checkout?.with?.['persist-credentials']).toBe(false);
    expect(raw).not.toMatch(/SUPABASE_SERVICE_ROLE|VITE_.*DATABASE_URL/i);
  });
});

// ---------------------------------------------------------------------------
// Secret hygiene
// ---------------------------------------------------------------------------
function walkFiles(startDir: string, options: { skipDirs?: Set<string> } = {}): string[] {
  const skipDirs = options.skipDirs ?? new Set<string>();
  const results: string[] = [];
  for (const entry of readdirSync(startDir, { withFileTypes: true })) {
    if (skipDirs.has(entry.name)) continue;
    const fullPath = path.join(startDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath, options));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

describe('secret hygiene', () => {
  it('ships an .env.example with blank browser-safe variables and ignores real env files', () => {
    const envExample = readFileSync(path.join(rootDir, '.env.example'), 'utf8');
    for (const key of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_GOOGLE_MAPS_API_KEY']) {
      const match = new RegExp(`^${key}=(.*)$`, 'm').exec(envExample);
      expect(match, `${key} must exist in .env.example`).not.toBeNull();
      expect(match![1]).toBe('');
    }
    // Server-only DB URL is present but never exposed to Vite.
    expect(envExample).toMatch(/^DATABASE_URL=$/m);
    expect(envExample).not.toMatch(/^VITE_DATABASE_URL=/m);
    expect(envExample).not.toMatch(/SERVICE_ROLE|service_role/);

    const gitignore = readFileSync(path.join(rootDir, '.gitignore'), 'utf8');
    expect(gitignore).toMatch(/^\.env$/m);
    expect(gitignore).toMatch(/^!\.env\.example$/m);
    expect(gitignore).toMatch(/^\.env\.\*$/m);

    for (const file of ['.env', '.env.local', '.env.production', '.env.development']) {
      expect(existsSync(path.join(rootDir, file)), `${file} must not be committed`).toBe(false);
    }
  });

  it('never exposes server-only keys or token-like values in client source, build config or data snapshot', () => {
    const forbidden = [
      /VITE_[A-Z0-9_]*SERVICE_ROLE/,
      /VITE_[A-Z0-9_]*DATABASE_URL/,
      /SUPABASE_SERVICE_ROLE_KEY/,
      /sb_secret_[A-Za-z0-9_-]{8,}/,
      /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/,
    ];
    const scanRoots = [
      path.join(rootDir, 'apps', 'web', 'src'),
      path.join(rootDir, 'apps', 'web', 'vite.config.ts'),
      path.join(rootDir, 'packages'),
      path.join(rootDir, 'scripts'),
      path.join(rootDir, 'data', 'snapshots'),
      path.join(rootDir, '.github', 'workflows'),
      path.join(rootDir, '.env.example'),
    ];
    const skipDirs = new Set(['node_modules', 'dist', 'coverage', '.temp']);
    const files = scanRoots.flatMap((target) =>
      statSync(target).isDirectory() ? walkFiles(target, { skipDirs }) : [target],
    );
    const violations: string[] = [];
    for (const file of files) {
      if (
        !/\.(ts|tsx|js|mjs|json|ya?ml|md|example|sql)$/.test(file) &&
        path.basename(file) !== '.env.example'
      ) {
        continue;
      }
      const text = readFileSync(file, 'utf8');
      for (const pattern of forbidden) {
        if (pattern.test(text)) {
          violations.push(`${path.relative(rootDir, file)} matched ${pattern}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('keeps the repository snapshot free of private keys or fabricated bookstores', () => {
    const snapshot = JSON.parse(
      readFileSync(path.join(rootDir, 'data', 'snapshots', 'bookstores.json'), 'utf8'),
    ) as { bookstores: unknown[]; schema_version: string; generated_at: string };
    expect(snapshot.schema_version).toBe('1.0.0');
    expect(Array.isArray(snapshot.bookstores)).toBe(true);
    // Baseline is intentionally empty: no fabricated or unverified bookstore is
    // presented as official data before real moderated content is imported.
    expect(snapshot.bookstores).toEqual([]);
    expect(JSON.stringify(snapshot)).not.toMatch(/service_role|supabase\.co/i);
  });
});
