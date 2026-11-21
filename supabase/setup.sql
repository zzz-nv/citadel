-- citadel - full backend setup.
--
-- Builds everything a brand-new Supabase project needs. Safe to run again on
-- an existing project: tables, buckets, functions and policies are created
-- only if missing or replaced in place.
--
-- Paste this whole file into the Supabase dashboard -> SQL Editor -> Run.
--
-- After it finishes, two things cannot be done from SQL (see the bottom):
--   1. Auth -> Providers -> Email -> turn OFF "Confirm email".
--   2. Deploy the livekit-token edge function and set its three secrets.

begin;

-- ---------------------------------------------------------------- tables ---

create table if not exists public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  username      text not null unique,
  avatar_color  text default 'bg-accent',
  created_at    timestamptz not null default timezone('utc', now()),
  display_name  text,
  avatar_url    text,
  constraint profiles_username_len
    check (char_length(username) between 1 and 32),
  constraint profiles_display_name_len
    check (display_name is null or char_length(display_name) <= 32)
);

-- Ownership. The first account to exist becomes the owner; everyone after
-- that is a member. Added separately so an existing project picks it up too.
alter table public.profiles
  add column if not exists role text not null default 'member';

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conname = 'profiles_role_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_role_check check (role in ('owner', 'member'));
  end if;
end;
$$;

create table if not exists public.channels (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  type        text not null,
  created_at  timestamptz not null default timezone('utc', now()),
  constraint channels_name_len
    check (char_length(name) between 1 and 64),
  -- ':' is reserved for private room ids (dm:<id>:<id>).
  constraint channels_name_no_colon
    check (position(':' in name) = 0),
  constraint channels_type_check
    check (type in ('text', 'voice'))
);

create unique index if not exists channels_type_name_uidx
  on public.channels (type, name);

create table if not exists public.messages (
  id               uuid primary key default gen_random_uuid(),
  room_id          text not null,
  user_id          uuid not null references auth.users (id) on delete cascade,
  content          text,
  attachment_url   text,
  attachment_type  text,
  created_at       timestamptz not null default now(),
  -- Client-generated id: used for optimistic sends and duplicate protection.
  client_id        uuid,
  constraint fk_messages_profiles
    foreign key (user_id) references public.profiles (id) on delete cascade,
  constraint messages_attachment_type_check
    check (attachment_type is null
           or attachment_type in ('image', 'file', 'system_call')),
  constraint messages_content_len
    check (content is null or char_length(content) <= 4000),
  constraint messages_has_body
    check (content is not null or attachment_url is not null)
);

create index if not exists messages_room_created_idx
  on public.messages (room_id, created_at desc);

-- A retried send can only ever produce one row per (user, client_id).
create unique index if not exists messages_user_client_uidx
  on public.messages (user_id, client_id)
  where client_id is not null;

-- ------------------------------------------------------------ row level ---

alter table public.profiles enable row level security;
alter table public.channels enable row level security;
alter table public.messages enable row level security;

-- Channels: every signed-in member can see and create channels. Deleting one
-- destroys its history, so that is the owner's alone.
drop policy if exists "Enable select for authenticated users" on public.channels;
create policy "Enable select for authenticated users"
  on public.channels for select
  to authenticated
  using (true);

drop policy if exists "Enable insert for authenticated users" on public.channels;
create policy "Enable insert for authenticated users"
  on public.channels for insert
  to authenticated
  with check (true);

drop policy if exists "Enable update for authenticated users" on public.channels;
create policy "Enable update for authenticated users"
  on public.channels for update
  to authenticated
  using (true)
  with check (true);

drop policy if exists "Enable delete for authenticated users" on public.channels;
drop policy if exists "Owner deletes channels" on public.channels;
create policy "Owner deletes channels"
  on public.channels for delete
  to authenticated
  using (
    exists (
      select 1
      from public.profiles
      where profiles.id = (select auth.uid())
        and profiles.role = 'owner'
    )
  );

