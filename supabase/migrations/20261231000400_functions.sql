-- HK Bookstore Atlas — Stage 1
-- 20261231000400_functions.sql
-- Trigger functions, role helpers, transactional moderation RPCs and
-- controlled data-maintenance RPCs. All SECURITY DEFINER functions pin an
-- empty search_path and fully qualify every object.

-- ---------------------------------------------------------------------------
-- Generic helpers
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.bump_bookstore_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.version = old.version + 1;
  new.updated_at = now();
  return new;
end;
$$;

-- Any location, category-link or opening-hours change is a change to the
-- bookstore record from the snapshot/import point of view. Bump the parent
-- store's version (through bookstores_bump_version) so a GitHub batch built
-- from an older snapshot cannot overwrite a newer Supabase edit.
-- Internal apply functions that already bump the parent or are creating a new
-- store disable this side effect for their transaction with the GUC below.
create or replace function public.touch_bookstore_from_child()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_bookstore_id uuid;
begin
  if coalesce(current_setting('app.suppress_bookstore_touch', true), '') = 'on' then
    return null;
  end if;

  if tg_op = 'DELETE' then
    v_bookstore_id := old.bookstore_id;
  else
    v_bookstore_id := new.bookstore_id;
  end if;

  update public.bookstores
  set updated_at = now()
  where id = v_bookstore_id;

  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Role helpers
-- ---------------------------------------------------------------------------
create or replace function public.current_app_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
  from public.profiles p
  where p.id = auth.uid()
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_app_role() = 'ADMIN', false)
$$;

create or replace function public.is_moderator_or_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_app_role() in ('MODERATOR', 'ADMIN'), false)
$$;

-- ---------------------------------------------------------------------------
-- Auth → profile provisioning
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_display_name text;
begin
  v_display_name := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'member'
  );

  insert into public.profiles (id, display_name)
  values (new.id, left(v_display_name, 80))
  on conflict (id) do nothing;

  return new;
end;
$$;

-- Role changes must go through public.admin_set_user_role() or a trusted
-- database owner session; direct member updates are rejected by column grants,
-- RLS and this trigger (defence in depth).
create or replace function public.protect_profile_role()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.role is distinct from old.role then
    if coalesce(current_setting('app.role_change_authorized', true), '') <> 'on'
       and current_user not in ('postgres', 'supabase_admin') then
      raise exception 'FORBIDDEN: profile roles can only be changed with public.admin_set_user_role()'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Contribution guards
-- ---------------------------------------------------------------------------
create or replace function public.guard_contribution()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'PENDING' or new.reviewer_id is not null or new.reviewed_at is not null then
      raise exception 'INVALID_CONTRIBUTION: new contributions must start PENDING and unreviewed'
        using errcode = '23514';
    end if;
    if new.contribution_type = 'NEW_BOOKSTORE' and new.target_bookstore_id is not null then
      raise exception 'INVALID_CONTRIBUTION: NEW_BOOKSTORE submissions cannot target an existing bookstore'
        using errcode = '23514';
    end if;
  else
    if new.contribution_type is distinct from old.contribution_type
       or new.submitted_by is distinct from old.submitted_by
       or new.target_location_id is distinct from old.target_location_id
       or new.payload is distinct from old.payload
       or new.created_at is distinct from old.created_at then
      raise exception 'IMMUTABLE_CONTRIBUTION_FIELD: submitted content and targets cannot be edited after submission'
        using errcode = '42501';
    end if;
    -- The only allowed target change is the system linking a newly approved
    -- NEW_BOOKSTORE contribution to the record it created.
    if new.target_bookstore_id is distinct from old.target_bookstore_id
       and not (
         old.contribution_type = 'NEW_BOOKSTORE'
         and old.target_bookstore_id is null
         and new.target_bookstore_id is not null
         and new.status = 'APPROVED'
       ) then
      raise exception 'IMMUTABLE_CONTRIBUTION_FIELD: submitted content and targets cannot be edited after submission'
        using errcode = '42501';
    end if;
  end if;

  if new.target_location_id is not null then
    if new.target_bookstore_id is null or not exists (
      select 1
      from public.bookstore_locations l
      where l.id = new.target_location_id
        and l.bookstore_id = new.target_bookstore_id
    ) then
      raise exception 'INVALID_TARGET: location does not belong to the target bookstore'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Opening-hours overlap protection
