#!/usr/bin/env tsx
/**
 * Stage 3 GitHub JSON snapshot -> Supabase sync CLI.
 *
 *   pnpm data:sync:validate -- --env staging --commit <sha>
 *   pnpm data:sync:diff     -- --env local --commit <sha>
 *   pnpm data:sync:plan     -- --env staging --commit <sha>
 *   pnpm data:sync:execute  -- --env staging --commit <sha> [--plan-id <id>]
 *   pnpm data:sync:verify   -- --env staging --commit <sha>
 *   pnpm data:sync:status   -- --env staging
 *
 * The snapshot is read from the immutable Git blob `<commit>:<snapshot-path>`,
 * never from a mutable working-tree file. Production is rejected unless a
 * future stage explicitly enables it.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pg from 'pg';
import {
  diffSync,
  executeSync,
  getSyncStatus,
  validateSyncSnapshot,
  verifySync,
  type SyncMetaInput,
} from '@hkb/data-tools';
import { loadLocalEnv, parseCliArgs } from '../_shared/cli';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
loadLocalEnv(rootDir);

const COMMANDS = ['validate', 'diff', 'plan', 'execute', 'verify', 'status'] as const;
type Command = (typeof COMMANDS)[number];

function sanitize(message: string): string {
  return message.replace(/postgres(?:ql)?:\/\/[^\s'"`]+/gi, '[REDACTED_DATABASE_URL]');
}

function git(args: string[]): string {
  return execFileSync('git', ['-C', rootDir, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function gitIsAncestor(ancestor: string, descendant: string): boolean {
  const result = spawnSync(
    'git',
    ['-C', rootDir, 'merge-base', '--is-ancestor', ancestor, descendant],
    { stdio: 'ignore' },
  );
  return result.status === 0;
}

function resolveCommit(input: string | undefined): string {
  try {
    return git(['rev-parse', '--verify', `${input ?? 'HEAD'}^{commit}`]);
  } catch {
    throw new Error(`Cannot resolve git commit "${input ?? 'HEAD'}"`);
  }
}

function loadSnapshotAtCommit(commit: string, snapshotPath: string): unknown {
  let text: string;
  try {
    text = execFileSync('git', ['-C', rootDir, 'show', `${commit}:${snapshotPath}`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch {
    throw new Error(`Cannot read ${snapshotPath} at commit ${commit}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(
      `Snapshot at ${commit}:${snapshotPath} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function databaseUrlFromEnv(): string {
  const value = (process.env.SUPABASE_SYNC_DATABASE_URL ?? process.env.DATABASE_URL ?? '').trim();
  if (!value) {
    throw new Error(
      'DATABASE_URL is not set (use a protected environment secret; never commit it)',
    );
  }
  return value;
}

function printJson(value: unknown): void {
  console.log(JSON.stringify(value, null, 2));
}

async function main(): Promise<void> {
  let args;
  try {
    args = parseCliArgs(
      process.argv.slice(2),
      ['env', 'commit', 'snapshot-path', 'plan-id'],
      ['help'],
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  }
  if (args.flags.has('help') || args.positionals.length === 0) {
    console.log(
      `Usage: pnpm data:sync:<command> -- --env <local|staging> [--commit <sha>] [--snapshot-path <path>]`,
    );
    console.log(`Commands: ${COMMANDS.join(', ')}`);
    process.exit(args.flags.has('help') ? 0 : 2);
  }
  const command = args.positionals[0] as Command;
  if (!COMMANDS.includes(command)) {
    console.error(`Unknown sync command "${String(command)}"`);
    process.exit(2);
  }
  const environment = args.values.get('env') ?? 'local';
  if (environment === 'production' || (environment !== 'local' && environment !== 'staging')) {
    console.error(
      environment === 'production'
        ? 'Production sync is disabled in Stage 3 (only local/staging are allowed).'
        : `Unsupported environment "${environment}"`,
    );
    process.exit(2);
  }
  const snapshotPath = args.values.get('snapshot-path') ?? 'data/snapshots/bookstores.json';
  const commitInput = args.values.get('commit');

  try {
    if (command === 'status') {
      const pool = new pg.Pool({ connectionString: databaseUrlFromEnv() });
      try {
        const status = await getSyncStatus(pool, environment);
        printJson({ command, ...status });
      } finally {
        await pool.end();
      }
      return;
    }

    const commit = resolveCommit(commitInput);
    const snapshot = loadSnapshotAtCommit(commit, snapshotPath);
    const metaInput: SyncMetaInput = {
      gitCommitSha: commit,
      snapshotPath,
      targetEnvironment: environment,
    };

    if (command === 'validate') {
      const result = validateSyncSnapshot(snapshot, metaInput);
      printJson({
        command,
        valid: result.valid,
        environment,
        commit,
        snapshotPath,
        snapshotHash: result.meta?.snapshotHash ?? null,
        semanticHash: result.meta?.semanticHash ?? null,
        schemaVersion: result.meta?.schemaVersion ?? null,
        dataVersion: result.meta?.dataVersion ?? null,
        issues: result.issues,
      });
      process.exit(result.valid ? 0 : 1);
    }

    const pool = new pg.Pool({ connectionString: databaseUrlFromEnv() });
    try {
      if (command === 'diff' || command === 'plan') {
        const { validation, plan } = await diffSync(pool, snapshot, metaInput);
        if (!validation.valid) {
          printJson({ command, environment, commit, valid: false, issues: validation.issues });
          process.exit(1);
        }
        printJson({
          command,
          environment,
          commit,
          snapshotPath,
          valid: plan?.valid ?? false,
          plan,
        });
        process.exit(plan?.valid ? 0 : 2);
      }
      if (command === 'execute') {
        const result = await executeSync(pool, snapshot, metaInput, {
          expectedPlanId: args.values.get('plan-id'),
          isAncestor: gitIsAncestor,
        });
        printJson({ command, ...result });
        process.exit(result.status === 'SYNCED' || result.status === 'ALREADY_SYNCED' ? 0 : 2);
      }
      if (command === 'verify') {
        const result = await verifySync(pool, snapshot, metaInput);
        printJson({ command, environment, commit, snapshotPath, ...result });
        process.exit(result.ok ? 0 : 2);
      }
    } finally {
      await pool.end();
    }
  } catch (error) {
    console.error(sanitize(error instanceof Error ? error.message : String(error)));
    process.exitCode = 1;
  }
}

void main();
