import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  findIgnoredPaths,
  isGitRepository,
  listTrackedFiles,
  listTrackedStageEntries,
  listUntrackedNonIgnoredFiles,
} from './git';
import { checkMarkdownLinks, type MarkdownLinkStats } from './markdown';
import {
  isBuildArtifactPath,
  isLocalProcessPath,
  isSensitiveFilePath,
  scanPrivacyLine,
  scanSecretLine,
} from './patterns';
import {
  ALLOWED_DEPENDENCIES,
  isAllowedMarkdownPath,
  isProcessMarkdownName,
  LARGE_FILE_WARN_BYTES,
  MAX_TRACKED_FILE_BYTES,
  PROTECTED_NOT_IGNORED_SAMPLES,
  REQUIRED_IGNORED_SAMPLES,
  REQUIRED_TEST_PREFIXES,
  REQUIRED_TRACKED_FILES,
  REQUIRED_WORKFLOW_FILES,
} from './policy';
import type { RepoCheckSection, RepoCheckSectionKey, RepoFinding } from './types';

export interface RepoContext {
  root: string;
  tracked: string[];
  untracked: string[];
}

export function loadRepoContext(root: string): RepoContext {
  if (!isGitRepository(root)) {
    throw new Error(`Not a Git work tree: ${root}`);
  }
  return {
    root,
    tracked: listTrackedFiles(root),
    untracked: listUntrackedNonIgnoredFiles(root),
  };
}

function readTextFile(root: string, file: string): string | null {
  const fullPath = path.resolve(root, file);
  try {
    if (!statSync(fullPath).isFile()) return null;
    const buffer = readFileSync(fullPath);
    if (buffer.includes(0)) return null;
    return buffer.toString('utf8');
  } catch {
    return null;
  }
}

function contentTargets(ctx: RepoContext): Array<{ file: string; tracked: boolean }> {
  const tracked = ctx.tracked.map((file) => ({ file, tracked: true }));
  const trackedSet = new Set(ctx.tracked);
  const untracked = ctx.untracked
    .filter((file) => !trackedSet.has(file))
    .map((file) => ({ file, tracked: false }));
  return [...tracked, ...untracked];
}

export function runPathsCheck(ctx: RepoContext): RepoCheckSection {
  const findings: RepoFinding[] = [];
  let scanned = 0;
  const messages: Record<string, string> = {
    'local-absolute-path':
      'local absolute path detected; use <PROJECT_ROOT>, %LOCALAPPDATA%, %USERPROFILE% or <LOCAL_TEMP>',
    'personal-email': 'personal e-mail address detected; replace with a generic placeholder',
    'non-standard-local-port':
      'non-standard localhost port detected; use a documented standard dev port or <LOCAL_PROXY_PORT>',
  };
  for (const { file } of contentTargets(ctx)) {
    const text = readTextFile(ctx.root, file);
    if (text === null) continue;
    scanned += 1;
    const seen = new Set<string>();
    text.split(/\r?\n/).forEach((line, index) => {
      for (const kind of new Set(scanPrivacyLine(line))) {
        const key = `${index}:${kind}`;
        if (seen.has(key)) continue;
        seen.add(key);
        findings.push({
          section: 'paths',
          severity: 'FAIL',
          file,
          line: index + 1,
          message: messages[kind] ?? kind,
        });
      }
    });
  }
  return {
    key: 'paths',
    title: 'Local paths, personal identifiers and local development details',
    scanned,
    findings,
  };
}

export function runSecretsCheck(ctx: RepoContext): RepoCheckSection {
  const findings: RepoFinding[] = [];
  const trackedSet = new Set(ctx.tracked);
  let scanned = 0;

  for (const file of ctx.tracked) {
    if (isSensitiveFilePath(file)) {
      findings.push({
        section: 'secrets',
        severity: 'FAIL',
        file,
        message:
          'sensitive file is tracked by Git; remove it from the index and rotate any real value',
      });
    }
    const text = readTextFile(ctx.root, file);
    if (text === null) continue;
    scanned += 1;
    text.split(/\r?\n/).forEach((line, index) => {
      for (const kind of new Set(scanSecretLine(line))) {
        findings.push({
          section: 'secrets',
          severity: 'FAIL',
          file,
          line: index + 1,
          message: `possible secret detected (${kind}); matched value is redacted`,
        });
      }
    });
  }

  for (const file of ctx.untracked) {
    if (trackedSet.has(file)) continue;
    if (isSensitiveFilePath(file)) {
      findings.push({
        section: 'secrets',
        severity: 'FAIL',
        file,
        message:
          'untracked sensitive file is not ignored and could be committed; move it to maintenance/local/ or add an appropriate ignore rule',
      });
    }
    const text = readTextFile(ctx.root, file);
    if (text === null) continue;
    text.split(/\r?\n/).forEach((line, index) => {
      for (const kind of new Set(scanSecretLine(line))) {
        findings.push({
          section: 'secrets',
          severity: 'FAIL',
          file,
          line: index + 1,
          message: `possible secret detected in untracked file (${kind}); matched value is redacted`,
        });
      }
    });
  }

  return {
    key: 'secrets',
    title: 'Credential files and token-like values',
    scanned,
    findings,
  };
}