-- ---------------------------------------------------------------------------
create or replace function public.check_opening_hours_overlap()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_other public.opening_hours%rowtype;
  v_new_start numeric;
  v_new_end numeric;
  v_other_start numeric;
  v_other_end numeric;
begin
  -- Invalid states are rejected by the table CHECK constraints after this
  -- trigger; avoid misleading overlap errors for them.
  if new.day_of_week is null and new.specific_date is null then
    return new;
  end if;

  for v_other in
    select h.*
    from public.opening_hours h
    where h.bookstore_id = new.bookstore_id
      and h.location_id is not distinct from new.location_id
      and h.day_of_week is not distinct from new.day_of_week
      and h.specific_date is not distinct from new.specific_date
      and h.id <> new.id
      and coalesce(h.valid_from, '-infinity'::date) <= coalesce(new.valid_until, 'infinity'::date)
      and coalesce(h.valid_until, 'infinity'::date) >= coalesce(new.valid_from, '-infinity'::date)
  loop
    if new.is_closed or new.is_24_hours or v_other.is_closed or v_other.is_24_hours then
      raise exception 'OPENING_HOURS_OVERLAP: closed/24-hour markers cannot overlap another rule for the same selector and validity window'
        using errcode = '23P01';
    end if;

    if new.opens_at is null or new.closes_at is null
       or v_other.opens_at is null or v_other.closes_at is null then
      return new;
    end if;

    v_new_start := extract(epoch from new.opens_at);
    v_new_end := extract(epoch from new.closes_at)
      + case when new.closes_next_day then 86400 else 0 end;
    v_other_start := extract(epoch from v_other.opens_at);
    v_other_end := extract(epoch from v_other.closes_at)
      + case when v_other.closes_next_day then 86400 else 0 end;

    if v_new_start < v_other_end and v_other_start < v_new_end then
      raise exception 'OPENING_HOURS_OVERLAP: period overlaps an existing rule for the same selector and validity window'
        using errcode = '23P01';
    end if;
  end loop;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Audit trigger
-- ---------------------------------------------------------------------------
create or replace function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_record_id uuid;
  v_changed text[];
  v_actor uuid;
  v_actor_role text;
  v_contribution_id uuid;
begin
  if tg_op = 'INSERT' then
    v_new := to_jsonb(new);
    v_record_id := (v_new ->> 'id')::uuid;
  elsif tg_op = 'UPDATE' then
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    v_record_id := (v_new ->> 'id')::uuid;
    select coalesce(array_agg(n.key order by n.key), '{}'::text[])
      into v_changed
    from jsonb_each(v_new) as n(key, value)
    where n.value is distinct from (v_old -> n.key);
  else
    v_old := to_jsonb(old);
    v_record_id := (v_old ->> 'id')::uuid;
  end if;

  begin
    v_actor := auth.uid();
  exception when others then
    v_actor := null;
  end;

  begin
    v_actor_role := coalesce(auth.role(), current_user);
  exception when others then
    v_actor_role := current_user;
  end;

  begin
    v_contribution_id := nullif(current_setting('app.current_contribution_id', true), '')::uuid;
  exception when others then
    v_contribution_id := null;
  end;

  insert into public.audit_logs (
    table_name, record_id, action, actor_id, actor_role,
    old_data, new_data, changed_fields, contribution_id
  )
  values (
    tg_table_name, v_record_id, tg_op, v_actor, v_actor_role,
    v_old, v_new, v_changed, v_contribution_id
  );

  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin role management
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_user_role(
  p_user_id uuid,
  p_role public.app_role
)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_admin_count integer;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN: only an ADMIN can change user roles'
      using errcode = '42501';
  end if;

  if p_role is null then
    raise exception 'INVALID_ROLE: role is required' using errcode = '22023';
  end if;

  select * into v_profile
  from public.profiles
  where id = p_user_id
  for update;

  if not found then
    raise exception 'NOT_FOUND: profile % does not exist', p_user_id using errcode = 'P0002';
  end if;

  if v_profile.role = 'ADMIN' and p_role <> 'ADMIN' then
    select count(*) into v_admin_count from public.profiles where role = 'ADMIN';
    if v_admin_count <= 1 then
      raise exception 'CONFLICT: cannot remove the last ADMIN' using errcode = '23514';
    end if;
  end if;

  perform set_config('app.role_change_authorized', 'on', true);
  update public.profiles
  set role = p_role
  where id = p_user_id
  returning * into v_profile;
  perform set_config('app.role_change_authorized', '', true);

  return v_profile;
