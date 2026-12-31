import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  categoryId,
  cleanAllData,
  insertBookstore,
  insertLocation,
  openTestClient,
  promoteWithServiceRole,
  randomUUID,
  seedUser,
  withRole,
  type DbClient,
} from '../helpers/db';

let client: DbClient;
let adminId: string;
let moderatorId: string;
let memberA: string;
let memberB: string;
let storeId: string;
let locationId: string;
let contributionA: string;
let contributionB: string;

beforeAll(async () => {
  client = await openTestClient();
  await cleanAllData(client);

  adminId = await seedUser(client, 'Admin User', 'admin@example.test');
  moderatorId = await seedUser(client, 'Moderator User', 'moderator@example.test');
  memberA = await seedUser(client, 'Member A', 'member-a@example.test');
  memberB = await seedUser(client, 'Member B', 'member-b@example.test');
  await promoteWithServiceRole(client, adminId, 'ADMIN');
  await promoteWithServiceRole(client, moderatorId, 'MODERATOR');

  const store = await insertBookstore(client, { slug: 'rls-store', nameZh: '權限測試書店' });
  storeId = store.id;
  locationId = await insertLocation(client, storeId, { isPrimary: true });
  await client.query(
    'insert into public.bookstore_categories (bookstore_id, category_id) values ($1, $2)',
    [storeId, await categoryId(client, 'GENERAL')],
  );
  await client.query(
    `insert into public.opening_hours (bookstore_id, location_id, day_of_week, opens_at, closes_at)
     values ($1, $2, 1, '10:00', '18:00')`,
    [storeId, locationId],
  );
  await client.query(
    `insert into public.data_sources (bookstore_id, field_name, source_type, trust_level, created_by)
     values ($1, '*', 'FIELD_VISIT', 5, $2)`,
    [storeId, adminId],
  );

  const contribA = await client.query<{ id: string }>(
    `insert into public.contributions (contribution_type, submitted_by, target_bookstore_id, payload)
     values ('REPORT_ERROR', $1, $2, '{"message":"member A private report"}'::jsonb) returning id`,
    [memberA, storeId],
  );
  contributionA = contribA.rows[0]!.id;
  const contribB = await client.query<{ id: string }>(
    `insert into public.contributions (contribution_type, submitted_by, target_bookstore_id, payload)
     values ('REPORT_ERROR', $1, $2, '{"message":"member B private report"}'::jsonb) returning id`,
    [memberB, storeId],
  );
  contributionB = contribB.rows[0]!.id;
});

afterAll(async () => {
  await cleanAllData(client);
  await client.end();
});

