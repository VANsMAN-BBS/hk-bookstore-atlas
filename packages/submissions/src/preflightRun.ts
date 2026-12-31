import { SUBMISSION_LABELS } from '@hkb/shared';
import {
  findNewSubmissionDuplicates,
  findUpdateConflictCandidates,
  type DuplicateResult,
  type NewSubmissionCandidate,
} from './duplicates';
import { PREFLIGHT_MARKER, renderPreflightComment } from './render';
import { validateSubmissionBody } from './validation';
import {
  applyLabelChanges,
  defaultLogger,
  loadValidatedSnapshot,
  resolveSnapshotPath,
  upsertBotComment,
  type SubmissionWorkflowDeps,
} from './workflow';

export interface PreflightIssueInput {
  number: number;
  title: string;
  body: string;
  authorLogin: string;
  labels: string[];
}

export interface PreflightResult {
  outcome: 'skipped' | 'passed' | 'failed';
  commentId?: number;
  labelsAdded: string[];
  labelsRemoved: string[];
  duplicates?: DuplicateResult | null;
}

/**
 * Preflight for one issue: parse the structured form, validate it, detect
 * duplicate candidates, update labels and upsert the single bot comment.
 * User input is only ever parsed as data; nothing is executed.
 */
export async function runPreflight(
  deps: SubmissionWorkflowDeps & { issue: PreflightIssueInput },
): Promise<PreflightResult> {
  const log = deps.log ?? defaultLogger('preflight');
  const now = deps.now?.() ?? new Date();
  const snapshot = loadValidatedSnapshot(resolveSnapshotPath(deps));
  const { result } = validateSubmissionBody(deps.issue.body, snapshot);
  if (!result) {
    log.info(`Issue #${deps.issue.number} is not a bookstore submission form; skipping.`);
    return { outcome: 'skipped', labelsAdded: [], labelsRemoved: [] };
  }

  let duplicates: DuplicateResult | null = null;
  if (result.valid && result.normalized) {
    const openIssues = (await deps.github.listOpenIssues()).filter(
      (issue) => !issue.isPullRequest && issue.number !== deps.issue.number,
    );
    const otherResults = openIssues.map((issue) => ({
      issue,
      result: validateSubmissionBody(issue.body, snapshot).result,
    }));

    if (result.template === 'new-bookstore') {
      const others: NewSubmissionCandidate[] = [];
      for (const item of otherResults) {
        if (
          item.result?.template === 'new-bookstore' &&
          item.result.valid &&
          item.result.normalized
        ) {
          others.push({
            issueNumber: item.issue.number,
            label: item.result.normalized.name_zh,
            input: item.result.normalized,
          });
        }
      }
      duplicates = findNewSubmissionDuplicates(
        result.normalized,
        deps.issue.number,
        snapshot,
        others,
      );
    } else {
      const others: Array<{ issueNumber: number; targetId: string; label: string; slug: string }> =
        [];
      for (const item of otherResults) {
        if (
          item.result?.template === 'update-bookstore' &&
          item.result.valid &&
          item.result.normalized
        ) {
          others.push({
            issueNumber: item.issue.number,
            targetId: item.result.normalized.target.id,
            label: item.result.normalized.target.name,
            slug: item.result.normalized.target.slug,
          });
        }
      }
      duplicates = findUpdateConflictCandidates(
        result.normalized.target.id,
        deps.issue.number,
        others,
      );
    }
  }

  const hasDuplicates = (duplicates?.candidates.length ?? 0) > 0;
  const validationLabel = result.valid
    ? SUBMISSION_LABELS.validationPassed
    : SUBMISSION_LABELS.validationFailed;
  const otherValidationLabel = result.valid
    ? SUBMISSION_LABELS.validationFailed
    : SUBMISSION_LABELS.validationPassed;
  const typeLabel =
    result.template === 'new-bookstore'
      ? SUBMISSION_LABELS.submissionNew
      : SUBMISSION_LABELS.submissionUpdate;

  const add: string[] = [validationLabel, typeLabel];
  if (hasDuplicates) add.push(SUBMISSION_LABELS.duplicateSuspected);
  const remove: string[] = [otherValidationLabel];
  if (!hasDuplicates) remove.push(SUBMISSION_LABELS.duplicateSuspected);
  if (!result.valid) {
    // An edited issue that no longer passes preflight must not stay approved.
    remove.push(SUBMISSION_LABELS.reviewApproved);
  }
  const { added, removed } = await applyLabelChanges(
    deps.github,
    deps.issue.number,
    deps.issue.labels,
    add,
    remove,
  );

  const body = renderPreflightComment({
    result,
    duplicates,
    issueNumber: deps.issue.number,
    authorLogin: deps.issue.authorLogin,
    runAt: now,
  });
  const commentId = await upsertBotComment(deps.github, deps.issue.number, PREFLIGHT_MARKER, body);
  log.info(
    `Issue #${deps.issue.number}: ${result.valid ? 'passed' : `failed (${result.errors.length} errors)`}; labels +[${added.join(', ')}] -[${removed.join(', ')}]; comment ${commentId}.`,
  );
  return {
    outcome: result.valid ? 'passed' : 'failed',
    commentId,
    labelsAdded: added,
    labelsRemoved: removed,
    duplicates,
  };
}
