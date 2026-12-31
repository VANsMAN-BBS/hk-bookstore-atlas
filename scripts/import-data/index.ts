#!/usr/bin/env tsx
/**
 * Preview or execute a controlled bulk import against PostgreSQL.
 *
 *   pnpm data:import -- --file data/imports/batch.csv
 *   pnpm data:import -- --file data/imports/batch.json --execute --confirm <plan_id>
 *
 * Preview is always the default. Execution requires the exact plan id printed
 * by a preview against the current database state. No environment variable or
 * connection string is ever printed.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pg from 'pg';
import {
  ImportPlanConflictError,
  ImportPlanMismatchError,
  ImportValidationError,
  executeImport,
  inferImportFormat,
  parseImportFile,
  previewImportAgainstDatabase,
  type ImportFormat,
} from '@hkb/data-tools';
import { fail, formatIssues, loadLocalEnv, parseCliArgs } from '../_shared/cli';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
loadLocalEnv(rootDir);

let args;
try {
  args = parseCliArgs(
    process.argv.slice(2),
    ['file', 'format', 'confirm', 'data-version'],
    ['execute', 'help'],
  );
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

if (args.flags.has('help')) {
  console.log(`Usage:
  pnpm data:import -- --file <path> [--format json|csv] [--data-version <v>]
      Preview + validate only. Prints a plan_id.

  pnpm data:import -- --file <path> [--format json|csv] [--data-version <v>] \\
      --execute --confirm <plan_id>
      Apply the exact previewed plan. Requires DATABASE_URL (server-only).

Rules:
  - Existing bookstores are updated only when both version and updated_at pins
    match the current database row.
  - The whole batch runs in one transaction; any conflict or SQL error rolls back.
`);
  process.exit(0);
}

const fileArg = args.values.get('file');
if (!fileArg) {
  fail('Missing --file <path>. Run with --help for usage.');
}
const formatArg = args.values.get('format') ?? inferImportFormat(fileArg);
if (formatArg !== 'json' && formatArg !== 'csv') {
  fail('--format must be "json" or "csv".');
}
const format: ImportFormat = formatArg;
const dataVersion = args.values.get('data-version') ?? null;
const execute = args.flags.has('execute');
const confirm = args.values.get('confirm') ?? null;

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  fail(
    'DATABASE_URL is not set. Add it to .env.local or the shell environment (server-only; never prefix with VITE_).',
  );
}

const filePath = path.resolve(process.cwd(), fileArg);
let text: string;
try {
  text = readFileSync(filePath, 'utf8');
} catch (error) {
  fail(`Cannot read ${filePath}: ${error instanceof Error ? error.message : String(error)}`);
}

const parsed = parseImportFile(text, format);
if (parsed.errors.length > 0 || !parsed.batch) {
  console.log(
    JSON.stringify(
      { mode: execute ? 'execute' : 'preview', valid: false, errors: parsed.errors },
      null,
      2,
    ),
  );
  fail(`\nImport input validation failed:\n${formatIssues(parsed.errors)}`);
}

const pool = new pg.Pool({ connectionString: databaseUrl });
try {
  const preview = await previewImportAgainstDatabase(pool, parsed.batch, {
    dataVersion: parsed.dataVersion ?? dataVersion,
  });

  if (!execute) {
    console.log(JSON.stringify({ mode: 'preview', ...preview }, null, 2));
    process.exitCode = preview.valid ? 0 : 2;
  } else {
    if (!preview.valid || !preview.plan) {
      console.log(JSON.stringify({ mode: 'execute', ...preview }, null, 2));
      process.exitCode = 2;
    } else if (!confirm) {
      fail(`--execute requires --confirm <plan_id>. Preview plan_id: ${preview.plan.plan_id}`);
    } else {
      try {
        const result = await executeImport(pool, parsed.batch, confirm, {
          dataVersion: parsed.dataVersion ?? dataVersion,
        });
        console.log(
          JSON.stringify(
            {
              mode: 'executed',
              plan_id: result.plan_id,
              data_version: parsed.dataVersion ?? dataVersion,
              source_fingerprint: preview.plan.source_fingerprint,
              applied: result.applied,
              bookstores: result.bookstores,
            },
            null,
            2,
          ),
        );
      } catch (error) {
        if (error instanceof ImportPlanMismatchError) {
          console.log(
            JSON.stringify(
              {
                mode: 'execute',
                valid: false,
                error: 'PLAN_MISMATCH',
                message: error.message,
                confirmed_plan_id: error.confirmedPlanId,
                current_plan_id: error.actualPlanId,
              },
              null,
              2,
            ),
          );
          process.exitCode = 2;
        } else if (error instanceof ImportPlanConflictError) {
          console.log(
            JSON.stringify(
              { mode: 'execute', valid: false, error: 'CONFLICT', conflicts: error.plan.conflicts },
              null,
              2,
            ),
          );
          process.exitCode = 2;
        } else if (error instanceof ImportValidationError) {
          console.log(
            JSON.stringify(
              { mode: 'execute', valid: false, error: 'VALIDATION', errors: error.errors },
              null,
              2,
            ),
          );
          process.exitCode = 2;
        } else {
          throw error;
        }
      }
    }
  }
} catch (error) {
  // Database errors are intentionally surfaced without echoing credentials.
  console.error(
    `Import failed: ${error instanceof Error ? error.message : 'unknown database error'}`,
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
