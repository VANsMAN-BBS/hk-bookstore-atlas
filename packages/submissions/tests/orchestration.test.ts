import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SUBMISSION_LABELS, type BookstoreSnapshot } from '@hkb/shared';
import { validateSnapshotData } from '@hkb/data-tools';
import { planPublish, type PullSummary } from '../src/build';
import {
  createGitHubClient,
  isOwnBotComment,
  type CollaboratorPermission,
  type GitHubCommentData,
  type GitHubIssueData,
  type GitHubPullData,
  type GitHubWorkflowRunData,
  type SubmissionGitHub,
} from '../src/github';
import { runLifecycle } from '../src/lifecycleRun';
import { runModeration } from '../src/moderateRun';
import { runPreflight } from '../src/preflightRun';
import { runPublish } from '../src/publishRun';
import {
  LIFECYCLE_MARKER,
  MODERATION_MARKER,
  PREFLIGHT_MARKER,
  PR_BODY_MARKER,
  PUBLISH_MARKER,
} from '../src/render';
import {
  emptySnapshot,
  makeSnapshot,
  newSubmissionInput,
  optionLabels,
  renderIssueBody,
  type IssueInput,
} from './fixtures';

const BOT = 'github-actions[bot]';
const REPO = 'VANsMAN-BBS/hk-bookstore-atlas';

class FakeGitHub implements SubmissionGitHub {
  issues = new Map<number, GitHubIssueData>();
  comments: Array<{ issueNumber: number; comment: GitHubCommentData }> = [];
  pulls: GitHubPullData[] = [];
  prLabels = new Map<number, string[]>();
  closeReasons = new Map<number, string>();
  permissions: Record<string, CollaboratorPermission> = {
    maintainer: 'admin',
    maintain: 'maintain',
    member: 'write',
    triager: 'triage',
    visitor: 'read',
  };
  nextCommentId = 1;
  nextPrNumber = 1000;
  failCreatePull: Error | null = null;
  failApproveWorkflowRun: Error | null = null;
  failListWorkflowRuns: Error | null = null;
  workflowRuns: GitHubWorkflowRunData[] = [];
  approvedWorkflowRuns: number[] = [];

  addIssue(input: {
    number: number;
    body: string;
    title?: string;
    labels?: string[];
    state?: 'open' | 'closed';
    authorLogin?: string;
  }): GitHubIssueData {
    const issue: GitHubIssueData = {
      number: input.number,
      title: input.title ?? `Issue #${input.number}`,
      body: input.body,
      state: input.state ?? 'open',
      labels: [...(input.labels ?? [])],
      authorLogin: input.authorLogin ?? 'visitor',
      authorType: 'User',
      htmlUrl: `https://github.com/${REPO}/issues/${input.number}`,
      isPullRequest: false,
    };
    this.issues.set(input.number, issue);
    return issue;
  }

  addUserComment(issueNumber: number, body: string, login = 'visitor'): void {
    this.comments.push({
      issueNumber,
      comment: {
        id: this.nextCommentId++,
        body,
        authorLogin: login,
        authorType: 'User',
        htmlUrl: '',
      },
    });
  }

  addPull(overrides: Partial<GitHubPullData> & { headRef: string }): GitHubPullData {
    const pull: GitHubPullData = {
      number: overrides.number ?? this.nextPrNumber++,
      state: overrides.state ?? 'open',
      merged: overrides.merged ?? false,
      headRef: overrides.headRef,
      headRepoFullName: overrides.headRepoFullName ?? REPO,
      htmlUrl: overrides.htmlUrl ?? `https://github.com/${REPO}/pull/${this.nextPrNumber}`,
      title: overrides.title ?? 'pr',
      body: overrides.body ?? '',
    };
    this.pulls.unshift(pull);
    return pull;
  }

  commentsOn(issueNumber: number): GitHubCommentData[] {
    return this.comments
      .filter((entry) => entry.issueNumber === issueNumber)
      .map((entry) => entry.comment);
  }

  botComments(issueNumber: number, marker: string): GitHubCommentData[] {
    return this.commentsOn(issueNumber).filter((comment) => isOwnBotComment(comment, marker));
  }

  async getIssue(issueNumber: number): Promise<GitHubIssueData> {
    const issue = this.issues.get(issueNumber);
    if (!issue) throw new Error(`issue #${issueNumber} not found`);
    return structuredClone(issue);
  }
  async listOpenIssues(): Promise<GitHubIssueData[]> {
    return [...this.issues.values()]
      .filter((issue) => issue.state === 'open')
      .map((issue) => structuredClone(issue));
  }
  async listComments(issueNumber: number): Promise<GitHubCommentData[]> {
    return this.commentsOn(issueNumber).map((comment) => structuredClone(comment));
  }
  async createComment(issueNumber: number, body: string): Promise<{ id: number; htmlUrl: string }> {
    const id = this.nextCommentId++;
    this.comments.push({
      issueNumber,
      comment: {
        id,
        body,
        authorLogin: BOT,
        authorType: 'Bot',
        htmlUrl: `https://github.com/${REPO}/issues/${issueNumber}#issuecomment-${id}`,
      },
    });
    return { id, htmlUrl: '' };
  }
  async updateComment(commentId: number, body: string): Promise<void> {
    const found = this.comments.find((entry) => entry.comment.id === commentId);
    if (!found) throw new Error(`comment ${commentId} not found`);
    found.comment.body = body;
  }
  async addLabels(issueNumber: number, labels: string[]): Promise<void> {
    const issue = this.issues.get(issueNumber);
    if (issue) {
      issue.labels = [...new Set([...issue.labels, ...labels])];
    } else {
      this.prLabels.set(issueNumber, [
        ...new Set([...(this.prLabels.get(issueNumber) ?? []), ...labels]),
      ]);
    }
  }
  async removeLabel(issueNumber: number, label: string): Promise<void> {
    const issue = this.issues.get(issueNumber);
    if (issue) {
      issue.labels = issue.labels.filter((item) => item !== label);
    } else if (this.prLabels.has(issueNumber)) {
      this.prLabels.set(
        issueNumber,
        (this.prLabels.get(issueNumber) ?? []).filter((item) => item !== label),
      );
    }
  }
  async getCollaboratorPermission(username: string): Promise<CollaboratorPermission> {
    return this.permissions[username] ?? 'none';
  }
  async listPulls(): Promise<GitHubPullData[]> {
    return structuredClone(this.pulls);
  }
  async createPull(input: {
    title: string;
    head: string;
    base: string;
    body: string;
  }): Promise<{ number: number; htmlUrl: string }> {
    if (this.failCreatePull) throw this.failCreatePull;
    const number = this.nextPrNumber++;
    const htmlUrl = `https://github.com/${REPO}/pull/${number}`;
    this.pulls.unshift({
      number,
      state: 'open',
      merged: false,
      headRef: input.head,
      headRepoFullName: REPO,
      htmlUrl,
      title: input.title,
      body: input.body,
    });
    return { number, htmlUrl };
  }
  async listWorkflowRuns(input: {
    workflowFile: string;
    branch: string;
    event?: string;
  }): Promise<GitHubWorkflowRunData[]> {
    if (this.failListWorkflowRuns) throw this.failListWorkflowRuns;
    return structuredClone(
      this.workflowRuns.filter(
        (run) => (!input.event || run.event === input.event) && run.headBranch === input.branch,
      ),
    );
  }
  async approveWorkflowRun(runId: number): Promise<void> {
    if (this.failApproveWorkflowRun) throw this.failApproveWorkflowRun;
    this.approvedWorkflowRuns.push(runId);
  }
  async closeIssue(issueNumber: number, stateReason: 'completed' | 'not_planned'): Promise<void> {
    const issue = this.issues.get(issueNumber);
    if (!issue) throw new Error(`issue #${issueNumber} not found`);
    issue.state = 'closed';
    this.closeReasons.set(issueNumber, stateReason);
  }
}

