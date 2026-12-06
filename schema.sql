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

-- Points features and per-dare attempts (also available as an additive migration).
-- Additive only: no scores, players, proof URLs or completed stops are removed.
alter table public.stops_progress add column if not exists dare_rejections integer not null default 0 check (dare_rejections between 0 and 3);
alter table public.stops_progress add column if not exists creativity_points integer not null default 0 check (creativity_points between 0 and 3);
alter table public.game_meta add column if not exists double_stop integer check (double_stop between 1 and 18);
-- One known rejection is retained for legacy denied records; older overwritten rejections are unknowable.
update public.stops_progress set dare_rejections=1 where host_status='denied' and dare_rejections=0;

create table if not exists public.christmas_missions (
  team_id text not null references public.teams(id) on delete cascade,
  mission_id integer not null check (mission_id between 1 and 3),
  host_status text not null default 'pending',
  dare_rejections integer not null default 0 check (dare_rejections between 0 and 3),
  media_url text not null,
  media_type text not null check (media_type in ('image','video')),
  host_comment text,
  submitted_at timestamptz not null default now(),
  primary key(team_id,mission_id)
);
alter table public.christmas_missions enable row level security;
drop policy if exists "casual group missions" on public.christmas_missions;
create policy "casual group missions" on public.christmas_missions for all using (true) with check (true);
grant select,insert,update,delete on public.christmas_missions to anon,authenticated;

-- A terminal failure is separate from dare_done: it releases the route/letter but earns no dare points.
-- Guard transitions in the database too, so refreshes, concurrent tabs and older clients cannot bypass retries.
create or replace function public.guard_christmas_dare() returns trigger language plpgsql set search_path=public as $$
begin
  if TG_OP='INSERT' then
    if coalesce(NEW.host_status,'')<>'' or NEW.dare_done or NEW.dare_rejections<>0 or NEW.creativity_points<>0 then
      raise exception 'Create an unsolved stop before submitting proof';
    end if;
    return NEW;
  end if;
  if NEW.team_id<>OLD.team_id or NEW.stop_number<>OLD.stop_number then raise exception 'Stop identity cannot change'; end if;
  NEW.dare_rejections:=OLD.dare_rejections;
  if OLD.host_status in ('approved','failed') then
    if NEW is distinct from OLD then raise exception 'This dare is closed'; end if;
    return NEW;
  end if;
  if NEW.host_status='pending' then
    if OLD.host_status='pending' then raise exception 'Proof is already awaiting review'; end if;
    if not NEW.riddle_solved or OLD.dare_rejections>=3 or nullif(NEW.media_url,'') is null or NEW.media_type not in ('image','video') then
      raise exception 'Solve the riddle and submit valid proof while attempts remain';
    end if;
    NEW.submitted_at:=clock_timestamp(); NEW.host_comment:=null; NEW.creativity_points:=0; NEW.dare_done:=false;
  elsif NEW.host_status in ('approved','denied') then
    if OLD.host_status is distinct from 'pending' then raise exception 'Only pending proof can be reviewed'; end if;
    if NEW.media_url is distinct from OLD.media_url or NEW.media_type is distinct from OLD.media_type then raise exception 'Review the submitted proof, not replacement media'; end if;
    if NEW.host_status='denied' then
      if nullif(trim(NEW.host_comment),'') is null then raise exception 'Explain the rejection to the team'; end if;
      NEW.dare_rejections:=OLD.dare_rejections+1;
      NEW.creativity_points:=0; NEW.dare_done:=false;
      if NEW.dare_rejections>=3 then NEW.host_status:='failed'; NEW.completed_at:=now(); end if;
    else
      NEW.dare_done:=true; NEW.completed_at:=now();
      if NEW.creativity_points not between 0 and 3 or (NEW.stop_number not in (2,8,14) and NEW.creativity_points<>0) then raise exception 'Nice List bonuses apply only at venues 2, 8 and 14'; end if;
    end if;
  else
    if NEW.host_status is distinct from OLD.host_status or NEW.dare_done or NEW.creativity_points<>OLD.creativity_points then raise exception 'Invalid dare transition'; end if;
  end if;
  return NEW;
end $$;
drop trigger if exists christmas_dare_guard on public.stops_progress;
create trigger christmas_dare_guard before insert or update on public.stops_progress for each row execute function public.guard_christmas_dare();

-- Old cached clients used to insert base dare points after approving. Avoid double-awarding
-- if such a tab reviews during rollout; the new client leaves all approval scoring to triggers.
create unique index if not exists one_approved_dare_award on public.score_events(team_id,stop_number)
  where description = 'Stop '||stop_number||' dare approved';

