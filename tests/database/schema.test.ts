import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  categoryId,
  cleanAllData,
  expectReject,
  insertBookstore,
  insertLocation,
  openTestClient,
  promoteWithServiceRole,
  randomUUID,
  seedUser,
  type DbClient,
} from '../helpers/db';

let client: DbClient;

beforeAll(async () => {
  client = await openTestClient();
  await cleanAllData(client);
});

afterAll(async () => {
  await cleanAllData(client);
  await client.end();
});

async function insertPendingImage(
  bookstoreId: string,
  userId: string,
  options: {
    id?: string;
    contributionId?: string | null;
    fileName?: string;
    mime?: string;
    size?: number;
    bucket?: string;
    path?: string;
    review?: string;
    copyright?: string;
    isPublic?: boolean;
    isCover?: boolean;
  } = {},
): Promise<{ id: string; path: string }> {
  const id = options.id ?? randomUUID();
  const path = options.path ?? `${userId}/${randomUUID()}/${options.fileName ?? 'store.jpg'}`;
  const review = options.review ?? 'PENDING';
  await client.query(
    `insert into public.bookstore_images (
       id, bookstore_id, contribution_id, storage_bucket, storage_path,
       image_type, source_type, copyright_status, review_status, is_public,
       is_cover, mime_type, size_bytes, uploaded_by, reviewed_by, reviewed_at
     ) values (
       $1, $2, $3, $4, $5, 'EXTERIOR', 'USER_UPLOAD', $6::public.copyright_status,
       $7::public.image_review_status, $8, $9, $10, $11, $12,
       case when $7::public.image_review_status = 'PENDING' then null::uuid else $13::uuid end,
       case when $7::public.image_review_status = 'PENDING' then null::timestamptz else now() end
     )`,
    [
      id,
      bookstoreId,
      options.contributionId ?? null,
      options.bucket ?? 'bookstore-pending',
      path,
      options.copyright ?? 'PENDING',
      review,
      options.isPublic ?? false,
      options.isCover ?? false,
      options.mime ?? 'image/jpeg',
      options.size ?? 12345,
      userId,
      options.review && options.review !== 'PENDING' ? userId : null,
    ],
  );
  return { id, path };
}

describe('bookstores', () => {
  it('creates a bookstore, enforces unique slug and name, and keeps closed records with versioned audit', async () => {
    const created = await client.query<{ id: string; version: number; status: string }>(
      `insert into public.bookstores (slug, name_zh, name_en, status, official_website)
       values ('ocean-bookshop', '海邊書店', 'Ocean Bookshop', 'OPEN', 'https://example.test')
       returning id, version, status`,
    );
    const row = created.rows[0]!;
    expect(row.version).toBe(1);
    expect(row.status).toBe('OPEN');

    await expectReject(
      client.query(
        `insert into public.bookstores (slug, name_zh) values ('ocean-bookshop', '重複書店')`,
      ),
      /bookstores_slug_key|duplicate key/,
    );
    await expectReject(
      client.query(`insert into public.bookstores (slug) values ('nameless-bookshop')`),
      /bookstores_has_a_name/,
    );
    await expectReject(
      client.query(`insert into public.bookstores (slug, name_en) values ('Bad Slug!', 'Bad')`),
      /bookstores_slug_check/,
    );
    await expectReject(
      client.query(
        `insert into public.bookstores (slug, name_en, official_website)
         values ('bad-url', 'Bad URL', 'ftp://example.test')`,
      ),
      /bookstores_official_website_check/,
    );

    const updated = await client.query<{ version: number; status: string }>(
      `update public.bookstores
       set status = 'PERMANENTLY_CLOSED', description = '已於測試中結業'
       where id = $1
       returning version, status`,
      [row.id],
    );
    expect(updated.rows[0]).toEqual({ version: 2, status: 'PERMANENTLY_CLOSED' });

    const persisted = await client.query(
      'select name_zh, status, description from public.bookstores where id = $1',
      [row.id],
    );
    expect(persisted.rowCount).toBe(1);
    expect(persisted.rows[0].status).toBe('PERMANENTLY_CLOSED');

    const audit = await client.query(
      `select action, changed_fields, old_data, new_data, actor_role
       from public.audit_logs
       where table_name = 'bookstores' and record_id = $1 and action = 'UPDATE'
       order by id desc limit 1`,
      [row.id],
    );
    expect(audit.rows[0].changed_fields).toEqual(
      expect.arrayContaining(['status', 'version', 'description']),
    );
    expect(audit.rows[0].old_data.status).toBe('OPEN');
    expect(audit.rows[0].new_data.status).toBe('PERMANENTLY_CLOSED');
    expect(audit.rows[0].actor_role).toBe('postgres');
  });

  it('accepts every required bookstore status including UNKNOWN', async () => {
    for (const status of ['OPEN', 'TEMPORARILY_CLOSED', 'MOVED', 'PERMANENTLY_CLOSED', 'UNKNOWN']) {
      const result = await client.query(
        `insert into public.bookstores (slug, name_en, status)
         values ($1, $2, $3::public.bookstore_status) returning status`,
        [`status-${status.toLowerCase().replace(/_/g, '-')}`, `Status ${status}`, status],
      );
      expect(result.rows[0].status).toBe(status);
    }
    await expectReject(
      client.query(
        `insert into public.bookstores (slug, name_en, status) values ('bad-status', 'Bad', 'CLOSED')`,
      ),
      /invalid input value for enum|bookstore_status/,
    );
  });
});

