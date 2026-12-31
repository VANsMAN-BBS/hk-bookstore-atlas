import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** Minimal shape of the GitHub webhook payload file available at GITHUB_EVENT_PATH. */
export interface GitHubEventPayload {
  action?: string;
  issue?: {
    number?: number;
    title?: string;
    body?: string | null;
    state?: string;
    labels?: Array<{ name?: string } | string>;
    user?: { login?: string; type?: string } | null;
    pull_request?: unknown;
  };
  label?: { name?: string };
  sender?: { login?: string; type?: string } | null;
  repository?: { default_branch?: string; full_name?: string };
  pull_request?: {
    number?: number;
    merged?: boolean;
    html_url?: string;
    head?: { ref?: string; repo?: { full_name?: string } | null } | null;
  };
}

export function requireEnv(name: string): string {
  const value = (process.env[name] ?? '').trim();
  if (!value) {
    throw new Error(`Required environment variable ${name} is not set`);
  }
  return value;
}

export function readGitHubEvent(): GitHubEventPayload {
  const eventPath = requireEnv('GITHUB_EVENT_PATH');
  return JSON.parse(readFileSync(eventPath, 'utf8')) as GitHubEventPayload;
}

/**
 * Git runner used by the publish workflow. Arguments are passed as an array to
 * execFileSync (no shell), so untrusted issue text can never become a command.
 */
export function runGit(args: string[], options: { cwd: string }): string {
  try {
    return execFileSync('git', args, {
      cwd: options.cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    const stderr =
      error && typeof error === 'object' && 'stderr' in error ? String(error.stderr ?? '') : '';
    const stdout =
      error && typeof error === 'object' && 'stdout' in error ? String(error.stdout ?? '') : '';
    const detail = `${stderr} ${stdout}`.replace(/\s+/g, ' ').trim().slice(0, 300);
    throw new Error(`git ${args[0] ?? ''} failed: ${detail || 'unknown error'}`);
  }
}

export function githubEnv(): { token: string; repository: string; apiUrl: string | undefined } {
  return {
    token: requireEnv('GITHUB_TOKEN'),
    repository: requireEnv('GITHUB_REPOSITORY'),
    apiUrl: process.env.GITHUB_API_URL,
  };
}
