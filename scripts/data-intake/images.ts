import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { IntakeMasterRow, ImageManifestEntry } from './types';

export const IMAGE_CATEGORIES = [
  'exterior',
  'interior',
  'signage',
  'books',
  'events',
  'other',
] as const;
export const UNASSIGNED_FOLDER = '_unassigned';

const EXT_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
};

export function ensureImageDirectories(imagesRoot: string, masters: IntakeMasterRow[]): string[] {
  mkdirSync(imagesRoot, { recursive: true });
  const created: string[] = [];
  const ensure = (dir: string): void => {
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
      created.push(path.relative(imagesRoot, dir) || '.');
    }
  };
  ensure(path.join(imagesRoot, UNASSIGNED_FOLDER));
  for (const master of masters) {
    if (master.entity_type === '相關場所（非書店）') continue;
    const folder = path.join(imagesRoot, master.image_folder);
    ensure(folder);
    for (const category of IMAGE_CATEGORIES) ensure(path.join(folder, category));
  }
  return created;
}

export interface ImageScanResult {
  root: string;
  entries: ImageManifestEntry[];
  duplicateHashGroups: Array<{ file_hash: string; files: string[] }>;
  ignoredFiles: string[];
}

function detectMime(filePath: string, buffer: Buffer): string {
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e) {
    return 'image/png';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (buffer.subarray(4, 12).toString('ascii').includes('ftypavif')) return 'image/avif';
  return EXT_MIME[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}

export function scanImageArchive(imagesRoot: string): ImageScanResult {
  const entries: ImageManifestEntry[] = [];
  const ignoredFiles: string[] = [];
  if (!existsSync(imagesRoot)) {
    return { root: imagesRoot, entries, duplicateHashGroups: [], ignoredFiles };
  }
  const folderNames = readdirSync(imagesRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  let seq = 0;
  for (const folder of folderNames) {
    let intakeId = '';
    if (/^HKBA-\d{6}__/.test(folder)) intakeId = folder.slice(0, 11);
    else if (folder === UNASSIGNED_FOLDER) intakeId = '';
    else continue;
    const folderPath = path.join(imagesRoot, folder);
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
          continue;
        }
        if (!entry.isFile()) continue;
        const relative = path.relative(imagesRoot, full).split(path.sep).join('/');
        if (entry.name.toLowerCase() === 'readme.md' || entry.name.startsWith('.')) {
          ignoredFiles.push(relative);
          continue;
        }
        const ext = path.extname(entry.name).toLowerCase();
        if (!EXT_MIME[ext]) {
          ignoredFiles.push(relative);
          continue;
        }
        const buffer = readFileSync(full);
        const stat = statSync(full);
        const hash = createHash('sha256').update(buffer).digest('hex');
        const category = path.basename(path.dirname(full));
        seq += 1;
        entries.push({
          image_id: `IMG-${String(seq).padStart(6, '0')}`,
          intake_id: intakeId,
          bookstore_id: '',
          file_path: relative,
          original_filename: entry.name,
          file_hash: `sha256:${hash}`,
          file_size: stat.size,
          mime_type: detectMime(full, buffer),
          image_category: IMAGE_CATEGORIES.includes(category as (typeof IMAGE_CATEGORIES)[number])
            ? category
            : 'other',
          source: '',
          photographer: '',
          collected_at: '',
          copyright_status: 'UNKNOWN',
          permission_status: 'UNKNOWN',
          review_status: 'PENDING',
          upload_status: 'NOT_UPLOADED',
          storage_path: '',
        });
      }
    };
    walk(folderPath);
  }
  entries.sort((a, b) => a.file_path.localeCompare(b.file_path));
  const byHash = new Map<string, string[]>();
  for (const entry of entries) {
    const list = byHash.get(entry.file_hash) ?? [];
    list.push(entry.file_path);
    byHash.set(entry.file_hash, list);
  }
  const duplicateHashGroups = [...byHash.entries()]
    .filter(([, files]) => files.length > 1)
    .map(([file_hash, files]) => ({ file_hash, files: files.sort() }));
  return { root: imagesRoot, entries, duplicateHashGroups, ignoredFiles };
}

export function writeImageManifest(imagesRoot: string, manifestPath: string): ImageScanResult {
  const result = scanImageArchive(imagesRoot);
  writeFileSync(
    manifestPath,
    `${JSON.stringify(
      {
        generated_at: new Date().toISOString(),
        root_label: 'maintenance/local/bookstore-images',
        image_count: result.entries.length,
        duplicate_hash_groups: result.duplicateHashGroups,
        ignored_files: result.ignoredFiles,
        images: result.entries,
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  return result;
}
