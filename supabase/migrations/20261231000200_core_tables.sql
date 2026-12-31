-- HK Bookstore Atlas — Stage 1
-- 20261231000200_core_tables.sql
-- Core tables, constraints and indexes.

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null
    check (char_length(btrim(display_name)) between 1 and 80),
  avatar_url text
    check (avatar_url is null or avatar_url ~* '^https://'),
  role public.app_role not null default 'MEMBER',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.profiles is
  'Application profile for each auth.users row. Role defaults to MEMBER; role changes require public.admin_set_user_role().';

-- ---------------------------------------------------------------------------
-- bookstores
-- ---------------------------------------------------------------------------
create table public.bookstores (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and char_length(slug) <= 120),
  name_zh text,
  name_en text,
  name_original text,
  description text,
  operator_name text,
  official_website text
    check (official_website is null or official_website ~* '^https?://'),
  contact_phone text,
  status public.bookstore_status not null default 'OPEN',
  established_at date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  verified_at timestamptz,
  -- Monotonic record version used for stale-write / import conflict detection.
  version integer not null default 1 check (version >= 1),
  constraint bookstores_has_a_name check (
    nullif(btrim(coalesce(name_zh, '')), '') is not null
    or nullif(btrim(coalesce(name_en, '')), '') is not null
    or nullif(btrim(coalesce(name_original, '')), '') is not null
  )
);

comment on table public.bookstores is
  'Formal bookstore records. Community submissions never write here directly; they enter only through moderation. Closing a shop is represented by status, never by deleting history.';

create index bookstores_name_zh_idx on public.bookstores (name_zh);
create index bookstores_name_en_idx on public.bookstores (name_en);
create index bookstores_status_idx on public.bookstores (status);

-- ---------------------------------------------------------------------------
-- bookstore_locations
-- ---------------------------------------------------------------------------
create table public.bookstore_locations (
  id uuid primary key default gen_random_uuid(),
  bookstore_id uuid not null references public.bookstores (id) on delete cascade,
  branch_name text,
  district public.hk_district not null,
  address_zh text,
  address_en text,
  -- Bounds cover the Hong Kong SAR (approx. 22.13–22.57 N, 113.83–114.44 E)
  -- with a small safety margin. Both latitude and longitude are constrained.
  latitude double precision not null
    check (latitude between 18.0 and 22.6),
  longitude double precision not null
    check (longitude between 113.8 and 114.5),
  google_maps_place_id text,
  location_note text,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bookstore_locations_id_bookstore_key unique (id, bookstore_id),
  constraint bookstore_locations_has_address check (
    nullif(btrim(coalesce(address_zh, '')), '') is not null
    or nullif(btrim(coalesce(address_en, '')), '') is not null
    or nullif(btrim(coalesce(branch_name, '')), '') is not null
  )
);

comment on table public.bookstore_locations is
  'One row per physical branch/location. A bookstore may have several locations; at most one can be primary.';

create unique index bookstore_locations_one_primary_idx
  on public.bookstore_locations (bookstore_id)
  where is_primary;
create index bookstore_locations_bookstore_idx on public.bookstore_locations (bookstore_id);
create index bookstore_locations_district_idx on public.bookstore_locations (district);