-- Messages: readable in channels, and in a DM only by its two participants.
drop policy if exists "Members read channels and own DMs" on public.messages;
create policy "Members read channels and own DMs"
  on public.messages for select
  to authenticated
  using (
    room_id not like 'dm:%'
    or (select auth.uid())::text = any (string_to_array(room_id, ':'))
  );

-- Messages: you may only write as yourself, into a real text channel or a
-- DM you belong to. This is what stops a stranger writing into someone's DM.
drop policy if exists "Users can insert messages" on public.messages;
create policy "Users can insert messages"
  on public.messages for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and (
      (
        room_id not like 'dm:%'
        and exists (
          select 1
          from public.channels c
          where c.name = messages.room_id
            and c.type = 'text'
        )
      )
      or (
        room_id ~ '^dm:[0-9a-f-]{36}:[0-9a-f-]{36}$'
        and (select auth.uid())::text = any (string_to_array(room_id, ':'))
      )
    )
  );

-- No update or delete policy on messages: messages are append-only today.
-- Add one when message editing or deleting ships.

-- Profiles: everyone signed in can see the member list; you edit only yours.
drop policy if exists "Profiles are viewable by authenticated users" on public.profiles;
create policy "Profiles are viewable by authenticated users"
  on public.profiles for select
  to authenticated
  using (true);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Members may edit their own display fields, but never their role. Column-level
-- grants are the enforcement: a hand-crafted request that sets role fails.
revoke update on public.profiles from authenticated;
grant update (display_name, avatar_url, avatar_color)
  on public.profiles to authenticated;

-- -------------------------------------------------------------- storage ---

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'chat-attachments', 'chat-attachments', true, 10485760,
  array['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars', 'avatars', true, 2097152,
  array['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- ------------------------------------------------------------ functions ---

-- Every signup gets a profile row. SECURITY DEFINER so it can write to
-- public.profiles even though no client-side INSERT policy exists.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, username, avatar_color, role)
  values (
    new.id,
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'username'), ''),
      'user-' || left(new.id::text, 8)
    ),
    'bg-accent',
    -- First account in the space owns it.
    case
      when exists (select 1 from public.profiles) then 'member'
      else 'owner'
    end
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Deleting a text channel removes its messages. DMs are untouched.
create or replace function public.handle_deleted_channel()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.type = 'text' then
    delete from public.messages where room_id = old.name;
  end if;
  return old;
end;
$$;

drop trigger if exists on_channel_deleted on public.channels;
create trigger on_channel_deleted
  after delete on public.channels
  for each row execute function public.handle_deleted_channel();