-- Score approval and bonuses in the same transaction as review (no lost or duplicate awards on retry).
create or replace function public.score_christmas_dare() returns trigger language plpgsql set search_path=public as $$
declare pts integer;
begin
  if NEW.host_status='approved' and OLD.host_status='pending' then
    pts:=case when NEW.stop_number<=12 then 5 else 8 end;
    insert into public.score_events(team_id,stop_number,points,description) values(NEW.team_id,NEW.stop_number,pts,'Stop '||NEW.stop_number||' dare approved');
    if exists(select 1 from public.game_meta where team_id=NEW.team_id and double_stop=NEW.stop_number) then
      insert into public.score_events(team_id,stop_number,points,description) values(NEW.team_id,NEW.stop_number,pts,'Santa’s Double — dare points only');
    end if;
    if NEW.creativity_points>0 then
      insert into public.score_events(team_id,stop_number,points,description) values(NEW.team_id,NEW.stop_number,NEW.creativity_points,'Nice List creativity bonus');
    end if;
  end if;
  return NEW;
end $$;
drop trigger if exists christmas_dare_score on public.stops_progress;
create trigger christmas_dare_score after update on public.stops_progress for each row execute function public.score_christmas_dare();

create or replace function public.reserve_santa_double(p_team text,p_stop integer) returns void language plpgsql set search_path=public as $$
declare chosen integer;
begin
  -- Serialize reservation against riddle reveal using a per-team transaction lock.
  perform pg_advisory_xact_lock(hashtext('santa-double-'||p_team));
  select double_stop into chosen from public.game_meta where team_id=p_team for update;
  if not found then raise exception 'Choose your crew first'; end if;
  if chosen is not null then raise exception 'Your Double token has already been used'; end if;
  if p_stop not between 1 and 18 or p_stop is null then raise exception 'Invalid stop'; end if;
  if not exists(select 1 from public.settings where key='hunt_started_at' and value<>'') then raise exception 'Wait for the host to start'; end if;
  if exists(select 1 from public.game_meta where team_id=p_team and finished) then raise exception 'Your hunt is finished'; end if;
  if exists(select 1 from public.stops_progress where team_id=p_team and stop_number=p_stop and riddle_solved) then raise exception 'Choose Double before revealing the dare'; end if;
  update public.game_meta set double_stop=p_stop,updated_at=now() where team_id=p_team;
end $$;
create or replace function public.lock_double_on_reveal() returns trigger language plpgsql set search_path=public as $$
begin
  if NEW.riddle_solved and not OLD.riddle_solved then perform pg_advisory_xact_lock(hashtext('santa-double-'||NEW.team_id)); end if;
  return NEW;
end $$;
drop trigger if exists christmas_double_reveal_lock on public.stops_progress;
create trigger christmas_double_reveal_lock before update on public.stops_progress for each row execute function public.lock_double_on_reveal();
-- Reservations are immutable once chosen, even if a stale tab writes game_meta.
create or replace function public.guard_santa_double() returns trigger language plpgsql set search_path=public as $$
begin
  if OLD.double_stop is not null and NEW.double_stop is distinct from OLD.double_stop then raise exception 'Double token cannot be moved or refunded'; end if;
  if OLD.double_stop is null and NEW.double_stop is not null then
    perform pg_advisory_xact_lock(hashtext('santa-double-'||NEW.team_id));
    if exists(select 1 from public.stops_progress where team_id=NEW.team_id and stop_number=NEW.double_stop and riddle_solved) then raise exception 'Choose Double before revealing the dare'; end if;
  end if;
  return NEW;
end $$;
drop trigger if exists christmas_double_guard on public.game_meta;
create trigger christmas_double_guard before update on public.game_meta for each row execute function public.guard_santa_double();

create or replace function public.guard_christmas_mission() returns trigger language plpgsql set search_path=public as $$
begin
  if TG_OP='INSERT' then
    if NEW.host_status<>'pending' or NEW.dare_rejections<>0 then raise exception 'Submit a mission for host review first'; end if;
  else
    if NEW.team_id<>OLD.team_id or NEW.mission_id<>OLD.mission_id then raise exception 'Mission identity cannot change'; end if;
    if OLD.host_status in ('approved','failed') then raise exception 'This mission is closed'; end if;
    NEW.dare_rejections:=OLD.dare_rejections;
    if NEW.host_status='pending' and OLD.host_status='denied' then
      NEW.host_comment:=null; NEW.submitted_at:=clock_timestamp();
    elsif OLD.host_status='pending' and NEW.host_status in ('approved','denied') then
      if NEW.media_url is distinct from OLD.media_url or NEW.media_type is distinct from OLD.media_type then raise exception 'Review the submitted mission proof'; end if;
      if NEW.host_status='denied' then
        if nullif(trim(NEW.host_comment),'') is null then raise exception 'Explain the rejection'; end if;
        NEW.dare_rejections:=OLD.dare_rejections+1;
        if NEW.dare_rejections>=3 then NEW.host_status:='failed'; end if;
      end if;
    else raise exception 'Mission is awaiting review or closed'; end if;
  end if;
  if NEW.host_status='pending' then
    if nullif(NEW.media_url,'') is null then raise exception 'Upload mission proof'; end if;
    if not exists(select 1 from public.settings where key='hunt_started_at' and value<>'') then raise exception 'Wait for the start'; end if;
    if exists(select 1 from public.finishes where team_id=NEW.team_id) then raise exception 'Submit missions before finishing'; end if;
  end if;
  return NEW;
