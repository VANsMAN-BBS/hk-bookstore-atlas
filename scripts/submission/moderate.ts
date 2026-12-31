#!/usr/bin/env tsx
/**
 * Entry point for `issues: [labeled]` on the review:* moderation labels.
 * Enforces the review state machine and reverts labels applied by actors
 * without maintain/admin permission.
 */
import { createGitHubClient, runModeration } from '@hkb/submissions';
import { githubEnv, readGitHubEvent } from './runtime';

async function main(): Promise<void> {
  const event = readGitHubEvent();
  if (
    event.action !== 'labeled' ||
    !event.issue ||
    typeof event.issue.number !== 'number' ||
    !event.label?.name
  ) {
    console.log('[moderate] Not an issues labeled event; nothing to do.');
    return;
  }
  const { token, repository, apiUrl } = githubEnv();
  const github = createGitHubClient({ token, repository, apiUrl });
  const result = await runModeration({
    github,
    event: {
      issueNumber: event.issue.number,
      label: event.label.name,
      actorLogin: event.sender?.login ?? 'unknown',
    },
  });
  console.log(
    `[moderate] Issue #${event.issue.number} label "${event.label.name}": ${result.outcome}`,
  );
}

main().catch((error: unknown) => {
  console.error('[moderate] Fatal error:', error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
