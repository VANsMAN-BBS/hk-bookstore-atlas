#!/usr/bin/env tsx
/**
 * Export approved formal data from PostgreSQL into the canonical snapshot
 * (JSON by default) or the mapped CSV form.
 *
 *   pnpm data:export -- --out data/snapshots/bookstores.json --data-version 2026.12.31.0
 *   pnpm data:export -- --format csv --out data/imports/current.csv
 *
 * Requires DATABASE_URL (server-only). Pending/unapproved images and all
 * community-review records never appear in the snapshot.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pg from 'pg';
import { exportSnapshot, snapshotToCsv } from '@hkb/data-tools';
import { fail, loadLocalEnv, parseCliArgs } from '../_shared/cli';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
loadLocalEnv(rootDir);

let args;
try {
  args = parseCliArgs(process.argv.slice(2), ['out', 'format', 'data-version'], ['help']);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

if (args.flags.has('help')) {
  console.log(`Usage:
  pnpm data:export -- [--out <file|->] [--format json|csv] [--data-version <v>]

Defaults:
  --out data/snapshots/bookstores.json
  --format json
  --data-version <current UTC date as YYYY.MM.DD>

Requires DATABASE_URL (server-only). JSON snapshots include schema_version,
data_version, generated_at, generator, content_hash and validated bookstores.
`);
  process.exit(0);
}

const format = args.values.get('format') ?? 'json';
if (format !== 'json' && format !== 'csv') {
  fail('--format must be "json" or "csv".');
}
const outArg = args.values.get('out') ?? 'data/snapshots/bookstores.json';
const dataVersion = args.values.get('data-version');
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  fail(
    'DATABASE_URL is not set. Add it to .env.local or the shell environment (server-only; never prefix with VITE_).',
  );
}

const pool = new pg.Pool({ connectionString: databaseUrl });
try {
  const snapshot = await exportSnapshot(pool, dataVersion ? { dataVersion } : {});
  const output =
    format === 'csv' ? snapshotToCsv(snapshot) : `${JSON.stringify(snapshot, null, 2)}\n`;

  if (outArg === '-') {
    process.stdout.write(output);
    console.error(
      `Exported ${snapshot.bookstores.length} bookstore(s) · schema ${snapshot.schema_version} · data ${snapshot.data_version}`,
    );
  } else {
    const outPath = path.resolve(process.cwd(), outArg);
    mkdirSync(path.dirname(outPath), { recursive: true });
    writeFileSync(outPath, output, 'utf8');
    console.log(
      `Exported ${snapshot.bookstores.length} bookstore(s) · schema ${snapshot.schema_version} · data ${snapshot.data_version} → ${path.relative(process.cwd(), outPath)}`,
    );
  }
} catch (error) {
  console.error(
    `Export failed: ${error instanceof Error ? error.message : 'unknown database error'}`,
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
