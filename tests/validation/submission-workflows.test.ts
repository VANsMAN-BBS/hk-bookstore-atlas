import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const workflowDir = path.join(rootDir, '.github', 'workflows');

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
}
interface Job {
  name?: string;
  if?: string;
  permissions?: Record<string, string>;
  concurrency?: unknown;
  steps?: Step[];
}
interface Workflow {
  name?: string;
  on?: Record<string, unknown>;
  permissions?: Record<string, string>;
  concurrency?: { group?: string; 'cancel-in-progress'?: boolean } | string;
  env?: Record<string, string>;
  jobs?: Record<string, Job>;
}

function load(name: string): { workflow: Workflow; raw: string } {
  const raw = readFileSync(path.join(workflowDir, name), 'utf8');
  return { workflow: parse(raw) as Workflow, raw };
}

function concurrencyGroup(workflow: Workflow): string | undefined {
  const concurrency = workflow.concurrency;
  return typeof concurrency === 'string' ? concurrency : concurrency?.group;
}

function allRunScripts(workflow: Workflow): string[] {
  return Object.values(workflow.jobs ?? {}).flatMap((job) =>
    (job.steps ?? []).map((step) => step.run ?? '').filter(Boolean),
  );
}

function stepByRun(workflow: Workflow, needle: string): Step | undefined {
  for (const job of Object.values(workflow.jobs ?? {})) {
    for (const step of job.steps ?? []) {
      if (step.run?.includes(needle)) return step;
    }
  }
  return undefined;
}

