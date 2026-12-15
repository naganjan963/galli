-- galli: database schema for Supabase.
-- Run this once in your project: Supabase dashboard → SQL Editor → New query → paste → Run.
-- Safe to re-run.

-- ---------- profiles: one row per person who put themselves on the map ----------
create table if not exists public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 40),
  role          text check (char_length(role) <= 50),
  company       text check (char_length(company) <= 50),
  note          text check (char_length(note) <= 60),
  emoji         text check (char_length(emoji) <= 8),
  open_to_work  boolean not null default false,
  linkedin      text check (linkedin is null or linkedin ~ '^https://([a-z]+\.)?linkedin\.com/'),
  x_handle      text check (x_handle is null or x_handle ~ '^[A-Za-z0-9_]{1,15}$'),
  avatar        text not null default 'm1' check (avatar ~ '^[fm][0-9]{1,2}$'),
  area          text not null check (area in ('indiranagar', 'aecs', 'marathahalli', 'brookefield', 'whitefield')),
  x             real not null check (x between -800 and 800),
  z             real not null check (z between -800 and 800),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists profiles_area_idx on public.profiles (area);

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();

alter table public.profiles enable row level security;

-- Anyone, signed in or not, can see who is on the map (that is the point of the app).
drop policy if exists "profiles are public" on public.profiles;
create policy "profiles are public" on public.profiles for select using (true);

-- You can only create, change or remove your own row.
drop policy if exists "insert own profile" on public.profiles;
create policy "insert own profile" on public.profiles for insert to authenticated with check ((select auth.uid()) = id);
drop policy if exists "update own profile" on public.profiles;
create policy "update own profile" on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
drop policy if exists "delete own profile" on public.profiles;
create policy "delete own profile" on public.profiles for delete to authenticated using ((select auth.uid()) = id);

-- ---------- waves: "say hi" ----------
create table if not exists public.waves (
  id         bigint generated always as identity primary key,
  from_id    uuid not null references public.profiles (id) on delete cascade,
  to_id      uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  check (from_id <> to_id)
);
create index if not exists waves_to_idx on public.waves (to_id, created_at desc);
alter table public.waves enable row level security;

-- Only the two people involved can see a wave.
drop policy if exists "see my waves" on public.waves;
create policy "see my waves" on public.waves for select to authenticated using ((select auth.uid()) in (from_id, to_id));
-- You can only wave as yourself, and at most once a minute to the same person.
drop policy if exists "send my waves" on public.waves;
create policy "send my waves" on public.waves for insert to authenticated with check (
  (select auth.uid()) = from_id
  and not exists (select 1 from public.waves w where w.from_id = waves.from_id and w.to_id = waves.to_id and w.created_at > now() - interval '1 minute')
);

-- ---------- live updates ----------
do $$ begin
  begin alter publication supabase_realtime add table public.profiles; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.waves; exception when duplicate_object then null; end;
end $$;

-- ---------- check-ins: "I'm working from this café right now" ----------
-- One active check-in per person. It ends by itself (max 10 hours), so café counts are always "right now".
create table if not exists public.checkins (
  user_id       uuid primary key references public.profiles (id) on delete cascade,
  area          text not null check (area in ('indiranagar', 'aecs', 'marathahalli', 'brookefield', 'whitefield')),
  cafe_id       text not null check (cafe_id ~ '^[nwr][0-9]{1,15}$'),       -- OpenStreetMap id, e.g. n123456
  cafe_name     text not null check (char_length(cafe_name) between 1 and 80),
  topic         text check (char_length(topic) <= 80),                       -- "what I'm working on / happy to talk about"
  open_to_chat  boolean not null default true,
  started_at    timestamptz not null default now(),
  ends_at       timestamptz not null,
  check (ends_at > started_at and ends_at <= started_at + interval '10 hours')
);
create index if not exists checkins_live_idx on public.checkins (area, ends_at);
-- the server decides when a check-in started, so nobody can stretch one past 10 hours
create or replace function public.checkin_stamp() returns trigger language plpgsql as $$
begin new.started_at = now(); return new; end $$;
drop trigger if exists checkins_stamp on public.checkins;
create trigger checkins_stamp before insert or update on public.checkins for each row execute function public.checkin_stamp();
alter table public.checkins enable row level security;

-- Anyone can see who is working where, but only while the check-in is live.
drop policy if exists "live checkins are public" on public.checkins;
create policy "live checkins are public" on public.checkins for select using (ends_at > now());
drop policy if exists "insert own checkin" on public.checkins;
create policy "insert own checkin" on public.checkins for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "update own checkin" on public.checkins;
create policy "update own checkin" on public.checkins for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "delete own checkin" on public.checkins;
create policy "delete own checkin" on public.checkins for delete to authenticated using ((select auth.uid()) = user_id);

do $$ begin
  begin alter publication supabase_realtime add table public.checkins; exception when duplicate_object then null; end;
end $$;

-- "On my way": someone heading to a café's table. One per person, gone 15 minutes after they said they'd arrive,
-- and cleared the moment they check in anywhere.
create table if not exists public.on_the_way (
  user_id     uuid primary key references public.profiles (id) on delete cascade,
  area        text not null check (area in ('indiranagar', 'aecs', 'marathahalli', 'brookefield', 'whitefield')),
  cafe_id     text not null check (cafe_id ~ '^[nwr][0-9]{1,15}$'),
  cafe_name   text not null check (char_length(cafe_name) between 1 and 80),
  eta_min     smallint not null check (eta_min between 5 and 30),
  started_at  timestamptz not null default now(),
  ends_at     timestamptz not null
);
create index if not exists on_the_way_live_idx on public.on_the_way (area, ends_at);
-- the server sets both times, so nobody can keep a "coming" up for longer
create or replace function public.on_the_way_stamp() returns trigger language plpgsql as $$
begin new.started_at = now(); new.ends_at = now() + make_interval(mins => new.eta_min + 15); return new; end $$;
drop trigger if exists on_the_way_stamp on public.on_the_way;
create trigger on_the_way_stamp before insert or update on public.on_the_way for each row execute function public.on_the_way_stamp();
alter table public.on_the_way enable row level security;
drop policy if exists "live on-the-way is public" on public.on_the_way;
create policy "live on-the-way is public" on public.on_the_way for select using (ends_at > now());
drop policy if exists "insert own on-the-way" on public.on_the_way;
create policy "insert own on-the-way" on public.on_the_way for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "update own on-the-way" on public.on_the_way;
create policy "update own on-the-way" on public.on_the_way for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "delete own on-the-way" on public.on_the_way;
create policy "delete own on-the-way" on public.on_the_way for delete to authenticated using ((select auth.uid()) = user_id);

-- checking in means you've arrived
create or replace function public.arrived() returns trigger language plpgsql security definer set search_path = public as $$
begin delete from public.on_the_way where user_id = new.user_id; return new; end $$;
drop trigger if exists checkins_arrived on public.checkins;
create trigger checkins_arrived after insert or update on public.checkins for each row execute function public.arrived();

do $$ begin
  begin alter publication supabase_realtime add table public.on_the_way; exception when duplicate_object then null; end;
end $$;
