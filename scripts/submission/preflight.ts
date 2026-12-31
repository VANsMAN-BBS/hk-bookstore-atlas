#!/usr/bin/env tsx
/**
 * Auto-preflight entry point for `issues: [opened, edited, reopened]`.
 *
 * All issue content is read from the webhook payload file and handled as
 * untrusted data by @hkb/submissions. Nothing from the issue is interpolated
 * into shell commands, SQL, or executable code.
 */
import { BOT_NAME, createGitHubClient, runPreflight } from '@hkb/submissions';
import { githubEnv, readGitHubEvent } from './runtime';

async function main(): Promise<void> {
  const event = readGitHubEvent();
  const issue = event.issue;
  if (!issue || typeof issue.number !== 'number' || !event.action) {
    console.log('[preflight] No issue payload; nothing to do.');
    return;
  }
  if (!['opened', 'edited', 'reopened'].includes(event.action)) {
    console.log(`[preflight] Ignoring action "${event.action}".`);
    return;
  }
  const sender = event.sender?.login ?? '';
  if (sender === BOT_NAME) {
    console.log('[preflight] Ignoring event triggered by the Actions bot.');
    return;
  }
  const { token, repository, apiUrl } = githubEnv();
  const github = createGitHubClient({ token, repository, apiUrl });
  const labels = (issue.labels ?? [])
    .map((label) => (typeof label === 'string' ? label : (label.name ?? '')))
    .filter(Boolean);

  const result = await runPreflight({
    github,
    repoRoot: process.cwd(),
    issue: {
      number: issue.number,
      title: issue.title ?? '',
      body: issue.body ?? '',
      authorLogin: issue.user?.login ?? 'unknown',
      labels,
    },
  });
  console.log(
    `[preflight] Issue #${issue.number}: ${result.outcome}; labels added=[${result.labelsAdded.join(', ')}] removed=[${result.labelsRemoved.join(', ')}]`,
  );
}

main().catch((error: unknown) => {
  console.error('[preflight] Fatal error:', error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
