-- HK Bookstore Atlas — Stage 3
-- 20270101000100_sync_state.sql
-- Persistent sync audit trail and per-environment pointer for the
-- GitHub JSON snapshot -> Supabase synchronisation engine.
-- These tables are server-side only: no anon/authenticated grants.

create table if not exists public.sync_runs (
  sync_id uuid primary key,
  git_commit_sha text not null,
  data_version text not null,
  schema_version text not null,
  snapshot_hash text not null,
  semantic_hash text,
  target_environment text not null,
  snapshot_path text not null default 'data/snapshots/bookstores.json',
  status text not null
    check (status in (
      'RUNNING',
      'SYNCED',
      'ALREADY_SYNCED',
      'VALIDATION_FAILED',
      'VERSION_CONFLICT',
      'EXECUTION_FAILED',
      'VERIFY_FAILED',
      'INTERRUPTED'
    )),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  inserted_count integer not null default 0 check (inserted_count >= 0),
  updated_count integer not null default 0 check (updated_count >= 0),
  deactivated_count integer not null default 0 check (deactivated_count >= 0),
  relocated_count integer not null default 0 check (relocated_count >= 0),
  closed_count integer not null default 0 check (closed_count >= 0),
  reactivated_count integer not null default 0 check (reactivated_count >= 0),
  image_changed_count integer not null default 0 check (image_changed_count >= 0),
  error_code text,
  error_summary text,
  plan_hash text
);

comment on table public.sync_runs is
  'Append-only audit trail of snapshot-to-Supabase sync attempts. Written only by the server-side sync engine.';

create index if not exists sync_runs_environment_started_idx
  on public.sync_runs (target_environment, started_at desc);
create index if not exists sync_runs_status_idx
  on public.sync_runs (status);

create table if not exists public.sync_state (
  environment text primary key,
  last_commit_sha text,
  last_snapshot_hash text,
  last_semantic_hash text,
  last_data_version text,
  last_sync_id uuid references public.sync_runs (sync_id) on delete set null,
  updated_at timestamptz not null default now()
);

comment on table public.sync_state is
  'Single-row-per-environment pointer to the last successfully applied snapshot. Used for idempotency and stale-sync rejection.';

alter table public.sync_runs enable row level security;
alter table public.sync_state enable row level security;

revoke all on table public.sync_runs from public, anon, authenticated;
revoke all on table public.sync_state from public, anon, authenticated;
