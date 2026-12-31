import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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
  withRoleCommit,
  type DbClient,
} from '../helpers/db';

let client: DbClient;

interface Actors {
  admin: string;
  moderator: string;
  moderator2: string;
  member: string;
  member2: string;
}

let actors: Actors;

async function seedActors(): Promise<Actors> {
  const seeded: Actors = {
    admin: await seedUser(client, 'Admin'),
    moderator: await seedUser(client, 'Moderator One'),
    moderator2: await seedUser(client, 'Moderator Two'),
    member: await seedUser(client, 'Member One'),
    member2: await seedUser(client, 'Member Two'),
  };
  await promoteWithServiceRole(client, seeded.admin, 'ADMIN');
  await promoteWithServiceRole(client, seeded.moderator, 'MODERATOR');
  await promoteWithServiceRole(client, seeded.moderator2, 'MODERATOR');
  return seeded;
}

beforeAll(async () => {
  client = await openTestClient();
});

beforeEach(async () => {
  await cleanAllData(client);
  actors = await seedActors();
});

afterAll(async () => {
  await cleanAllData(client);
  await client.end();
});

async function createContribution(
  type: string,
  submittedBy: string,
  targetBookstoreId: string | null,
  targetLocationId: string | null,
  payload: Record<string, unknown>,
): Promise<string> {
  const result = await client.query<{ id: string }>(
    `insert into public.contributions
       (contribution_type, submitted_by, target_bookstore_id, target_location_id, payload)
     values ($1::public.contribution_type, $2, $3, $4, $5::jsonb)
     returning id`,
    [type, submittedBy, targetBookstoreId, targetLocationId, JSON.stringify(payload)],
  );
  return result.rows[0]!.id;
}

async function reviewAs(
  reviewerId: string,
  contributionId: string,
  decision: string,
  note: string | null = null,
  copyright: string | null = null,
): Promise<Record<string, unknown>> {
  // withRoleCommit behaves like an HTTP RPC call: commits on success and
  // rolls back automatically when the function raises.
  // Use `select * from func(...)`, not `select (func(...)).*`: PostgreSQL may
  // evaluate a composite-returning function once per expanded attribute in a
  // select list, which would invoke this volatile RPC twice.
  return withRoleCommit(client, 'authenticated', reviewerId, async () => {
    const result = await client.query(
      `select * from public.review_contribution(
         $1, $2::public.contribution_status, $3, $4::public.copyright_status
       )`,
      [contributionId, decision, note, copyright],
    );
    return result.rows[0] as Record<string, unknown>;
  });
}

async function auditTablesFor(contributionId: string): Promise<string[]> {
  const result = await client.query<{ table_name: string }>(
    `select distinct table_name from public.audit_logs
     where contribution_id = $1 order by table_name`,
    [contributionId],
  );
  return result.rows.map((row) => row.table_name);
}

