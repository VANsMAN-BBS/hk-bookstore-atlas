import { execFileSync, spawnSync } from 'node:child_process';

const MAX_BUFFER = 32 * 1024 * 1024;

export class GitCommandError extends Error {
  readonly status: number | null;

  constructor(args: string[], status: number | null, stderr: string) {
    super(`git ${args.join(' ')} failed (status ${status ?? 'unknown'}): ${stderr.trim()}`);
    this.name = 'GitCommandError';
    this.status = status;
  }
}

export function runGit(root: string, args: string[], input?: string): string {
  try {
    return execFileSync('git', ['-C', root, ...args], {
      encoding: 'utf8',
      input,
      maxBuffer: MAX_BUFFER,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (error) {
    const status =
      error && typeof error === 'object' && 'status' in error ? Number(error.status) : null;
    const stderr =
      error && typeof error === 'object' && 'stderr' in error ? String(error.stderr ?? '') : '';
    throw new GitCommandError(args, Number.isFinite(status) ? status : null, stderr);
  }
}

export function isGitRepository(root: string): boolean {
  return (
    spawnSync('git', ['-C', root, 'rev-parse', '--is-inside-work-tree'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).stdout?.trim() === 'true'
  );
}

export function listTrackedFiles(root: string): string[] {
  return runGit(root, ['ls-files', '-z']).split('\0').filter(Boolean);
}

export function listUntrackedNonIgnoredFiles(root: string): string[] {
  return runGit(root, ['ls-files', '--others', '--exclude-standard', '-z'])
    .split('\0')
    .filter(Boolean);
}

export function listTrackedStageEntries(root: string): Array<{ mode: string; path: string }> {
  return runGit(root, ['ls-files', '--stage', '-z'])
    .split('\0')
    .filter(Boolean)
    .map((entry) => {
      const tab = entry.indexOf('\t');
      const meta = tab === -1 ? entry : entry.slice(0, tab);
      const file = tab === -1 ? '' : entry.slice(tab + 1);
      return { mode: meta.split(' ')[0] ?? '', path: file };
    });
}

/**
 * Evaluate `.gitignore` patterns using the real Git engine, even for tracked
 * files (--no-index) and paths that do not exist yet.
 */
export function findIgnoredPaths(root: string, paths: string[]): Set<string> {
  if (paths.length === 0) return new Set();
  const result = spawnSync('git', ['-C', root, 'check-ignore', '--no-index', '-z', '--stdin'], {
    encoding: 'utf8',
    input: paths.join('\0'),
    maxBuffer: MAX_BUFFER,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  if (result.status !== 0 && result.status !== 1) {
    throw new GitCommandError(
      ['check-ignore', '--no-index'],
      result.status,
      String(result.stderr ?? ''),
    );
  }
  return new Set(
    result.stdout
      .split('\0')
      .filter(Boolean)
      .map((item) => item.replace(/\\/g, '/')),
  );
}

export function isIgnoredPath(root: string, path: string): boolean {
  return findIgnoredPaths(root, [path]).has(path.replace(/\\/g, '/'));
}
