import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import type { ErrorObject, ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';
import type { ValidationIssue } from '@hkb/shared';

export const SNAPSHOT_SCHEMA_ID =
  'https://hk-bookstore-atlas.example/schemas/bookstore.schema.json';
export const IMPORT_SCHEMA_ID = 'https://hk-bookstore-atlas.example/schemas/import.schema.json';

export const SCHEMA_PATHS = {
  snapshot: new URL('../../../data/schemas/bookstore.schema.json', import.meta.url),
  import: new URL('../../../data/schemas/import.schema.json', import.meta.url),
} as const;

let snapshotValidator: ValidateFunction | undefined;
let importValidator: ValidateFunction | undefined;

function buildValidators(): { snapshot: ValidateFunction; importBatch: ValidateFunction } {
  if (snapshotValidator && importValidator) {
    return { snapshot: snapshotValidator, importBatch: importValidator };
  }

  const ajv = new Ajv2020({
    allErrors: true,
    strict: false,
    validateFormats: true,
  });
  addFormats(ajv);

  const snapshotSchema = JSON.parse(readFileSync(SCHEMA_PATHS.snapshot, 'utf8')) as Record<
    string,
    unknown
  >;
  const importSchema = JSON.parse(readFileSync(SCHEMA_PATHS.import, 'utf8')) as Record<
    string,
    unknown
  >;

  ajv.addSchema(snapshotSchema);
  ajv.addSchema(importSchema);

  const compiledSnapshot = ajv.getSchema(SNAPSHOT_SCHEMA_ID);
  const compiledImport = ajv.getSchema(IMPORT_SCHEMA_ID);
  if (!compiledSnapshot || !compiledImport) {
    throw new Error('Failed to compile JSON schemas');
  }
  snapshotValidator = compiledSnapshot;
  importValidator = compiledImport;
  return { snapshot: snapshotValidator, importBatch: importValidator };
}

function instancePathToPath(instancePath: string): string {
  if (!instancePath) {
    return '(root)';
  }
  return instancePath
    .split('/')
    .filter(Boolean)
    .map((segment) => segment.replace(/~1/g, '/').replace(/~0/g, '~'))
    .join('.');
}

function ajvErrorToIssue(error: ErrorObject): ValidationIssue {
  let message = error.message ?? 'Schema validation failed';
  const params = error.params as Record<string, unknown>;
  if (error.keyword === 'additionalProperties' && typeof params.additionalProperty === 'string') {
    message += `: ${params.additionalProperty}`;
  } else if (error.keyword === 'enum' && Array.isArray(params.allowedValues)) {
    message += `: ${JSON.stringify(params.allowedValues)}`;
  }
  return {
    code: `SCHEMA_${error.keyword.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`,
    message,
    path: `${instancePathToPath(error.instancePath)}${error.keyword === 'required' && typeof params.missingProperty === 'string' ? `.${params.missingProperty}` : ''}`,
  };
}

export function validateAgainstSnapshotSchema(input: unknown): ValidationIssue[] {
  const { snapshot } = buildValidators();
  if (snapshot(input)) {
    return [];
  }
  return (snapshot.errors ?? []).map(ajvErrorToIssue);
}

export function validateAgainstImportSchema(input: unknown): ValidationIssue[] {
  const { importBatch } = buildValidators();
  if (importBatch(input)) {
    return [];
  }
  return (importBatch.errors ?? []).map(ajvErrorToIssue);
}
