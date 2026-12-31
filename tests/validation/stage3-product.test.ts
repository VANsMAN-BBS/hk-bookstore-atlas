import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function read(relative: string): string {
  return readFileSync(path.join(rootDir, relative), 'utf8');
}

describe('Stage 3 product surface', () => {
  it('exposes intake and sync CLI commands from package.json', () => {
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    for (const script of [
      'data:intake:build',
      'data:intake:validate',
      'data:intake:diff',
      'data:intake:export',
      'data:sync:validate',
      'data:sync:diff',
      'data:sync:plan',
      'data:sync:execute',
      'data:sync:verify',
      'data:sync:status',
    ]) {
      expect(pkg.scripts[script], `${script} should exist`).toBeTruthy();
    }
  });

  it('keeps intake tooling local-only and gates export on human confirmation', () => {
    const cli = read('scripts/data-intake/cli.ts');
    expect(cli).toContain('assertLocalOutput');
    expect(cli).toContain('maintenance/local');
    expect(cli).toContain('--confirm');
    expect(cli).toContain('--reviewer');
    expect(cli).not.toMatch(/writeFileSync\([^)]*data\/snapshots/);
    const review = read('scripts/data-intake/review.ts');
    expect(review).toContain('formal_snapshot_modified: false');
    expect(review).toContain('Candidate export requires explicit human confirmation');
  });

  it('defines persistent sync audit/state tables with RLS and no client grants', () => {
    const sql = read('supabase/migrations/20270101000100_sync_state.sql');
    for (const field of [
      'git_commit_sha',
      'data_version',
      'schema_version',
      'snapshot_hash',
      'semantic_hash',
      'target_environment',
      'snapshot_path',
      'status',
      'started_at',
      'completed_at',
      'error_code',
      'error_summary',
      'inserted_count',
      'updated_count',
      'deactivated_count',
      'relocated_count',
      'closed_count',
      'reactivated_count',
      'image_changed_count',
    ]) {
      expect(sql).toContain(field);
    }
    for (const status of [
      'RUNNING',
      'SYNCED',
      'ALREADY_SYNCED',
      'VALIDATION_FAILED',
      'VERSION_CONFLICT',
      'EXECUTION_FAILED',
      'VERIFY_FAILED',
      'INTERRUPTED',
    ]) {
      expect(sql).toContain(status);
    }
    expect(sql).toContain('enable row level security');
    expect(sql).toContain('revoke all on table public.sync_runs from public, anon, authenticated');
    expect(sql).toContain('revoke all on table public.sync_state from public, anon, authenticated');
  });

  it('restricts the staging sync workflow to main, staging, protected environment and secret redaction', () => {
    const raw = read('.github/workflows/sync-snapshot.yml');
    const workflow = parse(raw) as {
      on: {
        push?: { branches?: string[]; paths?: string[] };
        workflow_dispatch?: { inputs?: Record<string, unknown> };
      };
      permissions?: Record<string, string>;
      concurrency?: { group?: string; 'cancel-in-progress'?: boolean };
      jobs?: Record<
        string,
        {
          environment?: string;
          env?: Record<string, string>;
          steps?: Array<{ uses?: string; with?: Record<string, unknown>; run?: string }>;
        }
      >;
    };
    expect(workflow.on.push?.branches).toEqual(['main']);
    expect(workflow.on.push?.paths).toEqual(['data/snapshots/bookstores.json']);
    expect(workflow.on.workflow_dispatch?.inputs?.commit).toBeDefined();
    expect(workflow.permissions).toEqual({ contents: 'read' });
    expect(workflow.concurrency).toEqual({
      group: 'data-sync-staging',
      'cancel-in-progress': false,
    });
    const job = workflow.jobs?.sync;
    expect(job?.environment).toBe('data-sync');
    expect(job?.env?.TARGET_ENV).toBe('staging');
    expect(job?.env?.SUPABASE_SYNC_DATABASE_URL).toContain('secrets.SUPABASE_SYNC_DATABASE_URL');
    const steps = job?.steps ?? [];
    const checkout = steps.find((step) => step.uses?.startsWith('actions/checkout@'));
    expect(checkout?.with?.['persist-credentials']).toBe(false);
    expect(checkout?.with?.['fetch-depth']).toBe(0);
    const text = steps.map((step) => step.run ?? '').join('\n');
    for (const expected of [
      'refs/heads/main',
      'git merge-base --is-ancestor',
      'pnpm repo:check',
      'pnpm validate:data',
      'data:sync:validate',
      'data:sync:plan',
      'data:sync:execute',
      'data:sync:verify',
      'data:sync:status',
    ]) {
      expect(text).toContain(expected);
    }
    expect(text).not.toMatch(/--env production/);
    expect(raw).not.toContain('pull_request_target');
    expect(raw).not.toContain('write');
    expect(raw).not.toMatch(/postgres(?:ql)?:\/\//i);
  });

  it('ships public Stage 3 documentation without local absolute paths', () => {
    for (const doc of [
      'docs/DATA_INTAKE.md',
      'docs/reports/stage3/README.md',
      'docs/reports/stage3/STAGE3_EXECUTIVE_SUMMARY.md',
      'docs/reports/stage3/STAGE3_DATA_INTAKE_REPORT.md',
      'docs/reports/stage3/WORKBOOK_AND_IMAGE_ARCHIVE.md',
      'docs/reports/stage3/SYNC_ENGINE_DESIGN.md',
      'docs/reports/stage3/STAGING_SYNC_VERIFICATION.md',
      'docs/reports/stage3/SECURITY_AND_REDACTION_AUDIT.md',
      'docs/reports/stage3/GITHUB_GOVERNANCE_AND_WORKFLOW_AUDIT.md',
      'docs/reports/stage3/TEST_REPORT.md',
      'docs/reports/stage3/KNOWN_LIMITATIONS.md',
      'docs/reports/stage3/STAGE3_HANDOVER.md',
    ]) {
      expect(existsSync(path.join(rootDir, doc)), `${doc} should exist`).toBe(true);
      expect(read(doc)).not.toMatch(/[A-Za-z]:\\Users\\/);
    }
  });
});
