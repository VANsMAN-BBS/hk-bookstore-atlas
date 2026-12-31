import type { ImportBatch, ValidationIssue } from '@hkb/shared';
import { csvToImportBatch } from './csv';
import { snapshotToImportBatch, validateImportBatchData, validateSnapshotData } from './validate';

export type ImportFormat = 'json' | 'csv';

export interface ParsedImportFile {
  batch: ImportBatch | null;
  dataVersion: string | null;
  errors: ValidationIssue[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function dedupeIssues(issues: ValidationIssue[]): ValidationIssue[] {
  const seen = new Set<string>();
  return issues.filter((issue) => {
    const key = `${issue.code}|${issue.path ?? ''}|${issue.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Accepts either a canonical snapshot JSON (the `bookstores` form produced by
 * export-data) or an import batch (the `records` form described by
 * import.schema.json). Snapshot JSON is fully validated before conversion so
 * tampered/invalid evidence cannot silently become an import.
 */
export function parseImportJson(text: string): ParsedImportFile {
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch (error) {
    return {
      batch: null,
      dataVersion: null,
      errors: [
        {
          code: 'INVALID_JSON',
          message: error instanceof Error ? error.message : 'File is not valid JSON',
        },
      ],
    };
  }

  if (!isRecord(root)) {
    return {
      batch: null,
      dataVersion: null,
      errors: [{ code: 'UNRECOGNIZED_IMPORT_JSON', message: 'JSON root must be an object' }],
    };
  }

  if (Array.isArray(root.bookstores)) {
    const snapshotValidation = validateSnapshotData(root);
    if (!snapshotValidation.valid) {
      return { batch: null, dataVersion: null, errors: snapshotValidation.issues };
    }
    const batch = snapshotToImportBatch(
      root as unknown as { schema_version: string; data_version?: string; bookstores: unknown[] },
    );
    const validation = validateImportBatchData(batch);
    return {
      batch,
      dataVersion: typeof root.data_version === 'string' ? root.data_version : null,
      errors: validation.issues,
    };
  }

  if (Array.isArray(root.records)) {
    const batch = root as unknown as ImportBatch;
    const validation = validateImportBatchData(root);
    return { batch, dataVersion: null, errors: validation.issues };
  }

  return {
    batch: null,
    dataVersion: null,
    errors: [
      {
        code: 'UNRECOGNIZED_IMPORT_JSON',
        message:
          'JSON must contain either a "bookstores" snapshot array or a "records" import array',
      },
    ],
  };
}

export function inferImportFormat(filePath: string): ImportFormat {
  return filePath.toLowerCase().endsWith('.csv') ? 'csv' : 'json';
}

export function parseImportFile(text: string, format: ImportFormat): ParsedImportFile {
  if (format === 'json') {
    return parseImportJson(text);
  }
  const csvResult = csvToImportBatch(text);
  if (!csvResult.batch) {
    return {
      batch: null,
      dataVersion: null,
      errors: dedupeIssues(csvResult.errors),
    };
  }
  const validation = validateImportBatchData(csvResult.batch);
  return {
    batch: csvResult.batch,
    dataVersion: null,
    errors: dedupeIssues([...csvResult.errors, ...validation.issues]),
  };
}