describe('moderation: NEW_BOOKSTORE', () => {
  it('claims, approves atomically and writes formal rows with linked audit logs', async () => {
    const location1 = randomUUID();
    const location2 = randomUUID();
    const monday = randomUUID();
    const tuesday = randomUUID();
    const special = randomUUID();
    const payload = {
      slug: 'approved-new-bookstore',
      name_zh: '核准新書店',
      name_en: 'Approved New Bookstore',
      name_original: null,
      description: '由社區提交並經審核的新書店。',
      operator_name: '測試營運者',
      official_website: 'https://approved.example.test',
      contact_phone: '+852 2000 0000',
      status: 'OPEN',
      established_at: '2020-05-01',
      categories: ['INDEPENDENT', 'SECOND_HAND'],
      locations: [
        {
          id: location1,
          branch_name: '中環店',
          district: 'CENTRAL_AND_WESTERN',
          address_zh: '香港中環測試街 10 號',
          address_en: '10 Test Street, Central',
          latitude: 22.2819,
          longitude: 114.1582,
          google_maps_place_id: 'ChIJ-test-place-1',
          location_note: null,
          is_primary: true,
        },
        {
          id: location2,
          branch_name: '沙田店',
          district: 'SHA_TIN',
          address_zh: '香港沙田測試路 20 號',
          latitude: 22.382,
          longitude: 114.188,
          is_primary: false,
        },
      ],
      opening_hours: [
        { id: monday, day_of_week: 1, opens_at: '10:00', closes_at: '19:00' },
        { id: tuesday, day_of_week: 2, is_closed: true },
        { id: special, specific_date: '2027-01-01', opens_at: '10:00', closes_at: '14:00' },
      ],
    };

    const contributionId = await createContribution(
      'NEW_BOOKSTORE',
      actors.member,
      null,
      null,
      payload,
    );

    const inReview = await reviewAs(actors.moderator, contributionId, 'IN_REVIEW');
    expect(inReview).toMatchObject({
      status: 'IN_REVIEW',
      reviewer_id: actors.moderator,
      reviewed_at: null,
      target_bookstore_id: null,
    });

    // Another moderator cannot steal a claimed review.
    await expect(reviewAs(actors.moderator2, contributionId, 'IN_REVIEW')).rejects.toThrow(
      /already being reviewed/,
    );
    // The submitter (a MEMBER) cannot approve it.
    await expect(reviewAs(actors.member, contributionId, 'APPROVED')).rejects.toThrow(/FORBIDDEN/);

    const approved = await reviewAs(actors.moderator, contributionId, 'APPROVED', '資料已核對');
    expect(approved).toMatchObject({
      status: 'APPROVED',
      reviewer_id: actors.moderator,
      review_note: '資料已核對',
    });
    expect(approved.reviewed_at).toBeTruthy();
    const newBookstoreId = approved.target_bookstore_id as string;
    expect(newBookstoreId).toMatch(/^[0-9a-f-]{36}$/);

    const bookstore = await client.query(
      `select id, slug, name_zh, name_en, status, established_at::text as established_at,
              operator_name, official_website, contact_phone, version, verified_at
       from public.bookstores where id = $1`,
      [newBookstoreId],
    );
    expect(bookstore.rows[0]).toMatchObject({
      id: newBookstoreId,
      slug: 'approved-new-bookstore',
      name_zh: '核准新書店',
      name_en: 'Approved New Bookstore',
      status: 'OPEN',
      established_at: '2020-05-01',
      operator_name: '測試營運者',
      official_website: 'https://approved.example.test',
      version: 1,
    });
    expect(bookstore.rows[0].verified_at).not.toBeNull();

    const locations = await client.query(
      `select id, district, is_primary from public.bookstore_locations
       where bookstore_id = $1 order by is_primary desc`,
      [newBookstoreId],
    );
    expect(locations.rows).toEqual([
      { id: location1, district: 'CENTRAL_AND_WESTERN', is_primary: true },
      { id: location2, district: 'SHA_TIN', is_primary: false },
    ]);

    const categories = await client.query(
      `select c.code from public.bookstore_categories bc
       join public.categories c on c.id = bc.category_id
       where bc.bookstore_id = $1 order by c.sort_order`,
      [newBookstoreId],
    );
    expect(categories.rows.map((row) => row.code)).toEqual(['INDEPENDENT', 'SECOND_HAND']);

    const hours = await client.query(
      `select id, day_of_week, specific_date::text as specific_date, is_closed, opens_at::text as opens_at, closes_at::text as closes_at
       from public.opening_hours where bookstore_id = $1 order by day_of_week nulls last, opens_at nulls first`,
      [newBookstoreId],
    );
    expect(hours.rows).toHaveLength(3);
    expect(hours.rows.map((row) => row.id)).toEqual(
      expect.arrayContaining([monday, tuesday, special]),
    );
    expect(hours.rows.find((row) => row.id === monday)).toMatchObject({
      opens_at: '10:00:00',
      closes_at: '19:00:00',
      is_closed: false,
    });
    expect(hours.rows.find((row) => row.id === tuesday)).toMatchObject({ is_closed: true });

    const provenance = await client.query(
      `select field_name, source_type, trust_level, contribution_id, created_by
       from public.data_sources where bookstore_id = $1`,
      [newBookstoreId],
    );
    expect(provenance.rows).toEqual([
      {
        field_name: '*',
        source_type: 'COMMUNITY_SUBMISSION',
        trust_level: 3,
        contribution_id: contributionId,
        created_by: actors.member,
      },
    ]);

    const tables = await auditTablesFor(contributionId);
    expect(tables).toEqual(
      expect.arrayContaining([
        'bookstores',
        'bookstore_locations',
        'bookstore_categories',
        'opening_hours',
        'data_sources',
        'contributions',
      ]),
    );
    const bookstoreAudit = await client.query(
      `select action, contribution_id, actor_id, new_data
       from public.audit_logs
       where table_name = 'bookstores' and record_id = $1`,
      [newBookstoreId],
    );
    expect(bookstoreAudit.rows[0]).toMatchObject({
      action: 'INSERT',
      contribution_id: contributionId,
      actor_id: actors.moderator,
    });
    expect(bookstoreAudit.rows[0].new_data.slug).toBe('approved-new-bookstore');

    // Final decisions are immutable.
    await expect(reviewAs(actors.moderator, contributionId, 'REJECTED', '翻案')).rejects.toThrow(
      /already final/,
    );
  });

  it('rolls back every write when a later payload step fails (duplicate slug, bad coordinates)', async () => {
    const basePayload = {
      slug: 'atomic-bookstore',
      name_zh: '原子書店',
      categories: ['GENERAL'],
      locations: [
        {
          district: 'WAN_CHAI',
          branch_name: '灣仔店',
          address_zh: '香港灣仔測試道 1 號',
          latitude: 22.2777,
          longitude: 114.1733,
          is_primary: true,
        },
      ],
    };

    const first = await createContribution('NEW_BOOKSTORE', actors.member, null, null, basePayload);
    await reviewAs(actors.moderator, first, 'APPROVED');
    const beforeCounts = await client.query(
      `select (select count(*)::int from public.bookstores) as bookstores,
              (select count(*)::int from public.bookstore_locations) as locations,
              (select count(*)::int from public.bookstore_categories) as categories`,
    );

    // Duplicate slug fails while inserting the bookstore itself.
    const duplicate = await createContribution(
      'NEW_BOOKSTORE',
      actors.member,
      null,
      null,
      basePayload,
    );
    await expect(reviewAs(actors.moderator, duplicate, 'APPROVED')).rejects.toThrow(
      /bookstores_slug_key|duplicate key/,
    );
    const duplicateAfter = await client.query(
      'select status, target_bookstore_id, reviewer_id from public.contributions where id = $1',
      [duplicate],
    );
    expect(duplicateAfter.rows[0]).toEqual({
      status: 'PENDING',
      target_bookstore_id: null,
      reviewer_id: null,
    });

    // A valid bookstore insert followed by an invalid second location must roll back the insert.
    const badPayload = {
      ...basePayload,
      slug: 'rollback-bookstore',
      locations: [
        ...basePayload.locations,
        {
          district: 'SHA_TIN',
          branch_name: '壞座標店',
          address_zh: '香港沙田測試路 2 號',
          latitude: 45.0,
          longitude: 114.188,
          is_primary: false,
        },
      ],
    };
    const bad = await createContribution('NEW_BOOKSTORE', actors.member, null, null, badPayload);
    await expect(reviewAs(actors.moderator, bad, 'APPROVED')).rejects.toThrow(
      /bookstore_locations_latitude_check/,
    );

    const afterCounts = await client.query(
      `select (select count(*)::int from public.bookstores) as bookstores,
              (select count(*)::int from public.bookstore_locations) as locations,
              (select count(*)::int from public.bookstore_categories) as categories`,
    );
    expect(afterCounts.rows[0]).toEqual(beforeCounts.rows[0]);
    const rollbackBookstore = await client.query(
      `select id from public.bookstores where slug = 'rollback-bookstore'`,
    );
    expect(rollbackBookstore.rowCount).toBe(0);
    const badAfter = await client.query(
      'select status, target_bookstore_id from public.contributions where id = $1',
      [bad],
    );
    expect(badAfter.rows[0]).toEqual({ status: 'PENDING', target_bookstore_id: null });
  });
});