export function runGitExclusionCheck(ctx: RepoContext): RepoCheckSection {
  const findings: RepoFinding[] = [];
  const gitignorePath = path.join(ctx.root, '.gitignore');
  if (!existsSync(gitignorePath)) {
    findings.push({
      section: 'gitignore',
      severity: 'FAIL',
      file: '.gitignore',
      message: 'missing .gitignore',
    });
    return { key: 'gitignore', title: 'Git exclusion boundaries', scanned: 0, findings };
  }

  const checked = [...REQUIRED_IGNORED_SAMPLES, ...PROTECTED_NOT_IGNORED_SAMPLES, ...ctx.tracked];
  const ignored = findIgnoredPaths(ctx.root, [...new Set(checked)]);
  const normalizedIgnored = new Set([...ignored].map((item) => item.replace(/\\/g, '/')));

  for (const sample of REQUIRED_IGNORED_SAMPLES) {
    if (!normalizedIgnored.has(sample)) {
      findings.push({
        section: 'gitignore',
        severity: 'FAIL',
        file: '.gitignore',
        message: `.gitignore must exclude local/private path: ${sample}`,
      });
    }
  }
  for (const protectedPath of PROTECTED_NOT_IGNORED_SAMPLES) {
    if (normalizedIgnored.has(protectedPath)) {
      findings.push({
        section: 'gitignore',
        severity: 'FAIL',
        file: '.gitignore',
        message: `.gitignore must NOT exclude protected or template path: ${protectedPath}`,
      });
    }
  }
  for (const file of ctx.tracked) {
    if (normalizedIgnored.has(file)) {
      findings.push({
        section: 'gitignore',
        severity: 'FAIL',
        file,
        message: 'tracked file matches a .gitignore rule; rules cannot protect tracked files',
      });
    }
  }
  for (const file of ctx.tracked) {
    if (isLocalProcessPath(file)) {
      findings.push({
        section: 'gitignore',
        severity: 'FAIL',
        file,
        message:
          'local process/audit material must not be tracked (keep it under ignored maintenance/local/)',
      });
    }
  }
  for (const file of ctx.untracked) {
    if (isLocalProcessPath(file)) {
      findings.push({
        section: 'gitignore',
        severity: 'FAIL',
        file,
        message: 'local process/audit material is untracked and not ignored',
      });
    }
  }

  return {
    key: 'gitignore',
    title: 'Git exclusion boundaries',
    scanned: checked.length,
    findings,
  };
}

export function runMarkdownCheck(ctx: RepoContext): RepoCheckSection {
  const findings: RepoFinding[] = [];
  const trackedSet = new Set(ctx.tracked);
  const markdownFiles = [
    ...ctx.tracked.filter((file) => file.toLowerCase().endsWith('.md')),
    ...ctx.untracked
      .filter((file) => !trackedSet.has(file) && file.toLowerCase().endsWith('.md'))
      .map((file) => file),
  ];
  for (const file of [...new Set(markdownFiles)].sort()) {
    if (!isAllowedMarkdownPath(file)) {
      findings.push({
        section: 'markdown',
        severity: 'FAIL',
        file,
        message:
          'Markdown file is outside approved formal documentation locations (root README/CONTRIBUTING/SECURITY, docs/, package README, maintenance/README.md)',
      });
    }
    if (isProcessMarkdownName(file)) {
      findings.push({
        section: 'markdown',
        severity: 'FAIL',
        file,
        message:
          'process/draft Markdown file must stay in local maintenance/local/ and never be pushed',
      });
    }
  }
  const links: MarkdownLinkStats = checkMarkdownLinks(ctx.root, [...new Set(markdownFiles)]);
  findings.push(...links.findings);
  return {
    key: 'markdown',
    title: 'Markdown placement and relative links',
    scanned: links.files,
    findings,
  };
}

