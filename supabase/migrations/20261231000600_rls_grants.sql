-- HK Bookstore Atlas — Stage 1
-- 20261231000600_rls_grants.sql
-- Row Level Security policies and explicit Data API grants.
-- ANONYMOUS = Supabase `anon` role; registered users = `authenticated`.
-- MEMBER / MODERATOR / ADMIN are stored in public.profiles.role.

alter table public.profiles enable row level security;
alter table public.bookstores enable row level security;
alter table public.bookstore_locations enable row level security;
alter table public.categories enable row level security;
alter table public.bookstore_categories enable row level security;
alter table public.opening_hours enable row level security;
alter table public.bookstore_images enable row level security;
alter table public.data_sources enable row level security;
alter table public.contributions enable row level security;
alter table public.audit_logs enable row level security;

-- ---------------------------------------------------------------------------
-- profiles: own row (or staff), and only non-privileged columns are updatable
-- ---------------------------------------------------------------------------
create policy profiles_select_own_or_staff
  on public.profiles for select
  to authenticated
  using (id = auth.uid() or public.is_moderator_or_admin());

create policy profiles_update_own
  on public.profiles for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- ---------------------------------------------------------------------------
-- Public formal data: read for everyone, direct writes for ADMIN only
-- ---------------------------------------------------------------------------
create policy bookstores_select_public
  on public.bookstores for select
  to anon, authenticated
  using (true);

create policy bookstores_admin_insert
  on public.bookstores for insert
  to authenticated
  with check (public.is_admin());

create policy bookstores_admin_update
  on public.bookstores for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy bookstores_admin_delete
  on public.bookstores for delete
  to authenticated
  using (public.is_admin());

-- bookstore_locations
create policy bookstore_locations_select_public
  on public.bookstore_locations for select
  to anon, authenticated
  using (true);

create policy bookstore_locations_admin_insert
  on public.bookstore_locations for insert
  to authenticated
  with check (public.is_admin());

create policy bookstore_locations_admin_update
  on public.bookstore_locations for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy bookstore_locations_admin_delete
  on public.bookstore_locations for delete
  to authenticated
  using (public.is_admin());

-- categories
create policy categories_select_public
  on public.categories for select
  to anon, authenticated
  using (true);

create policy categories_admin_insert
  on public.categories for insert
  to authenticated
  with check (public.is_admin());

create policy categories_admin_update
  on public.categories for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy categories_admin_delete
  on public.categories for delete
  to authenticated
  using (public.is_admin());

-- bookstore_categories
create policy bookstore_categories_select_public
  on public.bookstore_categories for select
  to anon, authenticated
  using (true);

create policy bookstore_categories_admin_insert
  on public.bookstore_categories for insert
  to authenticated
  with check (public.is_admin());

create policy bookstore_categories_admin_update
  on public.bookstore_categories for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy bookstore_categories_admin_delete
  on public.bookstore_categories for delete
  to authenticated
  using (public.is_admin());

-- opening_hours
create policy opening_hours_select_public
  on public.opening_hours for select
  to anon, authenticated
  using (true);

create policy opening_hours_admin_insert
  on public.opening_hours for insert
  to authenticated
  with check (public.is_admin());

create policy opening_hours_admin_update
  on public.opening_hours for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy opening_hours_admin_delete
  on public.opening_hours for delete
  to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------------
-- bookstore_images: public only when approved + copyright-cleared + public
-- ---------------------------------------------------------------------------
create policy bookstore_images_select_public
  on public.bookstore_images for select
  to anon, authenticated
  using (
    is_public
    and review_status = 'APPROVED'
    and copyright_status in ('AUTHORIZED', 'PUBLIC_DOMAIN', 'LICENSED')
    and storage_bucket = 'bookstore-public'
  );

create policy bookstore_images_select_own
  on public.bookstore_images for select
  to authenticated
  using (uploaded_by = auth.uid());

create policy bookstore_images_select_staff
  on public.bookstore_images for select
  to authenticated
  using (public.is_moderator_or_admin());

-- A member may register metadata only for a pending image in their own
-- pending path, linked to their own open ADD_IMAGE contribution.
create policy bookstore_images_insert_member_pending
  on public.bookstore_images for insert
  to authenticated
  with check (
    uploaded_by = auth.uid()
    and storage_bucket = 'bookstore-pending'
    and review_status = 'PENDING'
    and copyright_status = 'PENDING'
    and is_public = false
    and is_cover = false
    and contribution_id is not null
    and exists (
      select 1
      from public.contributions c
      where c.id = contribution_id
        and c.submitted_by = auth.uid()
        and c.contribution_type = 'ADD_IMAGE'
        and c.target_bookstore_id = bookstore_id
        and c.status in ('PENDING', 'NEEDS_REVISION')
    )
    and storage_path like (auth.uid()::text || '/' || contribution_id::text || '/%')
  );

create policy bookstore_images_insert_admin
  on public.bookstore_images for insert
  to authenticated
  with check (public.is_admin() and uploaded_by = auth.uid());