describe('moderation: UPDATE_BOOKSTORE, ADD_LOCATION and UPDATE_LOCATION', () => {
  it('applies pinned bookstore updates, replaces categories and rejects stale versions', async () => {
    const store = await insertBookstore(client, { slug: 'update-target', nameZh: '更新前書店' });
    await insertLocation(client, store.id, { isPrimary: true });
    await client.query(
      'insert into public.bookstore_categories (bookstore_id, category_id) values ($1, $2)',
      [store.id, await categoryId(client, 'GENERAL')],
    );
    // Child inserts bump the parent bookstore version (1 → 3): this is the
    // version a fresh snapshot/export would carry.
    const seededVersionRow = await client.query<{ version: number }>(
      'select version from public.bookstores where id = $1',
      [store.id],
    );
    const seededVersion = seededVersionRow.rows[0]!.version;
    expect(seededVersion).toBe(3);

    const first = await createContribution('UPDATE_BOOKSTORE', actors.member, store.id, null, {
      expected_version: seededVersion,
      description: '更新後的簡介',
      status: 'TEMPORARILY_CLOSED',
      official_website: 'https://updated.example.test',
      categories: ['ART_DESIGN', 'PHOTOGRAPHY'],
    });
    const approved = await reviewAs(actors.moderator, first, 'APPROVED', '已核對官網');
    expect(approved.status).toBe('APPROVED');

    const afterFirst = await client.query(
      `select name_zh, description, status, official_website, version, verified_at
       from public.bookstores where id = $1`,
      [store.id],
    );
    expect(afterFirst.rows[0]).toMatchObject({
      name_zh: '更新前書店',
      description: '更新後的簡介',
      status: 'TEMPORARILY_CLOSED',
      official_website: 'https://updated.example.test',
      version: seededVersion + 1,
    });
    expect(afterFirst.rows[0].verified_at).not.toBeNull();
    const cats = await client.query(
      `select c.code from public.bookstore_categories bc
       join public.categories c on c.id = bc.category_id
       where bc.bookstore_id = $1 order by c.sort_order`,
      [store.id],
    );
    expect(cats.rows.map((row) => row.code)).toEqual(['ART_DESIGN', 'PHOTOGRAPHY']);
    expect(await auditTablesFor(first)).toEqual(
      expect.arrayContaining(['bookstores', 'bookstore_categories']),
    );

    // Stale expected_version is rejected atomically; no partial category/status changes.
    const stale = await createContribution('UPDATE_BOOKSTORE', actors.member, store.id, null, {
      expected_version: seededVersion,
      description: '過期更新不應寫入',
      categories: ['CHILDREN'],
    });
    await expect(reviewAs(actors.moderator, stale, 'APPROVED')).rejects.toThrow(/CONFLICT/);
    const afterStale = await client.query(
      'select description, version from public.bookstores where id = $1',
      [store.id],
    );
    expect(afterStale.rows[0]).toEqual({
      description: '更新後的簡介',
      version: seededVersion + 1,
    });
    const staleStatus = await client.query(
      'select status, reviewer_id from public.contributions where id = $1',
      [stale],
    );
    expect(staleStatus.rows[0]).toEqual({ status: 'PENDING', reviewer_id: null });
    const staleCats = await client.query(
      `select count(*)::int as count from public.bookstore_categories bc
       join public.categories c on c.id = bc.category_id
       where bc.bookstore_id = $1 and c.code = 'CHILDREN'`,
      [store.id],
    );
    expect(staleCats.rows[0].count).toBe(0);

    // Closing is a status change: the row and its children remain as history.
    const closing = await createContribution('UPDATE_BOOKSTORE', actors.member, store.id, null, {
      expected_version: seededVersion + 1,
      status: 'PERMANENTLY_CLOSED',
      description: '已結業，資料保留作紀錄。',
    });
    await reviewAs(actors.moderator, closing, 'APPROVED');
    const closed = await client.query(
      'select status, version, description from public.bookstores where id = $1',
      [store.id],
    );
    expect(closed.rows[0]).toEqual({
      status: 'PERMANENTLY_CLOSED',
      version: seededVersion + 2,
      description: '已結業，資料保留作紀錄。',
    });
    const locations = await client.query(
      'select count(*)::int as count from public.bookstore_locations where bookstore_id = $1',
      [store.id],
    );
    expect(locations.rows[0].count).toBe(1);
  });

  it('adds and updates branches while keeping a single primary location', async () => {
    const store = await insertBookstore(client, { slug: 'branch-store' });
    const oldPrimary = await insertLocation(client, store.id, {
      district: 'CENTRAL_AND_WESTERN',
      isPrimary: true,
    });
    const newLocation = randomUUID();

    const add = await createContribution('ADD_LOCATION', actors.member, store.id, null, {
      id: newLocation,
      district: 'SHA_TIN',
      branch_name: '沙田分店',
      address_zh: '香港沙田測試路 1 號',
      address_en: '1 Test Road, Sha Tin',
      latitude: 22.382,
      longitude: 114.188,
      is_primary: true,
    });
    await reviewAs(actors.moderator, add, 'APPROVED');

    const added = await client.query(
      `select id, district, is_primary, branch_name from public.bookstore_locations
       where bookstore_id = $1 order by is_primary desc`,
      [store.id],
    );
    expect(added.rowCount).toBe(2);
    expect(added.rows[0]).toMatchObject({
      id: newLocation,
      district: 'SHA_TIN',
      is_primary: true,
      branch_name: '沙田分店',
    });
    expect(added.rows[1]).toMatchObject({ id: oldPrimary, is_primary: false });

    const update = await createContribution(
      'UPDATE_LOCATION',
      actors.member,
      store.id,
      newLocation,
      {
        address_zh: '香港沙田更正路 2 號',
        latitude: 22.383,
        longitude: 114.189,
        is_primary: false,
        location_note: '更正門牌',
      },
    );
    await reviewAs(actors.moderator, update, 'APPROVED');
    const updated = await client.query(
      `select address_zh, latitude, longitude, is_primary, location_note
       from public.bookstore_locations where id = $1`,
      [newLocation],
    );
    expect(updated.rows[0]).toEqual({
      address_zh: '香港沙田更正路 2 號',
      latitude: 22.383,
      longitude: 114.189,
      is_primary: false,
      location_note: '更正門牌',
    });
    const count = await client.query(
      'select count(*)::int as count from public.bookstore_locations where bookstore_id = $1',
      [store.id],
    );
    expect(count.rows[0].count).toBe(2);
  });
});