describe('auth provisioning and profile protection', () => {
  it('creates a MEMBER profile automatically for each auth user', async () => {
    const rows = await client.query(
      'select id, display_name, role from public.profiles where id = any($1::uuid[]) order by display_name',
      [[adminId, moderatorId, memberA, memberB]],
    );
    expect(rows.rowCount).toBe(4);
    const byId = new Map(rows.rows.map((row) => [row.id, row]));
    expect(byId.get(memberA)).toMatchObject({ display_name: 'Member A', role: 'MEMBER' });
    expect(byId.get(moderatorId)).toMatchObject({ role: 'MODERATOR' });
    expect(byId.get(adminId)).toMatchObject({ role: 'ADMIN' });

    const missingMeta = await client.query<{ id: string }>(
      `insert into auth.users (email) values ('no-name@example.test') returning id`,
    );
    const profile = await client.query(
      'select display_name, role from public.profiles where id = $1',
      [missingMeta.rows[0]!.id],
    );
    expect(profile.rows[0]).toEqual({ display_name: 'no-name', role: 'MEMBER' });
  });

  it('lets a member edit only their own display fields and never their role', async () => {
    const own = await withRole(client, 'authenticated', memberA, async () => {
      const updated = await client.query(
        `update public.profiles set display_name = 'Member A Edited' where id = $1`,
        [memberA],
      );
      const visible = await client.query('select id, display_name, role from public.profiles');
      return { updated: updated.rowCount, visible: visible.rows };
    });
    expect(own.updated).toBe(1);
    expect(own.visible).toHaveLength(1);
    expect(own.visible[0]).toMatchObject({
      id: memberA,
      display_name: 'Member A Edited',
      role: 'MEMBER',
    });

    await withRole(client, 'authenticated', memberA, async () => {
      const others = await client.query(
        `update public.profiles set display_name = 'Hijacked' where id = $1`,
        [memberB],
      );
      expect(others.rowCount).toBe(0);
    });

    await expect(
      withRole(client, 'authenticated', memberA, () =>
        client.query(`update public.profiles set role = 'ADMIN' where id = $1`, [memberA]),
      ),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      withRole(client, 'authenticated', memberA, () =>
        client.query(
          `update public.profiles set display_name = 'x', role = 'MODERATOR' where id = $1`,
          [memberA],
        ),
      ),
    ).rejects.toThrow(/permission denied/i);

    const persisted = await client.query('select role from public.profiles where id = $1', [
      memberA,
    ]);
    expect(persisted.rows[0].role).toBe('MEMBER');
  });

  it('restricts role changes to ADMIN through the audited RPC and blocks self-escalation', async () => {
    await expect(
      withRole(client, 'authenticated', memberA, () =>
        client.query(`select public.admin_set_user_role($1, 'ADMIN')`, [memberA]),
      ),
    ).rejects.toThrow(/FORBIDDEN/);

    await expect(
      withRole(client, 'authenticated', moderatorId, () =>
        client.query(`select public.admin_set_user_role($1, 'MODERATOR')`, [memberB]),
      ),
    ).rejects.toThrow(/FORBIDDEN/);

    const result = await withRole(client, 'authenticated', adminId, async () => {
      // Sole ADMIN cannot demote themselves.
      await client.query('savepoint before_last_admin');
      let lastAdminError = '';
      try {
        await client.query(`select public.admin_set_user_role($1, 'MEMBER')`, [adminId]);
      } catch (error) {
        lastAdminError = error instanceof Error ? error.message : String(error);
        await client.query('rollback to savepoint before_last_admin');
      }

      const promoted = await client.query(
        `select role from public.admin_set_user_role($1, 'ADMIN')`,
        [memberB],
      );
      // Read the audit row while the caller is still ADMIN (audit_logs is
      // staff-readable through RLS), then demote self now that a second admin exists.
      const audit = await client.query(
        `select table_name, action, changed_fields, actor_id, actor_role
         from public.audit_logs
         where table_name = 'profiles' and record_id = $1 and action = 'UPDATE'
         order by id desc limit 1`,
        [memberB],
      );
      const demoted = await client.query(
        `select role from public.admin_set_user_role($1, 'MEMBER')`,
        [adminId],
      );
      return {
        lastAdminError,
        promoted: promoted.rows[0].role,
        demoted: demoted.rows[0].role,
        audit: audit.rows[0],
      };
    });

    expect(result.lastAdminError).toMatch(/last ADMIN/);
    expect(result.promoted).toBe('ADMIN');
    expect(result.demoted).toBe('MEMBER');
    expect(result.audit).toMatchObject({
      table_name: 'profiles',
      action: 'UPDATE',
      actor_id: adminId,
      actor_role: 'authenticated',
    });
    expect(result.audit.changed_fields).toContain('role');

    const unchanged = await client.query('select role from public.profiles where id = $1', [
      memberB,
    ]);
    expect(unchanged.rows[0].role).toBe('MEMBER');
  });
});

describe('anonymous visitors', () => {
  it('can read public catalogue tables but no private table', async () => {
    const publicCounts = await withRole(client, 'anon', null, async () => {
      const bookstores = await client.query('select id from public.bookstores');
      const locations = await client.query('select id from public.bookstore_locations');
      const categories = await client.query('select code from public.categories');
      const hours = await client.query('select id from public.opening_hours');
      const links = await client.query('select bookstore_id from public.bookstore_categories');
      const images = await client.query('select id from public.bookstore_images');
      return {
        bookstores: bookstores.rowCount,
        locations: locations.rowCount,
        categories: categories.rowCount,
        hours: hours.rowCount,
        links: links.rowCount,
        images: images.rowCount,
      };
    });
    expect(publicCounts.bookstores).toBeGreaterThan(0);
    expect(publicCounts.locations).toBeGreaterThan(0);
    expect(publicCounts.categories).toBe(13);
    expect(publicCounts.hours).toBeGreaterThan(0);
    expect(publicCounts.links).toBeGreaterThan(0);
    expect(publicCounts.images).toBe(0);
  });

  it('cannot submit contributions, read private tables or write formal data', async () => {
    await expect(
      withRole(client, 'anon', null, () =>
        client.query(
          `insert into public.contributions (contribution_type, submitted_by, target_bookstore_id, payload)
           values ('REPORT_ERROR', $1, $2, '{}'::jsonb)`,
          [memberA, storeId],
        ),
      ),
    ).rejects.toThrow(/permission denied|row-level security/i);

    for (const table of ['profiles', 'contributions', 'audit_logs', 'data_sources']) {
      await expect(
        withRole(client, 'anon', null, () => client.query(`select * from public.${table}`)),
      ).rejects.toThrow(/permission denied/i);
    }

    await expect(
      withRole(client, 'anon', null, () =>
        client.query(
          `insert into public.bookstores (slug, name_zh) values ('anon-store', '匿名書店')`,
        ),
      ),
    ).rejects.toThrow(/permission denied/i);
  });
});

