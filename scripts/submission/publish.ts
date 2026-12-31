#!/usr/bin/env tsx
/**
 * Entry point for `issues: [labeled]` when a maintainer applies
 * `review:approved`. Permission check, re-validation, snapshot generation,
 * git branch/commit/push and PR creation all live in @hkb/submissions.
 */
import { SUBMISSION_LABELS } from '@hkb/shared';
import { createGitHubClient, runPublish } from '@hkb/submissions';
import { githubEnv, readGitHubEvent, runGit } from './runtime';

async function main(): Promise<void> {
  const event = readGitHubEvent();
  if (event.action !== 'labeled' || event.label?.name !== SUBMISSION_LABELS.reviewApproved) {
    console.log('[publish] Not a review:approved label event; nothing to do.');
    return;
  }
  const issueNumber = event.issue?.number;
  const actorLogin = event.sender?.login ?? '';
  if (typeof issueNumber !== 'number' || !actorLogin) {
    console.error('[publish] Missing issue number or actor in event payload.');
    process.exitCode = 1;
    return;
  }
  const { token, repository, apiUrl } = githubEnv();
  const github = createGitHubClient({ token, repository, apiUrl });
  const result = await runPublish({
    github,
    repoRoot: process.cwd(),
    issueNumber,
    actorLogin,
    baseBranch: event.repository?.default_branch ?? 'main',
    runGit,
  });
  console.log(
    `[publish] Issue #${issueNumber}: outcome=${result.outcome}${result.prNumber ? ` pr=#${result.prNumber}` : ''}${result.branch ? ` branch=${result.branch}` : ''}`,
  );
  if (result.outcome === 'error') {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error('[publish] Fatal error:', error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