-- ------------------------------------------------------------- realtime ---

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'channels'
  ) then
    alter publication supabase_realtime add table public.channels;
  end if;

  if not exists (
    select 1 from pg_catalog.pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'profiles'
  ) then
    alter publication supabase_realtime add table public.profiles;
  end if;

  if not exists (
    select 1 from pg_catalog.pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end;
$$;

-- --------------------------------------------------------------- seed ----

-- A brand-new space needs somewhere to type and somewhere to talk. Idempotent.
insert into public.channels (name, type)
values ('general', 'text'), ('voice-1', 'voice')
on conflict do nothing;

-- ------------------------------------------------------- health check ----
-- The setup wizard (and Settings -> Setup) calls this through
-- supabase.rpc('setup_check'). It answers "is everything in place?" with a
-- real look at the database instead of a guess.

create or replace function public.setup_check()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  has_tables        boolean;
  has_realtime      boolean;
  has_system_call   boolean;
  has_buckets       boolean;
  has_signup        boolean;
  has_rls           boolean;
  has_policies      boolean;
  has_general       boolean;
  has_roles         boolean;
  has_users         boolean;
begin
  select count(*) = 3 into has_tables
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind = 'r'
    and c.relname in ('channels', 'profiles', 'messages');

  select count(*) = 3 into has_realtime
  from pg_catalog.pg_publication_tables
  where pubname = 'supabase_realtime'
    and schemaname = 'public'
    and tablename in ('channels', 'profiles', 'messages');

  select exists (
    select 1
    from pg_catalog.pg_constraint
    where conrelid = 'public.messages'::regclass
      and conname = 'messages_attachment_type_check'
      and pg_catalog.pg_get_constraintdef(oid) like '%system_call%'
  ) into has_system_call;

  select count(*) = 2 into has_buckets
  from storage.buckets
  where id in ('chat-attachments', 'avatars');

  select exists (
    select 1
    from pg_catalog.pg_trigger t
    join pg_catalog.pg_class c on c.oid = t.tgrelid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'auth'
      and c.relname = 'users'
      and t.tgname = 'on_auth_user_created'
  ) into has_signup;

  select coalesce(bool_and(c.relrowsecurity), false) into has_rls
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname in ('channels', 'profiles', 'messages');

  select count(*) = 3 into has_policies
  from pg_catalog.pg_policies
  where schemaname = 'public'
    and (
      (tablename = 'messages' and policyname = 'Members read channels and own DMs')
      or (tablename = 'messages' and policyname = 'Users can insert messages')
      or (tablename = 'profiles' and policyname = 'Users can update own profile')
    );

  select exists (
    select 1 from public.channels where name = 'general' and type = 'text'
  ) into has_general;

  select exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'role'
  ) into has_roles;

  -- Not part of "ok": used by the wizard to refuse a project that is already
  -- somebody's Citadel.
  select exists (select 1 from auth.users) into has_users;

  return jsonb_build_object(
    'ok', coalesce(has_tables, false)
          and coalesce(has_realtime, false)
          and coalesce(has_system_call, false)
          and coalesce(has_buckets, false)
          and coalesce(has_signup, false)
          and coalesce(has_rls, false)
          and coalesce(has_policies, false)
          and coalesce(has_general, false)
          and coalesce(has_roles, false),
    'tables', coalesce(has_tables, false),
    'realtime', coalesce(has_realtime, false),
    'system_call', coalesce(has_system_call, false),
    'buckets', coalesce(has_buckets, false),
    'signup_trigger', coalesce(has_signup, false),
    'rls', coalesce(has_rls, false),
    'policies', coalesce(has_policies, false),
    'general_channel', coalesce(has_general, false),
    'roles', coalesce(has_roles, false),
    'users', coalesce(has_users, false)
  );
end;
$$;

revoke all on function public.setup_check() from public;
grant execute on function public.setup_check() to anon, authenticated;

-- Tell PostgREST to pick the function up now instead of on its next poll.
-- Without this, the first check right after setup can hit a stale schema
-- cache and report "could not find the function ... in the schema cache".
notify pgrst, 'reload schema';

commit;

-- ---------------------------------------------------------------------------
-- Not possible from SQL:
--
-- 1. Dashboard -> Authentication -> Sign In / Providers -> Email
--    Turn OFF "Confirm email". Friends sign up with a username + password and
--    never receive mail, so unconfirmed accounts could never log in.
--
-- 2. Deploy both edge functions and give the voice one its LiveKit secrets.
--    The API secret belongs in Supabase, never in the app. With no function
--    name, the CLI deploys everything in supabase/functions.
--
--      supabase functions deploy
--      supabase secrets set \
--        LIVEKIT_URL=wss://your-project.livekit.cloud \
--        LIVEKIT_API_KEY=... \
--        LIVEKIT_API_SECRET=...
--
--    storage-sign needs no secrets. Supabase injects SUPABASE_SERVICE_ROLE_KEY
--    into functions automatically, and that function is the only thing allowed
--    to upload or delete files. No storage policies are needed.
--
--    If you deploy by pasting into the dashboard editor instead, turn OFF
--    "Verify JWT" for both functions - the gateway otherwise rejects the
--    browser's CORS preflight.
--
-- 3. Copy the project URL and publishable key from Project Settings -> API.
--    The app asks for those on first launch.
-- ---------------------------------------------------------------------------
