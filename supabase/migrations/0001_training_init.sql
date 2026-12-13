-- Your Friend James Reynolds — Training (Adyton Sacrarium)
-- 0001_training_init.sql — lead capture + progress + saved worksheets.
--
-- Model (James, Dec 13 2026): trainings are FREE and public forever.
-- No Stripe, no pricing, no entitlements. The ONLY gate is creating an
-- account (name + email) before downloading the fillable PDFs — that
-- account is the lead record for future paid trainings (a separate
-- recorded product later). Login lives on the training subdomain only.
--
-- Apply: Supabase Dashboard -> SQL Editor -> paste this whole file -> Run.
-- (Or `supabase db push` if the CLI is ever linked.)
-- Idempotent: safe to re-run. Tables/indexes use IF NOT EXISTS, policies
-- and triggers are dropped and recreated, functions use CREATE OR REPLACE.
--
-- Security summary:
--   * RLS enabled on every table. anon gets NOTHING (no grants, no policies).
--   * Signed-in users get own-row CRUD only (user_id / id = auth.uid()).
--   * Admins (profiles.is_admin) can SELECT all profiles + downloads
--     (the lead list) — but NOT worksheet contents or progress.
--   * is_admin cannot be self-granted: column grants exclude it AND the
--     profiles_guard_privileged trigger rejects
--     changes from non-admin actors. Only the SQL editor / service role
--     (auth.uid() is null) or an existing admin can change it.
--   * The anon/publishable key in assets/config.js is public by design;
--     these policies are the security boundary. Never ship service_role.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- profiles
-- One row per auth user = one lead. Created automatically by the signup
-- trigger below from user metadata (name, source_training).
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text check (name is null or char_length(name) between 1 and 200),
  email text not null check (char_length(email) between 3 and 320),
  -- Which training they signed up from, e.g. 'viral-marketing-cluster',
  -- 'app-arbitrage'. Free text slug; null if they signed up from the hub.
  source_training text
    check (source_training is null
           or source_training ~ '^[a-z0-9][a-z0-9-]{0,127}$'),
  is_admin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists profiles_created_at_idx
  on public.profiles (created_at desc);
create index if not exists profiles_source_training_idx
  on public.profiles (source_training);
-- Lead list lookups / dedupe checks by email (auth.users already enforces
-- unique email per account; this is just for fast admin queries).
create index if not exists profiles_email_lower_idx
  on public.profiles (lower(email));

-- ---------------------------------------------------------- lesson_progress
-- One row per completed lesson. Row exists = completed; delete = un-complete.
-- course_slug matches trainings.json slugs; lesson_id is the frontend's
-- stable lesson key within that course.
create table if not exists public.lesson_progress (
  user_id uuid not null references auth.users (id) on delete cascade,
  course_slug text not null
    check (course_slug ~ '^[a-z0-9][a-z0-9-]{0,127}$'),
  lesson_id text not null
    check (lesson_id ~ '^[a-z0-9][a-z0-9_-]{0,127}$'),
  completed_at timestamptz not null default now(),
  primary key (user_id, course_slug, lesson_id)
);
create index if not exists lesson_progress_user_course_idx
  on public.lesson_progress (user_id, course_slug);

-- ----------------------------------------------------- worksheet_submissions
-- Saved fill-in answers per lesson. fields is a flat JSON object of
-- field-key -> answer (strings/numbers/booleans/arrays as the frontend
-- defines them). Upsert on the PK = autosave.
create table if not exists public.worksheet_submissions (
  user_id uuid not null references auth.users (id) on delete cascade,
  course_slug text not null
    check (course_slug ~ '^[a-z0-9][a-z0-9-]{0,127}$'),
  lesson_id text not null
    check (lesson_id ~ '^[a-z0-9][a-z0-9_-]{0,127}$'),
  fields jsonb not null default '{}'::jsonb
    check (jsonb_typeof(fields) = 'object')
    -- Abuse cap: worksheets are text answers, 256 KB is generous.
    check (pg_column_size(fields) <= 262144),
  updated_at timestamptz not null default now(),
  primary key (user_id, course_slug, lesson_id)
);
create index if not exists worksheet_submissions_user_course_idx
  on public.worksheet_submissions (user_id, course_slug);

