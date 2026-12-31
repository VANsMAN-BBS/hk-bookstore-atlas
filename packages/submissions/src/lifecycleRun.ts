import { SUBMISSION_LABELS } from '@hkb/shared';
import { parseSubmissionBranchName } from './build';
import type { SubmissionGitHub } from './github';
import { LIFECYCLE_MARKER, renderLifecycleComment } from './render';
import {
  applyLabelChanges,
  defaultLogger,
  upsertBotComment,
  type WorkflowLogger,
} from './workflow';

export interface LifecycleEventInput {
  pullRequestNumber: number;
  merged: boolean;
  headRef: string;
  headRepoFullName: string | null;
  prUrl: string;
  actorLogin: string;
  repositoryFullName: string;
}

export interface LifecycleResult {
  outcome: 'skipped' | 'merged' | 'closed-unmerged';
  issueNumber?: number;
  commentId?: number;
}

/**
 * React to a closed submission PR:
 *  - merged   → comment, add sync:pending, close the linked issue as completed;
 *  - unmerged → comment, remove approval/sync labels, flag review:needs-info
 *               and leave the issue open for revision.
 * PRs whose branch is not `submission/issue-<N>(-rK)` or that come from a fork
 * are ignored.
 */
export async function runLifecycle(options: {
  github: SubmissionGitHub;
  event: LifecycleEventInput;
  log?: WorkflowLogger;
}): Promise<LifecycleResult> {
  const { github, event } = options;
  const log = options.log ?? defaultLogger('lifecycle');
  const parsed = parseSubmissionBranchName(event.headRef);
  if (!parsed) {
    log.info(
      `PR #${event.pullRequestNumber} branch "${event.headRef}" is not a submission branch; skipping.`,
    );
    return { outcome: 'skipped' };
  }
  if (event.headRepoFullName !== event.repositoryFullName) {
    log.info(`PR #${event.pullRequestNumber} comes from a fork; skipping.`);
    return { outcome: 'skipped' };
  }

  const issueNumber = parsed.issueNumber;
  const kind = event.merged ? 'merged' : 'closed-unmerged';
  const body = renderLifecycleComment({
    kind,
    prNumber: event.pullRequestNumber,
    prUrl: event.prUrl,
    actor: event.actorLogin,
  });
  const commentId = await upsertBotComment(github, issueNumber, LIFECYCLE_MARKER, body);

  const issue = await github.getIssue(issueNumber);
  if (event.merged) {
    await applyLabelChanges(
      github,
      issueNumber,
      issue.labels,
      [SUBMISSION_LABELS.syncPending],
      [SUBMISSION_LABELS.reviewNeedsInfo],
    );
    if (issue.state !== 'closed') {
      await github.closeIssue(issueNumber, 'completed');
    }
    log.info(
      `PR #${event.pullRequestNumber} merged; issue #${issueNumber} marked sync:pending and closed.`,
    );
    return { outcome: 'merged', issueNumber, commentId };
  }

  await applyLabelChanges(
    github,
    issueNumber,
    issue.labels,
    [SUBMISSION_LABELS.reviewNeedsInfo],
    [
      SUBMISSION_LABELS.syncPending,
      SUBMISSION_LABELS.reviewPending,
      SUBMISSION_LABELS.reviewApproved,
    ],
  );
  log.info(
    `PR #${event.pullRequestNumber} closed without merge; issue #${issueNumber} marked review:needs-info.`,
  );
  return { outcome: 'closed-unmerged', issueNumber, commentId };
}