describe('moderation: review decisions and REPORT_ERROR', () => {
  it('handles claims, revision requests, rejection reasons, finality and self-review', async () => {
    const store = await insertBookstore(client, { slug: 'report-store' });
    const report = await createContribution('REPORT_ERROR', actors.member, store.id, null, {
      message: '營業時間與官網不符',
    });

    const claimed = await reviewAs(actors.moderator, report, 'IN_REVIEW');
    expect(claimed).toMatchObject({
      status: 'IN_REVIEW',
      reviewer_id: actors.moderator,
      reviewed_at: null,
    });

    const approved = await reviewAs(actors.moderator, report, 'APPROVED', '已轉交資料更新');
    expect(approved.status).toBe('APPROVED');
    expect(approved.review_note).toBe('已轉交資料更新');
    const storeAfter = await client.query('select version from public.bookstores where id = $1', [
      store.id,
    ]);
    expect(storeAfter.rows[0].version).toBe(1);
    const reportAudit = await client.query(
      `select table_name, action, contribution_id from public.audit_logs
       where table_name = 'contributions' and record_id = $1 order by id`,
      [report],
    );
    expect(reportAudit.rows.map((row) => row.action)).toEqual(['INSERT', 'UPDATE', 'UPDATE']);
    expect(reportAudit.rows.at(-1)!.contribution_id).toBe(report);

    const needsWork = await createContribution('REPORT_ERROR', actors.member, store.id, null, {
      message: '需要更多說明的回報',
    });
    await expect(reviewAs(actors.moderator, needsWork, 'REJECTED')).rejects.toThrow(
      /REVIEW_NOTE_REQUIRED/,
    );
    const revised = await reviewAs(
      actors.moderator,
      needsWork,
      'NEEDS_REVISION',
      '請補充官方來源連結',
    );
    expect(revised).toMatchObject({
      status: 'NEEDS_REVISION',
      review_note: '請補充官方來源連結',
    });
    const rejected = await reviewAs(actors.moderator, needsWork, 'REJECTED', '重複回報');
    expect(rejected).toMatchObject({ status: 'REJECTED', review_note: '重複回報' });
    await expect(reviewAs(actors.moderator, needsWork, 'APPROVED')).rejects.toThrow(
      /already final/,
    );

    // Even a moderator cannot review their own submission.
    const own = await createContribution('REPORT_ERROR', actors.moderator, store.id, null, {
      message: '審核員自己的回報',
    });
    await expect(reviewAs(actors.moderator, own, 'APPROVED')).rejects.toThrow(
      /cannot review their own contribution/,
    );
  });
});