-- ---------------------------------------------------------------- downloads
-- Append-only event log: who downloaded which training's PDF, when.
-- This + profiles is James's lead list.
create table if not exists public.downloads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  training_slug text not null
    check (training_slug ~ '^[a-z0-9][a-z0-9-]{0,127}$'),
  downloaded_at timestamptz not null default now()
);
create index if not exists downloads_user_idx
  on public.downloads (user_id, downloaded_at desc);
create index if not exists downloads_training_idx
  on public.downloads (training_slug, downloaded_at desc);

-- ------------------------------------------------------------- admin check
-- Security definer so RLS policies can call it without recursing into
-- profiles' own policies.
create or replace function public.is_admin_user()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.profiles
     where id = auth.uid() and is_admin
  );
$$;

revoke all on function public.is_admin_user() from public, anon;
grant execute on function public.is_admin_user() to authenticated;

-- --------------------------------------------------------------- updated_at
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists worksheet_submissions_set_updated_at
  on public.worksheet_submissions;
create trigger worksheet_submissions_set_updated_at
  before update on public.worksheet_submissions
  for each row execute function public.set_updated_at();

-- ------------------------------------------------- is_admin self-promotion
-- profiles_guard pattern: non-admin
-- actors can never set/change is_admin, email, id, or created_at.
-- auth.uid() is null for the SQL editor, service role, and migrations —
-- those are trusted and pass through (that's how James becomes admin).
create or replace function public.profiles_guard_privileged()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- Fallback insert path (the signup trigger normally creates the row,
    -- and it runs with auth.uid() null). A client-inserted profile is
    -- never an admin, whatever the payload says.
    if not public.is_admin_user() then
      new.is_admin := false;
    end if;
    return new;
  end if;

  -- UPDATE
  if not public.is_admin_user() then
    if new.is_admin is distinct from old.is_admin
       or new.email is distinct from old.email
       or new.id is distinct from old.id
       or new.created_at is distinct from old.created_at then
      raise exception 'is_admin and email are not client-writable';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_privileged_trigger on public.profiles;
create trigger profiles_guard_privileged_trigger
  before insert or update on public.profiles
  for each row execute function public.profiles_guard_privileged();

-- ------------------------------------------------------------- signup hook
-- Auto-create the profile (lead record) when an auth user is created.
-- Frontend passes metadata at signup, e.g.:
--   supabase.auth.signUp({ email, password,
--     options: { data: { name: '...', source_training: 'app-arbitrage' } } })
-- or signInWithOtp({ email, options: { data: { name, source_training } } })
-- name also accepts display_name / full_name metadata keys.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, name, email, source_training, is_admin)
  values (
    new.id,
    nullif(left(coalesce(
      new.raw_user_meta_data ->> 'name',
      new.raw_user_meta_data ->> 'display_name',
      new.raw_user_meta_data ->> 'full_name',
      ''), 200), ''),
    new.email,
    -- Only keep well-formed slugs; junk metadata becomes null, never an
    -- error that would block signup.
    case
      when (new.raw_user_meta_data ->> 'source_training')
             ~ '^[a-z0-9][a-z0-9-]{0,127}$'
      then new.raw_user_meta_data ->> 'source_training'
      else null
    end,
    false
  )
  on conflict (id) do update
     set name = coalesce(public.profiles.name, excluded.name),
         source_training = coalesce(public.profiles.source_training,
                                    excluded.source_training);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill: any auth users created before this migration ran (or before
-- the trigger existed) get their profile row now. No-op on a fresh project.
insert into public.profiles (id, name, email, source_training, is_admin)
select
  u.id,
  nullif(left(coalesce(
    u.raw_user_meta_data ->> 'name',
    u.raw_user_meta_data ->> 'display_name',
    u.raw_user_meta_data ->> 'full_name',
    ''), 200), ''),
  u.email,
  case
    when (u.raw_user_meta_data ->> 'source_training')
           ~ '^[a-z0-9][a-z0-9-]{0,127}$'
    then u.raw_user_meta_data ->> 'source_training'
    else null
  end,
  false
