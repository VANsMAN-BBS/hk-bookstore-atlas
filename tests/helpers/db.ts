import { randomUUID } from 'node:crypto';
import pg from 'pg';

export type DbClient = pg.Client;

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:55432/atlas_test';

export async function openTestClient(): Promise<DbClient> {
  const client = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await client.connect();
  return client;
}

/**
 * Remove all user data while keeping migrated reference dictionaries, buckets
 * and schema objects in place. Used before/after each real-DB suite.
 */
export async function cleanAllData(client: DbClient): Promise<void> {
  await client.query(`
    truncate table
      public.sync_state,
      public.sync_runs,
      public.audit_logs,
      public.data_sources,
      public.bookstore_images,
      public.opening_hours,
      public.bookstore_categories,
      public.bookstore_locations,
      public.bookstores,
      public.contributions,
      public.profiles,
      auth.users,
      storage.objects
    restart identity cascade
  `);
}

export async function seedUser(
  client: DbClient,
  displayName: string,
  email = `user-${randomUUID()}@example.test`,
): Promise<string> {
  const result = await client.query<{ id: string }>(
    `insert into auth.users (email, raw_user_meta_data, aud, role)
     values ($1, jsonb_build_object('display_name', $2::text), 'authenticated', 'authenticated')
     returning id`,
    [email, displayName],
  );
  return result.rows[0]!.id;
}

export async function setRoleAsPostgres(client: DbClient, userId: string): Promise<void> {
  await client.query("select set_config('app.role_change_authorized', 'on', true)");
  await client.query('update public.profiles set role = $1 where id = $2', ['ADMIN', userId]);
  await client.query("select set_config('app.role_change_authorized', '', true)");
}

export async function promoteWithServiceRole(
  client: DbClient,
  userId: string,
  role: 'MEMBER' | 'MODERATOR' | 'ADMIN',
): Promise<void> {
  // Seed helper only: run as the trusted database owner, bypassing the
  // last-admin guard where a test needs a specific role layout.
  await client.query("select set_config('app.role_change_authorized', 'on', true)");
  await client.query('update public.profiles set role = $1 where id = $2', [role, userId]);
  await client.query("select set_config('app.role_change_authorized', '', true)");
}

export type RoleName = 'anon' | 'authenticated';

/**
 * Run `fn` inside a transaction under a real PostgreSQL role with a real
 * Supabase-style JWT claim setting. Always rolls back, so RLS tests never leak
 * fixtures. Failed statements abort the tx; withRole still rolls back cleanly.
 */
async function applyRoleContext(
  client: DbClient,
  role: RoleName,
  userId: string | null,
): Promise<void> {
  await client.query(`set local role ${role}`);
  if (role === 'authenticated') {
    if (!userId) {
      throw new Error('authenticated role requires a userId');
    }
    await client.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: userId, role: 'authenticated', aud: 'authenticated' }),
    ]);
    await client.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
  } else {
    await client.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ role: 'anon' }),
    ]);
    await client.query("select set_config('request.jwt.claim.sub', '', true)");
  }
}

export async function withRole<T>(
  client: DbClient,
  role: RoleName,
  userId: string | null,
  fn: () => Promise<T>,
): Promise<T> {
  await client.query('begin');
  try {
    await applyRoleContext(client, role, userId);
    const value = await fn();
    await client.query('rollback');
    return value;
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  }
}

/**
 * Same role/claim context as withRole, but commits on success. Used by the
 * storage/moderation flow where the RLS-checked insert must become visible to
 * a separate reviewer role afterwards.
 */
export async function withRoleCommit<T>(
  client: DbClient,
  role: RoleName,
  userId: string | null,
  fn: () => Promise<T>,
): Promise<T> {
  await client.query('begin');
  try {
    await applyRoleContext(client, role, userId);
    const value = await fn();
    await client.query('commit');
    return value;
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  }
}

export async function insertBookstore(
  client: DbClient,
  overrides: {
    id?: string;
    slug?: string;
    nameZh?: string | null;
    nameEn?: string | null;
    status?: string;
    description?: string | null;
  } = {},
): Promise<{ id: string; slug: string }> {
  const id = overrides.id ?? randomUUID();
  const slug = overrides.slug ?? `test-bookshop-${id.slice(0, 8)}`;
  await client.query(
    `insert into public.bookstores (id, slug, name_zh, name_en, status, description)
     values ($1, $2, $3, $4, $5::public.bookstore_status, $6)`,
    [
      id,
      slug,
      overrides.nameZh === undefined ? '測試書店' : overrides.nameZh,
      overrides.nameEn === undefined ? 'Test Bookshop' : overrides.nameEn,
      overrides.status ?? 'OPEN',
      overrides.description ?? null,
    ],
  );
  return { id, slug };
}

export async function insertLocation(
  client: DbClient,
  bookstoreId: string,
  options: {
    id?: string;
    district?: string;
    addressZh?: string;
    latitude?: number;
    longitude?: number;
    isPrimary?: boolean;
  } = {},
): Promise<string> {
  const id = options.id ?? randomUUID();
  await client.query(
    `insert into public.bookstore_locations
       (id, bookstore_id, branch_name, district, address_zh, latitude, longitude, is_primary)
     values ($1, $2, '主要門店', $3::public.hk_district, $4, $5, $6, $7)`,
    [
      id,
      bookstoreId,
      options.district ?? 'CENTRAL_AND_WESTERN',
      options.addressZh ?? '香港中環測試街 1 號',
      options.latitude ?? 22.2819,
      options.longitude ?? 114.1582,
      options.isPrimary ?? false,
    ],
  );
  return id;
}

export async function categoryId(client: DbClient, code: string): Promise<string> {
  const result = await client.query<{ id: string }>(
    'select id from public.categories where code = $1::public.category_code',
    [code],
  );
  if (!result.rows[0]) throw new Error(`Category ${code} missing`);
  return result.rows[0].id;
}

export async function expectReject(promise: Promise<unknown>, pattern: RegExp): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!pattern.test(message)) {
      throw new Error(`Expected rejection matching ${pattern}, got: ${message}`);
    }
    return error as Error;
  }
  throw new Error(`Expected query to be rejected (${pattern}) but it succeeded`);
}

export { randomUUID };
