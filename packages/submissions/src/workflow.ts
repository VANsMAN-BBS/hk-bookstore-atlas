import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { BookstoreSnapshot } from '@hkb/shared';
import { validateSnapshotData } from '@hkb/data-tools';
import { isOwnBotComment, type SubmissionGitHub } from './github';

export type GitRunner = (args: string[], options: { cwd: string }) => Promise<string> | string;

export interface WorkflowLogger {
  info(message: string): void;
  warn(message: string): void;
}

export interface SubmissionWorkflowDeps {
  github: SubmissionGitHub;
  repoRoot: string;
  snapshotPath?: string;
  now?: () => Date;
  /** Git runner used only by the publish workflow (checkout, commit, push). */
  runGit?: GitRunner;
  log?: WorkflowLogger;
}

export const SNAPSHOT_RELATIVE_PATH = 'data/snapshots/bookstores.json';
export const DEFAULT_BASE_BRANCH = 'main';
export const BOT_NAME = 'github-actions[bot]';
export const BOT_EMAIL = '41898282+github-actions[bot]@users.noreply.github.com';

export function resolveSnapshotPath(
  deps: Pick<SubmissionWorkflowDeps, 'repoRoot' | 'snapshotPath'>,
): string {
  return deps.snapshotPath ?? path.join(deps.repoRoot, SNAPSHOT_RELATIVE_PATH);
}

export function loadValidatedSnapshot(snapshotPath: string): BookstoreSnapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(snapshotPath, 'utf8'));
  } catch (error) {
    throw new Error(
      `Cannot read snapshot at ${snapshotPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const validation = validateSnapshotData(parsed);
  if (!validation.valid) {
    throw new Error(
      `Snapshot at ${snapshotPath} is invalid: ${validation.issues
        .map((issue) => `${issue.code}${issue.path ? ` at ${issue.path}` : ''}: ${issue.message}`)
        .join('; ')}`,
    );
  }
  return parsed as BookstoreSnapshot;
}

export function writeSnapshotFile(snapshotPath: string, snapshot: BookstoreSnapshot): void {
  writeFileSync(snapshotPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
}

/**
 * Update the existing bot comment that carries `marker`, or create a new one.
 * Only comments authored by github-actions[bot] are ever edited, so user text
 * that copies the marker cannot hijack automation comments.
 */
export async function upsertBotComment(
  github: SubmissionGitHub,
  issueNumber: number,
  marker: string,
  body: string,
): Promise<number> {
  const comments = await github.listComments(issueNumber);
  const existing = comments.find((comment) => isOwnBotComment(comment, marker));
  if (existing) {
    await github.updateComment(existing.id, body);
    return existing.id;
  }
  const created = await github.createComment(issueNumber, body);
  return created.id;
}

/** Add/remove labels only when needed to avoid noisy no-op label events. */
export async function applyLabelChanges(
  github: SubmissionGitHub,
  issueNumber: number,
  currentLabels: string[],
  add: string[],
  remove: string[],
): Promise<{ added: string[]; removed: string[] }> {
  const current = new Set(currentLabels);
  const removed: string[] = [];
  for (const label of [...new Set(remove)]) {
    if (current.has(label)) {
      await github.removeLabel(issueNumber, label);
      current.delete(label);
      removed.push(label);
    }
  }
  const added: string[] = [];
  for (const label of [...new Set(add)]) {
    if (!current.has(label)) {
      await github.addLabels(issueNumber, [label]);
      current.add(label);
      added.push(label);
    }
  }
  return { added, removed };
}

export function defaultLogger(prefix: string): WorkflowLogger {
  return {
    info: (message) => console.log(`[${prefix}] ${message}`),
    warn: (message) => console.warn(`[${prefix}] ${message}`),
  };
}