describe('bookstore_locations', () => {
  it('supports multiple branches, one primary, controlled districts and coordinate bounds', async () => {
    const store = await insertBookstore(client, { slug: 'multi-branch' });

    const primaryId = await insertLocation(client, store.id, {
      district: 'WAN_CHAI',
      latitude: 22.2777,
      longitude: 114.1733,
      isPrimary: true,
    });
    const secondaryId = await insertLocation(client, store.id, {
      district: 'SHA_TIN',
      latitude: 22.382,
      longitude: 114.188,
      isPrimary: false,
    });

    const rows = await client.query(
      'select id, district, is_primary from public.bookstore_locations where bookstore_id = $1 order by is_primary desc',
      [store.id],
    );
    expect(rows.rowCount).toBe(2);
    expect(rows.rows[0]).toMatchObject({ id: primaryId, district: 'WAN_CHAI', is_primary: true });
    expect(rows.rows[1]).toMatchObject({ id: secondaryId, district: 'SHA_TIN', is_primary: false });

    await expectReject(
      insertLocation(client, store.id, { isPrimary: true }),
      /bookstore_locations_one_primary_idx|duplicate key/,
    );
    await expectReject(
      insertLocation(client, store.id, { latitude: 30.5 }),
      /bookstore_locations_latitude_check/,
    );
    await expectReject(
      insertLocation(client, store.id, { longitude: 100.0 }),
      /bookstore_locations_longitude_check/,
    );
    // Inclusive boundary values are accepted (22.6, 114.5 → 18.0, 113.8).
    const boundaryId = randomUUID();
    await client.query(
      `insert into public.bookstore_locations
         (id, bookstore_id, branch_name, district, address_zh, latitude, longitude)
       values ($1, $2, '邊界測試', 'ISLANDS', '香港離島區測試', 22.6, 114.5)`,
      [boundaryId, store.id],
    );
    await client.query(
      `update public.bookstore_locations set latitude = 18.0, longitude = 113.8 where id = $1`,
      [boundaryId],
    );
    const boundary = await client.query(
      `select latitude, longitude from public.bookstore_locations where id = $1`,
      [boundaryId],
    );
    expect(boundary.rows[0]).toMatchObject({ latitude: 18, longitude: 113.8 });
    await client.query('delete from public.bookstore_locations where id = $1', [boundaryId]);
    await expectReject(
      insertLocation(client, store.id, { district: 'NOT_A_DISTRICT' }),
      /invalid input value for enum|hk_district/,
    );
    await expectReject(
      client.query(
        `insert into public.bookstore_locations (bookstore_id, district, address_zh, latitude, longitude)
         values ($1, 'CENTRAL_AND_WESTERN', ' ', 22.28, 114.15) returning id`,
        [store.id],
      ),
      /bookstore_locations_has_address/,
    );
    await expectReject(
      insertLocation(client, randomUUID()),
      /bookstore_locations_bookstore_id_fkey/,
    );
  });

  it('cascades location rows when a bookstore is hard-deleted by a trusted owner', async () => {
    const store = await insertBookstore(client, { slug: 'delete-cascade' });
    await insertLocation(client, store.id);
    await client.query('delete from public.bookstores where id = $1', [store.id]);
    const remaining = await client.query(
      'select count(*)::int as count from public.bookstore_locations where bookstore_id = $1',
      [store.id],
    );
    expect(remaining.rows[0].count).toBe(0);
  });
});