end $$;
drop trigger if exists christmas_mission_guard on public.christmas_missions;
create trigger christmas_mission_guard before insert or update on public.christmas_missions for each row execute function public.guard_christmas_mission();
create or replace function public.score_christmas_mission() returns trigger language plpgsql set search_path=public as $$
begin
  if NEW.host_status='approved' and OLD.host_status='pending' then
    insert into public.score_events(team_id,points,description) values(NEW.team_id,3,'Secret Christmas mission '||NEW.mission_id||' approved');
  end if;
  return NEW;
end $$;
drop trigger if exists christmas_mission_score on public.christmas_missions;
create trigger christmas_mission_score after update on public.christmas_missions for each row execute function public.score_christmas_mission();
-- Existing Reset action deletes game_meta; reset missions too, without touching roster or media storage.
create or replace function public.reset_christmas_missions() returns trigger language plpgsql set search_path=public as $$
begin delete from public.christmas_missions where team_id=OLD.team_id; return OLD; end $$;
drop trigger if exists christmas_mission_reset on public.game_meta;
create trigger christmas_mission_reset after delete on public.game_meta for each row execute function public.reset_christmas_missions();
grant execute on function public.reserve_santa_double(text,integer) to anon,authenticated;

-- Difficulty-choice extension.
-- Three choices, one scored dare per team/venue. Existing submitted proofs keep their old task and value.
alter table public.stops_progress add column if not exists dare_level integer not null default 1 check (dare_level between 1 and 3);
alter table public.stops_progress add column if not exists dare_choice_locked boolean not null default false;
alter table public.stops_progress add column if not exists dare_legacy boolean not null default false;
-- Existing terminal rows are immutable in normal play. Backfill only inside this atomic migration;
-- the DDL table lock prevents submissions interleaving while the guard is disabled.
alter table public.stops_progress disable trigger christmas_dare_guard;
update public.stops_progress set dare_choice_locked=true,dare_legacy=true
 where host_status in ('pending','denied','approved','failed') and not dare_choice_locked;
alter table public.stops_progress enable trigger christmas_dare_guard;

create or replace function public.guard_christmas_dare_level() returns trigger language plpgsql set search_path=public as $$
begin
  if TG_OP='INSERT' then
    NEW.dare_choice_locked:=false; NEW.dare_legacy:=false;
    return NEW;
  end if;
  if NEW.dare_legacy is distinct from OLD.dare_legacy then raise exception 'Legacy dare identity cannot change'; end if;
  if OLD.dare_choice_locked and NEW.dare_level<>OLD.dare_level then raise exception 'Your dare choice is locked for all three attempts'; end if;
  NEW.dare_choice_locked:=OLD.dare_choice_locked;
  if NEW.host_status='pending' and OLD.host_status is distinct from 'pending' then
    if not OLD.dare_legacy and NEW.media_type is distinct from 'video' then raise exception 'Submit a video showing the performance checklist'; end if;
    NEW.dare_choice_locked:=true;
  end if;
  return NEW;
end $$;
drop trigger if exists christmas_level_guard on public.stops_progress;
create trigger christmas_level_guard before insert or update on public.stops_progress for each row execute function public.guard_christmas_dare_level();

create or replace function public.score_christmas_dare() returns trigger language plpgsql set search_path=public as $$
declare pts integer;
begin
  if NEW.host_status='approved' and OLD.host_status='pending' then
    pts:=(case when NEW.stop_number<=12 then 5 else 8 end)+((NEW.dare_level-1)*5);
    insert into public.score_events(team_id,stop_number,points,description) values(NEW.team_id,NEW.stop_number,pts,'Stop '||NEW.stop_number||' dare approved');
    if exists(select 1 from public.game_meta where team_id=NEW.team_id and double_stop=NEW.stop_number) then
      insert into public.score_events(team_id,stop_number,points,description) values(NEW.team_id,NEW.stop_number,pts,'Santa’s Double — dare points only');
    end if;
    if NEW.creativity_points>0 then
      insert into public.score_events(team_id,stop_number,points,description) values(NEW.team_id,NEW.stop_number,NEW.creativity_points,'Nice List creativity bonus');
    end if;
  end if;
  return NEW;
end $$;
