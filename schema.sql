-- Run once in the Supabase SQL Editor, in a dedicated project.
create table if not exists public.hunt_submissions (
  id bigint generated always as identity primary key,
  team smallint not null check (team between 0 and 3),
  stop smallint not null check (stop between 0 and 7),
  note text not null check (length(note) between 1 and 1500),
  status text not null check (status in ('pending','approved','rejected')),
  feedback text not null default '' check (length(feedback) <= 500),
  image text not null check (length(image) between 20 and 2200000),
  updated bigint not null,
  unique (team,stop)
);
alter table public.hunt_submissions enable row level security;
revoke all on table public.hunt_submissions from public, anon, authenticated;
grant select, insert, update, delete on table public.hunt_submissions to service_role;
grant usage, select on sequence public.hunt_submissions_id_seq to service_role;

-- Server-only RPC: atomic route enforcement and resubmission.
create or replace function public.hunt_submit(p_team integer, p_stop integer, p_note text, p_image text)
returns boolean language plpgsql security invoker set search_path = public as $$
declare
  starts integer[] := array[0,2,4,6];
  s integer;
  existing_status text;
begin
  if p_team not between 0 and 3 or p_stop not between 0 and 7 or
     p_note is null or length(trim(p_note)) not between 1 and 1500 or
     p_image is null or length(p_image) not between 20 and 2200000 then
    raise exception 'Invalid submission.';
  end if;
  perform pg_advisory_xact_lock(765434, p_team);
  for i in 0..7 loop
    s := (starts[p_team+1]+i) % 8;
    exit when s = p_stop;
    if not exists (select 1 from public.hunt_submissions where team=p_team and stop=s and status='approved') then
      raise exception 'Earlier challenge needs approval.';
    end if;
  end loop;
  select status into existing_status from public.hunt_submissions where team=p_team and stop=p_stop;
  if existing_status in ('pending','approved') then
    raise exception 'This challenge is already submitted.';
  end if;
  insert into public.hunt_submissions(team, stop, note, status, feedback, image, updated)
  values(p_team,p_stop,trim(p_note),'pending','',p_image,(extract(epoch from clock_timestamp())*1000)::bigint)
  on conflict(team,stop) do update set note=excluded.note, status='pending', feedback='', image=excluded.image, updated=excluded.updated;
  return true;
end $$;

create or replace function public.hunt_review(p_id bigint, p_decision text, p_feedback text)
returns boolean language plpgsql security invoker set search_path = public as $$
declare affected integer;
begin
  if p_decision not in ('approved','rejected') or length(coalesce(p_feedback,''))>500 or (p_decision='rejected' and length(trim(coalesce(p_feedback,'')))=0) then
    raise exception 'Invalid submission.';
  end if;
  update public.hunt_submissions set status=p_decision, feedback=coalesce(p_feedback,''), updated=(extract(epoch from clock_timestamp())*1000)::bigint where id=p_id and status='pending';
  get diagnostics affected = row_count;
  return affected > 0;
end $$;
revoke all on function public.hunt_submit(integer,integer,text,text) from public, anon, authenticated;
revoke all on function public.hunt_review(bigint,text,text) from public, anon, authenticated;
grant execute on function public.hunt_submit(integer,integer,text,text) to service_role;
grant execute on function public.hunt_review(bigint,text,text) to service_role;

-- ============================================================================
-- LIVE SCOREBOARD (scoreboard.html / tiny-app.js)
-- Tables for the 5-team Golden Gelato Goblet hunt: a guild roster and a
-- stream of score events. The scoreboard reads these from the browser with
-- the PUBLIC anon key, so RLS allows anon to read teams and to read/insert/
-- update/delete score events. That is intentional for a trusted, small
-- event: anyone with the link can award points. Never put your secret key
-- in HTML. This section is idempotent and mirrors the structure already
-- live in the demo project, so re-running the whole file is safe.
-- ============================================================================