describe('Stage 2 submission workflows', () => {
  it('validate-submission runs preflight on opened/edited/reopened with minimal permissions and no DB secrets', () => {
    const { workflow, raw } = load('validate-submission.yml');
    expect(workflow.name).toBe('Validate submission');
    const trigger = workflow.on?.issues as { types?: string[] } | undefined;
    expect(trigger?.types).toEqual(['opened', 'edited', 'reopened']);
    expect(workflow.on?.pull_request).toBeUndefined();
    expect(workflow.on?.pull_request_target).toBeUndefined();
    expect(workflow.permissions).toEqual({ contents: 'read', issues: 'write' });
    expect(concurrencyGroup(workflow)).toBe('validate-submission-${{ github.event.issue.number }}');
    expect(JSON.stringify(workflow.concurrency)).toContain('cancel-in-progress');
    const jobs = Object.entries(workflow.jobs ?? {});
    expect(jobs).toHaveLength(1);
    const [jobId, job] = jobs[0]!;
    expect(jobId).toBe('preflight');
    expect(job.if).toContain('!github.event.issue.pull_request');
    const steps = job.steps ?? [];
    const checkout = steps.find((step) => step.uses?.startsWith('actions/checkout@'));
    expect(checkout?.with?.['persist-credentials']).toBe(false);
    const runStep = stepByRun(workflow, 'pnpm submission:preflight');
    expect(runStep?.env).toEqual({ GITHUB_TOKEN: '${{ secrets.GITHUB_TOKEN }}' });
    // Only the built-in token is referenced; no Supabase / DB / PAT secret exists here.
    expect(raw).not.toMatch(/SUPABASE|DATABASE_URL|SERVICE_ROLE|VITE_/);
    expect(raw.match(/secrets\.[A-Za-z0-9_]+/g)).toEqual(['secrets.GITHUB_TOKEN']);
    expect(workflow.permissions).not.toHaveProperty('pull-requests');
    expect(workflow.permissions).not.toHaveProperty('contents', 'write');
  });

  it('publish-approved-submission is triggered only by review:approved, requests scoped write permissions and approves CI', () => {
    const { workflow, raw } = load('publish-approved-submission.yml');
    expect(workflow.name).toBe('Publish approved submission');
    const trigger = workflow.on?.issues as { types?: string[] } | undefined;
    expect(trigger?.types).toEqual(['labeled']);
    // Top-level default stays read-only; write scopes exist only on the single job.
    expect(workflow.permissions).toEqual({ contents: 'read' });
    expect(concurrencyGroup(workflow)).toBe('publish-submission-${{ github.event.issue.number }}');
    const jobs = Object.entries(workflow.jobs ?? {});
    expect(jobs).toHaveLength(1);
    const [, job] = jobs[0]!;
    expect(job.permissions).toEqual({
      contents: 'write',
      issues: 'write',
      'pull-requests': 'write',
      actions: 'write',
    });
    // The actions:write scope exists only to approve the pending ci.yml run on generated branches.
    expect(raw).toContain('approves the pending pull_request CI run');
    expect(job.if).toContain("github.event.label.name == 'review:approved'");
    expect(job.if).toContain('!github.event.issue.pull_request');
    const checkout = (job.steps ?? []).find((step) => step.uses?.startsWith('actions/checkout@'));
    expect(checkout?.with?.ref).toBe('${{ github.event.repository.default_branch }}');
    expect(stepByRun(workflow, 'pnpm submission:publish')?.env).toEqual({
      GITHUB_TOKEN: '${{ secrets.GITHUB_TOKEN }}',
    });
    expect(raw).not.toMatch(/SUPABASE|DATABASE_URL|SERVICE_ROLE|VITE_/);
    expect(raw.match(/secrets\.[A-Za-z0-9_]+/g)).toEqual(['secrets.GITHUB_TOKEN']);
    expect(raw).not.toContain('pull_request_target');
    // The publish workflow itself never uses an external/personal access token.
    expect(raw).not.toMatch(/PAT|PERSONAL_ACCESS_TOKEN/);
  });

  it('submission-pr-lifecycle only handles closed submission PRs from the same repository with issues:write only', () => {
    const { workflow, raw } = load('submission-pr-lifecycle.yml');
    expect(workflow.name).toBe('Submission PR lifecycle');
    const trigger = workflow.on?.pull_request as { types?: string[] } | undefined;
    expect(trigger?.types).toEqual(['closed']);
    expect(workflow.on?.pull_request_target).toBeUndefined();
    expect(workflow.permissions).toEqual({
      contents: 'read',
      issues: 'write',
      'pull-requests': 'read',
    });
    const [, job] = Object.entries(workflow.jobs ?? {})[0]!;
    expect(job.if).toContain("startsWith(github.event.pull_request.head.ref, 'submission/issue-')");
    expect(job.if).toContain('github.event.pull_request.head.repo.full_name == github.repository');
    expect(stepByRun(workflow, 'pnpm submission:lifecycle')?.env).toEqual({
      GITHUB_TOKEN: '${{ secrets.GITHUB_TOKEN }}',
    });
    const checkout = (job.steps ?? []).find((step) => step.uses?.startsWith('actions/checkout@'));
    expect(checkout?.with?.['persist-credentials']).toBe(false);
    expect(raw).not.toMatch(/SUPABASE|DATABASE_URL|SERVICE_ROLE/);
  });

  it('moderate-submission synchronises review labels with issues:write only', () => {
    const { workflow, raw } = load('moderate-submission.yml');
    expect(workflow.name).toBe('Moderate submission labels');
    const trigger = workflow.on?.issues as { types?: string[] } | undefined;
    expect(trigger?.types).toEqual(['labeled']);
    expect(workflow.permissions).toEqual({ contents: 'read', issues: 'write' });
    const jobs = Object.entries(workflow.jobs ?? {});
    expect(jobs).toHaveLength(1);
    const [, job] = jobs[0]!;
    expect(job.if).toContain("startsWith(github.event.label.name, 'review:')");
    expect(job.if).toContain('!github.event.issue.pull_request');
    expect(stepByRun(workflow, 'pnpm submission:moderate')?.env).toEqual({
      GITHUB_TOKEN: '${{ secrets.GITHUB_TOKEN }}',
    });
    expect(
      (job.steps ?? []).find((step) => step.uses?.startsWith('actions/checkout@'))?.with?.[
        'persist-credentials'
      ],
    ).toBe(false);
    expect(raw).not.toMatch(/SUPABASE|DATABASE_URL|SERVICE_ROLE/);
  });

  it('never interpolates untrusted issue/comment/PR text into run scripts or uses eval across all workflows', () => {
    const forbiddenInterpolation =
      /\$\{\{[^}]*(github\.event\.(issue\.(title|body)|comment\.body|pull_request\.(title|body))|github\.head_ref)|\$\{\{\s*inputs\./;
    for (const file of readdirSync(workflowDir).filter((name) => /\.ya?ml$/.test(name))) {
      const { workflow, raw } = load(file);
      for (const script of allRunScripts(workflow)) {
        expect(script, `${file}: run script must not interpolate untrusted event text`).not.toMatch(
          forbiddenInterpolation,
        );
        expect(script, `${file}: run script must not eval`).not.toMatch(/\beval\b/);
        // Event payload values are read from GITHUB_EVENT_PATH inside the trusted script instead.
        expect(script).not.toContain('github.event.');
      }
      // No workflow references the untrusted raw body/title in any expression at all.
      expect(raw).not.toContain('github.event.issue.body');
      expect(raw).not.toContain('github.event.issue.title');
      expect(raw).not.toContain('github.event.comment.body');
      expect(raw).not.toContain('pull_request_target');
    }
  });

  it('every workflow declares explicit top-level permissions (default-deny instead of implicit write)', () => {
    for (const file of readdirSync(workflowDir).filter((name) => /\.ya?ml$/.test(name))) {
      const { workflow } = load(file);
      expect(workflow.permissions, `${file} must declare top-level permissions`).toBeDefined();
    }
  });
});
