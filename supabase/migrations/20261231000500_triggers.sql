-- HK Bookstore Atlas — Stage 1
-- 20261231000500_triggers.sql
-- Attach trigger functions to tables.

-- Updated-at maintenance -----------------------------------------------------
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create trigger bookstore_locations_set_updated_at
  before update on public.bookstore_locations
  for each row execute function public.set_updated_at();

create trigger categories_set_updated_at
  before update on public.categories
  for each row execute function public.set_updated_at();

create trigger contributions_set_updated_at
  before update on public.contributions
  for each row execute function public.set_updated_at();

create trigger opening_hours_set_updated_at
  before update on public.opening_hours
  for each row execute function public.set_updated_at();

create trigger bookstore_images_set_updated_at
  before update on public.bookstore_images
  for each row execute function public.set_updated_at();

-- Bookstore version + updated_at are both advanced on every update.
create trigger bookstores_bump_version
  before update on public.bookstores
  for each row execute function public.bump_bookstore_version();

-- Auth provisioning and profile protection -----------------------------------
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create trigger profiles_protect_role
  before update on public.profiles
  for each row execute function public.protect_profile_role();

-- Child changes bump the parent bookstore's version/updated_at -----------------
create trigger touch_bookstore_from_locations
  after insert or update or delete on public.bookstore_locations
  for each row execute function public.touch_bookstore_from_child();

create trigger touch_bookstore_from_categories
  after insert or update or delete on public.bookstore_categories
  for each row execute function public.touch_bookstore_from_child();

create trigger touch_bookstore_from_opening_hours
  after insert or update or delete on public.opening_hours
  for each row execute function public.touch_bookstore_from_child();

-- Contribution immutability and target validation ----------------------------
create trigger contributions_guard
  before insert or update on public.contributions
  for each row execute function public.guard_contribution();

-- Opening-hours overlap protection -------------------------------------------
create trigger opening_hours_check_overlap
  before insert or update on public.opening_hours
  for each row execute function public.check_opening_hours_overlap();

-- Audit triggers -------------------------------------------------------------
create trigger audit_profiles
  after insert or update or delete on public.profiles
  for each row execute function public.audit_row_change();

create trigger audit_bookstores
  after insert or update or delete on public.bookstores
  for each row execute function public.audit_row_change();

create trigger audit_bookstore_locations
  after insert or update or delete on public.bookstore_locations
  for each row execute function public.audit_row_change();

create trigger audit_categories
  after insert or update or delete on public.categories
  for each row execute function public.audit_row_change();

create trigger audit_bookstore_categories
  after insert or update or delete on public.bookstore_categories
  for each row execute function public.audit_row_change();

create trigger audit_opening_hours
  after insert or update or delete on public.opening_hours
  for each row execute function public.audit_row_change();

create trigger audit_bookstore_images
  after insert or update or delete on public.bookstore_images
  for each row execute function public.audit_row_change();

create trigger audit_data_sources
  after insert or update or delete on public.data_sources
  for each row execute function public.audit_row_change();

create trigger audit_contributions
  after insert or update or delete on public.contributions
  for each row execute function public.audit_row_change();