-- Owners may remove their own still-pending / rejected metadata row. The
-- matching pending Storage object can be removed by the same owner.
create policy bookstore_images_delete_own_pending
  on public.bookstore_images for delete
  to authenticated
  using (
    uploaded_by = auth.uid()
    and storage_bucket = 'bookstore-pending'
    and is_public = false
    and review_status in ('PENDING', 'REJECTED')
  );

-- Formal image rows are updated/deleted directly by ADMIN only. Approval and
-- Storage moves happen transactionally in public.review_contribution().
create policy bookstore_images_update_admin
  on public.bookstore_images for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy bookstore_images_delete_admin
  on public.bookstore_images for delete
  to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------------
-- contributions: members create and read only their own; staff read all;
-- no client UPDATE/DELETE grant or policy exists (reviews use RPCs).
-- ---------------------------------------------------------------------------
create policy contributions_insert_own
  on public.contributions for insert
  to authenticated
  with check (
    submitted_by = auth.uid()
    and status = 'PENDING'
    and reviewer_id is null
    and reviewed_at is null
  );

create policy contributions_select_own
  on public.contributions for select
  to authenticated
  using (submitted_by = auth.uid());

create policy contributions_select_staff
  on public.contributions for select
  to authenticated
  using (public.is_moderator_or_admin());

-- ---------------------------------------------------------------------------
-- data_sources: staff read, ADMIN maintains
-- ---------------------------------------------------------------------------
create policy data_sources_select_staff
  on public.data_sources for select
  to authenticated
  using (public.is_moderator_or_admin());

create policy data_sources_admin_insert
  on public.data_sources for insert
  to authenticated
  with check (public.is_admin() and created_by = auth.uid());

create policy data_sources_admin_update
  on public.data_sources for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy data_sources_admin_delete
  on public.data_sources for delete
  to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------------
-- audit_logs: staff read only; rows are written solely by SECURITY DEFINER
-- triggers. Append-only by construction (no UPDATE/DELETE policy or grant).
-- ---------------------------------------------------------------------------
create policy audit_logs_select_staff
  on public.audit_logs for select
  to authenticated
  using (public.is_moderator_or_admin());

-- ---------------------------------------------------------------------------
-- Explicit Data API grants (defence in depth on top of RLS)
-- ---------------------------------------------------------------------------
revoke all on table
  public.profiles,
  public.bookstores,
  public.bookstore_locations,
  public.categories,
  public.bookstore_categories,
  public.opening_hours,
  public.bookstore_images,
  public.data_sources,
  public.contributions,
  public.audit_logs
from anon, authenticated;

revoke all on sequence public.audit_logs_id_seq from anon, authenticated;

-- Anonymous visitors: public catalogue only.
grant select on table
  public.bookstores,
  public.bookstore_locations,
  public.categories,
  public.bookstore_categories,
  public.opening_hours,
  public.bookstore_images
to anon;

-- Registered users: public catalogue + own/staff-filtered private tables.
grant select on table
  public.bookstores,
  public.bookstore_locations,
  public.categories,
  public.bookstore_categories,
  public.opening_hours,
  public.bookstore_images,
  public.profiles,
  public.data_sources,
  public.contributions,
  public.audit_logs
to authenticated;

-- Profile editing is limited to display fields; role/id/timestamps are not
-- updatable by API clients.
grant update (display_name, avatar_url) on public.profiles to authenticated;

-- Contribution submission and pending image registration.
grant insert on public.contributions to authenticated;
grant insert on public.bookstore_images to authenticated;
grant update, delete on public.bookstore_images to authenticated;

-- Formal catalogue maintenance (RLS limits every command to ADMIN).
grant insert, update, delete on table
  public.bookstores,
  public.bookstore_locations,
  public.categories,
  public.bookstore_categories,
  public.opening_hours,
  public.data_sources
to authenticated;

-- ---------------------------------------------------------------------------
-- Function execution privileges
-- ---------------------------------------------------------------------------
revoke all on function public.set_updated_at() from public, anon, authenticated;
revoke all on function public.bump_bookstore_version() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.protect_profile_role() from public, anon, authenticated;
revoke all on function public.guard_contribution() from public, anon, authenticated;
revoke all on function public.check_opening_hours_overlap() from public, anon, authenticated;
revoke all on function public.audit_row_change() from public, anon, authenticated;
revoke all on function public.touch_bookstore_from_child() from public, anon, authenticated;

revoke all on function public.current_app_role() from public;
revoke all on function public.is_admin() from public;
revoke all on function public.is_moderator_or_admin() from public;
grant execute on function public.current_app_role() to anon, authenticated;
grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.is_moderator_or_admin() to anon, authenticated;

revoke all on function public.admin_set_user_role(uuid, public.app_role) from public, anon;
grant execute on function public.admin_set_user_role(uuid, public.app_role) to authenticated;

revoke all on function public.review_contribution(
  uuid, public.contribution_status, text, public.copyright_status
) from public, anon;
grant execute on function public.review_contribution(
  uuid, public.contribution_status, text, public.copyright_status
) to authenticated;

revoke all on function public.admin_delete_bookstore_image(uuid) from public, anon;
grant execute on function public.admin_delete_bookstore_image(uuid) to authenticated;

-- Schema hardening.
revoke create on schema public from public, anon, authenticated;
grant usage on schema public to anon, authenticated;
revoke all on schema private from public, anon, authenticated;
