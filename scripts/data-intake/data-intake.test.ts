import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { afterAll, describe, expect, it } from 'vitest';
import type { SourceRecordInput, SourceFileInventoryRow, IntakeDataset } from './types';
import type { ExtractedSourceData } from './extract';
import { assembleIntakeDataset } from './assemble';
import {
  bigramDice,
  normalizeOperatingStatusFromText,
  parseRegionFromName,
  resolveDistrict,
  toTraditional,
} from './normalize';
import { parseNameFeatures } from './normalize';
import {
  ensureImageDirectories,
  scanImageArchive,
  UNASSIGNED_FOLDER,
  writeImageManifest,
} from './images';
import { buildIntakeDiff, createCandidateExport, validateIntakeWorkbook } from './review';
import { readIntakeWorkbook, summarizeWorkbook, writeIntakeWorkbook } from './workbook';
import { makeBookstore, makeSnapshot } from '../../packages/data-tools/tests/fixtures';
import { parseCliArgs } from '../_shared/cli';

const tempDirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'hkb-intake-test-'));
  tempDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

const FILES: SourceFileInventoryRow[] = [
  {
    source_file_id: 'SRC-001',
    file_path: 'synthetic/source.txt',
    file_name: 'synthetic.txt',
    file_type: 'txt',
    file_size: 0,
    encoding: 'utf-8',
    extracted_items: 0,
    parse_status: 'parsed',
    notes: '',
  },
];

function record(overrides: Partial<SourceRecordInput>): SourceRecordInput {
  return {
    source_file_id: 'SRC-001',
    source_file: 'synthetic.txt',
    source_type: 'personal_text',
    original_name: '測試書店',
    extracted_text: '測試書店 書店',
    source_context: 'synthetic',
    district: 'WAN_CHAI',
    region_text: '灣仔',
    ...overrides,
  };
}

function syntheticDataset(records: SourceRecordInput[]): IntakeDataset {
  const extracted: ExtractedSourceData = { files: FILES, records };
  return assembleIntakeDataset('synthetic', extracted, new Date('2027-01-01T00:00:00.000Z'));
}

function makeReady(dataset: IntakeDataset, index = 0): IntakeDataset {
  const master = dataset.masters[index]!;
  master.verification_status = 'VERIFIED';
  master.submission_status = 'READY_FOR_INTAKE';
  master.district = 'WAN_CHAI';
  master.address = '香港灣仔測試路 1 號';
  master.category = 'INDEPENDENT';
  master.latitude = '22.278';
  master.longitude = '114.173';
  master.operating_status = 'OPEN';
  master.last_verified_at = '2027-01-01T00:00:00.000Z';
  master.duplicate_status = 'DISTINCT_BRANCH';
  master.entity_type = '獨立書店';
  const queue = dataset.submissionQueue.find((row) => row.intake_id === master.intake_id);
  if (queue) queue.readiness_status = 'READY_FOR_SUBMISSION';
  return dataset;
}

describe('intake normalization and extraction helpers', () => {
  it('parses CLI arguments even when a literal -- separator is forwarded', () => {
    const args = parseCliArgs(
      ['validate', '--', '--env', 'staging', '--commit', 'abc', '--confirm'],
      ['env', 'commit'],
      ['confirm'],
    );
    expect(args.positionals).toEqual(['validate']);
    expect(args.values.get('env')).toBe('staging');
    expect(args.values.get('commit')).toBe('abc');
    expect(args.flags.has('confirm')).toBe(true);
  });

  it('maps simplified Chinese and regions to traditional/district codes', () => {
    expect(toTraditional('湾仔书店')).toBe('灣仔書店');
    expect(resolveDistrict('湾仔')).toBe('WAN_CHAI');
    expect(resolveDistrict('中上环')).toBe('CENTRAL_AND_WESTERN');
    expect(resolveDistrict('鲗鱼涌')).toBe('EASTERN');
    expect(parseRegionFromName('精神书局（湾仔）')).toMatchObject({
      name: '精神書局',
      region: 'WAN_CHAI',
    });
  });

  it('preserves full mixed-language display names and detects status text', () => {
    const features = parseNameFeatures('本漏れ日无人书店');
    expect(features.zhFull).toBe('本漏れ日無人書店');
    expect(normalizeOperatingStatusFromText('已結業', 'personal_text').status).toBe(
      'PERMANENTLY_CLOSED',
    );
    expect(normalizeOperatingStatusFromText('營業中', 'personal_text').status).toBe('OPEN');
    expect(bigramDice('精神書局', '精神書局')).toBe(1);
  });
});