describe('categories and many-to-many associations', () => {
  it('ships the full controlled dictionary and supports multiple categories per bookstore', async () => {
    const all = await client.query<{ code: string }>(
      'select code from public.categories order by sort_order',
    );
    expect(all.rows.map((row) => row.code)).toEqual([
      'GENERAL',
      'INDEPENDENT',
      'SECOND_HAND',
      'FOREIGN_LANGUAGE',
      'ACADEMIC',
      'ART_DESIGN',
      'PHOTOGRAPHY',
      'CHILDREN',
      'COMIC',
      'RELIGIOUS',
      'RARE_BOOKS',
      'USED_COLLECTIBLES',
      'ONLINE_WITH_PHYSICAL_STORE',
    ]);

    const store = await insertBookstore(client, { slug: 'category-store' });
    const independent = await categoryId(client, 'INDEPENDENT');
    const secondHand = await categoryId(client, 'SECOND_HAND');
    const rare = await categoryId(client, 'RARE_BOOKS');

    await client.query(
      `insert into public.bookstore_categories (bookstore_id, category_id) values ($1, $2), ($1, $3)`,
      [store.id, independent, secondHand],
    );
    const joined = await client.query(
      `select c.code from public.bookstore_categories bc
       join public.categories c on c.id = bc.category_id
       where bc.bookstore_id = $1 order by c.sort_order`,
      [store.id],
    );
    expect(joined.rows.map((row) => row.code)).toEqual(['INDEPENDENT', 'SECOND_HAND']);

    await expectReject(
      client.query(
        'insert into public.bookstore_categories (bookstore_id, category_id) values ($1, $2)',
        [store.id, independent],
      ),
      /bookstore_categories_pkey|duplicate key/,
    );
    await expectReject(
      client.query(
        'insert into public.bookstore_categories (bookstore_id, category_id) values ($1, $2)',
        [store.id, randomUUID()],
      ),
      /bookstore_categories_category_id_fkey/,
    );
    await expectReject(
      client.query(
        'insert into public.bookstore_categories (bookstore_id, category_id) values ($1, $2)',
        [randomUUID(), rare],
      ),
      /bookstore_categories_bookstore_id_fkey/,
    );
    await expectReject(
      client.query('delete from public.categories where id = $1', [independent]),
      /bookstore_categories_category_id_fkey/,
    );
  });
});

