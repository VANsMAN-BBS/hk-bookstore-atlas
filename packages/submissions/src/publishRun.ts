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
  type WorkflowLogger,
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
  /** Poll attempts/interval for finding the pending pull_request CI run to approve. */
  ciApprovalAttempts?: number;
  ciApprovalIntervalMs?: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * A PR created with the workflow's GITHUB_TOKEN emits a `pull_request` CI run
 * that waits for maintainer approval (`action_required`), so it never satisfies
 * the main Ruleset's required checks on its own. The publish job has the scoped
 * `actions: write` permission and approves only the CI run for the exact
 * generated branch, giving the PR the same CI checks as maintainer-created PRs.
 */
async function approvePendingCiRun(
  github: SubmissionWorkflowDeps['github'],
  branch: string,
  prNumber: number,
  options: PublishRunOptions,
  log: WorkflowLogger,
): Promise<{ message: string; warning?: string }> {
  const attempts = Math.max(1, options.ciApprovalAttempts ?? 12);
  const intervalMs = options.ciApprovalIntervalMs ?? 3000;
  let lastError: string | null = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const runs = await github.listWorkflowRuns({
        workflowFile: 'ci.yml',
        branch,
        event: 'pull_request',
      });
      const matching = runs.filter(
        (run) => run.id > 0 && run.event === 'pull_request' && run.headBranch === branch,
      );
      const pending = matching.find(
        (run) =>
          run.status === 'action_required' ||
          run.status === 'waiting' ||
          run.conclusion === 'action_required',
      );
      if (pending) {
        try {
          await github.approveWorkflowRun(pending.id);
          log.info(`Approved pending CI run ${pending.id} on PR #${prNumber}.`);
          return { message: `ci-approved:${pending.id}` };
        } catch (error) {
          const detail = errorText(error);
          return {
            message: `ci-approval-failed: ${detail}`,
            warning: `approve run ${pending.id} failed: ${detail}`,
          };
        }
      }
      const active = matching.find(
        (run) =>
          run.status === 'queued' || run.status === 'in_progress' || run.status === 'completed',
      );
      if (active) {
        log.info(
          `CI run ${active.id} already exists for PR #${prNumber} (${active.status}/${active.conclusion ?? 'pending'}).`,
        );
        return { message: `ci-run:${active.id}` };
      }
    } catch (error) {
      lastError = errorText(error);
    }
    if (attempt < attempts - 1 && intervalMs > 0) await sleep(intervalMs);
  }
  const detail = lastError ?? 'no pull_request CI run appeared';
  return { message: `ci-approval-failed: ${detail}`, warning: detail };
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
    const ci = await approvePendingCiRun(github, branch, pr.number, options, log);
    if (ci.warning) {
      log.warn(
        `PR #${pr.number} was created, but approving its CI run did not complete: ${ci.warning}`,
      );
    }
    log.info(
      `Created PR #${pr.number} (${pr.htmlUrl}) from branch ${branch} for issue #${issueNumber}.`,
    );
    return {
      outcome: 'created',
      prNumber: pr.number,
      prUrl: pr.htmlUrl,
      branch,
      message: ci.message,
    };
  } catch (error) {
    const message = errorText(error);
    await comment({ kind: 'error', message });
    log.warn(`Failed to create PR for issue #${issueNumber}: ${message}`);
    return { outcome: 'error', message };
  }
}