describe('moderation: ADD_IMAGE storage workflow', () => {
  it('commits public image metadata only after Storage copy + copyright check, supports cover replacement and deletion cleanup', async () => {
    const store = await insertBookstore(client, { slug: 'image-flow-store' });
    await insertLocation(client, store.id, { isPrimary: true });

    const contributionId = await createContribution('ADD_IMAGE', actors.member, store.id, null, {
      is_cover: true,
    });
    const imageId = randomUUID();
    const pendingPath = `${actors.member}/${contributionId}/front.jpg`;

    const insertedImage = await withRoleCommit(client, 'authenticated', actors.member, async () => {
      const result = await client.query(
        `insert into public.bookstore_images (
           id, bookstore_id, contribution_id, storage_bucket, storage_path,
           image_type, source_type, copyright_status, review_status, is_public,
           is_cover, mime_type, size_bytes, uploaded_by, alt_text_zh
         ) values (
           $1, $2, $3, 'bookstore-pending', $4, 'EXTERIOR', 'USER_UPLOAD',
           'PENDING', 'PENDING', false, false, 'image/jpeg', 2048, $5, '書店門面'
         ) returning id, storage_bucket, review_status, is_public`,
        [imageId, store.id, contributionId, pendingPath, actors.member],
      );
      return result.rows[0];
    });
    expect(insertedImage).toEqual({
      id: imageId,
      storage_bucket: 'bookstore-pending',
      review_status: 'PENDING',
      is_public: false,
    });

    const insertedObject = await withRoleCommit(
      client,
      'authenticated',
      actors.member,
      async () => {
        const result = await client.query(
          `insert into storage.objects (bucket_id, name, metadata)
           values ('bookstore-pending', $1, '{"mimetype":"image/jpeg","size":2048}'::jsonb)
           returning id, bucket_id, name`,
          [pendingPath],
        );
        return result.rows[0];
      },
    );
    expect(insertedObject).toMatchObject({ bucket_id: 'bookstore-pending', name: pendingPath });

    // Before approval: anonymous and other members cannot see anything.
    const anonBefore = await withRole(client, 'anon', null, async () => ({
      images: (await client.query('select id from public.bookstore_images')).rowCount,
      objects: (await client.query('select id from storage.objects')).rowCount,
    }));
    expect(anonBefore).toEqual({ images: 0, objects: 0 });
    const otherMemberBefore = await withRole(client, 'authenticated', actors.member2, async () => ({
      images: (await client.query('select id from public.bookstore_images')).rowCount,
      objects: (await client.query('select id from storage.objects')).rowCount,
    }));
    expect(otherMemberBefore).toEqual({ images: 0, objects: 0 });
    const moderatorBefore = await withRole(client, 'authenticated', actors.moderator, async () => ({
      images: (await client.query('select id from public.bookstore_images')).rowCount,
      objects: (await client.query('select id from storage.objects')).rowCount,
    }));
    expect(moderatorBefore).toEqual({ images: 1, objects: 1 });
    const ownerBefore = await withRole(client, 'authenticated', actors.member, async () => ({
      images: (await client.query('select id from public.bookstore_images')).rowCount,
      objects: (await client.query('select id from storage.objects')).rowCount,
    }));
    expect(ownerBefore).toEqual({ images: 1, objects: 1 });

    // Approval without copyright clearance fails and changes nothing.
    await expect(
      reviewAs(actors.moderator, contributionId, 'APPROVED', '照片清晰', null),
    ).rejects.toThrow(/COPYRIGHT_REQUIRED/);
    const stillPending = await client.query(
      `select (select storage_bucket from public.bookstore_images where id = $1) as bucket,
              (select count(*)::int from storage.objects where bucket_id = 'bookstore-public') as public_objects,
              (select status from public.contributions where id = $2) as status`,
      [imageId, contributionId],
    );
    expect(stillPending.rows[0]).toEqual({
      bucket: 'bookstore-pending',
      public_objects: 0,
      status: 'PENDING',
    });

    // Even with copyright cleared, the DB refuses to approve until the trusted
    // orchestrator has copied the object into bookstore-public via Storage API.
    // (The database must never rewrite storage.objects to 'move' bytes.)
    await expect(
      reviewAs(actors.moderator, contributionId, 'APPROVED', '照片清晰', 'AUTHORIZED'),
    ).rejects.toThrow(/STORAGE_NOT_READY/);
    const noCopy = await client.query(
      `select (select storage_bucket from public.bookstore_images where id = $1) as bucket,
              (select count(*)::int from storage.objects where bucket_id = 'bookstore-public') as public_objects,
              (select status from public.contributions where id = $2) as status`,
      [imageId, contributionId],
    );
    expect(noCopy.rows[0]).toEqual({
      bucket: 'bookstore-pending',
      public_objects: 0,
      status: 'PENDING',
    });

    const publicPath = `${store.id}/${imageId}/front.jpg`;
    // Simulate the trusted server-side Storage API copy (bucket.copy) that runs
    // before the RPC: it creates the public object row + bytes.
    await client.query(
      `insert into storage.objects (bucket_id, name, metadata)
       values ('bookstore-public', $1, '{"mimetype":"image/jpeg","size":2048}'::jsonb)`,
      [publicPath],
    );

    const approved = await reviewAs(
      actors.moderator,
      contributionId,
      'APPROVED',
      '照片清晰，版權已確認',
      'AUTHORIZED',
    );
    expect(approved.status).toBe('APPROVED');

    const imageAfter = await client.query(
      `select storage_bucket, storage_path, review_status, copyright_status, is_public,
              is_cover, reviewed_by, reviewed_at
       from public.bookstore_images where id = $1`,
      [imageId],
    );
    expect(imageAfter.rows[0]).toMatchObject({
      storage_bucket: 'bookstore-public',
      storage_path: publicPath,
      review_status: 'APPROVED',
      copyright_status: 'AUTHORIZED',
      is_public: true,
      is_cover: true,
      reviewed_by: actors.moderator,
    });
    expect(imageAfter.rows[0].reviewed_at).not.toBeNull();

    // The pending copy still exists until the orchestrator removes it after the
    // RPC commits (cleanup failure would only leave a private orphan).
    const objectsDuringCleanup = await client.query(
      `select bucket_id from storage.objects order by bucket_id`,
    );
    expect(objectsDuringCleanup.rows).toEqual([
      { bucket_id: 'bookstore-pending' },
      { bucket_id: 'bookstore-public' },
    ]);
    await client.query(
      `delete from storage.objects where bucket_id = 'bookstore-pending' and name = $1`,
      [pendingPath],
    );

    const objectsAfter = await client.query(
      `select bucket_id, name from storage.objects order by bucket_id`,
    );
    expect(objectsAfter.rows).toEqual([{ bucket_id: 'bookstore-public', name: publicPath }]);

    const anonAfter = await withRole(client, 'anon', null, async () => ({
      images: (await client.query('select id from public.bookstore_images')).rows,
      objects: (await client.query('select bucket_id, name from storage.objects')).rows,
    }));
    expect(anonAfter.images).toHaveLength(1);
    expect(anonAfter.objects).toEqual([{ bucket_id: 'bookstore-public', name: publicPath }]);

    // Second image approved with cover=true replaces the cover atomically.
    const contribution2 = await createContribution('ADD_IMAGE', actors.member, store.id, null, {
      is_cover: true,
    });
    const image2 = randomUUID();
    const pendingPath2 = `${actors.member}/${contribution2}/inside.png`;
    await withRoleCommit(client, 'authenticated', actors.member, async () => {
      await client.query(
        `insert into public.bookstore_images (
           id, bookstore_id, contribution_id, storage_bucket, storage_path,
           image_type, source_type, copyright_status, review_status, is_public,
           is_cover, mime_type, size_bytes, uploaded_by
         ) values (
           $1, $2, $3, 'bookstore-pending', $4, 'INTERIOR', 'USER_UPLOAD',
           'PENDING', 'PENDING', false, false, 'image/png', 4096, $5
         )`,
        [image2, store.id, contribution2, pendingPath2, actors.member],
      );
      await client.query(
        `insert into storage.objects (bucket_id, name, metadata)
         values ('bookstore-pending', $1, '{"mimetype":"image/png","size":4096}'::jsonb)`,
        [pendingPath2],
      );
    });
    const publicPath2 = `${store.id}/${image2}/inside.png`;
    await client.query(
      `insert into storage.objects (bucket_id, name, metadata)
       values ('bookstore-public', $1, '{"mimetype":"image/png","size":4096}'::jsonb)`,
      [publicPath2],
    );
    await reviewAs(actors.moderator2, contribution2, 'APPROVED', '室內照片已授權', 'PUBLIC_DOMAIN');
    // Simulated post-approval cleanup of the pending original.
    await client.query(
      `delete from storage.objects where bucket_id = 'bookstore-pending' and name = $1`,
      [pendingPath2],
    );
    const covers = await client.query(
      `select id, is_cover, is_public from public.bookstore_images
       where bookstore_id = $1 order by is_cover desc`,
      [store.id],
    );
    expect(covers.rows).toEqual([
      { id: image2, is_cover: true, is_public: true },
      { id: imageId, is_cover: false, is_public: true },
    ]);

    // ADMIN metadata deletion writes an audit row; the trusted orchestrator
    // then removes the physical object via Storage API (simulated here).
    const deleted = await withRoleCommit(client, 'authenticated', actors.admin, async () => {
      await client.query('select public.admin_delete_bookstore_image($1)', [image2]);
      return true;
    });
    expect(deleted).toBe(true);
    const metadataGone = await client.query(
      'select count(*)::int as count from public.bookstore_images where id = $1',
      [image2],
    );
    expect(metadataGone.rows[0].count).toBe(0);
    await client.query('delete from storage.objects where bucket_id = $1 and name = $2', [
      'bookstore-public',
      publicPath2,
    ]);
    const afterDelete = await client.query(
      `select (select count(*)::int from public.bookstore_images where id = $1) as images,
              (select count(*)::int from storage.objects where name = $2) as objects,
              (select count(*)::int from public.audit_logs
               where table_name = 'bookstore_images' and action = 'DELETE' and record_id = $1) as audits`,
      [image2, `${store.id}/${image2}/inside.png`],
    );
    expect(afterDelete.rows[0]).toEqual({ images: 0, objects: 0, audits: 1 });

    // Rejecting a new image keeps its file private and marks metadata rejected.
    const contribution3 = await createContribution('ADD_IMAGE', actors.member, store.id, null, {});
    const image3 = randomUUID();
    const pendingPath3 = `${actors.member}/${contribution3}/blurry.webp`;
    await withRoleCommit(client, 'authenticated', actors.member, async () => {
      await client.query(
        `insert into public.bookstore_images (
           id, bookstore_id, contribution_id, storage_bucket, storage_path,
           image_type, source_type, copyright_status, review_status, is_public,
           is_cover, mime_type, size_bytes, uploaded_by
         ) values (
           $1, $2, $3, 'bookstore-pending', $4, 'OTHER', 'USER_UPLOAD',
           'PENDING', 'PENDING', false, false, 'image/webp', 1024, $5
         )`,
        [image3, store.id, contribution3, pendingPath3, actors.member],
      );
      await client.query(
        `insert into storage.objects (bucket_id, name, metadata)
         values ('bookstore-pending', $1, '{"mimetype":"image/webp","size":1024}'::jsonb)`,
        [pendingPath3],
      );
    });
    const rejected = await reviewAs(actors.moderator, contribution3, 'REJECTED', '照片模糊');
    expect(rejected).toMatchObject({ status: 'REJECTED', review_note: '照片模糊' });
    const rejectedImage = await client.query(
      `select storage_bucket, review_status, is_public, reviewed_by
       from public.bookstore_images where id = $1`,
      [image3],
    );
    expect(rejectedImage.rows[0]).toEqual({
      storage_bucket: 'bookstore-pending',
      review_status: 'REJECTED',
      is_public: false,
      reviewed_by: actors.moderator,
    });
    const rejectedObject = await client.query(
      `select bucket_id from storage.objects where name = $1`,
      [pendingPath3],
    );
    expect(rejectedObject.rows[0]).toEqual({ bucket_id: 'bookstore-pending' });
    const anonVisible = await withRole(
      client,
      'anon',
      null,
      async () => (await client.query('select id from public.bookstore_images')).rowCount,
    );
    expect(anonVisible).toBe(1);
  });
});
