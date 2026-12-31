#!/usr/bin/env tsx
/**
 * Stage 3-D intake review CLI. Reads the editable local workbook, validates
 * it, diffs it against the formal snapshot and exports candidate changes only
 * after explicit human confirmation. It never writes the formal snapshot.
 *
 *   pnpm data:intake:validate -- [--workbook <path>]
 *   pnpm data:intake:diff     -- [--workbook <path>] [--snapshot <path>] [--out <local path>]
 *   pnpm data:intake:export   -- --confirm --reviewer <name> [--out <local path>]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCliArgs } from '../_shared/cli';
import { readIntakeWorkbook } from './workbook';
import {
  buildIntakeDiff,
  createCandidateExport,
  parseSnapshotForDiff,
  validateIntakeWorkbook,
} from './review';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const localRoot = path.join(rootDir, 'maintenance', 'local');
const defaultWorkbook = path.join(localRoot, 'bookstore-intake', '香港书店资料管理.xlsx');
const defaultSnapshot = path.join(rootDir, 'data', 'snapshots', 'bookstores.json');

function fail(message: string, code = 1): never {
  console.error(message);
  process.exit(code);
}

function relativeToRoot(filePath: string): string {
  return path.relative(rootDir, filePath).split(path.sep).join('/');
}

function assertLocalOutput(filePath: string): string {
  const resolved = path.resolve(filePath);
  const relative = path.relative(localRoot, resolved);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(
      `Refusing to write outside maintenance/local/: ${filePath} (formal snapshot and tracked paths are never written by intake tooling)`,
    );
  }
  return resolved;
}

async function main(): Promise<void> {
  let args;
  try {
    args = parseCliArgs(
      process.argv.slice(2),
      ['workbook', 'snapshot', 'out', 'reviewer'],
      ['confirm', 'help'],
    );
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
  if (args.flags.has('help') || args.positionals.length === 0) {
    console.log('Usage: pnpm data:intake:validate|diff|export -- [options]');
    console.log(
      '  --workbook <path>  default maintenance/local/bookstore-intake/香港书店资料管理.xlsx',
    );
    console.log('  --snapshot <path>  default data/snapshots/bookstores.json');
    console.log('  --out <path>       must be under maintenance/local/');
    console.log('  --confirm --reviewer <name>  required for export (human confirmation)');
    process.exit(args.flags.has('help') ? 0 : 2);
  }
  const command = args.positionals[0];
  const workbookPath = path.resolve(args.values.get('workbook') ?? defaultWorkbook);
  const snapshotPath = path.resolve(args.values.get('snapshot') ?? defaultSnapshot);
  if (!existsSync(workbookPath)) fail(`Workbook not found: ${workbookPath}`);
  let workbook;
  try {
    workbook = await readIntakeWorkbook(workbookPath);
  } catch (error) {
    fail(`Cannot read workbook: ${error instanceof Error ? error.message : String(error)}`);
  }

  if (command === 'validate') {
    const validation = validateIntakeWorkbook(workbook);
    console.log(
      JSON.stringify({ command, workbook: relativeToRoot(workbookPath), ...validation }, null, 2),
    );
    process.exit(validation.ok ? 0 : 1);
  }

  if (command !== 'diff' && command !== 'export') {
    fail(`Unknown intake command "${String(command)}"; use validate, diff or export`, 2);
  }
  if (!existsSync(snapshotPath)) fail(`Formal snapshot not found: ${snapshotPath}`);
  let snapshot;
  try {
    snapshot = parseSnapshotForDiff(JSON.parse(readFileSync(snapshotPath, 'utf8')));
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
  const validation = validateIntakeWorkbook(workbook);
  const diff = buildIntakeDiff(workbook, snapshot);

  if (command === 'diff') {
    const output = {
      command,
      workbook: relativeToRoot(workbookPath),
      snapshot: relativeToRoot(snapshotPath),
      validation: {
        ok: validation.ok,
        errorCount: validation.errorCount,
        warningCount: validation.warningCount,
      },
      diff,
    };
    const outArg = args.values.get('out');
    if (outArg) {
      let outPath: string;
      try {
        outPath = assertLocalOutput(outArg);
      } catch (error) {
        fail(error instanceof Error ? error.message : String(error), 2);
      }
      mkdirSync(path.dirname(outPath), { recursive: true });
      writeFileSync(outPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
      console.log(JSON.stringify({ ...output, out: relativeToRoot(outPath) }, null, 2));
    } else {
      console.log(JSON.stringify(output, null, 2));
    }
    process.exit(validation.ok ? 0 : 1);
  }

  // export
  const outArg = args.values.get('out');
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const requestedOut =
    outArg ??
    path.join(localRoot, 'bookstore-intake', 'exports', `candidate-changes-${timestamp}.json`);
  let outPath: string;
  try {
    outPath = assertLocalOutput(requestedOut);
    if (path.resolve(outPath) === path.resolve(snapshotPath)) {
      throw new Error('Refusing to overwrite the formal snapshot');
    }
    const candidateExport = createCandidateExport(workbook, validation, diff, {
      confirmed: args.flags.has('confirm'),
      reviewer: args.values.get('reviewer'),
      workbookPath: relativeToRoot(workbookPath),
    });
    mkdirSync(path.dirname(outPath), { recursive: true });
    writeFileSync(outPath, `${JSON.stringify(candidateExport, null, 2)}\n`, 'utf8');
    console.log(
      JSON.stringify(
        {
          command,
          out: relativeToRoot(outPath),
          candidate_count: candidateExport.candidates.length,
          human_confirmation: candidateExport.human_confirmation,
          not_exported: candidateExport.not_exported,
          formal_snapshot_modified: false,
          next_step:
            'Submit exported candidates through the reviewed Stage 2 GitHub PR flow; this tool never edits data/snapshots/bookstores.json.',
        },
        null,
        2,
      ),
    );
    process.exit(0);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error), 2);
  }
}

void main();