describe('opening_hours', () => {
  it('supports multiple periods, closed days, 24h, special dates, validity windows and explicit cross-midnight rules', async () => {
    const store = await insertBookstore(client, { slug: 'hours-store' });
    const primaryId = await insertLocation(client, store.id, { isPrimary: true });
    const otherStore = await insertBookstore(client, { slug: 'hours-other-store' });
    const otherLocationId = await insertLocation(client, otherStore.id);

    const insertHours = (values: {
      day?: number | null;
      date?: string | null;
      closed?: boolean;
      allDay?: boolean;
      opens?: string | null;
      closes?: string | null;
      nextDay?: boolean;
      from?: string | null;
      until?: string | null;
      locationId?: string | null;
    }) =>
      client.query(
        `insert into public.opening_hours
           (bookstore_id, location_id, day_of_week, specific_date, is_closed, is_24_hours,
            opens_at, closes_at, closes_next_day, valid_from, valid_until, note)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'test') returning id`,
        [
          store.id,
          values.locationId === undefined ? primaryId : values.locationId,
          values.day ?? null,
          values.date ?? null,
          values.closed ?? false,
          values.allDay ?? false,
          values.opens ?? null,
          values.closes ?? null,
          values.nextDay ?? false,
          values.from ?? null,
          values.until ?? null,
        ],
      );

    // Two non-overlapping periods on Monday.
    await insertHours({ day: 1, opens: '09:00', closes: '13:00' });
    await insertHours({ day: 1, opens: '14:00', closes: '19:00' });
    await expectReject(
      insertHours({ day: 1, opens: '12:30', closes: '15:00' }),
      /OPENING_HOURS_OVERLAP/,
    );

    // Closed day marker cannot coexist with a period.
    await insertHours({ day: 2, closed: true });
    await expectReject(
      insertHours({ day: 2, opens: '10:00', closes: '12:00' }),
      /OPENING_HOURS_OVERLAP/,
    );

    // 24h marker cannot coexist with a period.
    await insertHours({ day: 3, allDay: true });
    await expectReject(
      insertHours({ day: 3, opens: '10:00', closes: '12:00' }),
      /OPENING_HOURS_OVERLAP/,
    );

    // Cross-midnight must be explicit and consistent.
    await expectReject(
      insertHours({ day: 4, opens: '22:00', closes: '02:00', nextDay: false }),
      /opening_hours_state/,
    );
    await insertHours({ day: 4, opens: '22:00', closes: '02:00', nextDay: true });
    await expectReject(
      insertHours({ day: 5, opens: '22:00', closes: '23:00', nextDay: true }),
      /opening_hours_state/,
    );
    await expectReject(
      insertHours({ day: 6, allDay: true, opens: '00:00', closes: '23:59' }),
      /opening_hours_state/,
    );
    await expectReject(
      insertHours({ day: 7, closed: true, opens: '10:00', closes: '12:00' }),
      /opening_hours_state/,
    );
    await expectReject(
      insertHours({ day: 1, date: '2027-01-01', opens: '10:00', closes: '12:00' }),
      /opening_hours_selector/,
    );

    // Special-date override (same date, separate periods; closed conflicts).
    await insertHours({ date: '2027-01-01', opens: '10:00', closes: '13:00', locationId: null });
    await insertHours({ date: '2027-01-01', opens: '14:00', closes: '17:00', locationId: null });
    await expectReject(
      insertHours({ date: '2027-01-01', closed: true, locationId: null }),
      /OPENING_HOURS_OVERLAP/,
    );

    // Effective windows: overlapping duplicates rejected, disjoint windows allowed.
    // (The unbounded Monday rules above intentionally overlap any Monday rule.)
    await expectReject(
      insertHours({ day: 1, opens: '09:00', closes: '13:00', from: '2027-01-01' }),
      /OPENING_HOURS_OVERLAP/,
    );
    await insertHours({
      day: 7,
      opens: '09:00',
      closes: '13:00',
      from: '2027-01-01',
      until: '2027-12-31',
    });
    await expectReject(
      insertHours({
        day: 7,
        opens: '09:00',
        closes: '13:00',
        from: '2027-06-01',
        until: '2027-06-30',
      }),
      /OPENING_HOURS_OVERLAP/,
    );
    await insertHours({
      day: 7,
      opens: '09:00',
      closes: '13:00',
      from: '2028-01-01',
      until: '2028-12-31',
    });
    await expectReject(
      insertHours({
        day: 7,
        from: '2028-12-31',
        until: '2028-01-01',
        opens: '15:00',
        closes: '16:00',
      }),
      /opening_hours_effective_range|OPENING_HOURS_OVERLAP/,
    );

    // A location-specific rule may overlap a bookstore-wide rule, but the
    // location must belong to the same bookstore.
    await expectReject(
      insertHours({ day: 1, locationId: otherLocationId, opens: '08:00', closes: '09:00' }),
      /opening_hours_scope_fk/,
    );

    const count = await client.query(
      'select count(*)::int as count from public.opening_hours where bookstore_id = $1',
      [store.id],
    );
    expect(count.rows[0].count).toBe(9);
  });
});

