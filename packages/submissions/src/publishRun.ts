import path from 'node:path';
import { SUBMISSION_LABELS } from '@hkb/shared';
import {
  buildApprovedSubmission,
  planPublish,
  submissionBranchName,
  type PullSummary,
  type SubmissionChangeSummary,
} from './build';
import { VERIFICATION_OPTIONS } from './forms';
import type { GitHubPullData } from './github';
import {
  PUBLISH_MARKER,
  renderPrBody,
  renderPrTitle,
  renderPublishComment,
  type PublishCommentState,
} from './render';
import {
  validateSubmissionBody,
  type SubmissionIssue,
  type SubmissionValidationResult,
} from './validation';
import {
  applyLabelChanges,
  BOT_EMAIL,
  BOT_NAME,
  DEFAULT_BASE_BRANCH,
  defaultLogger,
  loadValidatedSnapshot,
  resolveSnapshotPath,
  upsertBotComment,
  writeSnapshotFile,
  type GitRunner,
  type SubmissionWorkflowDeps,
} from './workflow';

export type PublishOutcome =
  'created' | 'existing-open' | 'already-merged' | 'unauthorized' | 'invalid' | 'error' | 'skipped';

export interface PublishResult {
  outcome: PublishOutcome;
  prNumber?: number;
  prUrl?: string;
  branch?: string;
  message?: string;
}

export interface PublishRunOptions extends SubmissionWorkflowDeps {
  issueNumber: number;
  actorLogin: string;
  baseBranch?: string;
  runGit: GitRunner;
}

function toPullSummary(pull: GitHubPullData): PullSummary {
  return {
    number: pull.number,
    state: pull.state,
    merged: pull.merged,
    headRef: pull.headRef,
    htmlUrl: pull.htmlUrl,
    title: pull.title,
  };
}

function errorText(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.replace(/\s+/g, ' ').slice(0, 500);
}

/**
 * Publish an approved submission as a data-only pull request.
 *
 * Security contract:
 *  - only actors whose collaborator permission is admin/maintain can proceed;
 *  - the issue content is re-validated from scratch before any git operation;
 *  - an existing open/merged PR for the issue prevents duplicate PRs;
 *  - all untrusted text is passed as data (never through a shell);
 *  - no Supabase / Storage credential is used anywhere in this flow.
 */
