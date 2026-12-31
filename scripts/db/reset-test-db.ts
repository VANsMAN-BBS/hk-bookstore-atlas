/**
 * Reset the local test database and apply the Supabase-compatible test
 * bootstrap plus every project migration, unmodified, in filename order.
 *
 * Default target: postgresql://postgres:postgres@127.0.0.1:55432/atlas_test
 * Override with TEST_DATABASE_URL. Refuses to run against a remote host unless
 * HKB_ALLOW_REMOTE_TEST_DB=1 is explicitly set, because it drops schemas.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pg from 'pg';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// Load local env files if present (never required).
for (const file of ['.env.local', '.env']) {
  const fullPath = path.join(rootDir, file);
  if (existsSync(fullPath)) {
    try {
      process.loadEnvFile(fullPath);
    } catch {
      // Ignore malformed optional env files here; tests will surface config errors.
    }
  }
}

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:55432/atlas_test';

const parsed = new URL(databaseUrl);
const isLocal = ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(parsed.hostname);
if (!isLocal && process.env.HKB_ALLOW_REMOTE_TEST_DB !== '1') {
  console.error(
    `Refusing to reset non-local database host "${parsed.hostname}". Set HKB_ALLOW_REMOTE_TEST_DB=1 only for an explicitly disposable test database.`,
  );
  process.exit(1);
}

const bootstrapPath = path.join(rootDir, 'tests', 'database', 'supabase-bootstrap.sql');
const migrationsDir = path.join(rootDir, 'supabase', 'migrations');
const migrationFiles = readdirSync(migrationsDir)
  .filter((file) => file.endsWith('.sql'))
  .sort();

const client = new pg.Client({ connectionString: databaseUrl });
await client.connect();
try {
  await client.query('begin');
  await client.query('drop schema if exists private cascade');
  await client.query('drop schema if exists public cascade');
  await client.query('drop schema if exists auth cascade');
  await client.query('drop schema if exists storage cascade');
  await client.query('create schema public');
  await client.query('commit');

  await client.query('begin');
  await client.query(readFileSync(bootstrapPath, 'utf8'));
  for (const file of migrationFiles) {
    try {
      await client.query(readFileSync(path.join(migrationsDir, file), 'utf8'));
      console.log(`applied ${file}`);
    } catch (error) {
      console.error(`migration failed: ${file}`);
      throw error;
    }
  }
  await client.query('commit');
  console.log(
    `Test database reset complete (${migrationFiles.length} migrations) at ${parsed.hostname}:${parsed.port || '5432'}${parsed.pathname}.`,
  );
} catch (error) {
  await client.query('rollback').catch(() => undefined);
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await client.end();
}