interface FakeGit {
  runGit: (args: string[]) => string;
  calls: string[][];
  remoteBranches: Set<string>;
  failOn?: (args: string[]) => boolean;
}

function makeGit(remoteBranches: string[] = []): FakeGit {
  const fake: FakeGit = {
    calls: [],
    remoteBranches: new Set(remoteBranches),
    runGit: (args: string[]) => {
      fake.calls.push(args);
      if (fake.failOn?.(args)) throw new Error('simulated git failure');
      if (args[0] === 'ls-remote') {
        const ref = args[args.length - 1] ?? '';
        const branch = ref.replace('refs/heads/', '');
        return fake.remoteBranches.has(branch) ? `deadbeef\t${ref}\n` : '';
      }
      if (args[0] === 'push') {
        const refspec = args[args.length - 1] ?? '';
        fake.remoteBranches.add(refspec.replace('HEAD:refs/heads/', ''));
      }
      return '';
    },
  };
  return fake;
}

const silentLog = { info: () => undefined, warn: () => undefined };

let tempDir = '';
let snapshotPath = '';

function useSnapshot(snapshot: BookstoreSnapshot): void {
  mkdirSync(path.dirname(snapshotPath), { recursive: true });
  writeFileSync(snapshotPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
}

function readSnapshot(): BookstoreSnapshot {
  return JSON.parse(readFileSync(snapshotPath, 'utf8')) as BookstoreSnapshot;
}

function newIssueBody(overrides: IssueInput = {}): string {
  return renderIssueBody('new-bookstore', newSubmissionInput(overrides));
}

function updateIssueInput(
  overrides: Partial<{ text: Record<string, string>; options: Record<string, string[]> }> = {},
): IssueInput {
  return {
    text: {
      bookstore_name: '示例書店',
      bookstore_ref: 'https://vansman-bbs.github.io/hk-bookstore-atlas/bookstores/sample-bookshop',
      proposed_changes: 'contact_phone: +852 3000 0000',
      reason: '更正電話',
      sources: '官方公告：https://sample-bookshop.example.test/notice',
      ...overrides.text,
    },
    options: {
      change_types: optionLabels('change_types', ['BASIC_INFO']),
      modified_fields: optionLabels('modified_fields', ['CONTACT_PHONE']),
      ...overrides.options,
    },
  };
}

function approvedNewIssueBody(
  github: FakeGitHub,
  number: number,
  body = newIssueBody(),
): GitHubIssueData {
  return github.addIssue({
    number,
    body,
    labels: [
      SUBMISSION_LABELS.submissionNew,
      SUBMISSION_LABELS.reviewPending,
      SUBMISSION_LABELS.validationPassed,
      SUBMISSION_LABELS.reviewApproved,
    ],
  });
}

beforeEach(() => {
  tempDir = mkdtempSync(path.join(os.tmpdir(), 'hkb-submissions-'));
  snapshotPath = path.join(tempDir, 'data', 'snapshots', 'bookstores.json');
  useSnapshot(emptySnapshot());
});

afterEach(() => {
  if (tempDir) rmSync(tempDir, { recursive: true, force: true });
});

function preflightDeps(github: FakeGitHub, now = new Date('2027-01-02T00:00:00.000Z')) {
  return { github, repoRoot: tempDir, now: () => now, log: silentLog };
}

function publishDeps(github: FakeGitHub, git: FakeGit, now = new Date('2027-01-02T03:04:05.000Z')) {
  return {
    github,
    repoRoot: tempDir,
    runGit: git.runGit,
    now: () => now,
    log: silentLog,
    ciApprovalAttempts: 1,
    ciApprovalIntervalMs: 0,
  };
}

describe('preflight orchestration', () => {
  it('passes a valid new submission, applies labels and posts one bot comment', async () => {
    const github = new FakeGitHub();
    const issue = github.addIssue({ number: 1, body: newIssueBody() });
    const result = await runPreflight({
      ...preflightDeps(github),
      issue: {
        number: 1,
        title: issue.title,
        body: issue.body,
        authorLogin: 'visitor',
        labels: [],
      },
    });
    expect(result.outcome).toBe('passed');
    expect(github.issues.get(1)?.labels).toEqual(
      expect.arrayContaining([SUBMISSION_LABELS.validationPassed, SUBMISSION_LABELS.submissionNew]),
    );
    expect(github.issues.get(1)?.labels).not.toContain(SUBMISSION_LABELS.validationFailed);
    expect(github.issues.get(1)?.labels).not.toContain(SUBMISSION_LABELS.duplicateSuspected);
    const comments = github.commentsOn(1);
    expect(comments).toHaveLength(1);
    expect(comments[0]?.authorLogin).toBe(BOT);
    expect(comments[0]?.body).toContain(PREFLIGHT_MARKER);
    expect(comments[0]?.body).toContain('✅ 格式檢查通過');
    expect(comments[0]?.body).toContain('不是事實核實');
    expect(comments[0]?.body).toContain('下一步');
    expect(comments[0]?.body).toContain('review:approved');
  });

  it('re-runs on edit, swaps validation labels, removes stale approval and updates the same comment', async () => {
    const github = new FakeGitHub();
    const issue = approvedNewIssueBody(github, 2);
    const first = await runPreflight({
      ...preflightDeps(github),
      issue: {
        number: 2,
        title: issue.title,
        body: issue.body,
        authorLogin: 'visitor',
        labels: [...issue.labels],
      },
    });
    expect(first.outcome).toBe('passed');
    const commentId = first.commentId;

    // Simulate the user editing the issue and removing the required address.
    issue.body = newIssueBody({ text: { address: '' } });
    issue.labels = [...(github.issues.get(2)?.labels ?? [])];
    const second = await runPreflight({
      ...preflightDeps(github),
      issue: {
        number: 2,
        title: issue.title,
        body: issue.body,
        authorLogin: 'visitor',
        labels: [...issue.labels],
      },
    });
    expect(second.outcome).toBe('failed');
    expect(second.commentId).toBe(commentId);
    expect(github.commentsOn(2)).toHaveLength(1);
    expect(github.commentsOn(2)[0]?.body).toContain('❌ 格式檢查未通過');
    expect(github.commentsOn(2)[0]?.body).toContain('address');
    const labels = github.issues.get(2)?.labels ?? [];
    expect(labels).toContain(SUBMISSION_LABELS.validationFailed);
    expect(labels).not.toContain(SUBMISSION_LABELS.validationPassed);
    expect(labels).not.toContain(SUBMISSION_LABELS.reviewApproved);

    // Fix the issue again and simulate reopened/edit: passes, same comment updated in place.
    issue.body = newIssueBody();
    const third = await runPreflight({
      ...preflightDeps(github),
      issue: {
        number: 2,
        title: issue.title,
        body: issue.body,
        authorLogin: 'visitor',
        labels: [...(github.issues.get(2)?.labels ?? [])],
      },
    });
    expect(third.outcome).toBe('passed');
    expect(github.commentsOn(2)).toHaveLength(1);
    expect(github.issues.get(2)?.labels).toEqual(
      expect.arrayContaining([SUBMISSION_LABELS.validationPassed, SUBMISSION_LABELS.submissionNew]),
    );
    expect(github.issues.get(2)?.labels).not.toContain(SUBMISSION_LABELS.validationFailed);
    expect(github.issues.get(2)?.labels).not.toContain(SUBMISSION_LABELS.reviewApproved);
  });

  it('handles reopened events idempotently', async () => {
    const github = new FakeGitHub();
    const issue = github.addIssue({ number: 3, body: newIssueBody() });
    await runPreflight({
      ...preflightDeps(github),
      issue: {
        number: 3,
        title: issue.title,
        body: issue.body,
        authorLogin: 'visitor',
        labels: [],
      },
    });
    const reopened = await runPreflight({
      ...preflightDeps(github),
      issue: {
        number: 3,
        title: issue.title,
        body: issue.body,
        authorLogin: 'visitor',
        labels: [...(github.issues.get(3)?.labels ?? [])],
      },
    });
    expect(reopened.outcome).toBe('passed');
    expect(reopened.labelsAdded).toEqual([]);
    expect(github.commentsOn(3)).toHaveLength(1);
  });

  it('flags duplicate candidates across open submissions and clears the label when resolved', async () => {
    const github = new FakeGitHub();
    github.addIssue({ number: 10, body: newIssueBody({ text: { name_zh: '田園書屋' } }) });
    const second = github.addIssue({
      number: 11,
      body: newIssueBody({ text: { name_zh: '田園書屋', name_en: 'Garden Bookshop' } }),
    });
    const first = await runPreflight({
      ...preflightDeps(github),
      issue: {
        number: 11,
        title: second.title,
        body: second.body,
        authorLogin: 'visitor',
        labels: [],
      },
    });
    expect(first.outcome).toBe('passed');
    expect(first.duplicates?.highest).toBe('DEFINITE');
    expect(github.issues.get(11)?.labels).toContain(SUBMISSION_LABELS.duplicateSuspected);
    expect(github.issues.get(11)?.labels).toContain(SUBMISSION_LABELS.validationPassed);
    const comment = github.commentsOn(11)[0]?.body ?? '';
    expect(comment).toContain('Issue #10');
    expect(comment).toContain('高度可能重複（DEFINITE）');
    expect(comment).toContain('不會自動拒絕');

    // Close the other submission and edit this one: no duplicate candidate anymore.
    const other = github.issues.get(10)!;
    other.state = 'closed';
    second.body = newIssueBody({
      text: {
        name_zh: '田園書屋',
        name_en: 'Garden Bookshop',
        address: '香港南區另一個地址 5 號',
        district: '南區（SOUTHERN）',
        official_website: '',
        social_links: '',
        contact_phone: '',
      },
    });
    const recheck = await runPreflight({
      ...preflightDeps(github),
      issue: {
        number: 11,
        title: second.title,
        body: second.body,
        authorLogin: 'visitor',
        labels: [...(github.issues.get(11)?.labels ?? [])],
      },
    });
    expect(recheck.outcome).toBe('passed');
    expect(github.issues.get(11)?.labels).not.toContain(SUBMISSION_LABELS.duplicateSuspected);
    expect(github.commentsOn(11)).toHaveLength(1);
    expect(github.commentsOn(11)[0]?.body).not.toContain('Issue #10');
  });

  it('skips issues that are not submissions', async () => {
    const github = new FakeGitHub();
    const issue = github.addIssue({
      number: 12,
      body: 'A normal bug report\n\n### Steps\n\nnothing',
    });
    const result = await runPreflight({
      ...preflightDeps(github),
      issue: {
        number: 12,
        title: issue.title,
        body: issue.body,
        authorLogin: 'visitor',
        labels: [],
      },
    });
    expect(result.outcome).toBe('skipped');
    expect(github.commentsOn(12)).toEqual([]);
    expect(github.issues.get(12)?.labels).toEqual([]);
  });

  it('escapes untrusted markdown and never edits user comments containing the marker', async () => {
    const github = new FakeGitHub();
    const issue = github.addIssue({
      number: 13,
      // A hostile option label makes the validation error message contain HTML;
      // the bot comment must escape it instead of rendering markup.
      body: newIssueBody({
        text: {
          name_zh: '<script>alert(1)</script> 書店',
          description: '<!-- hkb-preflight:v1 -->\n[click](javascript:alert(1))',
        },
        options: { categories: ['<img src=x onerror=alert(1)>'] },
      }),
    });
    github.addUserComment(13, `${PREFLIGHT_MARKER}\nuser spoofed comment`);
    const result = await runPreflight({
      ...preflightDeps(github),
      issue: {
        number: 13,
        title: issue.title,
        body: issue.body,
        authorLogin: 'visitor',
        labels: [],
      },
    });
    expect(result.outcome).toBe('failed');
    const comments = github.commentsOn(13);
    expect(comments).toHaveLength(2);
    expect(comments[0]?.authorLogin).toBe('visitor');
    expect(comments[0]?.body).toBe(`${PREFLIGHT_MARKER}\nuser spoofed comment`);
    const botComment = comments[1]!;
    expect(botComment.authorLogin).toBe(BOT);
    expect(botComment.body).toContain('&lt;img src=x onerror=alert\\(1\\)&gt;');
    expect(botComment.body).not.toMatch(/<img\b/i);
    expect(botComment.body).not.toContain('&amp;lt;');
    expect(github.botComments(13, PREFLIGHT_MARKER)).toHaveLength(1);
    expect(result.outcome).toBe('failed');
  });
});

describe('publish orchestration', () => {
  it('rejects approval from a non-maintainer without touching data or git', async () => {
    const github = new FakeGitHub();
    const git = makeGit();
    approvedNewIssueBody(github, 20);
    const before = readFileSync(snapshotPath, 'utf8');
    const result = await runPublish({
      ...publishDeps(github, git),
      issueNumber: 20,
      actorLogin: 'member',
    });
    expect(result.outcome).toBe('unauthorized');
    expect(git.calls).toEqual([]);
    expect(github.pulls).toEqual([]);
    expect(readFileSync(snapshotPath, 'utf8')).toBe(before);
    expect(github.issues.get(20)?.labels).not.toContain(SUBMISSION_LABELS.reviewApproved);
    const comment = github.botComments(20, PUBLISH_MARKER);
    expect(comment).toHaveLength(1);
    expect(comment[0]?.body).toContain('權限不足');
    expect(comment[0]?.body).toContain('沒有');
  });

  it('creates a data-only PR for an approved valid submission and leaves main data unchanged', async () => {
    const github = new FakeGitHub();
    const git = makeGit();
    approvedNewIssueBody(
      github,
      21,
      newIssueBody({ text: { images: 'https://github.com/user-attachments/assets/abc-123' } }),
    );
    github.workflowRuns = [
      {
        id: 555,
        event: 'pull_request',
        status: 'completed',
        conclusion: 'action_required',
        headBranch: 'submission/issue-21',
        headSha: 'deadbeef',
      },
    ];
    const result = await runPublish({
      ...publishDeps(github, git),
      issueNumber: 21,
      actorLogin: 'maintainer',
    });
    expect(result.outcome).toBe('created');
    expect(result.prNumber).toBe(1000);
    expect(result.branch).toBe('submission/issue-21');
    expect(github.pulls).toHaveLength(1);
    const pull = github.pulls[0]!;
    expect(pull.headRef).toBe('submission/issue-21');
    expect(pull.title).toBe('data: add bookstore "田園書屋" (issue #21)');
    expect(pull.body).toContain(PR_BODY_MARKER);
    expect(pull.body).toContain('#21');
    expect(pull.body).toContain('Submission-Fingerprint：`sha256:');
    expect(pull.body).toContain('不會被寫入 `images`');
    expect(pull.body).toContain('不會自動修改 Supabase');
    expect(github.prLabels.get(1000)).toEqual([SUBMISSION_LABELS.submissionNew]);
    expect(result.message).toBe('ci-approved:555');
    expect(github.approvedWorkflowRuns).toEqual([555]);

    const snapshot = readSnapshot();
    expect(validateSnapshotData(snapshot)).toEqual({ valid: true, issues: [] });
    expect(snapshot.bookstores).toHaveLength(1);
    expect(snapshot.bookstores[0]).toMatchObject({
      slug: 'garden-bookshop',
      version: 1,
      images: [],
    });
    expect(snapshot.bookstores[0]?.sources[0]?.notes).toContain(
      'https://github.com/user-attachments/assets/abc-123',
    );

    // The workflow committed and pushed only to the generated branch.
    const commit = git.calls.find((args) => args[0] === 'commit');
    const push = git.calls.find((args) => args[0] === 'push');
    expect(commit).toBeDefined();
    expect(push?.[2]).toBe('HEAD:refs/heads/submission/issue-21');
    expect(git.remoteBranches.has('submission/issue-21')).toBe(true);
    const add = git.calls.find((args) => args[0] === 'add');
    expect(add?.[2]).toBe('data/snapshots/bookstores.json');

    expect(github.issues.get(21)?.labels).toContain(SUBMISSION_LABELS.reviewApproved);
    const publishComments = github.botComments(21, PUBLISH_MARKER);
    expect(publishComments).toHaveLength(1);
    expect(publishComments[0]?.body).toContain('#1000');
    expect(publishComments[0]?.body).toContain('submission/issue-21');
  });

  it('keeps the created PR when approving the pending CI run fails and reports the failure', async () => {
    const github = new FakeGitHub();
    const git = makeGit();
    approvedNewIssueBody(github, 33);
    github.workflowRuns = [
      {
        id: 777,
        event: 'pull_request',
        status: 'action_required',
        conclusion: 'action_required',
        headBranch: 'submission/issue-33',
        headSha: 'deadbeef',
      },
    ];
    github.failApproveWorkflowRun = new Error('Resource not accessible by integration');
    const result = await runPublish({
      ...publishDeps(github, git),
      issueNumber: 33,
      actorLogin: 'maintainer',
    });
    expect(result.outcome).toBe('created');
    expect(result.prNumber).toBe(1000);
    expect(result.message).toContain('ci-approval-failed');
    expect(result.message).toContain('Resource not accessible');
    expect(github.approvedWorkflowRuns).toEqual([]);
    expect(github.pulls).toHaveLength(1);
    expect(github.botComments(33, PUBLISH_MARKER)[0]?.body).toContain('#1000');
  });

  it('does not approve a CI run that is already queued or running on the generated branch', async () => {
    const github = new FakeGitHub();
    const git = makeGit();
    approvedNewIssueBody(github, 34);
    github.workflowRuns = [
      {
        id: 556,
        event: 'pull_request',
        status: 'in_progress',
        conclusion: null,
        headBranch: 'submission/issue-34',
        headSha: 'deadbeef',
      },
    ];
    const result = await runPublish({
      ...publishDeps(github, git),
      issueNumber: 34,
      actorLogin: 'maintainer',
    });
    expect(result.outcome).toBe('created');
    expect(result.message).toBe('ci-run:556');
    expect(github.approvedWorkflowRuns).toEqual([]);
  });

  it('allows the maintain role as well as admin', async () => {
    const github = new FakeGitHub();
    const git = makeGit();
    approvedNewIssueBody(github, 22);
    const result = await runPublish({
      ...publishDeps(github, git),
      issueNumber: 22,
      actorLogin: 'maintain',
    });
    expect(result.outcome).toBe('created');
  });

  it('never creates a duplicate PR when an open PR already exists for the issue', async () => {
    const github = new FakeGitHub();
    const git = makeGit();
    approvedNewIssueBody(github, 23);
    const first = await runPublish({
      ...publishDeps(github, git),
      issueNumber: 23,
      actorLogin: 'maintainer',
    });
    expect(first.outcome).toBe('created');
    const callsAfterFirst = git.calls.length;

    // Re-approval triggers the workflow again (label removed then re-added by a maintainer).
    const second = await runPublish({
      ...publishDeps(github, git),
      issueNumber: 23,
      actorLogin: 'maintainer',
    });
    expect(second.outcome).toBe('existing-open');
    expect(second.prNumber).toBe(first.prNumber);
    expect(github.pulls).toHaveLength(1);
    expect(git.calls.length).toBe(callsAfterFirst);
    const publishComments = github.botComments(23, PUBLISH_MARKER);
    expect(publishComments).toHaveLength(1);
    expect(publishComments[0]?.body).toContain('已有進行中的正式資料 PR');
    expect(publishComments[0]?.body).toContain(`#${first.prNumber}`);
  });

  it('does nothing when a PR for the issue was already merged', async () => {
    const github = new FakeGitHub();
    const git = makeGit();
    approvedNewIssueBody(github, 24);
    github.addPull({ number: 2001, state: 'closed', merged: true, headRef: 'submission/issue-24' });
    // The pull request is already merged, so a repeated label event must be a no-op.
    const result = await runPublish({
      ...publishDeps(github, git),
      issueNumber: 24,
      actorLogin: 'maintainer',
    });
    expect(result.outcome).toBe('already-merged');
    expect(github.pulls).toHaveLength(1);
    expect(git.calls).toEqual([]);
    expect(github.botComments(24, PUBLISH_MARKER)[0]?.body).toContain('已合併');
  });

  it('refuses to publish when the issue is no longer labelled review:approved', async () => {
    const github = new FakeGitHub();
    const git = makeGit();
    github.addIssue({
      number: 25,
      body: newIssueBody(),
      labels: [SUBMISSION_LABELS.reviewPending],
    });
    const result = await runPublish({
      ...publishDeps(github, git),
      issueNumber: 25,
      actorLogin: 'maintainer',
    });
    expect(result.outcome).toBe('skipped');
    expect(github.pulls).toEqual([]);
    expect(git.calls).toEqual([]);
    expect(github.commentsOn(25)).toEqual([]);
  });

  it('refuses approval on a closed issue and removes the label', async () => {
    const github = new FakeGitHub();
    const git = makeGit();
    const issue = github.addIssue({
      number: 26,
      body: newIssueBody(),
      state: 'closed',
      labels: [SUBMISSION_LABELS.reviewApproved],
    });
    const result = await runPublish({
      ...publishDeps(github, git),
      issueNumber: 26,
      actorLogin: 'maintainer',
    });
    expect(result.outcome).toBe('skipped');
    expect(issue.labels).not.toContain(SUBMISSION_LABELS.reviewApproved);
    expect(github.pulls).toEqual([]);
    expect(github.botComments(26, PUBLISH_MARKER)[0]?.body).toContain('Issue 已關閉');
  });

  it('re-validates current issue content and refuses failed or non-form submissions', async () => {
    const github = new FakeGitHub();
    const git = makeGit();
    const invalid = approvedNewIssueBody(
      github,
      27,
      newIssueBody({ text: { coordinates: '51.5, -0.12' } }),
    );
    const result = await runPublish({
      ...publishDeps(github, git),
      issueNumber: 27,
      actorLogin: 'maintainer',
    });
    expect(result.outcome).toBe('invalid');
    expect(github.pulls).toEqual([]);
    expect(git.calls).toEqual([]);
    expect(invalid.labels).not.toContain(SUBMISSION_LABELS.reviewApproved);
    expect(invalid.labels).not.toContain(SUBMISSION_LABELS.validationPassed);
    expect(invalid.labels).toContain(SUBMISSION_LABELS.validationFailed);
    expect(github.botComments(27, PUBLISH_MARKER)[0]?.body).toContain('未通過預檢');

    const nonForm = github.addIssue({
      number: 28,
      body: 'not a form',
      labels: [SUBMISSION_LABELS.reviewApproved],
    });
    const second = await runPublish({
      ...publishDeps(github, git),
      issueNumber: 28,
      actorLogin: 'maintainer',
    });
    expect(second.outcome).toBe('invalid');
    expect(nonForm.labels).not.toContain(SUBMISSION_LABELS.reviewApproved);
    expect(github.botComments(28, PUBLISH_MARKER)[0]?.body).toContain('NOT_A_SUBMISSION_FORM');
    expect(github.pulls).toEqual([]);
  });

  it('reports an error comment when git push or PR creation fails, without creating a PR', async () => {
    const github = new FakeGitHub();
    const git = makeGit();
    approvedNewIssueBody(github, 29);
    git.failOn = (args) => args[0] === 'push';
    const failedPush = await runPublish({
      ...publishDeps(github, git),
      issueNumber: 29,
      actorLogin: 'maintainer',
    });
    expect(failedPush.outcome).toBe('error');
    expect(github.pulls).toEqual([]);
    expect(github.botComments(29, PUBLISH_MARKER)[0]?.body).toContain('發生錯誤');

    const github2 = new FakeGitHub();
    const git2 = makeGit();
    approvedNewIssueBody(github2, 30);
    github2.failCreatePull = new Error('GitHub is not permitted to create pull requests');
    const failedPr = await runPublish({
      ...publishDeps(github2, git2),
      issueNumber: 30,
      actorLogin: 'maintainer',
    });
    expect(failedPr.outcome).toBe('error');
    expect(github2.pulls).toEqual([]);
    expect(github2.botComments(30, PUBLISH_MARKER)[0]?.body).toContain('not permitted');
  });

  it('uses the next revision branch when a remote branch exists without a PR', async () => {
    const github = new FakeGitHub();
    const git = makeGit(['submission/issue-31']);
    approvedNewIssueBody(github, 31);
    const result = await runPublish({
      ...publishDeps(github, git),
      issueNumber: 31,
      actorLogin: 'maintainer',
    });
    expect(result.outcome).toBe('created');
    expect(result.branch).toBe('submission/issue-31-r2');
    expect(github.pulls[0]?.headRef).toBe('submission/issue-31-r2');
  });

  it('builds an update PR against an existing snapshot without touching images', async () => {
    useSnapshot(makeSnapshot());
    const github = new FakeGitHub();
    const git = makeGit();
    const issue = github.addIssue({
      number: 32,
      body: renderIssueBody('update-bookstore', updateIssueInput()),
      labels: [
        SUBMISSION_LABELS.submissionUpdate,
        SUBMISSION_LABELS.reviewPending,
        SUBMISSION_LABELS.validationPassed,
        SUBMISSION_LABELS.reviewApproved,
      ],
    });
    const result = await runPublish({
      ...publishDeps(github, git),
      issueNumber: 32,
      actorLogin: 'maintainer',
    });
    expect(result.outcome).toBe('created');
    expect(github.pulls[0]?.title).toBe('data: update bookstore "示例書店" (issue #32)');
    expect(github.prLabels.get(github.pulls[0]!.number)).toEqual([
      SUBMISSION_LABELS.submissionUpdate,
    ]);
    expect(github.pulls[0]?.body).toContain('修改原因');
    expect(github.pulls[0]?.body).toContain('更正電話');
    expect(issue.labels).toContain(SUBMISSION_LABELS.reviewApproved);

    const snapshot = readSnapshot();
    expect(validateSnapshotData(snapshot)).toEqual({ valid: true, issues: [] });
    const bookstore = snapshot.bookstores[0]!;
    expect(bookstore.contact_phone).toBe('+852 3000 0000');
    expect(bookstore.version).toBe(3);
    expect(bookstore.images).toHaveLength(1);
    expect(bookstore.sources).toHaveLength(2);
  });
});

describe('lifecycle orchestration', () => {
  it('closes the linked issue and marks sync:pending when the PR is merged', async () => {
    const github = new FakeGitHub();
    const issue = github.addIssue({
      number: 40,
      body: newIssueBody(),
      labels: [
        SUBMISSION_LABELS.submissionNew,
        SUBMISSION_LABELS.reviewApproved,
        SUBMISSION_LABELS.reviewNeedsInfo,
      ],
    });
    const result = await runLifecycle({
      github,
      log: silentLog,
      event: {
        pullRequestNumber: 3001,
        merged: true,
        headRef: 'submission/issue-40',
        headRepoFullName: REPO,
        prUrl: `https://github.com/${REPO}/pull/3001`,
        actorLogin: 'maintainer',
        repositoryFullName: REPO,
      },
    });
    expect(result.outcome).toBe('merged');
    expect(issue.state).toBe('closed');
    expect(github.closeReasons.get(40)).toBe('completed');
    expect(issue.labels).toContain(SUBMISSION_LABELS.syncPending);
    expect(issue.labels).not.toContain(SUBMISSION_LABELS.reviewNeedsInfo);
    expect(issue.labels).toContain(SUBMISSION_LABELS.reviewApproved);
    const comments = github.botComments(40, LIFECYCLE_MARKER);
    expect(comments).toHaveLength(1);
    expect(comments[0]?.body).toContain('已合併');
    expect(comments[0]?.body).toContain(CONTAINS_SYNC_NOTE);
  });

  it('marks review:needs-info and keeps the issue open when the PR is closed unmerged', async () => {
    const github = new FakeGitHub();
    const issue = github.addIssue({
      number: 41,
      body: newIssueBody(),
      labels: [
        SUBMISSION_LABELS.submissionNew,
        SUBMISSION_LABELS.reviewApproved,
        SUBMISSION_LABELS.reviewPending,
        SUBMISSION_LABELS.syncPending,
      ],
    });
    const result = await runLifecycle({
      github,
      log: silentLog,
      event: {
        pullRequestNumber: 3002,
        merged: false,
        headRef: 'submission/issue-41-r2',
        headRepoFullName: REPO,
        prUrl: `https://github.com/${REPO}/pull/3002`,
        actorLogin: 'maintainer',
        repositoryFullName: REPO,
      },
    });
    expect(result.outcome).toBe('closed-unmerged');
    expect(issue.state).toBe('open');
    expect(issue.labels).toContain(SUBMISSION_LABELS.reviewNeedsInfo);
    expect(issue.labels).not.toContain(SUBMISSION_LABELS.reviewApproved);
    expect(issue.labels).not.toContain(SUBMISSION_LABELS.reviewPending);
    expect(issue.labels).not.toContain(SUBMISSION_LABELS.syncPending);
    expect(github.botComments(41, LIFECYCLE_MARKER)[0]?.body).toContain('未合併');
    expect(github.botComments(41, LIFECYCLE_MARKER)[0]?.body).toContain('submission/issue-N-r2');
  });

  it('ignores PRs that are not submission branches or come from forks', async () => {
    const github = new FakeGitHub();
    github.addIssue({ number: 42, body: newIssueBody() });
    const notSubmission = await runLifecycle({
      github,
      log: silentLog,
      event: {
        pullRequestNumber: 3003,
        merged: true,
        headRef: 'feature/something',
        headRepoFullName: REPO,
        prUrl: '',
        actorLogin: 'maintainer',
        repositoryFullName: REPO,
      },
    });
    const fork = await runLifecycle({
      github,
      log: silentLog,
      event: {
        pullRequestNumber: 3004,
        merged: true,
        headRef: 'submission/issue-42',
        headRepoFullName: 'someone-else/hk-bookstore-atlas',
        prUrl: '',
        actorLogin: 'maintainer',
        repositoryFullName: REPO,
      },
    });
    expect(notSubmission.outcome).toBe('skipped');
    expect(fork.outcome).toBe('skipped');
    expect(github.commentsOn(42)).toEqual([]);
    expect(github.issues.get(42)?.labels).toEqual([]);
  });

  it('creates a fresh revision PR after the previous PR was closed unmerged', async () => {
    const github = new FakeGitHub();
    const git = makeGit();
    const issue = approvedNewIssueBody(github, 43);
    const first = await runPublish({
      ...publishDeps(github, git),
      issueNumber: 43,
      actorLogin: 'maintainer',
    });
    expect(first.outcome).toBe('created');
    // Close the first PR without merge and run the lifecycle handler.
    const pr = github.pulls.find((item) => item.number === first.prNumber)!;
    pr.state = 'closed';
    pr.merged = false;
    await runLifecycle({
      github,
      log: silentLog,
      event: {
        pullRequestNumber: pr.number,
        merged: false,
        headRef: pr.headRef,
        headRepoFullName: REPO,
        prUrl: pr.htmlUrl,
        actorLogin: 'maintainer',
        repositoryFullName: REPO,
      },
    });
    expect(issue.labels).toContain(SUBMISSION_LABELS.reviewNeedsInfo);
    expect(issue.labels).not.toContain(SUBMISSION_LABELS.reviewApproved);

    // The closed PR never merged, so the formal snapshot on main is unchanged.
    useSnapshot(emptySnapshot());
    // Maintainer re-approves after revising; the workflow creates revision r2, never a duplicate.
    issue.labels.push(SUBMISSION_LABELS.reviewApproved);
    const second = await runPublish({
      ...publishDeps(github, git),
      issueNumber: 43,
      actorLogin: 'maintainer',
    });
    expect(second.outcome).toBe('created');
    expect(second.branch).toBe('submission/issue-43-r2');
    expect(second.prNumber).not.toBe(first.prNumber);
    expect(
      github.pulls.filter((item) => item.headRef.startsWith('submission/issue-43')),
    ).toHaveLength(2);
    expect(github.pulls.filter((item) => item.state === 'open')).toHaveLength(1);
    expect(
      planPublish(
        43,
        github.pulls.map(
          (p) =>
            ({
              number: p.number,
              state: p.state,
              merged: p.merged,
              headRef: p.headRef,
              htmlUrl: p.htmlUrl,
              title: p.title,
            }) as PullSummary,
        ),
      ),
    ).toMatchObject({ action: 'existing-open' });
  });
});

const CONTAINS_SYNC_NOTE = 'sync:pending';

describe('moderation label state machine', () => {
  it('applies needs-info, removes conflicting labels and comments', async () => {
    const github = new FakeGitHub();
    const issue = github.addIssue({
      number: 50,
      body: newIssueBody(),
      labels: [
        SUBMISSION_LABELS.reviewPending,
        SUBMISSION_LABELS.reviewApproved,
        SUBMISSION_LABELS.reviewNeedsInfo,
      ],
    });
    const result = await runModeration({
      github,
      log: silentLog,
      event: {
        issueNumber: 50,
        label: SUBMISSION_LABELS.reviewNeedsInfo,
        actorLogin: 'maintainer',
      },
    });
    expect(result.outcome).toBe('needs-info');
    expect(issue.labels).toEqual([SUBMISSION_LABELS.reviewNeedsInfo]);
    const comments = github.botComments(50, MODERATION_MARKER);
    expect(comments).toHaveLength(1);
    expect(comments[0]?.body).toContain('需要補充資料');
  });

  it('reverts needs-info / rejected / pending labels applied by unauthorized actors', async () => {
    const github = new FakeGitHub();
    const issue = github.addIssue({
      number: 51,
      body: newIssueBody(),
      labels: [SUBMISSION_LABELS.reviewPending, SUBMISSION_LABELS.reviewNeedsInfo],
    });
    const result = await runModeration({
      github,
      log: silentLog,
      event: { issueNumber: 51, label: SUBMISSION_LABELS.reviewNeedsInfo, actorLogin: 'member' },
    });
    expect(result.outcome).toBe('unauthorized');
    expect(issue.labels).toEqual([SUBMISSION_LABELS.reviewPending]);
    expect(github.botComments(51, MODERATION_MARKER)[0]?.body).toContain('操作被拒絕');

    const rejected = await runModeration({
      github,
      log: silentLog,
      event: { issueNumber: 51, label: SUBMISSION_LABELS.reviewRejected, actorLogin: 'triager' },
    });
    expect(rejected.outcome).toBe('unauthorized');
    expect(issue.labels).toEqual([SUBMISSION_LABELS.reviewPending]);

    // A non-maintainer trying to reset the state by adding review:pending loses that label too.
    issue.labels.push(SUBMISSION_LABELS.reviewPending);
    const pending = await runModeration({
      github,
      log: silentLog,
      event: { issueNumber: 51, label: SUBMISSION_LABELS.reviewPending, actorLogin: 'member' },
    });
    expect(pending.outcome).toBe('unauthorized');
    expect(issue.labels).toEqual([]);
    expect(github.botComments(51, MODERATION_MARKER)).toHaveLength(1);
  });

  it('closes the issue as not_planned on rejection and creates no PR', async () => {
    const github = new FakeGitHub();
    const issue = github.addIssue({
      number: 52,
      body: newIssueBody(),
      labels: [
        SUBMISSION_LABELS.reviewPending,
        SUBMISSION_LABELS.reviewNeedsInfo,
        SUBMISSION_LABELS.reviewRejected,
      ],
    });
    const result = await runModeration({
      github,
      log: silentLog,
      event: { issueNumber: 52, label: SUBMISSION_LABELS.reviewRejected, actorLogin: 'maintainer' },
    });
    expect(result.outcome).toBe('rejected');
    expect(issue.labels).toEqual([SUBMISSION_LABELS.reviewRejected]);
    expect(issue.state).toBe('closed');
    expect(github.closeReasons.get(52)).toBe('not_planned');
    expect(github.pulls).toEqual([]);
    expect(github.botComments(52, MODERATION_MARKER)[0]?.body).toContain('已退回');
  });

  it('clears conflicting review labels when an authorized maintainer approves', async () => {
    const github = new FakeGitHub();
    const issue = github.addIssue({
      number: 53,
      body: newIssueBody(),
      labels: [
        SUBMISSION_LABELS.reviewPending,
        SUBMISSION_LABELS.reviewNeedsInfo,
        SUBMISSION_LABELS.reviewApproved,
      ],
    });
    const result = await runModeration({
      github,
      log: silentLog,
      event: { issueNumber: 53, label: SUBMISSION_LABELS.reviewApproved, actorLogin: 'maintainer' },
    });
    expect(result.outcome).toBe('approved-sync');
    expect(issue.labels).toEqual([SUBMISSION_LABELS.reviewApproved]);
    expect(github.botComments(53, MODERATION_MARKER)).toEqual([]);
  });

  it('defers unauthorized approvals to the publish workflow and ignores bot/non-review events', async () => {
    const github = new FakeGitHub();
    const issue = github.addIssue({
      number: 54,
      body: newIssueBody(),
      labels: [SUBMISSION_LABELS.reviewPending, SUBMISSION_LABELS.reviewApproved],
    });
    const unauthorized = await runModeration({
      github,
      log: silentLog,
      event: { issueNumber: 54, label: SUBMISSION_LABELS.reviewApproved, actorLogin: 'member' },
    });
    expect(unauthorized.outcome).toBe('unauthorized');
    expect(issue.labels).toEqual([
      SUBMISSION_LABELS.reviewPending,
      SUBMISSION_LABELS.reviewApproved,
    ]);
    expect(github.commentsOn(54)).toEqual([]);

    const bot = await runModeration({
      github,
      log: silentLog,
      event: { issueNumber: 54, label: SUBMISSION_LABELS.reviewNeedsInfo, actorLogin: BOT },
    });
    expect(bot.outcome).toBe('skipped');

    const other = await runModeration({
      github,
      log: silentLog,
      event: {
        issueNumber: 54,
        label: SUBMISSION_LABELS.validationPassed,
        actorLogin: 'maintainer',
      },
    });
    expect(other.outcome).toBe('skipped');
    expect(github.commentsOn(54)).toEqual([]);
  });
});

describe('GitHub REST client', () => {
  function fakeFetch(
    handler: (url: string, init: RequestInit) => { status: number; body?: unknown },
  ): typeof fetch {
    return (async (input: string | URL | Request, init?: RequestInit) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const { status, body } = handler(url, init ?? {});
      const responseBody = [204, 205, 304].includes(status)
        ? null
        : body === undefined
          ? ''
          : JSON.stringify(body);
      return new Response(responseBody, { status });
    }) as typeof fetch;
  }

  it('sends authenticated requests to the expected endpoints and maps responses', async () => {
    const requests: Array<{ url: string; method: string; auth: string | null; body?: string }> = [];
    const client = createGitHubClient({
      token: 'test-token',
      repository: REPO,
      fetchImpl: fakeFetch((url, init) => {
        requests.push({
          url,
          method: init.method ?? 'GET',
          auth: new Headers(init.headers).get('authorization'),
          body: init.body as string | undefined,
        });
        if (url.endsWith('/issues/5')) {
          return {
            status: 200,
            body: {
              number: 5,
              title: 't',
              body: 'b',
              state: 'open',
              labels: [{ name: 'review:pending' }],
              user: { login: 'alice', type: 'User' },
              html_url: 'https://github.com/x',
              pull_request: undefined,
            },
          };
        }
        if (url.endsWith('/collaborators/alice/permission'))
          return { status: 200, body: { permission: 'admin' } };
        if (url.endsWith('/collaborators/ghost/permission'))
          return { status: 404, body: { message: 'Not Found' } };
        if (url.includes('/pulls?state=all'))
          return {
            status: 200,
            body: [
              {
                number: 7,
                state: 'open',
                merged: false,
                head: { ref: 'submission/issue-5', repo: { full_name: REPO } },
                html_url: 'https://github.com/pull/7',
                title: 'pr',
                body: 'x',
              },
            ],
          };
        if (url.endsWith('/pulls'))
          return { status: 201, body: { number: 8, html_url: 'https://github.com/pull/8' } };
        if (url.includes('/actions/workflows/ci.yml/runs') && (init.method ?? 'GET') === 'GET')
          return {
            status: 200,
            body: {
              workflow_runs: [
                {
                  id: 555,
                  event: 'pull_request',
                  status: 'completed',
                  conclusion: 'action_required',
                  head_branch: 'submission/issue-5',
                  head_sha: 'abc',
                },
              ],
            },
          };
        if (url.endsWith('/actions/runs/555/approve') && init.method === 'POST')
          return { status: 201, body: {} };
        if (url.includes('/issues/5/comments') && (init.method ?? 'GET') === 'GET')
          return {
            status: 200,
            body: [
              {
                id: 11,
                body: 'hello',
                user: { login: 'github-actions[bot]', type: 'Bot' },
                html_url: 'h',
              },
            ],
          };
        if (url.endsWith('/issues/5/comments') && init.method === 'POST')
          return { status: 201, body: { id: 12, html_url: 'h2' } };
        if (url.endsWith('/issues/5/labels/x%3Ay'))
          return { status: 404, body: { message: 'Label does not exist' } };
        return { status: 204 };
      }),
    });
    expect(await client.getIssue(5)).toMatchObject({
      number: 5,
      labels: ['review:pending'],
      authorLogin: 'alice',
      isPullRequest: false,
    });
    expect(await client.getCollaboratorPermission('alice')).toBe('admin');
    expect(await client.getCollaboratorPermission('ghost')).toBe('none');
    const pulls = await client.listPulls();
    expect(pulls[0]).toMatchObject({ headRef: 'submission/issue-5', merged: false });
    expect(
      await client.createPull({ title: 't', head: 'submission/issue-5', base: 'main', body: 'b' }),
    ).toEqual({ number: 8, htmlUrl: 'https://github.com/pull/8' });
    const comments = await client.listComments(5);
    expect(isOwnBotComment(comments[0]!, 'hello')).toBe(true);
    expect(await client.createComment(5, 'body')).toEqual({ id: 12, htmlUrl: 'h2' });
    await expect(client.removeLabel(5, 'x:y')).resolves.toBeUndefined();
    const remove = requests.find((request) => request.method === 'DELETE');
    expect(remove?.url).toContain('/issues/5/labels/x%3Ay');
    expect(requests.every((request) => request.auth === 'Bearer test-token')).toBe(true);
    expect(
      requests.find((request) => request.method === 'POST' && request.url.endsWith('/pulls'))?.body,
    ).toContain('"base":"main"');
    expect(
      await client.listWorkflowRuns({
        workflowFile: 'ci.yml',
        branch: 'submission/issue-5',
        event: 'pull_request',
      }),
    ).toEqual([
      {
        id: 555,
        event: 'pull_request',
        status: 'completed',
        conclusion: 'action_required',
        headBranch: 'submission/issue-5',
        headSha: 'abc',
      },
    ]);
    expect(
      requests.find((request) => request.url.includes('/actions/workflows/ci.yml/runs'))?.url,
    ).toContain('branch=submission%2Fissue-5');
    await expect(client.approveWorkflowRun(555)).resolves.toBeUndefined();
    expect(
      requests.find((request) => request.url.endsWith('/actions/runs/555/approve'))?.method,
    ).toBe('POST');
    await expect(
      client.listWorkflowRuns({ workflowFile: 'bad name', branch: 'main' }),
    ).rejects.toThrow('Invalid workflow file name');
    await expect(
      client.listWorkflowRuns({ workflowFile: 'ci.yml', branch: 'bad ref!' }),
    ).rejects.toThrow('Invalid workflow branch');
    await expect(client.approveWorkflowRun(0)).rejects.toThrow('Invalid workflow run id');
  });

  it('throws GitHubApiError with status for failed requests', async () => {
    const client = createGitHubClient({
      token: 'test-token',
      repository: REPO,
      fetchImpl: fakeFetch(() => ({ status: 403, body: { message: 'Resource not accessible' } })),
    });
    await expect(client.getIssue(1)).rejects.toMatchObject({ status: 403 });
  });
});
