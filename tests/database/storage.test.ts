import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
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
let adminId: string;
let moderatorId: string;
let memberA: string;
let memberB: string;
let storeId: string;

beforeAll(async () => {
  client = await openTestClient();
});

beforeEach(async () => {
  await cleanAllData(client);
  adminId = await seedUser(client, 'Storage Admin');
  moderatorId = await seedUser(client, 'Storage Moderator');
  memberA = await seedUser(client, 'Storage Member A');
  memberB = await seedUser(client, 'Storage Member B');
  await promoteWithServiceRole(client, adminId, 'ADMIN');
  await promoteWithServiceRole(client, moderatorId, 'MODERATOR');
  const store = await insertBookstore(client, { slug: 'storage-store' });
  storeId = store.id;
  await insertLocation(client, storeId, { isPrimary: true });
});

afterAll(async () => {
  await cleanAllData(client);
  await client.end();
});

async function createImageContribution(memberId: string): Promise<string> {
  const result = await client.query<{ id: string }>(
    `insert into public.contributions
       (contribution_type, submitted_by, target_bookstore_id, payload)
     values ('ADD_IMAGE', $1, $2, '{}'::jsonb) returning id`,
    [memberId, storeId],
  );
  return result.rows[0]!.id;
}

async function insertObject(bucket: string, path: string): Promise<void> {
  await client.query(
    `insert into storage.objects (bucket_id, name, metadata)
     values ($1, $2, '{"mimetype":"image/jpeg","size":1024}'::jsonb)`,
    [bucket, path],
  );
}

