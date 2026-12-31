import { existsSync } from 'node:fs';
import path from 'node:path';
import type { ValidationIssue } from '@hkb/shared';

export interface ParsedArgs {
  flags: Set<string>;
  values: Map<string, string>;
  positionals: string[];
}

/** Tiny dependency-free argument parser for the data CLI wrappers. */
export function parseCliArgs(
  argv: string[],
  valueFlags: readonly string[],
  booleanFlags: readonly string[],
): ParsedArgs {
  const flags = new Set<string>();
  const values = new Map<string, string>();
  const positionals: string[] = [];
  const valueSet = new Set(valueFlags);
  const booleanSet = new Set(booleanFlags);

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    // Some package managers (for example pnpm on Linux) forward the literal
    // `--` separator to the script; treat it as an end-of-options marker.
    if (arg === '--') continue;
    if (!arg.startsWith('--')) {
      positionals.push(arg);
      continue;
    }
    const equals = arg.indexOf('=');
    const name = equals === -1 ? arg.slice(2) : arg.slice(2, equals);
    if (booleanSet.has(name)) {
      flags.add(name);
      continue;
    }
    if (valueSet.has(name)) {
      const value = equals === -1 ? argv[(index += 1)] : arg.slice(equals + 1);
      if (value === undefined) {
        throw new Error(`Option --${name} requires a value`);
      }
      values.set(name, value);
      continue;
    }
    throw new Error(`Unknown option --${name}`);
  }

  return { flags, values, positionals };
}

/** Load .env.local then .env from the repository root if present. Existing env wins. */
export function loadLocalEnv(rootDir: string): void {
  for (const file of ['.env.local', '.env']) {
    const fullPath = path.join(rootDir, file);
    if (!existsSync(fullPath)) continue;
    try {
      process.loadEnvFile(fullPath);
    } catch {
      // Ignore malformed optional env files; required variables are checked by each CLI.
    }
  }
}

export function formatIssues(issues: ValidationIssue[]): string {
  return issues
    .map((issue) => `  - [${issue.code}]${issue.path ? ` ${issue.path}` : ''}: ${issue.message}`)
    .join('\n');
}

export function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