-- ---------------------------------------------------------------------------
-- categories and bookstore_categories
-- ---------------------------------------------------------------------------
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  code public.category_code not null unique,
  name_zh text not null,
  name_en text not null,
  description text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.bookstore_categories (
  bookstore_id uuid not null references public.bookstores (id) on delete cascade,
  category_id uuid not null references public.categories (id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (bookstore_id, category_id)
);

create index bookstore_categories_category_idx on public.bookstore_categories (category_id);

-- ---------------------------------------------------------------------------
-- contributions (created before images/data_sources so they can reference it)
-- ---------------------------------------------------------------------------
create table public.contributions (
  id uuid primary key default gen_random_uuid(),
  contribution_type public.contribution_type not null,
  submitted_by uuid not null references public.profiles (id) on delete restrict,
  -- RESTRICT keeps the audit trail and target shape valid: a bookstore or
  -- location referenced by a contribution cannot be deleted out from under it.
  target_bookstore_id uuid references public.bookstores (id) on delete restrict,
  target_location_id uuid references public.bookstore_locations (id) on delete restrict,
  payload jsonb not null default '{}'::jsonb
    check (jsonb_typeof(payload) = 'object'),
  status public.contribution_status not null default 'PENDING',
  reviewer_id uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint contributions_target_shape check (
    -- NEW_BOOKSTORE starts with no target and receives the created bookstore
    -- id atomically when approved (see review_contribution).
    (contribution_type = 'NEW_BOOKSTORE' and target_location_id is null)
    or (contribution_type in ('UPDATE_BOOKSTORE', 'ADD_LOCATION', 'ADD_IMAGE', 'REPORT_ERROR')
      and target_bookstore_id is not null and target_location_id is null)
    or (contribution_type = 'UPDATE_LOCATION'
      and target_bookstore_id is not null and target_location_id is not null)
  ),
  constraint contributions_review_consistency check (
    (status = 'PENDING' and reviewer_id is null and reviewed_at is null)
    or (status = 'IN_REVIEW' and reviewer_id is not null and reviewed_at is null)
    or (status in ('APPROVED', 'REJECTED', 'NEEDS_REVISION')
      and reviewer_id is not null and reviewed_at is not null)
  ),
  constraint contributions_rejection_has_reason check (
    status not in ('REJECTED', 'NEEDS_REVISION')
    or nullif(btrim(coalesce(review_note, '')), '') is not null
  )
);

comment on table public.contributions is
  'Community submissions and their review trail. payload is immutable; a member who needs to revise creates a new contribution.';

create index contributions_submitted_by_idx on public.contributions (submitted_by);
create index contributions_status_idx on public.contributions (status);
create index contributions_target_bookstore_idx on public.contributions (target_bookstore_id);

-- ---------------------------------------------------------------------------
-- opening_hours
-- ---------------------------------------------------------------------------
create table public.opening_hours (
  id uuid primary key default gen_random_uuid(),
  bookstore_id uuid not null references public.bookstores (id) on delete cascade,
  location_id uuid,
  -- ISO-8601 weekday: 1 = Monday … 7 = Sunday. Weekly rules set this column.
  day_of_week smallint,
  -- Special-date rules (holidays, one-off closures) set this column instead.
  specific_date date,
  is_closed boolean not null default false,
  is_24_hours boolean not null default false,
  opens_at time,
  closes_at time,
  -- Explicit cross-midnight flag. When true, closes_at is on the next day.
  closes_next_day boolean not null default false,
  valid_from date,
  valid_until date,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint opening_hours_scope_fk
    foreign key (location_id, bookstore_id)
    references public.bookstore_locations (id, bookstore_id)
    on delete cascade,
  constraint opening_hours_selector check (
    (day_of_week is not null and specific_date is null and day_of_week between 1 and 7)
    or (day_of_week is null and specific_date is not null)
  ),
  constraint opening_hours_effective_range check (
    valid_from is null or valid_until is null or valid_until >= valid_from
  ),
  constraint opening_hours_state check (
    not (is_closed and is_24_hours)
    and (
      (is_closed and opens_at is null and closes_at is null and closes_next_day = false)
      or (is_24_hours and opens_at is null and closes_at is null and closes_next_day = false)
      or (
        not is_closed
        and not is_24_hours
        and opens_at is not null
        and closes_at is not null
        and (
          (closes_next_day = false and closes_at > opens_at)
          or (closes_next_day = true and closes_at < opens_at)
        )
      )
    )
  )
);

comment on table public.opening_hours is
  'Granular opening rules. Each row is one period, a closed-day marker, a 24-hour marker or a special-date override. A null location_id applies to the whole bookstore.';

comment on column public.opening_hours.closes_next_day is
  'False: closes_at is on the same local day (must be later than opens_at). True: closes_at is on the following day (must be earlier than opens_at).';

create index opening_hours_bookstore_idx on public.opening_hours (bookstore_id);
create index opening_hours_location_idx on public.opening_hours (location_id);
create index opening_hours_weekday_idx on public.opening_hours (bookstore_id, day_of_week);
create index opening_hours_date_idx on public.opening_hours (bookstore_id, specific_date);

-- ---------------------------------------------------------------------------
-- bookstore_images
-- ---------------------------------------------------------------------------
create table public.bookstore_images (
  id uuid primary key default gen_random_uuid(),
  bookstore_id uuid not null references public.bookstores (id) on delete cascade,
  location_id uuid,
  contribution_id uuid unique references public.contributions (id) on delete set null,
  storage_bucket text not null default 'bookstore-pending'
    check (storage_bucket in ('bookstore-pending', 'bookstore-public')),
  -- Relative object path inside the bucket:
  --   pending: {user_id}/{contribution_id}/{filename}
  --   public : {bookstore_id}/{image_id}/{filename}
  storage_path text not null
    check (
      storage_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9][A-Za-z0-9._-]{0,119}$'
    ),
  image_type public.image_type not null,
  source_type public.image_source_type not null,
  source_url text
    check (source_url is null or source_url ~* '^https?://'),
  copyright_status public.copyright_status not null default 'PENDING',
  review_status public.image_review_status not null default 'PENDING',
  -- Explicit permission to display the image publicly. It is only true when
  -- review, copyright and bucket state all agree.
  is_public boolean not null default false,
  is_cover boolean not null default false,
  caption text,
  alt_text_zh text,
  alt_text_en text,
  attribution text,
  license_note text,
  mime_type text not null
    check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'image/avif')),
  size_bytes bigint not null check (size_bytes between 1 and 5242880),
  width integer check (width is null or width > 0),
  height integer check (height is null or height > 0),
  sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by uuid references public.profiles (id) on delete set null,
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bookstore_images_location_fk
    foreign key (location_id, bookstore_id)
    references public.bookstore_locations (id, bookstore_id)
    on delete set null (location_id),
  constraint bookstore_images_public_state check (
    (
      is_public = true
      and storage_bucket = 'bookstore-public'
      and review_status = 'APPROVED'
      and copyright_status in ('AUTHORIZED', 'PUBLIC_DOMAIN', 'LICENSED')
    )
    or (
      is_public = false
      and not (
        storage_bucket = 'bookstore-public'
        and review_status = 'APPROVED'
        and copyright_status in ('AUTHORIZED', 'PUBLIC_DOMAIN', 'LICENSED')
      )
    )
  ),
  constraint bookstore_images_review_consistency check (
    (review_status = 'PENDING' and reviewed_by is null and reviewed_at is null)
    or (review_status in ('APPROVED', 'REJECTED')
      and reviewed_by is not null and reviewed_at is not null)
  ),
  constraint bookstore_images_cover_is_public check (
    is_cover = false or is_public = true
  ),
  constraint bookstore_images_extension_matches_mime check (
    (mime_type = 'image/jpeg' and storage_path ~* '\.(jpe?g)$')
    or (mime_type = 'image/png' and storage_path ~* '\.png$')
    or (mime_type = 'image/webp' and storage_path ~* '\.webp$')
    or (mime_type = 'image/avif' and storage_path ~* '\.avif$')
  )
);

