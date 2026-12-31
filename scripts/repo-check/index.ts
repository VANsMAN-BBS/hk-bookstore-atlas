#!/usr/bin/env tsx
/**
 * Unified repository hygiene, privacy and security gate for HK Bookstore Atlas.
 * `pnpm repo:check` runs every section; `pnpm repo:check:<section>` runs one.
 * CI uses the same TypeScript implementation, so local and remote checks cannot
 * drift apart.
 */
import path from 'node:path';
import { loadRepoContext, SECTION_RUNNERS } from './checks';
import { REPO_CHECK_SECTION_KEYS, type RepoCheckResult, type RepoCheckSectionKey } from './types';

interface CliOptions {
  root: string;
  sections: RepoCheckSectionKey[];
  json: boolean;
}

function parseArgs(argv: string[]): CliOptions {
  let root = process.cwd();
  let sections: RepoCheckSectionKey[] = [...REPO_CHECK_SECTION_KEYS];
  let json = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? '';
    if (arg === '--json') {
      json = true;
      continue;
    }
    if (arg === '--root') {
      const value = argv[(index += 1)];
      if (!value) throw new Error('--root requires a directory path');
      root = path.resolve(value);
      continue;
    }
    if (arg.startsWith('--root=')) {
      root = path.resolve(arg.slice('--root='.length));
      continue;
    }
    if (arg === '--only' || arg === '--section') {
      const value = argv[(index += 1)];
      if (!value) throw new Error(`${arg} requires a comma-separated section list`);
      sections = parseSections(value);
      continue;
    }
    if (arg.startsWith('--only=') || arg.startsWith('--section=')) {
      sections = parseSections(arg.slice(arg.indexOf('=') + 1));
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: tsx scripts/repo-check/index.ts [--root <dir>] [--only paths,secrets,gitignore,markdown,health] [--json]',
      );
      process.exit(0);
    }
    throw new Error(`Unknown option: ${arg}`);
  }
  return { root, sections, json };
}

function parseSections(raw: string): RepoCheckSectionKey[] {
  const values = raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  for (const value of values) {
    if (!REPO_CHECK_SECTION_KEYS.includes(value as RepoCheckSectionKey)) {
      throw new Error(
        `Unknown section "${value}". Valid sections: ${REPO_CHECK_SECTION_KEYS.join(', ')}`,
      );
    }
  }
  if (values.length === 0) throw new Error('No sections selected');
  return [...new Set(values)] as RepoCheckSectionKey[];
}

function run(options: CliOptions): RepoCheckResult {
  const ctx = loadRepoContext(options.root);
  const sections = options.sections.map((key) => SECTION_RUNNERS[key](ctx));
  const findings = sections.flatMap((section) => section.findings);
  const failures = findings.filter((finding) => finding.severity === 'FAIL').length;
  const warnings = findings.filter((finding) => finding.severity === 'WARN').length;
  return { sections, failures, warnings, ok: failures === 0 };
}

let options: CliOptions;
try {
  options = parseArgs(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(2);
}

let result: RepoCheckResult;
try {
  result = run(options);
} catch (error) {
  console.error(
    'Repository check could not run:',
    error instanceof Error ? error.message : String(error),
  );
  process.exit(2);
}

if (options.json) {
  console.log(JSON.stringify(result, null, 2));
} else {
  for (const section of result.sections) {
    const failures = section.findings.filter((finding) => finding.severity === 'FAIL').length;
    const warnings = section.findings.filter((finding) => finding.severity === 'WARN').length;
    const status = failures > 0 ? 'FAIL' : warnings > 0 ? 'WARN' : 'PASS';
    console.log(`${status}  ${section.title} (scanned ${section.scanned})`);
    for (const finding of section.findings) {
      const location = finding.file
        ? `${finding.file}${finding.line ? `:${finding.line}` : ''}`
        : 'repository';
      console.log(`  ${finding.severity} ${location} - ${finding.message}`);
    }
  }
  const summaryStatus = result.failures > 0 ? 'FAIL' : result.warnings > 0 ? 'WARN' : 'PASS';
  console.log(
    `\nRESULT: ${summaryStatus} (failures=${result.failures}, warnings=${result.warnings})`,
  );
}
process.exit(result.ok ? 0 : 1);