export async function runPublish(options: PublishRunOptions): Promise<PublishResult> {
  const { github, issueNumber, actorLogin, repoRoot, runGit } = options;
  const log = options.log ?? defaultLogger('publish');
  const now = options.now?.() ?? new Date();
  const snapshotPath = resolveSnapshotPath(options);
  const baseBranch = options.baseBranch ?? DEFAULT_BASE_BRANCH;

  const comment = async (state: PublishCommentState): Promise<void> => {
    await upsertBotComment(github, issueNumber, PUBLISH_MARKER, renderPublishComment(state));
  };

  const issue = await github.getIssue(issueNumber);
  if (issue.isPullRequest) {
    log.info(`#${issueNumber} is a pull request; skipping.`);
    return { outcome: 'skipped', message: 'pull request' };
  }

  const permission = await github.getCollaboratorPermission(actorLogin);
  if (permission !== 'admin' && permission !== 'maintain') {
    await github.removeLabel(issueNumber, SUBMISSION_LABELS.reviewApproved);
    await comment({ kind: 'unauthorized', actor: actorLogin, detail: `permission=${permission}` });
    log.warn(`Actor @${actorLogin} has permission "${permission}"; approval rejected.`);
    return { outcome: 'unauthorized', message: `permission=${permission}` };
  }

  if (issue.state !== 'open') {
    await github.removeLabel(issueNumber, SUBMISSION_LABELS.reviewApproved);
    await comment({
      kind: 'error',
      message: 'Issue 已關閉；請先重新開啟 Issue（或建立新提交）後再重新核准。',
    });
    return { outcome: 'skipped', message: 'issue closed' };
  }

  if (!issue.labels.includes(SUBMISSION_LABELS.reviewApproved)) {
    log.info(`Issue #${issueNumber} no longer carries review:approved; skipping.`);
    return { outcome: 'skipped', message: 'label removed' };
  }

  const snapshot = loadValidatedSnapshot(snapshotPath);
  const validation = validateSubmissionBody(issue.body, snapshot);
  const result: SubmissionValidationResult | null = validation.result;
  if (!result) {
    const errors: SubmissionIssue[] = [
      {
        code: 'NOT_A_SUBMISSION_FORM',
        field: 'body',
        severity: 'error',
        message: 'Issue 內容不是新書店或更新書店 Issue Form 的格式，無法產生正式資料。',
      },
    ];
    await applyLabelChanges(
      github,
      issueNumber,
      issue.labels,
      [SUBMISSION_LABELS.validationFailed],
      [SUBMISSION_LABELS.validationPassed, SUBMISSION_LABELS.reviewApproved],
    );
    await comment({ kind: 'invalid', errors });
    return { outcome: 'invalid', message: 'not a submission form' };
  }

  if (!result.valid || !result.normalized) {
    await applyLabelChanges(
      github,
      issueNumber,
      issue.labels,
      [SUBMISSION_LABELS.validationFailed],
      [SUBMISSION_LABELS.validationPassed, SUBMISSION_LABELS.reviewApproved],
    );
    await comment({ kind: 'invalid', errors: result.errors });
    log.warn(`Issue #${issueNumber} failed re-validation; approval rejected.`);
    return { outcome: 'invalid', message: `${result.errors.length} validation error(s)` };
  }
  const normalized = result.normalized;

  const pulls = await github.listPulls();
  const plan = planPublish(issueNumber, pulls.map(toPullSummary));

  if (plan.action === 'existing-open') {
    await comment({
      kind: 'existing-open',
      prNumber: plan.pull.number,
      prUrl: plan.pull.htmlUrl,
    });
    log.info(`Issue #${issueNumber} already has open PR #${plan.pull.number}; no new PR created.`);
    return { outcome: 'existing-open', prNumber: plan.pull.number, prUrl: plan.pull.htmlUrl };
  }
  if (plan.action === 'already-merged') {
    await comment({
      kind: 'already-merged',
      prNumber: plan.pull.number,
      prUrl: plan.pull.htmlUrl,
    });
    log.info(`Issue #${issueNumber} already merged via PR #${plan.pull.number}.`);
    return { outcome: 'already-merged', prNumber: plan.pull.number, prUrl: plan.pull.htmlUrl };
  }

  // Build the proposed snapshot in memory first; any invariant failure leaves git untouched.
  let build;
  try {
    build = buildApprovedSubmission(snapshot, result, {
      issueNumber,
      issueUrl: issue.htmlUrl,
      actor: actorLogin,
      now,
    });
  } catch (error) {
    const message = errorText(error);
    await comment({ kind: 'error', message });
    return { outcome: 'error', message };
  }
  const { summary, fingerprint, snapshot: nextSnapshot } = build;

  // Never reuse a remote branch that exists without an open/merged PR; bump revision.
  let revision = plan.revision;
  let branch = plan.branch;
  try {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const existing = String(
        await runGit(['ls-remote', '--heads', 'origin', `refs/heads/${branch}`], { cwd: repoRoot }),
      ).trim();
      if (!existing) break;
      revision += 1;
      branch = submissionBranchName(issueNumber, revision);
    }
  } catch (error) {
    const message = errorText(error);
    await comment({ kind: 'error', message });
    return { outcome: 'error', message };
  }

  const relativeSnapshot = path.relative(repoRoot, snapshotPath).split(path.sep).join('/');
  const title = renderPrTitle(summary);
  const typeLabel =
    summary.action === 'new-bookstore'
      ? SUBMISSION_LABELS.submissionNew
      : SUBMISSION_LABELS.submissionUpdate;
  const verificationLabels = normalized.verification_methods.map(
    (code) => VERIFICATION_OPTIONS.find((option) => option.value === code)?.label ?? code,
  );

  try {
    writeSnapshotFile(snapshotPath, nextSnapshot);
    await runGit(['config', 'user.name', BOT_NAME], { cwd: repoRoot });
    await runGit(['config', 'user.email', BOT_EMAIL], { cwd: repoRoot });
    await runGit(['checkout', '-B', branch], { cwd: repoRoot });
    await runGit(['add', '--', relativeSnapshot], { cwd: repoRoot });
    await runGit(
      [
        'commit',
        '-m',
        title,
        '-m',
        `Automated proposal from GitHub issue #${issueNumber}; approved by @${actorLogin} via review:approved.\nFingerprint: ${fingerprint}`,
      ],
      { cwd: repoRoot },
    );
    await runGit(['push', 'origin', `HEAD:refs/heads/${branch}`], { cwd: repoRoot });

    const body = renderPrBody({
      issueNumber,
      issueUrl: issue.htmlUrl,
      issueTitle: issue.title,
      actor: actorLogin,
      summary: summary satisfies SubmissionChangeSummary,
      fingerprint,
      verificationLabels,
      sourcesText: normalized.sources_text,
      reason:
        result.template === 'update-bookstore' && 'reason' in normalized ? normalized.reason : null,
      warnings: result.warnings,
      baseContentHash: snapshot.content_hash,
    });
    const pr = await github.createPull({ title, head: branch, base: baseBranch, body });
    await github.addLabels(pr.number, [typeLabel]);
    await comment({
      kind: 'created',
      prNumber: pr.number,
      prUrl: pr.htmlUrl,
      branch,
      summary,
      fingerprint,
    });
    // A PR created with the workflow's GITHUB_TOKEN does not trigger a normal
    // pull_request run (GitHub's recursion guard). Explicitly dispatch the
    // trusted CI workflow on the generated branch so required status checks run
    // for auto-created PRs exactly as they do for maintainer-created PRs.
    let ciDispatchError: string | null = null;
    try {
      await github.dispatchWorkflow('ci.yml', branch);
      log.info(`Dispatched CI workflow ci.yml on ${branch} for PR #${pr.number}.`);
    } catch (error) {
      ciDispatchError = errorText(error);
      log.warn(`PR #${pr.number} was created, but dispatching ci.yml failed: ${ciDispatchError}`);
    }
    log.info(
      `Created PR #${pr.number} (${pr.htmlUrl}) from branch ${branch} for issue #${issueNumber}.`,
    );
    return {
      outcome: 'created',
      prNumber: pr.number,
      prUrl: pr.htmlUrl,
      branch,
      message: ciDispatchError ? `ci-dispatch-failed: ${ciDispatchError}` : 'ci-dispatched',
    };
  } catch (error) {
    const message = errorText(error);
    await comment({ kind: 'error', message });
    log.warn(`Failed to create PR for issue #${issueNumber}: ${message}`);
    return { outcome: 'error', message };
  }
}
