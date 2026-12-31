#!/usr/bin/env tsx
/**
 * Build the local bookstore intake dataset, Excel workbook and image archive
 * folders from the read-only raw source directory. Nothing is written to the
 * formal snapshot or Git-tracked intake data; outputs stay under the ignored
 * maintenance/local directories.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractSourceDirectory } from './extract';
import { assembleIntakeDataset } from './assemble';
import { ensureImageDirectories, writeImageManifest } from './images';
import { readIntakeWorkbook, summarizeWorkbook, writeIntakeWorkbook } from './workbook';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  if (index >= 0) return process.argv[index + 1];
  const prefixed = process.argv.find((value) => value.startsWith(`--${name}=`));
  return prefixed ? prefixed.slice(name.length + 3) : undefined;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

async function main(): Promise<void> {
  const sourceDir = path.resolve(rootDir, arg('source') ?? path.join('..', 'sample', '香港书店'));
  const intakeDir = path.resolve(
    rootDir,
    arg('out-dir') ?? path.join('maintenance', 'local', 'bookstore-intake'),
  );
  const imagesDir = path.resolve(
    rootDir,
    arg('images-dir') ?? path.join('maintenance', 'local', 'bookstore-images'),
  );
  const transcriptionsPath = path.resolve(
    rootDir,
    arg('transcriptions') ??
      path.join('maintenance', 'local', 'bookstore-intake', 'source-transcriptions.json'),
  );
  if (!existsSync(sourceDir)) fail(`Source directory not found: ${sourceDir}`);
  if (!existsSync(transcriptionsPath)) {
    fail(`Screenshot transcription file not found: ${transcriptionsPath}`);
  }
  mkdirSync(intakeDir, { recursive: true });
  mkdirSync(imagesDir, { recursive: true });

  const extracted = extractSourceDirectory(sourceDir, transcriptionsPath);
  const dataset = assembleIntakeDataset(
    path.relative(rootDir, sourceDir).split(path.sep).join('/'),
    extracted,
  );
  const workbookPath = path.join(intakeDir, '香港书店资料管理.xlsx');
  await writeIntakeWorkbook(workbookPath, dataset);
  writeFileSync(
    path.join(intakeDir, 'dataset.json'),
    `${JSON.stringify(dataset, null, 2)}\n`,
    'utf8',
  );
  writeFileSync(
    path.join(intakeDir, 'source-inventory.json'),
    `${JSON.stringify(dataset.files, null, 2)}\n`,
    'utf8',
  );
  const createdDirs = ensureImageDirectories(imagesDir, dataset.masters);
  const imageManifest = writeImageManifest(imagesDir, path.join(intakeDir, 'image-manifest.json'));
  const readBack = await readIntakeWorkbook(workbookPath);
  const summary = {
    generated_at: dataset.generated_at,
    source_root: dataset.source_root_label,
    workbook: path.relative(rootDir, workbookPath).split(path.sep).join('/'),
    workbook_abs: workbookPath,
    workbook_sheets: summarizeWorkbook(dataset),
    readback: {
      masters: readBack.masters.length,
      sources: readBack.sources.length,
      duplicates: readBack.duplicates.length,
      changeLog: readBack.changeLog.length,
      submissionQueue: readBack.submissionQueue.length,
    },
    images_root_abs: imagesDir,
    image_folders_created: createdDirs.length,
    image_scan_count: imageManifest.entries.length,
    stats: dataset.stats,
  };
  writeFileSync(
    path.join(intakeDir, 'build-summary.json'),
    `${JSON.stringify(summary, null, 2)}\n`,
    'utf8',
  );
  console.log(
    JSON.stringify(
      { workbook: summary.workbook, stats: dataset.stats, readback: summary.readback },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
