-- HK Bookstore Atlas — Stage 1
-- 20261231000700_storage.sql
-- Private pending bucket + public approved bucket, path-isolated policies.
-- Supabase Storage stores object metadata in storage.objects; the
-- transactional review RPC moves the row from pending to public only after
-- review and copyright clearance have both succeeded.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  (
    'bookstore-pending',
    'bookstore-pending',
    false,
    5242880,
    array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
  ),
  (
    'bookstore-public',
    'bookstore-public',
    true,
    5242880,
    array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
  )
on conflict (id) do update
set
  name = excluded.name,
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Private pending uploads: {user_id}/{contribution_id}/{filename}
-- Supabase's storage.foldername(name) returns every path segment except the
-- filename, so a valid pending path has exactly two folder segments.

drop policy if exists hkb_pending_select_own_or_staff on storage.objects;
create policy hkb_pending_select_own_or_staff
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'bookstore-pending'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.is_moderator_or_admin()
    )
  );

drop policy if exists hkb_pending_insert_own on storage.objects;
create policy hkb_pending_insert_own
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'bookstore-pending'
    and (storage.foldername(name))[1] = auth.uid()::text
    and coalesce(array_length(storage.foldername(name), 1), 0) = 2
    and exists (
      select 1
      from public.contributions c
      where c.id::text = (storage.foldername(name))[2]
        and c.submitted_by = auth.uid()
        and c.contribution_type = 'ADD_IMAGE'
        and c.status in ('PENDING', 'NEEDS_REVISION')
    )
    and name ~* '^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9][A-Za-z0-9._-]{0,119}\.(jpe?g|png|webp|avif)$'
  );

-- Owners may remove a pending object while their contribution is still open.
-- UPDATE is intentionally not granted: replace = delete + upload, or an
-- administrator removes the approved image via admin_delete_bookstore_image.
drop policy if exists hkb_pending_delete_own on storage.objects;
create policy hkb_pending_delete_own
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'bookstore-pending'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1
      from public.contributions c
      where c.id::text = (storage.foldername(name))[2]
        and c.submitted_by = auth.uid()
        and c.contribution_type = 'ADD_IMAGE'
        and c.status in ('PENDING', 'NEEDS_REVISION')
    )
  );

-- The public bucket is read-only for clients. No INSERT/UPDATE/DELETE policy
-- is defined for anon or authenticated; only service_role (bypasses RLS) and
-- the SECURITY DEFINER RPC can place objects here.
drop policy if exists hkb_public_select_all on storage.objects;
create policy hkb_public_select_all
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'bookstore-public');
