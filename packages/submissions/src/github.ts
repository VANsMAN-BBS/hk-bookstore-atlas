/**
 * Minimal GitHub REST client used by the Stage 2 submission workflows.
 * Only the endpoints needed by the preflight, publish, lifecycle and
 * moderation jobs are implemented. The token is read from the workflow's
 * built-in GITHUB_TOKEN and is never logged.
 */

export type CollaboratorPermission = 'admin' | 'maintain' | 'write' | 'triage' | 'read' | 'none';

export interface GitHubIssueData {
  number: number;
  title: string;
  body: string;
  state: 'open' | 'closed';
  labels: string[];
  authorLogin: string;
  authorType: string;
  htmlUrl: string;
  isPullRequest: boolean;
}

export interface GitHubCommentData {
  id: number;
  body: string;
  authorLogin: string;
  authorType: string;
  htmlUrl: string;
}

export interface GitHubWorkflowRunData {
  id: number;
  event: string;
  status: string;
  conclusion: string | null;
  headBranch: string;
  headSha: string;
}

export interface GitHubPullData {
  number: number;
  state: 'open' | 'closed';
  merged: boolean;
  headRef: string;
  headRepoFullName: string | null;
  htmlUrl: string;
  title: string;
  body: string;
}

export interface SubmissionGitHub {
  getIssue(issueNumber: number): Promise<GitHubIssueData>;
  listOpenIssues(): Promise<GitHubIssueData[]>;
  listComments(issueNumber: number): Promise<GitHubCommentData[]>;
  createComment(issueNumber: number, body: string): Promise<{ id: number; htmlUrl: string }>;
  updateComment(commentId: number, body: string): Promise<void>;
  addLabels(issueNumber: number, labels: string[]): Promise<void>;
  removeLabel(issueNumber: number, label: string): Promise<void>;
  getCollaboratorPermission(username: string): Promise<CollaboratorPermission>;
  listPulls(): Promise<GitHubPullData[]>;
  createPull(input: {
    title: string;
    head: string;
    base: string;
    body: string;
  }): Promise<{ number: number; htmlUrl: string }>;
  listWorkflowRuns(input: {
    workflowFile: string;
    branch: string;
    event?: string;
  }): Promise<GitHubWorkflowRunData[]>;
  approveWorkflowRun(runId: number): Promise<void>;
  closeIssue(issueNumber: number, stateReason: 'completed' | 'not_planned'): Promise<void>;
}

export class GitHubApiError extends Error {
  readonly status: number;
  readonly method: string;
  readonly path: string;

  constructor(status: number, method: string, path: string, message: string) {
    super(`GitHub API ${method} ${path} failed (${status}): ${message}`);
    this.name = 'GitHubApiError';
    this.status = status;
    this.method = method;
    this.path = path;
  }
}

export interface GitHubClientOptions {
  token: string;
  repository: string;
  apiUrl?: string;
  fetchImpl?: typeof fetch;
  userAgent?: string;
}

interface RawUser {
  login?: string;
  type?: string;
}
interface RawLabel {
  name?: string;
}
interface RawIssue {
  number?: number;
  title?: string;
  body?: string | null;
  state?: string;
  labels?: Array<RawLabel | string>;
  user?: RawUser | null;
  html_url?: string;
  pull_request?: unknown;
}
interface RawComment {
  id?: number;
  body?: string | null;
  user?: RawUser | null;
  html_url?: string;
}
interface RawPull {
  number?: number;
  state?: string;
  merged?: boolean;
  head?: { ref?: string; repo?: { full_name?: string } | null };
  html_url?: string;
  title?: string;
  body?: string | null;
}

interface RawWorkflowRun {
  id?: number;
  event?: string;
  status?: string;
  conclusion?: string | null;
  head_branch?: string;
  head_sha?: string;
}

function mapIssue(raw: RawIssue): GitHubIssueData {
  return {
    number: Number(raw.number ?? 0),
    title: raw.title ?? '',
    body: raw.body ?? '',
    state: raw.state === 'closed' ? 'closed' : 'open',
    labels: (raw.labels ?? [])
      .map((label) => (typeof label === 'string' ? label : (label.name ?? '')))
      .filter(Boolean),
    authorLogin: raw.user?.login ?? 'unknown',
    authorType: raw.user?.type ?? 'User',
    htmlUrl: raw.html_url ?? '',
    isPullRequest: Boolean(raw.pull_request),
  };
}

function mapComment(raw: RawComment): GitHubCommentData {
  return {
    id: Number(raw.id ?? 0),
    body: raw.body ?? '',
    authorLogin: raw.user?.login ?? 'unknown',
    authorType: raw.user?.type ?? 'User',
    htmlUrl: raw.html_url ?? '',
  };
}

function mapPull(raw: RawPull): GitHubPullData {
  return {
    number: Number(raw.number ?? 0),
    state: raw.state === 'closed' ? 'closed' : 'open',
    merged: raw.merged === true,
    headRef: raw.head?.ref ?? '',
    headRepoFullName: raw.head?.repo?.full_name ?? null,
    htmlUrl: raw.html_url ?? '',
    title: raw.title ?? '',
    body: raw.body ?? '',
  };
}

const BOT_LOGIN = 'github-actions[bot]';

/** Only comments authored by the Actions bot and carrying our marker are editable by automation. */
export function isOwnBotComment(comment: GitHubCommentData, marker: string): boolean {
  return (
    comment.authorLogin === BOT_LOGIN &&
    comment.authorType === 'Bot' &&
    comment.body.includes(marker)
  );
}