describe('pending Storage bucket policies', () => {
  it('lets members upload only to their own pending-contribution path with an allowed image filename', async () => {
    const ownContribution = await createImageContribution(memberA);
    const ownContribution2 = await createImageContribution(memberA);
    const otherContribution = await createImageContribution(memberB);
    const ownPath = `${memberA}/${ownContribution}/front.jpg`;

    const uploaded = await withRoleCommit(client, 'authenticated', memberA, async () => {
      const result = await client.query(
        `insert into storage.objects (bucket_id, name, metadata)
         values ('bookstore-pending', $1, '{"mimetype":"image/jpeg","size":1024}'::jsonb)
         returning id, bucket_id, name`,
        [ownPath],
      );
      return result.rows[0];
    });
    expect(uploaded).toMatchObject({ bucket_id: 'bookstore-pending', name: ownPath });

    // The owner can see their own pending object; another member and anon cannot.
    const seen = await withRole(client, 'authenticated', memberA, async () =>
      (await client.query('select name from storage.objects')).rows.map((row) => row.name),
    );
    expect(seen).toEqual([ownPath]);
    const otherSees = await withRole(
      client,
      'authenticated',
      memberB,
      async () => (await client.query('select name from storage.objects')).rowCount,
    );
    expect(otherSees).toBe(0);
    const anonSees = await withRole(
      client,
      'anon',
      null,
      async () => (await client.query('select name from storage.objects')).rowCount,
    );
    expect(anonSees).toBe(0);
    const staffSees = await withRole(
      client,
      'authenticated',
      moderatorId,
      async () => (await client.query('select name from storage.objects')).rowCount,
    );
    expect(staffSees).toBe(1);

    // Wrong owner folder.
    await expect(
      withRole(client, 'authenticated', memberA, () =>
        client.query(
          `insert into storage.objects (bucket_id, name) values ('bookstore-pending', $1)`,
          [`${memberB}/${ownContribution2}/wrong-owner.jpg`],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);

    // Someone else's contribution id in the second folder.
    await expect(
      withRole(client, 'authenticated', memberA, () =>
        client.query(
          `insert into storage.objects (bucket_id, name) values ('bookstore-pending', $1)`,
          [`${memberA}/${otherContribution}/stolen.jpg`],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);

    // Public bucket cannot be written by a client.
    await expect(
      withRole(client, 'authenticated', memberA, () =>
        client.query(
          `insert into storage.objects (bucket_id, name) values ('bookstore-public', $1)`,
          [`${storeId}/${randomUUID()}/public.jpg`],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);

    // Filename / extension must be an allowed image type.
    for (const badName of ['payload.exe', 'photo.gif', 'photo.svg', 'noextension']) {
      await expect(
        withRole(client, 'authenticated', memberA, () =>
          client.query(
            `insert into storage.objects (bucket_id, name) values ('bookstore-pending', $1)`,
            [`${memberA}/${ownContribution2}/${badName}`],
          ),
        ),
      ).rejects.toThrow(/row-level security/i);
    }

    // Extra folder depth must be rejected by the folder-count rule.
    await expect(
      withRole(client, 'authenticated', memberA, () =>
        client.query(
          `insert into storage.objects (bucket_id, name) values ('bookstore-pending', $1)`,
          [`${memberA}/${ownContribution2}/extra/deep.jpg`],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);

    // Anonymous upload denied.
    await expect(
      withRole(client, 'anon', null, () =>
        client.query(
          `insert into storage.objects (bucket_id, name) values ('bookstore-pending', $1)`,
          [`${memberA}/${ownContribution2}/anon.jpg`],
        ),
      ),
    ).rejects.toThrow(/row-level security|permission denied/i);

    // Another member cannot delete A's object.
    await withRole(client, 'authenticated', memberB, async () => {
      const deleted = await client.query('delete from storage.objects where name = $1', [ownPath]);
      expect(deleted.rowCount).toBe(0);
    });

    // A's own upload for an already-rejected contribution is not allowed.
    await client.query(
      `update public.contributions set status = 'REJECTED', reviewer_id = $1, reviewed_at = now(), review_note = 'no' where id = $2`,
      [moderatorId, ownContribution2],
    );
    await expect(
      withRole(client, 'authenticated', memberA, () =>
        client.query(
          `insert into storage.objects (bucket_id, name) values ('bookstore-pending', $1)`,
          [`${memberA}/${ownContribution2}/late.jpg`],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it('allows an owner to delete their own pending object and metadata, but not after review is closed', async () => {
    const contribution = await createImageContribution(memberA);
    const path = `${memberA}/${contribution}/disposable.png`;
    const imageId = randomUUID();

    await withRoleCommit(client, 'authenticated', memberA, async () => {
      await client.query(
        `insert into storage.objects (bucket_id, name, metadata)
         values ('bookstore-pending', $1, '{"mimetype":"image/png","size":2048}'::jsonb)`,
        [path],
      );
      await client.query(
        `insert into public.bookstore_images (
           id, bookstore_id, contribution_id, storage_bucket, storage_path,
           image_type, source_type, mime_type, size_bytes, uploaded_by
         ) values ($1, $2, $3, 'bookstore-pending', $4, 'OTHER', 'USER_UPLOAD',
                   'image/png', 2048, $5)`,
        [imageId, storeId, contribution, path, memberA],
      );
    });

    await withRole(client, 'authenticated', memberB, async () => {
      const deletedObject = await client.query('delete from storage.objects where name = $1', [
        path,
      ]);
      const deletedImage = await client.query('delete from public.bookstore_images where id = $1', [
        imageId,
      ]);
      expect(deletedObject.rowCount).toBe(0);
      expect(deletedImage.rowCount).toBe(0);
    });

    await withRoleCommit(client, 'authenticated', memberA, async () => {
      const deletedObject = await client.query('delete from storage.objects where name = $1', [
        path,
      ]);
      const deletedImage = await client.query('delete from public.bookstore_images where id = $1', [
        imageId,
      ]);
      expect(deletedObject.rowCount).toBe(1);
      expect(deletedImage.rowCount).toBe(1);
    });

    const remaining = await client.query(
      `select (select count(*)::int from storage.objects where name = $1) as objects,
              (select count(*)::int from public.bookstore_images where id = $2) as images`,
      [path, imageId],
    );
    expect(remaining.rows[0]).toEqual({ objects: 0, images: 0 });
  });
});

describe('bookstore_images RLS and public visibility', () => {
  it('registers only private pending metadata in the caller’s own pending path', async () => {
    const contribution = await createImageContribution(memberA);
    const otherContribution = await createImageContribution(memberB);
    const imageId = randomUUID();
    const pendingPath = `${memberA}/${contribution}/cover.jpg`;

    const insertImage = (overrides: Partial<Record<string, unknown>> = {}) => {
      const values = {
        id: randomUUID(),
        contributionId: contribution,
        bucket: 'bookstore-pending',
        path: pendingPath,
        uploadedBy: memberA,
        review: 'PENDING',
        copyright: 'PENDING',
        isPublic: false,
        isCover: false,
        ...overrides,
      };
      // Commit successful registrations; rejected attempts roll back automatically.
      return withRoleCommit(client, 'authenticated', memberA, async () => {
        const result = await client.query<{
          id: string;
          review_status: string;
          is_public: boolean;
        }>(
          `insert into public.bookstore_images (
             id, bookstore_id, contribution_id, storage_bucket, storage_path,
             image_type, source_type, copyright_status, review_status, is_public,
             is_cover, mime_type, size_bytes, uploaded_by, reviewed_by, reviewed_at
           ) values (
             $1, $2, $3, $4, $5, 'EXTERIOR', 'USER_UPLOAD',
             $6::public.copyright_status, $7::public.image_review_status, $8,
             $9, 'image/jpeg', 1024, $10,
             case when $7 = 'PENDING' then null::uuid else $10 end,
             case when $7 = 'PENDING' then null::timestamptz else now() end
           ) returning id, review_status, is_public`,
          [
            values.id,
            storeId,
            values.contributionId,
            values.bucket,
            values.path,
            values.copyright,
            values.review,
            values.isPublic,
            values.isCover,
            values.uploadedBy,
          ],
        );
        return result.rows[0];
      });
    };

    // Unowned / forged state is rejected even before it could become public.
    await expect(insertImage({ uploadedBy: memberB })).rejects.toThrow(/row-level security/i);
    await expect(insertImage({ contributionId: otherContribution })).rejects.toThrow(
      /row-level security/i,
    );
    await expect(insertImage({ path: `${memberB}/${contribution}/cover.jpg` })).rejects.toThrow(
      /row-level security/i,
    );
    await expect(insertImage({ bucket: 'bookstore-public' })).rejects.toThrow(
      /row-level security|bookstore_images_public_state/,
    );
    await expect(insertImage({ isPublic: true })).rejects.toThrow(
      /row-level security|bookstore_images_public_state/,
    );
    await expect(
      insertImage({ contributionId: otherContribution, uploadedBy: memberA }),
    ).rejects.toThrow(/row-level security/i);

    // A valid pending registration succeeds and stays private.
    const inserted = await insertImage({ id: imageId });
    expect(inserted).toEqual({ id: imageId, review_status: 'PENDING', is_public: false });

    const visibility = await withRole(
      client,
      'authenticated',
      memberB,
      async () => (await client.query('select id from public.bookstore_images')).rowCount,
    );
    expect(visibility).toBe(0);
    const anonVisibility = await withRole(
      client,
      'anon',
      null,
      async () => (await client.query('select id from public.bookstore_images')).rowCount,
    );
    expect(anonVisibility).toBe(0);
    const staffVisibility = await withRole(
      client,
      'authenticated',
      moderatorId,
      async () => (await client.query('select id from public.bookstore_images')).rowCount,
    );
    expect(staffVisibility).toBe(1);

    // A member cannot approve their own metadata by direct UPDATE.
    await withRole(client, 'authenticated', memberA, async () => {
      const updated = await client.query(
        `update public.bookstore_images
         set review_status = 'APPROVED', copyright_status = 'AUTHORIZED',
             storage_bucket = 'bookstore-public', is_public = true
         where id = $1`,
        [imageId],
      );
      expect(updated.rowCount).toBe(0);
    });
    const untouched = await client.query(
      'select review_status, is_public from public.bookstore_images where id = $1',
      [imageId],
    );
    expect(untouched.rows[0]).toEqual({ review_status: 'PENDING', is_public: false });
  });

  it('exposes only approved and copyright-cleared images and public-bucket objects to anonymous readers', async () => {
    const pendingImageId = randomUUID();
    const pendingContribution = await createImageContribution(memberA);
    const pendingPath = `${memberA}/${pendingContribution}/pending.jpg`;
    const publicImageId = randomUUID();
    const publicPath = `${storeId}/${publicImageId}/approved.jpg`;

    await client.query(
      `insert into public.bookstore_images (
         id, bookstore_id, contribution_id, storage_bucket, storage_path,
         image_type, source_type, copyright_status, review_status, is_public,
         is_cover, mime_type, size_bytes, uploaded_by
       ) values ($1, $2, $3, 'bookstore-pending', $4, 'OTHER', 'USER_UPLOAD',
                 'PENDING', 'PENDING', false, false, 'image/jpeg', 1024, $5)`,
      [pendingImageId, storeId, pendingContribution, pendingPath, memberA],
    );
    await insertObject('bookstore-pending', pendingPath);

    await client.query(
      `insert into public.bookstore_images (
         id, bookstore_id, storage_bucket, storage_path, image_type, source_type,
         copyright_status, review_status, is_public, is_cover, mime_type, size_bytes,
         uploaded_by, reviewed_by, reviewed_at
       ) values ($1, $2, 'bookstore-public', $3, 'EXTERIOR', 'USER_UPLOAD',
                 'LICENSED', 'APPROVED', true, true, 'image/jpeg', 2048, $4, $5, now())`,
      [publicImageId, storeId, publicPath, memberA, moderatorId],
    );
    await insertObject('bookstore-public', publicPath);

    const anonView = await withRole(client, 'anon', null, async () => ({
      images: (await client.query('select id from public.bookstore_images')).rows,
      objects: (await client.query('select bucket_id, name from storage.objects')).rows,
    }));
    expect(anonView.images).toEqual([{ id: publicImageId }]);
    expect(anonView.objects).toEqual([{ bucket_id: 'bookstore-public', name: publicPath }]);

    const memberBView = await withRole(client, 'authenticated', memberB, async () => ({
      images: (await client.query('select id from public.bookstore_images')).rows,
      objects: (await client.query('select name from storage.objects')).rows,
    }));
    expect(memberBView.images).toEqual([{ id: publicImageId }]);
    expect(memberBView.objects).toEqual([{ name: publicPath }]);

    const staffView = await withRole(client, 'authenticated', moderatorId, async () => ({
      images: (await client.query('select id from public.bookstore_images order by is_public'))
        .rows,
      objects: (await client.query('select bucket_id from storage.objects order by bucket_id'))
        .rows,
    }));
    expect(staffView.images).toHaveLength(2);
    expect(staffView.objects).toEqual([
      { bucket_id: 'bookstore-pending' },
      { bucket_id: 'bookstore-public' },
    ]);

    // Clients cannot mutate/delete public-bucket objects directly.
    for (const role of ['anon', 'authenticated'] as const) {
      const actor = role === 'anon' ? null : memberA;
      const result = await withRole(client, role, actor, async () => {
        const updated = await client.query(`update storage.objects set name = $1 where name = $2`, [
          `${storeId}/${publicImageId}/renamed.jpg`,
          publicPath,
        ]);
        const deleted = await client.query('delete from storage.objects where name = $1', [
          publicPath,
        ]);
        return { updated: updated.rowCount, deleted: deleted.rowCount };
      });
      expect(result).toEqual({ updated: 0, deleted: 0 });
    }

    // A member cannot move/copy an object into the public bucket.
    await expect(
      withRole(client, 'authenticated', memberA, () =>
        client.query(`update storage.objects set bucket_id = 'bookstore-public' where name = $1`, [
          pendingPath,
        ]),
      ),
    ).resolves.toMatchObject({ rowCount: 0 });

    // Anonymous writes to pending objects are denied.
    await expect(
      withRole(client, 'anon', null, () =>
        client.query(
          `insert into storage.objects (bucket_id, name) values ('bookstore-pending', $1)`,
          [`${memberA}/${pendingContribution}/anon.jpg`],
        ),
      ),
    ).rejects.toThrow(/row-level security|permission denied/i);
  });
});