describe('bookstore_images metadata constraints', () => {
  it('separates upload, copyright, review and public-display states', async () => {
    const user = await seedUser(client, 'Image Tester');
    const reviewer = await seedUser(client, 'Image Reviewer');
    await promoteWithServiceRole(client, reviewer, 'MODERATOR');
    const store = await insertBookstore(client, { slug: 'image-store' });
    const otherStore = await insertBookstore(client, { slug: 'image-other-store' });
    const otherLocationId = await insertLocation(client, otherStore.id);

    await insertPendingImage(store.id, user);

    // Public display is impossible while review is pending.
    await expectReject(
      insertPendingImage(store.id, user, { isPublic: true }),
      /bookstore_images_public_state/,
    );
    // Approved/public requires review metadata and cleared copyright.
    await expectReject(
      insertPendingImage(store.id, user, {
        bucket: 'bookstore-public',
        path: `${store.id}/${randomUUID()}/front.jpg`,
        review: 'APPROVED',
        isPublic: true,
      }),
      /bookstore_images_public_state/,
    );
    await expectReject(
      insertPendingImage(store.id, user, {
        bucket: 'bookstore-public',
        path: `${store.id}/${randomUUID()}/front.jpg`,
        review: 'APPROVED',
        copyright: 'AUTHORIZED',
        isPublic: false,
      }),
      /bookstore_images_public_state/,
    );
    await expectReject(
      insertPendingImage(store.id, user, { isCover: true }),
      /bookstore_images_cover_is_public/,
    );
    await expectReject(
      insertPendingImage(store.id, user, { fileName: 'photo.png', mime: 'image/jpeg' }),
      /bookstore_images_extension_matches_mime/,
    );
    await expectReject(
      insertPendingImage(store.id, user, { fileName: 'store.gif', mime: 'image/gif' }),
      /bookstore_images_(mime_type_check|extension_matches_mime)/,
    );
    await expectReject(
      insertPendingImage(store.id, user, { size: 5242881 }),
      /bookstore_images_size_bytes_check/,
    );
    await expectReject(
      insertPendingImage(store.id, user, { size: 0 }),
      /bookstore_images_size_bytes_check/,
    );
    await expectReject(
      insertPendingImage(store.id, user, { path: 'not-a-user/not-a-contribution/photo.jpg' }),
      /bookstore_images_storage_path_check/,
    );
    await expectReject(
      client.query(
        `insert into public.bookstore_images
           (bookstore_id, location_id, storage_bucket, storage_path, image_type, source_type,
            mime_type, size_bytes, uploaded_by)
         values ($1, $2, 'bookstore-pending', $3, 'EXTERIOR', 'USER_UPLOAD', 'image/jpeg', 100, $4)`,
        [store.id, otherLocationId, `${user}/${randomUUID()}/x.jpg`, user],
      ),
      /bookstore_images_location_fk/,
    );

    const firstPublic = await insertPendingImage(store.id, user, {
      bucket: 'bookstore-public',
      path: `${store.id}/${randomUUID()}/front.jpg`,
      review: 'APPROVED',
      copyright: 'AUTHORIZED',
      isPublic: true,
      isCover: true,
    });
    expect(firstPublic.id).toBeTruthy();
    await expectReject(
      insertPendingImage(store.id, user, {
        bucket: 'bookstore-public',
        path: `${store.id}/${randomUUID()}/second.jpg`,
        review: 'APPROVED',
        copyright: 'LICENSED',
        isPublic: true,
        isCover: true,
      }),
      /bookstore_images_one_cover_idx|duplicate key/,
    );

    const publicRows = await client.query(
      `select count(*)::int as count from public.bookstore_images
       where bookstore_id = $1 and is_public and review_status = 'APPROVED'`,
      [store.id],
    );
    expect(publicRows.rows[0].count).toBe(1);
    expect(user).not.toBe(reviewer);
  });
});

