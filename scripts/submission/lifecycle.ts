#!/usr/bin/env tsx
/**
 * Entry point for `pull_request: [closed]`. Updates the linked submission
 * issue after its data PR is merged or closed without merge.
 */
import { createGitHubClient, runLifecycle } from '@hkb/submissions';
import { githubEnv, readGitHubEvent } from './runtime';

async function main(): Promise<void> {
  const event = readGitHubEvent();
  const pr = event.pull_request;
  if (event.action !== 'closed' || !pr || typeof pr.number !== 'number') {
    console.log('[lifecycle] Not a pull_request closed event; nothing to do.');
    return;
  }
  const { token, repository, apiUrl } = githubEnv();
  const github = createGitHubClient({ token, repository, apiUrl });
  const result = await runLifecycle({
    github,
    event: {
      pullRequestNumber: pr.number,
      merged: pr.merged === true,
      headRef: pr.head?.ref ?? '',
      headRepoFullName: pr.head?.repo?.full_name ?? null,
      prUrl: pr.html_url ?? '',
      actorLogin: event.sender?.login ?? 'unknown',
      repositoryFullName: repository,
    },
  });
  console.log(
    `[lifecycle] PR #${pr.number}: ${result.outcome}${result.issueNumber ? ` (issue #${result.issueNumber})` : ''}`,
  );
}

main().catch((error: unknown) => {
  console.error('[lifecycle] Fatal error:', error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
