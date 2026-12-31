import { createHash } from 'node:crypto';

/**
 * Deterministic JSON serialization: object keys are sorted recursively, arrays
 * retain their order, and undefined object properties are omitted (matching
 * JSON.stringify). Used for snapshot hashes and import plan fingerprints.
 */
export function canonicalStringify(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sortValue(item));
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      if (record[key] !== undefined) {
        sorted[key] = sortValue(record[key]);
      }
    }
    return sorted;
  }
  return value;
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function sha256Tagged(value: string): string {
  return `sha256:${sha256Hex(value)}`;
}
