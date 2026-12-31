import { SUBMISSION_LABELS } from '@hkb/shared';
import type { SubmissionGitHub } from './github';
import { MODERATION_MARKER, renderModerationComment } from './render';
import {
  applyLabelChanges,
  BOT_NAME,
  defaultLogger,
  upsertBotComment,
  type WorkflowLogger,
} from './workflow';

export interface ModerationEventInput {
  issueNumber: number;
  label: string;
  actorLogin: string;
}

export type ModerationOutcome =
  'skipped' | 'approved-sync' | 'needs-info' | 'rejected' | 'pending' | 'unauthorized';

const REVIEW_LABELS: readonly string[] = [
  SUBMISSION_LABELS.reviewPending,
  SUBMISSION_LABELS.reviewNeedsInfo,
  SUBMISSION_LABELS.reviewApproved,
  SUBMISSION_LABELS.reviewRejected,
];

/**
 * Keep the human review state machine consistent:
 *   PENDING → NEEDS_INFO → APPROVED / REJECTED
 *
 *  - `review:approved` is validated by the publish workflow (which also
 *    removes it for unauthorized actors); this routine removes the other
 *    review:* labels once a maintainer approves.
 *  - `review:needs-info`, `review:rejected` and `review:pending` require
 *    maintain/admin permission; unauthorized label attempts are reverted and
 *    explained in a bot comment.
 *  - `review:rejected` also closes the issue as not planned.
 *  - Events triggered by the Actions bot itself are ignored to avoid loops.
 */
export async function runModeration(options: {
  github: SubmissionGitHub;
  event: ModerationEventInput;
  log?: WorkflowLogger;
}): Promise<{ outcome: ModerationOutcome }> {
  const { github, event } = options;
  const log = options.log ?? defaultLogger('moderate');
  const { issueNumber, label, actorLogin } = event;

  if (!REVIEW_LABELS.includes(label)) {
    return { outcome: 'skipped' };
  }
  if (actorLogin === BOT_NAME) {
    log.info('Ignoring label event caused by the Actions bot.');
    return { outcome: 'skipped' };
  }

  const permission = await github.getCollaboratorPermission(actorLogin);
  const authorized = permission === 'admin' || permission === 'maintain';

  const comment = async (
    kind: 'unauthorized' | 'needs-info' | 'rejected' | 'approved' | 'pending',
  ): Promise<number> =>
    upsertBotComment(
      github,
      issueNumber,
      MODERATION_MARKER,
      renderModerationComment({ kind, actor: actorLogin, label }),
    );

  if (label === SUBMISSION_LABELS.reviewApproved) {
    if (!authorized) {
      // The publish workflow performs the authoritative permission check and
      // removes the label + comments; avoid duplicating that here.
      log.warn(
        `@${actorLogin} (${permission}) is not allowed to approve; deferring to publish workflow.`,
      );
      return { outcome: 'unauthorized' };
    }
    const issue = await github.getIssue(issueNumber);
    await applyLabelChanges(
      github,
      issueNumber,
      issue.labels,
      [],
      [
        SUBMISSION_LABELS.reviewPending,
        SUBMISSION_LABELS.reviewNeedsInfo,
        SUBMISSION_LABELS.reviewRejected,
      ],
    );
    log.info(
      `Issue #${issueNumber} approved by @${actorLogin}; conflicting review labels cleared.`,
    );
    return { outcome: 'approved-sync' };
  }

  if (!authorized) {
    await github.removeLabel(issueNumber, label);
    await comment('unauthorized');
    log.warn(`@${actorLogin} (${permission}) tried to apply ${label}; label removed.`);
    return { outcome: 'unauthorized' };
  }

  const issue = await github.getIssue(issueNumber);
  if (label === SUBMISSION_LABELS.reviewNeedsInfo) {
    await applyLabelChanges(
      github,
      issueNumber,
      issue.labels,
      [],
      [
        SUBMISSION_LABELS.reviewPending,
        SUBMISSION_LABELS.reviewApproved,
        SUBMISSION_LABELS.reviewRejected,
      ],
    );
    await comment('needs-info');
    return { outcome: 'needs-info' };
  }
  if (label === SUBMISSION_LABELS.reviewRejected) {
    await applyLabelChanges(
      github,
      issueNumber,
      issue.labels,
      [],
      [
        SUBMISSION_LABELS.reviewPending,
        SUBMISSION_LABELS.reviewNeedsInfo,
        SUBMISSION_LABELS.reviewApproved,
      ],
    );
    if (issue.state !== 'closed') {
      await github.closeIssue(issueNumber, 'not_planned');
    }
    await comment('rejected');
    return { outcome: 'rejected' };
  }
  // review:pending
  await applyLabelChanges(
    github,
    issueNumber,
    issue.labels,
    [],
    [
      SUBMISSION_LABELS.reviewNeedsInfo,
      SUBMISSION_LABELS.reviewApproved,
      SUBMISSION_LABELS.reviewRejected,
    ],
  );
  await comment('pending');
  return { outcome: 'pending' };
}
