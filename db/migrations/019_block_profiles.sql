-- =====================================================================
-- Block profiles ("Учёба"): a named set of app groups that are blocked
-- together for a while with one tap. Starting a profile just creates one
-- app_blocks row per group (017), so the PC needs nothing new; the rows
-- remember the profile so the admin app can show and lift them as one.
-- Profiles are shared between adults, like app groups.
-- =====================================================================

set search_path = parent_control, extensions;

create table if not exists block_profiles (
  id         bigint generated always as identity primary key,
  name       text not null check (length(trim(name)) between 1 and 60),
  groups     text[] not null default '{}',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists block_profiles_name_idx on block_profiles (lower(trim(name)));

alter table block_profiles enable row level security;
drop policy if exists admin_all on block_profiles;
create policy admin_all on block_profiles for all to authenticated
  using (is_admin()) with check (is_admin());

revoke all on block_profiles from anon, authenticated;
grant select, insert, update, delete on block_profiles to authenticated;
grant all on block_profiles to service_role;

alter table app_blocks add column if not exists profile_id bigint references block_profiles(id) on delete set null;
alter table app_blocks add column if not exists profile_name text;