from auth.users u
where u.email is not null
on conflict (id) do nothing;

-- --------------------------------------------------------------------- RLS
alter table public.profiles enable row level security;
alter table public.lesson_progress enable row level security;
alter table public.worksheet_submissions enable row level security;
alter table public.downloads enable row level security;

-- profiles: own row CRUD; admin SELECT all (lead list). No anon policy.
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated using (id = auth.uid());

drop policy if exists "profiles_select_admin" on public.profiles;
create policy "profiles_select_admin" on public.profiles
  for select to authenticated using (public.is_admin_user());

drop policy if exists "profiles_insert_own" on public.profiles;
-- Note: is_admin is forced false by the guard trigger and excluded from
-- client column grants below, so the policy does not reference it
-- (referencing a column clients have no grant on can error their inserts).
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated
  with check (id = auth.uid());

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_delete_own" on public.profiles
  for delete to authenticated using (id = auth.uid());

-- lesson_progress: own rows only. Admins do NOT see other users' progress.
drop policy if exists "lesson_progress_all_own" on public.lesson_progress;
create policy "lesson_progress_all_own" on public.lesson_progress
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- worksheet_submissions: own rows only. Admins do NOT see worksheet
-- contents — those are the student's private work product.
drop policy if exists "worksheet_submissions_all_own"
  on public.worksheet_submissions;
create policy "worksheet_submissions_all_own"
  on public.worksheet_submissions
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- downloads: own rows CRUD; admin SELECT all (who downloaded what).
drop policy if exists "downloads_select_own" on public.downloads;
create policy "downloads_select_own" on public.downloads
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "downloads_select_admin" on public.downloads;
create policy "downloads_select_admin" on public.downloads
  for select to authenticated using (public.is_admin_user());

drop policy if exists "downloads_insert_own" on public.downloads;
create policy "downloads_insert_own" on public.downloads
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "downloads_update_own" on public.downloads;
create policy "downloads_update_own" on public.downloads
  for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "downloads_delete_own" on public.downloads;
create policy "downloads_delete_own" on public.downloads
  for delete to authenticated using (user_id = auth.uid());

-- ------------------------------------------------------------------ grants
-- Data API access for signed-in users (RLS still applies row-by-row).
-- anon: nothing at all — logged-out visitors never touch these tables;
-- the public training pages are static and need no backend reads.
revoke all on public.profiles, public.lesson_progress,
  public.worksheet_submissions, public.downloads from anon, public;

grant select, insert, update, delete
  on public.lesson_progress, public.worksheet_submissions, public.downloads
  to authenticated;

-- profiles: column-level grants as defense-in-depth on top of the guard
-- trigger. Clients can read their row, insert a fallback row, and edit
-- name/source_training — is_admin and email are not client-writable at
-- the grant level either. (Admin promotion happens in the SQL editor.)
grant select, delete on public.profiles to authenticated;
revoke insert, update on public.profiles from authenticated;
grant insert (id, name, email, source_training)
  on public.profiles to authenticated;
grant update (name, source_training)
  on public.profiles to authenticated;

-- ------------------------------------------------------------- verification
-- After running, these should return: 4 tables with rowsecurity = true,
-- and the policies listed above. (Run manually; not part of the migration.)
--
--   select tablename, rowsecurity from pg_tables
--    where schemaname = 'public'
--      and tablename in ('profiles','lesson_progress',
--                        'worksheet_submissions','downloads');
--
--   select tablename, policyname, cmd, roles from pg_policies
--    where schemaname = 'public' order by tablename, policyname;
--
-- Lead list export (admin, SQL editor):
--
--   select p.name, p.email, p.source_training, p.created_at,
--          count(d.id) as downloads,
--          string_agg(distinct d.training_slug, ', ') as trainings_downloaded
--     from public.profiles p
--     left join public.downloads d on d.user_id = p.id
--    group by p.id, p.name, p.email, p.source_training, p.created_at
--    order by p.created_at desc;