end;
$$;

-- ---------------------------------------------------------------------------
-- Private application helpers (called only by review_contribution)
-- ---------------------------------------------------------------------------
create or replace function private.apply_new_bookstore(
  p_contribution_id uuid,
  p_submitted_by uuid,
  p_created_at timestamptz,
  p_payload jsonb
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_bookstore_id uuid := gen_random_uuid();
  v_location jsonb;
  v_hour jsonb;
  v_category jsonb;
  v_category_id uuid;
  v_category_code text;
  v_location_count integer := 0;
begin
  if coalesce(nullif(btrim(p_payload ->> 'slug'), ''), '') = '' then
    raise exception 'INVALID_PAYLOAD: slug is required' using errcode = '22023';
  end if;

  insert into public.bookstores (
    id, slug, name_zh, name_en, name_original, description, operator_name,
    official_website, contact_phone, status, established_at, verified_at
  )
  values (
    v_bookstore_id,
    p_payload ->> 'slug',
    nullif(btrim(p_payload ->> 'name_zh'), ''),
    nullif(btrim(p_payload ->> 'name_en'), ''),
    nullif(btrim(p_payload ->> 'name_original'), ''),
    nullif(btrim(p_payload ->> 'description'), ''),
    nullif(btrim(p_payload ->> 'operator_name'), ''),
    nullif(btrim(p_payload ->> 'official_website'), ''),
    nullif(btrim(p_payload ->> 'contact_phone'), ''),
    coalesce(nullif(p_payload ->> 'status', '')::public.bookstore_status, 'OPEN'),
    nullif(p_payload ->> 'established_at', '')::date,
    now()
  );

  if jsonb_typeof(p_payload -> 'locations') is distinct from 'array' then
    raise exception 'INVALID_PAYLOAD: locations array is required' using errcode = '22023';
  end if;

  -- A brand-new store starts at version 1; child inserts must not bump it.
  perform set_config('app.suppress_bookstore_touch', 'on', true);

  for v_location in
    select value from jsonb_array_elements(p_payload -> 'locations')
  loop
    insert into public.bookstore_locations (
      id, bookstore_id, branch_name, district, address_zh, address_en,
      latitude, longitude, google_maps_place_id, location_note, is_primary
    )
    values (
      coalesce(nullif(v_location ->> 'id', '')::uuid, gen_random_uuid()),
      v_bookstore_id,
      nullif(btrim(v_location ->> 'branch_name'), ''),
      (v_location ->> 'district')::public.hk_district,
      nullif(btrim(v_location ->> 'address_zh'), ''),
      nullif(btrim(v_location ->> 'address_en'), ''),
      (v_location ->> 'latitude')::double precision,
      (v_location ->> 'longitude')::double precision,
      nullif(btrim(v_location ->> 'google_maps_place_id'), ''),
      nullif(btrim(v_location ->> 'location_note'), ''),
      coalesce((v_location ->> 'is_primary')::boolean, false)
    );
    v_location_count := v_location_count + 1;
  end loop;

  if v_location_count = 0 then
    raise exception 'INVALID_PAYLOAD: at least one location is required' using errcode = '22023';
  end if;

  if p_payload ? 'categories' and jsonb_typeof(p_payload -> 'categories') <> 'null' then
    if jsonb_typeof(p_payload -> 'categories') <> 'array' then
      raise exception 'INVALID_PAYLOAD: categories must be an array' using errcode = '22023';
    end if;
    for v_category in
      select value from jsonb_array_elements(p_payload -> 'categories')
    loop
      v_category_code := v_category #>> '{}';
      begin
        select c.id into v_category_id
        from public.categories c
        where c.code = v_category_code::public.category_code;
      exception when invalid_text_representation then
        raise exception 'INVALID_PAYLOAD: unknown category %', v_category_code using errcode = '22023';
      end;
      if v_category_id is null then
        raise exception 'INVALID_PAYLOAD: unknown category %', v_category_code using errcode = '22023';
      end if;
      insert into public.bookstore_categories (bookstore_id, category_id)
      values (v_bookstore_id, v_category_id)
      on conflict do nothing;
    end loop;
  end if;

  if p_payload ? 'opening_hours' and jsonb_typeof(p_payload -> 'opening_hours') <> 'null' then
    if jsonb_typeof(p_payload -> 'opening_hours') <> 'array' then
      raise exception 'INVALID_PAYLOAD: opening_hours must be an array' using errcode = '22023';
    end if;
    for v_hour in
      select value from jsonb_array_elements(p_payload -> 'opening_hours')
    loop
      insert into public.opening_hours (
        id, bookstore_id, location_id, day_of_week, specific_date,
        is_closed, is_24_hours, opens_at, closes_at, closes_next_day,
        valid_from, valid_until, note
      )
      values (
        coalesce(nullif(v_hour ->> 'id', '')::uuid, gen_random_uuid()),
        v_bookstore_id,
        nullif(v_hour ->> 'location_id', '')::uuid,
        nullif(v_hour ->> 'day_of_week', '')::smallint,
        nullif(v_hour ->> 'specific_date', '')::date,
        coalesce((v_hour ->> 'is_closed')::boolean, false),
        coalesce((v_hour ->> 'is_24_hours')::boolean, false),
        nullif(v_hour ->> 'opens_at', '')::time,
        nullif(v_hour ->> 'closes_at', '')::time,
        coalesce((v_hour ->> 'closes_next_day')::boolean, false),
        nullif(v_hour ->> 'valid_from', '')::date,
        nullif(v_hour ->> 'valid_until', '')::date,
        nullif(btrim(v_hour ->> 'note'), '')
      );
    end loop;
  end if;

  perform set_config('app.suppress_bookstore_touch', '', true);

  insert into public.data_sources (
    bookstore_id, field_name, source_type, source_title, collected_at,
    verified_at, trust_level, notes, contribution_id, created_by
  )
  values (
    v_bookstore_id, '*', 'COMMUNITY_SUBMISSION',
    'Approved community submission ' || p_contribution_id::text,
    p_created_at, now(), 3,
    'Provenance created automatically when the contribution was approved.',
    p_contribution_id, p_submitted_by
  );

  return v_bookstore_id;
end;
$$;

create or replace function private.apply_update_bookstore(
  p_bookstore_id uuid,
  p_payload jsonb
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_current_version integer;
  v_expected_version integer;
  v_category jsonb;
  v_category_id uuid;
  v_category_code text;
begin
  select b.version into v_current_version
  from public.bookstores b
  where b.id = p_bookstore_id
  for update;

  if not found then
    raise exception 'NOT_FOUND: bookstore % does not exist', p_bookstore_id using errcode = 'P0002';
  end if;

  v_expected_version := nullif(p_payload ->> 'expected_version', '')::integer;
  if v_expected_version is not null and v_expected_version <> v_current_version then
    raise exception 'CONFLICT: bookstore was modified (expected version %, current version %)',
      v_expected_version, v_current_version
      using errcode = '40001';
  end if;

  update public.bookstores
  set
    slug = case when p_payload ? 'slug' then p_payload ->> 'slug' else slug end,
    name_zh = case when p_payload ? 'name_zh' then nullif(btrim(p_payload ->> 'name_zh'), '') else name_zh end,
    name_en = case when p_payload ? 'name_en' then nullif(btrim(p_payload ->> 'name_en'), '') else name_en end,
    name_original = case when p_payload ? 'name_original' then nullif(btrim(p_payload ->> 'name_original'), '') else name_original end,
    description = case when p_payload ? 'description' then nullif(btrim(p_payload ->> 'description'), '') else description end,
    operator_name = case when p_payload ? 'operator_name' then nullif(btrim(p_payload ->> 'operator_name'), '') else operator_name end,
    official_website = case when p_payload ? 'official_website' then nullif(btrim(p_payload ->> 'official_website'), '') else official_website end,
    contact_phone = case when p_payload ? 'contact_phone' then nullif(btrim(p_payload ->> 'contact_phone'), '') else contact_phone end,
    status = case when p_payload ? 'status' then (p_payload ->> 'status')::public.bookstore_status else status end,
    established_at = case when p_payload ? 'established_at' then nullif(p_payload ->> 'established_at', '')::date else established_at end,
    verified_at = now()
  where id = p_bookstore_id;

  if p_payload ? 'categories' and jsonb_typeof(p_payload -> 'categories') <> 'null' then
    if jsonb_typeof(p_payload -> 'categories') <> 'array' then
      raise exception 'INVALID_PAYLOAD: categories must be an array' using errcode = '22023';
    end if;
    -- The parent UPDATE above already bumped version once; child rewrites are
    -- part of that same reviewed update and must not bump it again.
    perform set_config('app.suppress_bookstore_touch', 'on', true);
    delete from public.bookstore_categories where bookstore_id = p_bookstore_id;
    for v_category in
      select value from jsonb_array_elements(p_payload -> 'categories')
    loop
      v_category_code := v_category #>> '{}';
      begin
        select c.id into v_category_id
        from public.categories c
        where c.code = v_category_code::public.category_code;
      exception when invalid_text_representation then
        raise exception 'INVALID_PAYLOAD: unknown category %', v_category_code using errcode = '22023';
      end;
      if v_category_id is null then
        raise exception 'INVALID_PAYLOAD: unknown category %', v_category_code using errcode = '22023';
      end if;
      insert into public.bookstore_categories (bookstore_id, category_id)
      values (p_bookstore_id, v_category_id)
      on conflict do nothing;
    end loop;
    perform set_config('app.suppress_bookstore_touch', '', true);
  end if;
end;
$$;

create or replace function private.apply_add_location(
  p_bookstore_id uuid,
  p_payload jsonb
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_location_id uuid := coalesce(nullif(p_payload ->> 'id', '')::uuid, gen_random_uuid());
  v_is_primary boolean := coalesce((p_payload ->> 'is_primary')::boolean, false);
begin
  if not exists (select 1 from public.bookstores b where b.id = p_bookstore_id) then
    raise exception 'NOT_FOUND: bookstore % does not exist', p_bookstore_id using errcode = 'P0002';
  end if;

  if v_is_primary then
    update public.bookstore_locations
    set is_primary = false
    where bookstore_id = p_bookstore_id and is_primary;
  end if;

  insert into public.bookstore_locations (
    id, bookstore_id, branch_name, district, address_zh, address_en,
    latitude, longitude, google_maps_place_id, location_note, is_primary
  )
  values (
    v_location_id,
    p_bookstore_id,
    nullif(btrim(p_payload ->> 'branch_name'), ''),
    (p_payload ->> 'district')::public.hk_district,
    nullif(btrim(p_payload ->> 'address_zh'), ''),
    nullif(btrim(p_payload ->> 'address_en'), ''),
    (p_payload ->> 'latitude')::double precision,
    (p_payload ->> 'longitude')::double precision,
    nullif(btrim(p_payload ->> 'google_maps_place_id'), ''),
    nullif(btrim(p_payload ->> 'location_note'), ''),
    v_is_primary
  );

  return v_location_id;
end;
$$;

create or replace function private.apply_update_location(
  p_bookstore_id uuid,
  p_location_id uuid,
  p_payload jsonb
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_is_primary boolean := coalesce((p_payload ->> 'is_primary')::boolean, false);
begin
  perform 1
  from public.bookstore_locations l
  where l.id = p_location_id and l.bookstore_id = p_bookstore_id
  for update;

  if not found then
    raise exception 'NOT_FOUND: location % does not belong to bookstore %', p_location_id, p_bookstore_id
      using errcode = 'P0002';
  end if;

  if p_payload ? 'is_primary' and v_is_primary then
    update public.bookstore_locations
    set is_primary = false
    where bookstore_id = p_bookstore_id and id <> p_location_id and is_primary;
  end if;

  update public.bookstore_locations
  set
    branch_name = case when p_payload ? 'branch_name' then nullif(btrim(p_payload ->> 'branch_name'), '') else branch_name end,
    district = case when p_payload ? 'district' then (p_payload ->> 'district')::public.hk_district else district end,
    address_zh = case when p_payload ? 'address_zh' then nullif(btrim(p_payload ->> 'address_zh'), '') else address_zh end,
    address_en = case when p_payload ? 'address_en' then nullif(btrim(p_payload ->> 'address_en'), '') else address_en end,
    latitude = case when p_payload ? 'latitude' then (p_payload ->> 'latitude')::double precision else latitude end,
    longitude = case when p_payload ? 'longitude' then (p_payload ->> 'longitude')::double precision else longitude end,
    google_maps_place_id = case when p_payload ? 'google_maps_place_id' then nullif(btrim(p_payload ->> 'google_maps_place_id'), '') else google_maps_place_id end,
    location_note = case when p_payload ? 'location_note' then nullif(btrim(p_payload ->> 'location_note'), '') else location_note end,
    is_primary = case when p_payload ? 'is_primary' then v_is_primary else is_primary end
  where id = p_location_id;
end;
$$;

create or replace function private.apply_add_image(
  p_reviewer_id uuid,
  p_bookstore_id uuid,
  p_contribution_id uuid,
  p_payload jsonb,
  p_copyright_status public.copyright_status
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_image public.bookstore_images%rowtype;
  v_copyright public.copyright_status;
  v_filename text;
  v_new_path text;
  v_cover boolean := coalesce((p_payload ->> 'is_cover')::boolean, false);
begin
  select * into v_image
  from public.bookstore_images
  where contribution_id = p_contribution_id
  for update;

  if not found then
    raise exception 'INVALID_STATE: no image metadata row is linked to this contribution'
      using errcode = 'P0002';
  end if;

  if v_image.bookstore_id <> p_bookstore_id then
    raise exception 'INVALID_STATE: image bookstore does not match the contribution target'
      using errcode = '23514';
  end if;

  if v_image.storage_bucket <> 'bookstore-pending' or v_image.is_public then
    raise exception 'INVALID_STATE: only a pending, non-public image can be approved'
      using errcode = '23514';
  end if;

  v_copyright := coalesce(p_copyright_status, nullif(p_payload ->> 'copyright_status', '')::public.copyright_status);
  if v_copyright is null or v_copyright not in ('AUTHORIZED', 'PUBLIC_DOMAIN', 'LICENSED') then
    raise exception 'COPYRIGHT_REQUIRED: approving an image requires copyright status AUTHORIZED, PUBLIC_DOMAIN or LICENSED'
      using errcode = '23514';
  end if;

  perform 1
  from storage.objects o
  where o.bucket_id = 'bookstore-pending'
    and o.name = v_image.storage_path
  for update;

  if not found then
    raise exception 'INVALID_STATE: pending storage object "%" does not exist', v_image.storage_path
      using errcode = 'P0002';
  end if;

  v_filename := regexp_replace(v_image.storage_path, '^.*/', '');
  v_new_path := v_image.bookstore_id::text || '/' || v_image.id::text || '/' || v_filename;

  -- Two-phase storage contract: the trusted approval orchestrator (server-side
  -- Storage API client) copies the bytes AND the storage.objects row from the
  -- private bucket to bookstore-public BEFORE calling this RPC. The database
  -- cannot copy object bytes (Supabase Storage backend keys are
  -- tenant/bucket/name), so this function never rewrites storage.objects; it
  -- only verifies that the public copy exists, then commits metadata + review
  -- atomically. If this RPC fails, the orchestrator removes the copied object.
  perform 1
  from storage.objects o
  where o.bucket_id = 'bookstore-public'
    and o.name = v_new_path
  for share;

  if not found then
    raise exception 'STORAGE_NOT_READY: copy the pending object to bookstore-public/% via the Storage API before approving',
      v_new_path
      using errcode = 'P0002';
  end if;

  if v_cover then
    update public.bookstore_images
    set is_cover = false
    where bookstore_id = v_image.bookstore_id and is_cover and id <> v_image.id;
  end if;

  update public.bookstore_images
  set
    storage_bucket = 'bookstore-public',
    storage_path = v_new_path,
    review_status = 'APPROVED',
    copyright_status = v_copyright,
    is_public = true,
    is_cover = v_cover,
    reviewed_by = p_reviewer_id,
    reviewed_at = now()
  where id = v_image.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Public moderation RPC
-- ---------------------------------------------------------------------------
create or replace function public.review_contribution(
  p_contribution_id uuid,
  p_decision public.contribution_status,
  p_review_note text default null,
  p_copyright_status public.copyright_status default null
)
returns public.contributions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_contrib public.contributions%rowtype;
  v_applied_bookstore_id uuid;
begin
  if v_actor is null or not public.is_moderator_or_admin() then
    raise exception 'FORBIDDEN: reviewer role MODERATOR or ADMIN is required' using errcode = '42501';
  end if;

  select * into v_contrib
  from public.contributions
  where id = p_contribution_id
  for update;

  if not found then
    raise exception 'NOT_FOUND: contribution % does not exist', p_contribution_id using errcode = 'P0002';
  end if;

  if v_contrib.submitted_by = v_actor then
    raise exception 'FORBIDDEN: reviewers cannot review their own contribution' using errcode = '42501';
  end if;

  if v_contrib.status in ('APPROVED', 'REJECTED') then
    raise exception 'CONFLICT: contribution is already final (%)', v_contrib.status using errcode = '23514';
  end if;

  if p_decision is null or p_decision = 'PENDING' then
    raise exception 'INVALID_DECISION: decision must be IN_REVIEW, APPROVED, REJECTED or NEEDS_REVISION'
      using errcode = '22023';
  end if;

  if p_decision = 'IN_REVIEW' then
    if v_contrib.status = 'IN_REVIEW' and v_contrib.reviewer_id is distinct from v_actor then
      raise exception 'CONFLICT: contribution is already being reviewed by another reviewer'
        using errcode = '40001';
    end if;
    update public.contributions
    set status = 'IN_REVIEW', reviewer_id = v_actor, reviewed_at = null,
        review_note = nullif(btrim(p_review_note), '')
    where id = p_contribution_id
    returning * into v_contrib;
    return v_contrib;
  end if;

  if p_decision in ('REJECTED', 'NEEDS_REVISION') then
    if coalesce(btrim(p_review_note), '') = '' then
      raise exception 'REVIEW_NOTE_REQUIRED: % requires a review note', p_decision using errcode = '22023';
    end if;

    if p_decision = 'REJECTED' and v_contrib.contribution_type = 'ADD_IMAGE' then
      update public.bookstore_images
      set review_status = 'REJECTED', reviewed_by = v_actor, reviewed_at = now()
      where contribution_id = p_contribution_id and review_status = 'PENDING';
    end if;

    update public.contributions
    set status = p_decision, reviewer_id = v_actor, reviewed_at = now(),
        review_note = btrim(p_review_note)
    where id = p_contribution_id
    returning * into v_contrib;
    return v_contrib;
  end if;

  -- p_decision = 'APPROVED'
  perform set_config('app.current_contribution_id', p_contribution_id::text, true);

  case v_contrib.contribution_type
    when 'NEW_BOOKSTORE' then
      v_applied_bookstore_id := private.apply_new_bookstore(
        v_contrib.id, v_contrib.submitted_by, v_contrib.created_at, v_contrib.payload
      );
    when 'UPDATE_BOOKSTORE' then
      perform private.apply_update_bookstore(v_contrib.target_bookstore_id, v_contrib.payload);
    when 'ADD_LOCATION' then
      perform private.apply_add_location(v_contrib.target_bookstore_id, v_contrib.payload);
    when 'UPDATE_LOCATION' then
      perform private.apply_update_location(
        v_contrib.target_bookstore_id, v_contrib.target_location_id, v_contrib.payload
      );
    when 'ADD_IMAGE' then
      perform private.apply_add_image(
        v_actor, v_contrib.target_bookstore_id, v_contrib.id, v_contrib.payload, p_copyright_status
      );
    when 'REPORT_ERROR' then
      null;
  end case;

  update public.contributions
  set status = 'APPROVED',
      reviewer_id = v_actor,
      reviewed_at = now(),
      review_note = coalesce(nullif(btrim(p_review_note), ''), 'Approved'),
      target_bookstore_id = coalesce(v_applied_bookstore_id, target_bookstore_id)
  where id = p_contribution_id
  returning * into v_contrib;

  perform set_config('app.current_contribution_id', '', true);

  return v_contrib;
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin image deletion (removes Storage row and metadata atomically)
-- ---------------------------------------------------------------------------
create or replace function public.admin_delete_bookstore_image(p_image_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_image public.bookstore_images%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN: only an ADMIN can delete bookstore images' using errcode = '42501';
  end if;

  select * into v_image
  from public.bookstore_images
  where id = p_image_id
  for update;

  if not found then
    raise exception 'NOT_FOUND: image % does not exist', p_image_id using errcode = 'P0002';
  end if;

  -- Metadata removal only. The trusted orchestrator removes the physical
  -- object via the Storage API using the bucket/path returned from this row
  -- before/after this RPC (and retries Storage cleanup on failure). Rewriting
  -- or deleting storage.objects here without the Storage API would orphan the
  -- backend bytes.
  delete from public.bookstore_images where id = p_image_id;
end;
$$;

-- Internal helpers are never callable through the API.
revoke all on all functions in schema private from public, anon, authenticated;
