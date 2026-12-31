#!/usr/bin/env tsx
/**
 * Validate the repository's formal snapshot, controlled dictionaries, or any
 * supplied JSON (snapshot / import batch) or mapped CSV file.
 *
 *   pnpm validate:data
 *   pnpm validate:data -- --file data/imports/batch.csv
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  csvToImportBatch,
  parseImportJson,
  validateImportBatchData,
  validateSnapshotData,
} from '@hkb/data-tools';
import { fail, formatIssues, parseCliArgs } from '../_shared/cli';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function validateDictionaries(): string[] {
  const problems: string[] = [];
  const check = (name: string, expect: (value: unknown) => boolean): void => {
    try {
      const value: unknown = JSON.parse(
        readFileSync(path.join(rootDir, 'data', 'dictionaries', name), 'utf8'),
      );
      if (!expect(value)) problems.push(`data/dictionaries/${name}: unexpected structure`);
    } catch (error) {
      problems.push(
        `data/dictionaries/${name}: ${error instanceof Error ? error.message : 'unreadable'}`,
      );
    }
  };
  check('districts.json', (value) => {
    const items = (value as { items?: unknown[] } | null)?.items;
    return Array.isArray(items) && items.length === 18;
  });
  check('categories.json', (value) => {
    const items = (value as { items?: unknown[] } | null)?.items;
    return Array.isArray(items) && items.length === 13;
  });
  check('statuses.json', (value) => {
    const items = (value as { items?: Record<string, unknown> } | null)?.items;
    return Boolean(items && Array.isArray(items.bookstore_statuses));
  });
  return problems;
}

let args;
try {
  args = parseCliArgs(process.argv.slice(2), ['file'], ['help']);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

if (args.flags.has('help')) {
  console.log(`Usage:
  pnpm validate:data [-- --file <snapshot.json|import.json|import.csv>]

Without --file, validates:
  - data/snapshots/bookstores.json against data/schemas/bookstore.schema.json
  - content hash, cross-references, opening-hour rules and duplicate slugs
  - the three controlled dictionary files
`);
  process.exit(0);
}

const dictionaryProblems = validateDictionaries();
const fileArg = args.values.get('file');

if (!fileArg) {
  if (dictionaryProblems.length > 0) {
    fail(`Dictionary validation failed:\n${dictionaryProblems.map((p) => `  - ${p}`).join('\n')}`);
  }
  const snapshotPath = path.join(rootDir, 'data', 'snapshots', 'bookstores.json');
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(snapshotPath, 'utf8'));
  } catch (error) {
    fail(
      `Cannot parse data/snapshots/bookstores.json: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const result = validateSnapshotData(parsed);
  if (!result.valid) {
    fail(`Snapshot validation failed:\n${formatIssues(result.issues)}`);
  }
  const meta = parsed as { schema_version: string; data_version: string; bookstores: unknown[] };
  console.log(
    `Snapshot OK: ${meta.bookstores.length} bookstore(s) · schema ${meta.schema_version} · data ${meta.data_version}`,
  );
  console.log('Dictionaries OK: 18 districts · 13 categories · statuses');
  process.exit(0);
}

const filePath = path.resolve(process.cwd(), fileArg);
let text: string;
try {
  text = readFileSync(filePath, 'utf8');
} catch (error) {
  fail(`Cannot read ${filePath}: ${error instanceof Error ? error.message : String(error)}`);
}

if (filePath.toLowerCase().endsWith('.csv')) {
  const csv = csvToImportBatch(text, { source: path.basename(filePath) });
  const batchErrors = csv.batch ? validateImportBatchData(csv.batch).issues : [];
  const seen = new Set<string>();
  const issues = [...csv.errors, ...batchErrors].filter((issue) => {
    const key = `${issue.code}|${issue.path ?? ''}|${issue.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (issues.length > 0 || !csv.batch) {
    fail(`CSV validation failed (${filePath}):\n${formatIssues(issues)}`);
  }
  console.log(
    `CSV import OK: ${csv.batch.records.length} bookstore(s) from ${csv.batch.records.reduce((sum, record) => sum + record.locations.length, 0)} row(s)`,
  );
  process.exit(0);
}

const jsonResult = parseImportJson(text);
if (jsonResult.errors.length > 0 || !jsonResult.batch) {
  fail(`Import JSON validation failed (${filePath}):\n${formatIssues(jsonResult.errors)}`);
}
console.log(
  `Import JSON OK: ${jsonResult.batch.records.length} bookstore record(s)${jsonResult.dataVersion ? ` · data ${jsonResult.dataVersion}` : ''}`,
);