describe('intake deduplication', () => {
  it('merges exact same-name same-district records across sources and keeps raw records', () => {
    const dataset = syntheticDataset([
      record({ source_file_id: 'SRC-001', original_name: '測試書店', district: 'WAN_CHAI' }),
      record({ source_file_id: 'SRC-001', original_name: '測試書店', district: 'WAN_CHAI' }),
      record({
        source_file_id: 'SRC-001',
        original_name: '另一測試書店',
        district: 'SHA_TIN',
        region_text: '沙田',
      }),
    ]);
    expect(dataset.rawRecords).toHaveLength(3);
    expect(dataset.sources).toHaveLength(3);
    const merged = dataset.masters.find((master) => master.name_zh === '測試書店');
    expect(merged?.source_count).toBe(2);
    expect(dataset.duplicates.some((pair) => pair.candidate_status === 'LIKELY_DUPLICATE')).toBe(
      true,
    );
  });

  it('keeps an ambiguous regionless record separate from a known-region record during exact and fuzzy matching', () => {
    const dataset = syntheticDataset([
      record({ original_name: '精神書局', district: 'WAN_CHAI', region_text: '灣仔' }),
      record({ original_name: '精神書局', district: null, region_text: null }),
    ]);
    expect(dataset.masters).toHaveLength(2);
    expect(dataset.masters.every((master) => master.name_zh === '精神書局')).toBe(true);
    expect(dataset.duplicates.some((pair) => pair.candidate_status === 'UNRESOLVED')).toBe(true);
  });
});

describe('Excel workbook and image archive tooling', () => {
  it('writes and reads back a real editable workbook with required sheets, validation and filters', async () => {
    const dataset = syntheticDataset([
      record({ original_name: '測試書店', district: 'WAN_CHAI' }),
      record({ original_name: '另一書店', district: 'SHA_TIN', region_text: '沙田' }),
    ]);
    const dir = tempDir();
    const file = path.join(dir, '香港书店资料管理.xlsx');
    await writeIntakeWorkbook(file, dataset);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(file);
    expect(wb.worksheets.map((ws) => ws.name)).toEqual([
      'Master',
      'Sources',
      'Duplicates',
      'Data Dictionary',
      'Change Log',
      'Submission Queue',
    ]);
    const master = wb.getWorksheet('Master')!;
    expect(master.views[0]?.state).toBe('frozen');
    expect(master.autoFilter).toBeTruthy();
    const validations = (
      master as unknown as { dataValidations: { model: Record<string, unknown> } }
    ).dataValidations;
    expect(Object.keys(validations.model).length).toBeGreaterThan(5);
    expect(wb.getWorksheet('Master')!.getRow(1).getCell(1).value).toBe('intake_id');

    const read = await readIntakeWorkbook(file);
    expect(read.masters).toHaveLength(dataset.masters.length);
    expect(read.masters[0]).toMatchObject({
      intake_id: dataset.masters[0]!.intake_id,
      name_zh: dataset.masters[0]!.name_zh,
    });
    expect(read.sources).toHaveLength(dataset.sources.length);
    expect(read.duplicates).toHaveLength(dataset.duplicates.length);
    expect(read.submissionQueue).toHaveLength(dataset.submissionQueue.length);
    expect(read.changeLog).toHaveLength(dataset.changeLog.length);
    expect(summarizeWorkbook(dataset).masters).toBe(dataset.masters.length);

    const validation = validateIntakeWorkbook(read);
    expect(validation.ok).toBe(true);
    expect(validation.errorCount).toBe(0);
  });

  it('validates invalid workbook rows and reports errors', async () => {
    const dataset = syntheticDataset([record({ original_name: '測試書店' })]);
    dataset.masters[0]!.latitude = '999';
    dataset.masters[0]!.verification_status = 'MAYBE';
    const dir = tempDir();
    const file = path.join(dir, 'invalid.xlsx');
    await writeIntakeWorkbook(file, dataset);
    const validation = validateIntakeWorkbook(await readIntakeWorkbook(file));
    expect(validation.ok).toBe(false);
    expect(validation.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(['INVALID_LATITUDE', 'INVALID_VERIFICATION_STATUS']),
    );
  });

  it('creates per-bookstore image folders and detects duplicate image hashes', () => {
    const dataset = syntheticDataset([record({ original_name: '測試書店' })]);
    const dir = tempDir();
    const created = ensureImageDirectories(dir, dataset.masters);
    expect(created.length).toBeGreaterThan(0);
    const folder = path.join(dir, dataset.masters[0]!.image_folder, 'exterior');
    expect(existsSync(path.join(dir, UNASSIGNED_FOLDER))).toBe(true);
    expect(statSync(path.join(dir, UNASSIGNED_FOLDER)).isDirectory()).toBe(true);
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
    writeFileSync(path.join(folder, 'front.jpg'), jpg);
    writeFileSync(path.join(dir, UNASSIGNED_FOLDER, 'copy.jpg'), jpg);
    writeFileSync(path.join(dir, UNASSIGNED_FOLDER, 'README.md'), 'notes');
    const scan = scanImageArchive(dir);
    expect(scan.entries).toHaveLength(2);
    expect(scan.ignoredFiles).toHaveLength(1);
    expect(scan.duplicateHashGroups).toHaveLength(1);
    expect(scan.entries[0]?.file_hash).toBe(
      `sha256:${createHash('sha256').update(jpg).digest('hex')}`,
    );
    const manifestPath = path.join(dir, 'image-manifest.json');
    writeImageManifest(dir, manifestPath);
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    expect(manifest.images).toHaveLength(2);
    expect(manifest.duplicate_hash_groups).toHaveLength(1);
  });
});