describe('registered MEMBER permissions', () => {
  it('can submit a PENDING contribution for themselves and read it back', async () => {
    const created = await withRole(client, 'authenticated', memberA, async () => {
      const inserted = await client.query<{ id: string; status: string; submitted_by: string }>(
        `insert into public.contributions (contribution_type, submitted_by, target_bookstore_id, payload)
         values ('REPORT_ERROR', $1, $2, '{"message":"new report"}'::jsonb)
         returning id, status, submitted_by`,
        [memberA, storeId],
      );
      const visible = await client.query('select id, submitted_by from public.contributions');
      return { row: inserted.rows[0]!, visible: visible.rows };
    });
    expect(created.row).toMatchObject({ status: 'PENDING', submitted_by: memberA });
    expect(created.visible.length).toBeGreaterThanOrEqual(1);
    expect(created.visible.every((row) => row.submitted_by === memberA)).toBe(true);
    expect(created.visible.map((row) => row.id)).toContain(created.row.id);
  });

  it('cannot forge authorship, status, reviewer fields or skip moderation', async () => {
    await expect(
      withRole(client, 'authenticated', memberA, () =>
        client.query(
          `insert into public.contributions (contribution_type, submitted_by, target_bookstore_id, payload)
           values ('REPORT_ERROR', $1, $2, '{}'::jsonb)`,
          [memberB, storeId],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);

    await expect(
      withRole(client, 'authenticated', memberA, () =>
        client.query(
          `insert into public.contributions (contribution_type, submitted_by, target_bookstore_id, payload, status)
           values ('REPORT_ERROR', $1, $2, '{}'::jsonb, 'APPROVED')`,
          [memberA, storeId],
        ),
      ),
    ).rejects.toThrow(/row-level security|INVALID_CONTRIBUTION/i);

    await expect(
      withRole(client, 'authenticated', memberA, () =>
        client.query(
          `insert into public.contributions
             (contribution_type, submitted_by, target_bookstore_id, payload, status, reviewer_id, reviewed_at)
           values ('REPORT_ERROR', $1, $2, '{}'::jsonb, 'APPROVED', $1, now())`,
          [memberA, storeId],
        ),
      ),
    ).rejects.toThrow(/row-level security|INVALID_CONTRIBUTION/i);
  });

  it('cannot approve its own contribution or directly update/delete contributions', async () => {
    await expect(
      withRole(client, 'authenticated', memberA, () =>
        client.query(`select public.review_contribution($1, 'APPROVED')`, [contributionA]),
      ),
    ).rejects.toThrow(/FORBIDDEN/);

    await expect(
      withRole(client, 'authenticated', memberA, () =>
        client.query(`update public.contributions set status = 'APPROVED' where id = $1`, [
          contributionA,
        ]),
      ),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      withRole(client, 'authenticated', memberA, () =>
        client.query('delete from public.contributions where id = $1', [contributionA]),
      ),
    ).rejects.toThrow(/permission denied/i);

    const status = await client.query('select status from public.contributions where id = $1', [
      contributionA,
    ]);
    expect(status.rows[0].status).toBe('PENDING');
  });

  it("cannot read another member's private contribution", async () => {
    const asA = await withRole(client, 'authenticated', memberA, async () => {
      const rows = await client.query<{ id: string }>('select id from public.contributions');
      return rows.rows.map((row) => row.id);
    });
    expect(asA).toContain(contributionA);
    expect(asA).not.toContain(contributionB);

    const asB = await withRole(client, 'authenticated', memberB, async () => {
      const rows = await client.query<{ id: string }>('select id from public.contributions');
      return rows.rows.map((row) => row.id);
    });
    expect(asB).toContain(contributionB);
    expect(asB).not.toContain(contributionA);

    const staff = await withRole(client, 'authenticated', moderatorId, async () => {
      const rows = await client.query<{ id: string }>('select id from public.contributions');
      return rows.rows.map((row) => row.id);
    });
    expect(staff).toEqual(expect.arrayContaining([contributionA, contributionB]));
  });

  it('cannot directly insert, update or delete formal bookstore data', async () => {
    await withRole(client, 'authenticated', memberA, async () => {
      const updated = await client.query(
        `update public.bookstores set name_zh = 'Hacked' where id = $1`,
        [storeId],
      );
      expect(updated.rowCount).toBe(0);
      const locationUpdated = await client.query(
        `update public.bookstore_locations set latitude = 22.3 where id = $1`,
        [locationId],
      );
      expect(locationUpdated.rowCount).toBe(0);
      const deleted = await client.query('delete from public.bookstores where id = $1', [storeId]);
      expect(deleted.rowCount).toBe(0);
    });

    await expect(
      withRole(client, 'authenticated', memberA, () =>
        client.query(
          `insert into public.bookstores (slug, name_zh) values ('member-inserted', '會員新增')`,
        ),
      ),
    ).rejects.toThrow(/row-level security/i);

    await expect(
      withRole(client, 'authenticated', memberA, () =>
        client.query(
          `insert into public.bookstore_locations
             (bookstore_id, district, address_zh, latitude, longitude)
           values ($1, 'CENTRAL_AND_WESTERN', '未經審核', 22.28, 114.15)`,
          [storeId],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);

    const persisted = await client.query('select name_zh from public.bookstores where id = $1', [
      storeId,
    ]);
    expect(persisted.rows[0].name_zh).toBe('權限測試書店');
  });

  it('cannot read staff-only provenance or audit tables, nor write audit rows', async () => {
    const ownSources = await withRole(client, 'authenticated', memberA, async () => {
      const sources = await client.query('select * from public.data_sources');
      const audits = await client.query('select * from public.audit_logs');
      return { sources: sources.rowCount, audits: audits.rowCount };
    });
    expect(ownSources).toEqual({ sources: 0, audits: 0 });

    const staffVisible = await withRole(client, 'authenticated', moderatorId, async () => {
      const sources = await client.query('select * from public.data_sources');
      const audits = await client.query('select * from public.audit_logs');
      return { sources: sources.rowCount, audits: audits.rowCount };
    });
    expect(staffVisible.sources).toBeGreaterThan(0);
    expect(staffVisible.audits).toBeGreaterThan(0);

    await expect(
      withRole(client, 'authenticated', memberA, () =>
        client.query(
          `insert into public.audit_logs (table_name, action, actor_role) values ('bookstores', 'DELETE', 'forged')`,
        ),
      ),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      withRole(client, 'authenticated', memberA, () =>
        client.query(`update public.audit_logs set action = 'DELETE'`),
      ),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      withRole(client, 'authenticated', moderatorId, () =>
        client.query(
          `insert into public.data_sources (bookstore_id, field_name, source_type, created_by)
           values ($1, '*', 'OTHER', $2)`,
          [storeId, moderatorId],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it('keeps staff-only RPCs out of reach for MEMBER and MODERATOR', async () => {
    await expect(
      withRole(client, 'authenticated', memberA, () =>
        client.query('select public.admin_delete_bookstore_image($1)', [randomUUID()]),
      ),
    ).rejects.toThrow(/FORBIDDEN/);

    await expect(
      withRole(client, 'authenticated', moderatorId, () =>
        client.query('select public.admin_delete_bookstore_image($1)', [randomUUID()]),
      ),
    ).rejects.toThrow(/FORBIDDEN/);

    await expect(
      withRole(client, 'authenticated', memberA, () =>
        client.query(`select public.review_contribution($1, 'IN_REVIEW')`, [contributionB]),
      ),
    ).rejects.toThrow(/FORBIDDEN/);
  });
});

describe('defence in depth', () => {
  it('keeps RLS enabled on every application table and both storage buckets enforce limits', async () => {
    const rls = await client.query<{ relname: string; relrowsecurity: boolean }>(
      `select relname, relrowsecurity
       from pg_class
       where relnamespace = 'public'::regnamespace and relkind = 'r'
       order by relname`,
    );
    const expected = [
      'audit_logs',
      'bookstore_categories',
      'bookstore_images',
      'bookstore_locations',
      'bookstores',
      'categories',
      'contributions',
      'data_sources',
      'opening_hours',
      'profiles',
    ];
    const appTables = rls.rows.filter((row) => expected.includes(row.relname));
    expect(appTables.map((row) => row.relname)).toEqual(expected);
    expect(appTables.every((row) => row.relrowsecurity)).toBe(true);

    const storageRls = await client.query<{ relrowsecurity: boolean }>(
      `select relrowsecurity from pg_class where oid = 'storage.objects'::regclass`,
    );
    expect(storageRls.rows[0]!.relrowsecurity).toBe(true);

    const buckets = await client.query(
      `select id, public, file_size_limit, allowed_mime_types
       from storage.buckets where id in ('bookstore-pending', 'bookstore-public') order by id`,
    );
    expect(buckets.rows).toEqual([
      {
        id: 'bookstore-pending',
        public: false,
        file_size_limit: '5242880',
        allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp', 'image/avif'],
      },
      {
        id: 'bookstore-public',
        public: true,
        file_size_limit: '5242880',
        allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp', 'image/avif'],
      },
    ]);
  });
});