create table if not exists public.teams (
  id text primary key,
  name text not null,
  color text not null default '#0f8a8a',
  mascot text not null default '',
  god text not null default '',
  chant text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.score_events (
  id uuid primary key default gen_random_uuid(),
  team_id text not null references public.teams(id) on delete cascade,
  stop_number integer check (stop_number between 1 and 18),
  points integer not null default 0,
  description text,
  created_at timestamptz not null default now()
);
create index if not exists score_events_created_idx on public.score_events (created_at desc);

alter table public.teams enable row level security;
alter table public.score_events enable row level security;
drop policy if exists "public read teams" on public.teams;
drop policy if exists "public insert teams" on public.teams;
drop policy if exists "public read score_events" on public.score_events;
drop policy if exists "public insert score_events" on public.score_events;
drop policy if exists "public update score_events" on public.score_events;
drop policy if exists "public delete score_events" on public.score_events;
create policy "public read teams"        on public.teams        for select using (true);
create policy "public insert teams"      on public.teams        for insert with check (true);
create policy "public read score_events" on public.score_events for select using (true);
create policy "public insert score_events" on public.score_events for insert with check (true);
create policy "public update score_events" on public.score_events for update using (true);
create policy "public delete score_events" on public.score_events for delete using (true);

grant select, insert on public.teams to anon, authenticated;
grant select, insert, update, delete on public.score_events to anon, authenticated;

-- Christmas presentation only. Stable team IDs preserve players, scores, media and progress.
insert into public.teams (id, name, color, mascot, god, chant) values
  ('sapphire_scarabs', 'Snowflake Sleighs', '#2b6cb0', '❄️ Snowflake', 'The North Star', 'Snowflakes bright, sleigh bells ring — Arkan Christmas, do your thing!'),
  ('crimson_cobras', 'Crimson Reindeer', '#a93240', '🦌 Reindeer', 'Rudolph', 'Antlers up and noses glow — Crimson Reindeer, ho ho ho!'),
  ('emerald_ibises', 'Emerald Elves', '#246347', '🧝 Elf', 'The Head Elf', 'Wrap it, stack it, festive cheer — Emerald Elves are here this year!'),
  ('golden_jackals', 'Golden Gingerbread', '#94701d', '🍪 Gingerbread', 'The Gingerbread Baker', 'Sugar, spice and hearts of gold — our Christmas story will be told!'),
  ('violet_vultures', 'Sugarplum Stars', '#7d3c98', '⭐ Star', 'The Sugarplum Fairy', 'Sugarplum sparkle, starlight glow — Arkan Christmas, steal the show!')
on conflict (id) do update set name=excluded.name, color=excluded.color, mascot=excluded.mascot, god=excluded.god, chant=excluded.chant;

-- ============================================================
-- PHONE GAME (game.html) + JOIN PAGE (join.html)
-- Tables below are already live on the project; safe to re-run.
-- ============================================================
create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  team_id text not null references public.teams(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists players_team_idx on public.players (team_id);

create table if not exists public.settings (
  key text primary key,
  value text not null
);

create table if not exists public.stops_progress (
  team_id text not null references public.teams(id) on delete cascade,
  stop_number integer not null check (stop_number between 1 and 18),
  riddle_solved boolean not null default false,
  dare_done boolean not null default false,
  attempts integer not null default 0,
  lat double precision,
  lng double precision,
  solved_at timestamptz,
  completed_at timestamptz,
  media_url text,
  media_type text,
  host_status text,
  host_comment text,
  submitted_at timestamptz,
  primary key (team_id, stop_number)
);

-- Dare proof review: players upload photo/video to this public bucket,
-- the host approves/denies from game.html's Host tab (see host_status).
insert into storage.buckets (id, name, public) values ('dare-media','dare-media', true)
  on conflict (id) do nothing;
drop policy if exists "dare media public read" on storage.objects;
create policy "dare media public read" on storage.objects for select using (bucket_id='dare-media');
drop policy if exists "dare media anon insert" on storage.objects;
create policy "dare media anon insert" on storage.objects for insert to anon with check (bucket_id='dare-media');
drop policy if exists "dare media anon delete" on storage.objects;
create policy "dare media anon delete" on storage.objects for delete to anon using (bucket_id='dare-media');
drop policy if exists "dare media anon update" on storage.objects;
create policy "dare media anon update" on storage.objects for update to anon using (bucket_id='dare-media');

create table if not exists public.game_meta (
  team_id text primary key references public.teams(id) on delete cascade,
  free_hints_left integer not null default 1,
  gauntlet_card integer,
  gauntlet_done boolean not null default false,
  gauntlet_ms integer,
  finished boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.finishes (
  finish_order serial primary key,
  team_id text not null unique references public.teams(id) on delete cascade,
  finished_at timestamptz not null default now()
);

alter table public.players       enable row level security;
alter table public.settings      enable row level security;
alter table public.stops_progress enable row level security;
alter table public.game_meta     enable row level security;
alter table public.finishes      enable row level security;

drop policy if exists "anon all players" on public.players;
drop policy if exists "anon all settings" on public.settings;
drop policy if exists "anon all stops_progress" on public.stops_progress;
drop policy if exists "anon all game_meta" on public.game_meta;
drop policy if exists "anon all finishes" on public.finishes;
create policy "anon all players"        on public.players        for all using (true) with check (true);
create policy "anon all settings"       on public.settings       for all using (true) with check (true);
create policy "anon all stops_progress" on public.stops_progress for all using (true) with check (true);
create policy "anon all game_meta"      on public.game_meta      for all using (true) with check (true);
create policy "anon all finishes"       on public.finishes       for all using (true) with check (true);

grant select, insert, update, delete on public.players        to anon, authenticated;
grant select, insert, update, delete on public.settings       to anon, authenticated;
grant select, insert, update, delete on public.stops_progress to anon, authenticated;
grant select, insert, update, delete on public.game_meta      to anon, authenticated;
grant select, insert, update, delete on public.finishes       to anon, authenticated;

-- Host PIN (used by join.html + game.html). Default PIN: goblet
insert into public.settings (key, value) values
  ('roster_locked', 'false'),
  ('host_pin_sha256', encode(sha256('goblet'::bytea), 'hex'))
on conflict (key) do nothing;

-- Realtime for live boards and the game (no-op if already present).
do $$
begin
  foreach t in array array['players','settings','stops_progress','game_meta','finishes','teams','score_events']
  loop
    if not exists (select 1 from pg_publication_tables
                   where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