export function createGitHubClient(options: GitHubClientOptions): SubmissionGitHub {
  const token = options.token?.trim();
  if (!token) {
    throw new Error('GITHUB_TOKEN is required for GitHub API calls');
  }
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(options.repository)) {
    throw new Error('GITHUB_REPOSITORY must have the form owner/name');
  }
  const apiUrl = (options.apiUrl ?? 'https://api.github.com').replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;
  const userAgent = options.userAgent ?? 'hkb-submission-workflow';
  const repoPath = `/repos/${options.repository}`;

  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': userAgent,
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetchImpl(`${apiUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) {
      throw new GitHubApiError(response.status, method, path, text.slice(0, 300));
    }
    if (!text) return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      return undefined as T;
    }
  }

  async function paginate<T>(path: string, maxPages = 10): Promise<T[]> {
    const results: T[] = [];
    const separator = path.includes('?') ? '&' : '?';
    for (let page = 1; page <= maxPages; page += 1) {
      const chunk = await request<T[]>('GET', `${path}${separator}per_page=100&page=${page}`);
      if (!Array.isArray(chunk) || chunk.length === 0) break;
      results.push(...chunk);
      if (chunk.length < 100) break;
    }
    return results;
  }

  return {
    async getIssue(issueNumber) {
      if (!Number.isInteger(issueNumber) || issueNumber <= 0) {
        throw new Error('Invalid issue number');
      }
      return mapIssue(await request<RawIssue>('GET', `${repoPath}/issues/${issueNumber}`));
    },
    async listOpenIssues() {
      const raw = await paginate<RawIssue>(`${repoPath}/issues?state=open`);
      return raw.map(mapIssue);
    },
    async listComments(issueNumber) {
      const raw = await paginate<RawComment>(`${repoPath}/issues/${issueNumber}/comments`);
      return raw.map(mapComment);
    },
    async createComment(issueNumber, body) {
      const raw = await request<RawComment>('POST', `${repoPath}/issues/${issueNumber}/comments`, {
        body,
      });
      return { id: Number(raw?.id ?? 0), htmlUrl: raw?.html_url ?? '' };
    },
    async updateComment(commentId, body) {
      await request<RawComment>('PATCH', `${repoPath}/issues/comments/${commentId}`, { body });
    },
    async addLabels(issueNumber, labels) {
      const unique = [...new Set(labels.filter(Boolean))];
      if (unique.length === 0) return;
      await request<unknown>('POST', `${repoPath}/issues/${issueNumber}/labels`, {
        labels: unique,
      });
    },
    async removeLabel(issueNumber, label) {
      try {
        await request<unknown>(
          'DELETE',
          `${repoPath}/issues/${issueNumber}/labels/${encodeURIComponent(label)}`,
        );
      } catch (error) {
        if (error instanceof GitHubApiError && error.status === 404) return;
        throw error;
      }
    },
    async getCollaboratorPermission(username) {
      if (!/^[A-Za-z0-9-]+(?:\[bot\])?$/.test(username)) return 'none';
      try {
        const raw = await request<{ permission?: string; role_name?: string }>(
          'GET',
          `${repoPath}/collaborators/${encodeURIComponent(username)}/permission`,
        );
        const permission = (raw?.permission ?? 'none').toLowerCase();
        if (
          permission === 'admin' ||
          permission === 'maintain' ||
          permission === 'write' ||
          permission === 'triage' ||
          permission === 'read'
        ) {
          return permission;
        }
        return 'none';
      } catch (error) {
        if (error instanceof GitHubApiError && (error.status === 404 || error.status === 403)) {
          return 'none';
        }
        throw error;
      }
    },
    async listPulls() {
      const raw = await paginate<RawPull>(
        `${repoPath}/pulls?state=all&sort=created&direction=desc`,
      );
      return raw.map(mapPull);
    },
    async createPull(input) {
      const raw = await request<RawPull>('POST', `${repoPath}/pulls`, {
        title: input.title,
        head: input.head,
        base: input.base,
        body: input.body,
      });
      return { number: Number(raw?.number ?? 0), htmlUrl: raw?.html_url ?? '' };
    },
    async listWorkflowRuns(input) {
      if (!/^[A-Za-z0-9_.-]+\.ya?ml$/.test(input.workflowFile)) {
        throw new Error('Invalid workflow file name');
      }
      if (!/^[A-Za-z0-9._/-]+$/.test(input.branch)) {
        throw new Error('Invalid workflow branch');
      }
      const params = new URLSearchParams({
        branch: input.branch,
        per_page: '20',
      });
      if (input.event) params.set('event', input.event);
      const raw = await request<{ workflow_runs?: RawWorkflowRun[] }>(
        'GET',
        `${repoPath}/actions/workflows/${encodeURIComponent(input.workflowFile)}/runs?${params.toString()}`,
      );
      return (raw?.workflow_runs ?? []).map((run) => ({
        id: Number(run.id ?? 0),
        event: run.event ?? '',
        status: run.status ?? '',
        conclusion: run.conclusion ?? null,
        headBranch: run.head_branch ?? '',
        headSha: run.head_sha ?? '',
      }));
    },
    async approveWorkflowRun(runId) {
      if (!Number.isInteger(runId) || runId <= 0) {
        throw new Error('Invalid workflow run id');
      }
      await request<unknown>('POST', `${repoPath}/actions/runs/${runId}/approve`);
    },
    async closeIssue(issueNumber, stateReason) {
      await request<RawIssue>('PATCH', `${repoPath}/issues/${issueNumber}`, {
        state: 'closed',
        state_reason: stateReason,
      });
    },
  };
}