export function runHealthCheck(ctx: RepoContext): RepoCheckSection {
  const findings: RepoFinding[] = [];
  const trackedSet = new Set(ctx.tracked);

  for (const required of REQUIRED_TRACKED_FILES) {
    if (!trackedSet.has(required)) {
      findings.push({
        section: 'health',
        severity: 'FAIL',
        file: required,
        message: 'protected core file is not tracked by Git',
      });
    } else if (!existsSync(path.resolve(ctx.root, required))) {
      findings.push({
        section: 'health',
        severity: 'FAIL',
        file: required,
        message: 'protected core file is missing from the working tree',
      });
    }
  }

  for (const prefix of REQUIRED_TEST_PREFIXES) {
    if (!ctx.tracked.some((file) => file.startsWith(prefix) && /\.test\.tsx?$/.test(file))) {
      findings.push({
        section: 'health',
        severity: 'FAIL',
        file: prefix,
        message: 'protected test suite is missing or not tracked',
      });
    }
  }

  const directoryChecks: Array<{ dir: string; pattern: RegExp; label: string }> = [
    { dir: '.github/workflows', pattern: /\.ya?ml$/, label: 'workflow' },
    { dir: 'supabase/migrations', pattern: /\.sql$/, label: 'migration' },
  ];
  for (const check of directoryChecks) {
    const fullDir = path.resolve(ctx.root, check.dir);
    if (!existsSync(fullDir)) {
      findings.push({
        section: 'health',
        severity: 'FAIL',
        file: check.dir,
        message: `protected directory is missing (${check.label})`,
      });
      continue;
    }
    for (const name of readdirSync(fullDir)) {
      if (!check.pattern.test(name)) continue;
      const rel = `${check.dir}/${name}`;
      if (!trackedSet.has(rel)) {
        findings.push({
          section: 'health',
          severity: 'FAIL',
          file: rel,
          message: `protected ${check.label} file is not tracked by Git`,
        });
      }
    }
  }
  for (const workflow of REQUIRED_WORKFLOW_FILES) {
    const rel = `.github/workflows/${workflow}`;
    if (!trackedSet.has(rel)) {
      findings.push({
        section: 'health',
        severity: 'FAIL',
        file: rel,
        message: 'required workflow is not tracked by Git',
      });
    }
  }

  // Case-only path collisions and symlinks are hazardous on Windows/macOS checkouts.
  const byLower = new Map<string, string[]>();
  for (const file of ctx.tracked) {
    const lower = file.toLowerCase();
    byLower.set(lower, [...(byLower.get(lower) ?? []), file]);
  }
  for (const paths of byLower.values()) {
    if (paths.length > 1) {
      findings.push({
        section: 'health',
        severity: 'FAIL',
        file: paths.join(', '),
        message: 'tracked paths collide when compared case-insensitively',
      });
    }
  }
  for (const entry of listTrackedStageEntries(ctx.root)) {
    if (entry.mode === '120000') {
      findings.push({
        section: 'health',
        severity: 'FAIL',
        file: entry.path,
        message: 'tracked symlink detected; avoid symlinks in the repository',
      });
    }
  }

  for (const file of [...ctx.tracked, ...ctx.untracked]) {
    if (isBuildArtifactPath(file)) {
      findings.push({
        section: 'health',
        severity: 'FAIL',
        file,
        message: trackedSet.has(file)
          ? 'build/cache artifact is tracked by Git'
          : 'build/cache artifact is untracked and not ignored',
      });
    }
  }

  for (const file of ctx.tracked) {
    const fullPath = path.resolve(ctx.root, file);
    if (!existsSync(fullPath)) continue;
    const size = statSync(fullPath).size;
    if (size > MAX_TRACKED_FILE_BYTES) {
      findings.push({
        section: 'health',
        severity: 'FAIL',
        file,
        message: `tracked file is larger than 1 MiB (${size} bytes)`,
      });
    } else if (size > LARGE_FILE_WARN_BYTES) {
      findings.push({
        section: 'health',
        severity: 'WARN',
        file,
        message: `large tracked file (${size} bytes); confirm it belongs in Git`,
      });
    }
  }

  for (const file of ctx.tracked.filter((entry) => entry.endsWith('package.json'))) {
    const text = readTextFile(ctx.root, file);
    if (text === null) continue;
    let pkg: Record<string, unknown>;
    try {
      pkg = JSON.parse(text) as Record<string, unknown>;
    } catch {
      findings.push({
        section: 'health',
        severity: 'FAIL',
        file,
        message: 'package.json is not valid JSON',
      });
      continue;
    }
    for (const field of [
      'dependencies',
      'devDependencies',
      'optionalDependencies',
      'peerDependencies',
    ]) {
      const section = pkg[field];
      if (!section || typeof section !== 'object') continue;
      for (const dependency of Object.keys(section as Record<string, unknown>)) {
        if (!ALLOWED_DEPENDENCIES.has(dependency)) {
          findings.push({
            section: 'health',
            severity: 'FAIL',
            file,
            message: `unreviewed dependency "${dependency}"; review it and update ALLOWED_DEPENDENCIES in scripts/repo-check/policy.ts`,
          });
        }
      }
    }
  }

  return {
    key: 'health',
    title: 'Repository health, protected files and dependency review',
    scanned: ctx.tracked.length,
    findings,
  };
}

export const SECTION_RUNNERS: Record<RepoCheckSectionKey, (ctx: RepoContext) => RepoCheckSection> =
  {
    paths: runPathsCheck,
    secrets: runSecretsCheck,
    gitignore: runGitExclusionCheck,
    markdown: runMarkdownCheck,
    health: runHealthCheck,
  };