describe('intake validation, diff and confirmed candidate export', () => {
  it('gates readiness on verification and produces create/update/relocate plans against the formal snapshot', async () => {
    const raw = syntheticDataset([
      record({ original_name: '測試書店', original_address: '香港灣仔測試路 1 號' }),
    ]);
    const unverified = await readIntakeWorkbook(await writeAndRead(raw, 'unverified.xlsx'));
    const empty = makeSnapshot([]);
    const blockedDiff = buildIntakeDiff(unverified, empty);
    expect(blockedDiff.summary.eligible).toBe(0);
    expect(blockedDiff.candidates[0]?.blockers).toContain('UNVERIFIED');
    expect(blockedDiff.candidates[0]?.eligible_for_export).toBe(false);

    const ready = makeReady(raw);
    const workbook = await readIntakeWorkbook(await writeAndRead(ready, 'ready.xlsx'));
    const validation = validateIntakeWorkbook(workbook);
    expect(validation.ok).toBe(true);
    const createDiff = buildIntakeDiff(workbook, empty);
    expect(createDiff.summary.eligible).toBe(1);
    expect(createDiff.candidates[0]).toMatchObject({
      action: 'CREATE_NEW',
      eligible_for_export: true,
    });

    // Build a real snapshot store via the shared fixture helper.
    const fixtureStore = makeBookstore({
      id: '11111111-1111-4111-8111-111111111111',
      slug: 'test-bookshop',
      name_zh: '測試書店',
      name_en: null,
      images: [],
    });
    const withStore = makeSnapshot([fixtureStore]);
    const unlinked = buildIntakeDiff(workbook, withStore);
    expect(unlinked.candidates[0]?.blockers).toContain(
      'POSSIBLE_DUPLICATE_OF_11111111-1111-4111-8111-111111111111',
    );

    const linked = syntheticDataset([record({ original_name: '測試書店' })]);
    const linkedReady = makeReady(linked);
    linkedReady.masters[0]!.bookstore_id = fixtureStore.id;
    linkedReady.masters[0]!.name_zh = '測試書店（已更新）';
    linkedReady.masters[0]!.latitude = '22.279';
    const linkedWorkbook = await readIntakeWorkbook(await writeAndRead(linkedReady, 'linked.xlsx'));
    const updateDiff = buildIntakeDiff(linkedWorkbook, withStore);
    expect(updateDiff.candidates[0]?.action).toBe('RELOCATE');
    expect(updateDiff.candidates[0]?.eligible_for_export).toBe(true);
    expect(updateDiff.candidates[0]?.changes.map((change) => change.path)).toEqual(
      expect.arrayContaining(['name_zh', 'primary_location.latitude']),
    );
  });

  it('requires explicit human confirmation and never exports when validation fails', async () => {
    const ready = makeReady(syntheticDataset([record({ original_name: '測試書店' })]));
    const file = await writeAndRead(ready, 'export.xlsx');
    const workbook = await readIntakeWorkbook(file);
    const validation = validateIntakeWorkbook(workbook);
    const diff = buildIntakeDiff(workbook, makeSnapshot([]));
    const options = { workbookPath: 'maintenance/local/bookstore-intake/test.xlsx' };
    expect(() =>
      createCandidateExport(workbook, validation, diff, {
        ...options,
        confirmed: false,
        reviewer: 'tester',
      }),
    ).toThrow(/confirmation/i);
    expect(() =>
      createCandidateExport(workbook, validation, diff, { ...options, confirmed: true }),
    ).toThrow(/reviewer/i);
    const exported = createCandidateExport(workbook, validation, diff, {
      ...options,
      confirmed: true,
      reviewer: 'tester',
    });
    expect(exported.formal_snapshot_modified).toBe(false);
    expect(exported.candidates).toHaveLength(1);
    expect(exported.candidates[0]?.action).toBe('CREATE_NEW');

    const invalid = { ...validation, ok: false, errorCount: 1 };
    expect(() =>
      createCandidateExport(workbook, invalid, diff, {
        ...options,
        confirmed: true,
        reviewer: 'tester',
      }),
    ).toThrow(/validation failed/i);
  });
});

async function writeAndRead(dataset: IntakeDataset, name: string): Promise<string> {
  const dir = tempDir();
  const file = path.join(dir, name);
  await writeIntakeWorkbook(file, dataset);
  return file;
}