comment on table public.bookstore_images is
  'Image metadata. upload/review/copyright/display are independent states; see docs/reports/stage1/IMAGE_STORAGE_POLICY.md.';

create unique index bookstore_images_one_cover_idx
  on public.bookstore_images (bookstore_id)
  where is_cover;
create index bookstore_images_bookstore_idx on public.bookstore_images (bookstore_id);
create index bookstore_images_public_idx
  on public.bookstore_images (bookstore_id)
  where is_public;

-- ---------------------------------------------------------------------------
-- data_sources
-- ---------------------------------------------------------------------------
create table public.data_sources (
  id uuid primary key default gen_random_uuid(),
  bookstore_id uuid not null references public.bookstores (id) on delete cascade,
  location_id uuid references public.bookstore_locations (id) on delete set null,
  -- '*' means the whole record; otherwise a specific field such as name_zh.
  field_name text not null default '*'
    check (field_name = '*' or field_name ~ '^[a-z][a-z0-9_]*$'),
  source_type public.data_source_type not null,
  source_url text
    check (source_url is null or source_url ~* '^https?://'),
  source_title text,
  publisher text,
  collected_at timestamptz not null default now(),
  verified_at timestamptz,
  -- 1 = unverified/weak … 5 = authoritative/official.
  trust_level smallint not null default 3 check (trust_level between 1 and 5),
  notes text,
  contribution_id uuid references public.contributions (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

comment on table public.data_sources is
  'Provenance records per bookstore field. Field-level rows allow one field to be traced without asserting provenance for the whole record.';

create index data_sources_bookstore_idx on public.data_sources (bookstore_id, field_name);
create index data_sources_contribution_idx on public.data_sources (contribution_id);

-- ---------------------------------------------------------------------------
-- audit_logs
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id bigint generated always as identity primary key,
  table_name text not null,
  record_id uuid,
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  actor_id uuid references public.profiles (id) on delete set null,
  actor_role text not null,
  old_data jsonb,
  new_data jsonb,
  changed_fields text[],
  contribution_id uuid references public.contributions (id) on delete set null,
  occurred_at timestamptz not null default now()
);

comment on table public.audit_logs is
  'Append-only database audit trail written by triggers. Rows can only be read by MODERATOR/ADMIN; no client write grants exist.';

create index audit_logs_table_record_idx on public.audit_logs (table_name, record_id);
create index audit_logs_contribution_idx on public.audit_logs (contribution_id);
create index audit_logs_occurred_at_idx on public.audit_logs (occurred_at desc);