describe('contributions, data_sources and foreign keys', () => {
  it('enforces contribution payload immutability, targets, statuses and history-preserving FKs', async () => {
    const member = await seedUser(client, 'Contributor');
    const moderator = await seedUser(client, 'Moderator');
    await promoteWithServiceRole(client, moderator, 'MODERATOR');
    const store = await insertBookstore(client, { slug: 'contribution-target' });
    const otherStore = await insertBookstore(client, { slug: 'contribution-other' });
    const otherLocation = await insertLocation(client, otherStore.id);

    // NEW_BOOKSTORE must start pending, unreviewed and without a target.
    const created = await client.query<{ id: string }>(
      `insert into public.contributions (contribution_type, submitted_by, payload)
       values ('NEW_BOOKSTORE', $1, '{"slug":"new-store"}'::jsonb) returning id`,
      [member],
    );
    await expectReject(
      client.query(
        `insert into public.contributions (contribution_type, submitted_by, target_bookstore_id, payload)
         values ('NEW_BOOKSTORE', $1, $2, '{}'::jsonb)`,
        [member, store.id],
      ),
      /INVALID_CONTRIBUTION/,
    );
    await expectReject(
      client.query(
        `insert into public.contributions (contribution_type, submitted_by, payload, status, reviewer_id, reviewed_at)
         values ('NEW_BOOKSTORE', $1, '{}'::jsonb, 'APPROVED', $2, now())`,
        [member, moderator],
      ),
      /INVALID_CONTRIBUTION/,
    );
    await expectReject(
      client.query(
        `insert into public.contributions (contribution_type, submitted_by, payload)
         values ('UPDATE_BOOKSTORE', $1, '{}'::jsonb)`,
        [member],
      ),
      /contributions_target_shape/,
    );

    const update = await client.query<{ id: string }>(
      `insert into public.contributions
         (contribution_type, submitted_by, target_bookstore_id, payload)
       values ('UPDATE_BOOKSTORE', $1, $2, '{"description":"new"}'::jsonb) returning id`,
      [member, store.id],
    );
    await expectReject(
      client.query(
        `update public.contributions set payload = '{"description":"tampered"}'::jsonb where id = $1`,
        [update.rows[0]!.id],
      ),
      /IMMUTABLE_CONTRIBUTION_FIELD/,
    );
    await expectReject(
      client.query(
        `update public.contributions set status = 'REJECTED', reviewer_id = $1, reviewed_at = now() where id = $2`,
        [moderator, update.rows[0]!.id],
      ),
      /contributions_rejection_has_reason/,
    );
    await expectReject(
      client.query(
        `update public.contributions set status = 'APPROVED', reviewer_id = $1 where id = $2`,
        [moderator, update.rows[0]!.id],
      ),
      /contributions_review_consistency/,
    );
    await expectReject(
      client.query(
        `insert into public.contributions
           (contribution_type, submitted_by, target_bookstore_id, target_location_id, payload)
         values ('UPDATE_LOCATION', $1, $2, $3, '{}'::jsonb)`,
        [member, otherStore.id, await insertLocation(client, store.id)],
      ),
      /INVALID_TARGET/,
    );
    await expectReject(
      client.query(
        `insert into public.contributions
           (contribution_type, submitted_by, target_bookstore_id, target_location_id, payload)
         values ('UPDATE_LOCATION', $1, $2, $3, '{}'::jsonb)`,
        [member, store.id, otherLocation],
      ),
      /INVALID_TARGET/,
    );

    // History preservation: referenced bookstores and contributors cannot vanish.
    await expectReject(
      client.query('delete from public.bookstores where id = $1', [store.id]),
      /contributions_target_bookstore_id_fkey/,
    );
    await expectReject(
      client.query('delete from public.profiles where id = $1', [member]),
      /contributions_submitted_by_fkey/,
    );
    await expectReject(
      client.query('delete from auth.users where id = $1', [member]),
      /contributions_submitted_by_fkey/,
    );
    expect(created.rows[0]!.id).toBeTruthy();
  });

  it('stores field-level provenance with trust bounds', async () => {
    const member = await seedUser(client, 'Source Editor');
    const store = await insertBookstore(client, { slug: 'source-store' });
    const contribution = await client.query<{ id: string }>(
      `insert into public.contributions (contribution_type, submitted_by, target_bookstore_id, payload)
       values ('REPORT_ERROR', $1, $2, '{"message":"test"}'::jsonb) returning id`,
      [member, store.id],
    );
    const source = await client.query<{ id: string }>(
      `insert into public.data_sources
         (bookstore_id, field_name, source_type, source_url, source_title, collected_at, verified_at, trust_level, contribution_id, created_by)
       values ($1, 'name_zh', 'OFFICIAL_WEBSITE', 'https://example.test/about', 'About', now(), now(), 5, $2, $3)
       returning id`,
      [store.id, contribution.rows[0]!.id, member],
    );
    expect(source.rows[0]!.id).toBeTruthy();

    await expectReject(
      client.query(
        `insert into public.data_sources (bookstore_id, field_name, source_type, trust_level)
         values ($1, 'name_en', 'OTHER', 6)`,
        [store.id],
      ),
      /data_sources_trust_level_check/,
    );
    await expectReject(
      client.query(
        `insert into public.data_sources (bookstore_id, field_name, source_type, trust_level)
         values ($1, 'name_en', 'OTHER', 0)`,
        [store.id],
      ),
      /data_sources_trust_level_check/,
    );
    await expectReject(
      client.query(
        `insert into public.data_sources (bookstore_id, field_name, source_type)
         values ($1, 'Bad Field', 'OTHER')`,
        [store.id],
      ),
      /data_sources_field_name_check/,
    );
    await expectReject(
      client.query(
        `insert into public.data_sources (bookstore_id, field_name, source_type)
         values ($1, '*', 'OTHER')`,
        [randomUUID()],
      ),
      /data_sources_bookstore_id_fkey/,
    );
  });
});
