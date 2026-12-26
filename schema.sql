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
-- Tables for the 2-team Santa’s Golden Goblet hunt: a guild roster and a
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

-- Stable current crew IDs. Existing archived crews are never deleted.
insert into public.teams(id,name,color,mascot,god,chant) values
 ('sapphire_scarabs','Snowflake Sleighs','#2b6cb0','❄️ Snowflake','The North Star','Snowflakes bright, sleigh bells ring — Arkan Christmas, do your thing!'),
 ('crimson_cobras','Sugarplum Stars','#7d3c98','⭐ Star','The Sugarplum Fairy','Sugarplum sparkle, starlight glow — Arkan Christmas, steal the show!')
on conflict(id) do nothing;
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

-- Host video broadcasts and server-enforced pause.
-- Additive host broadcasts; no existing game data is reset or re-scored.
create table if not exists public.host_broadcasts (
 id uuid primary key default gen_random_uuid(),
 title text not null check (length(trim(title)) between 1 and 120),
 instructions text not null check (length(trim(instructions)) between 1 and 3000),
 video_url text not null check (video_url like 'https://%'),
 points integer not null default 10 check (points between 1 and 100),
 duration_seconds integer check (duration_seconds between 60 and 3600),
 state text not null default 'draft' check (state in ('draft','active','ended')),
 created_at timestamptz not null default now(),
 started_at timestamptz,
 deadline_at timestamptz,
 ended_at timestamptz,
 check ((state='draft' and started_at is null and deadline_at is null and ended_at is null)
     or (state='active' and started_at is not null and ended_at is null)
     or (state='ended' and started_at is not null and ended_at>=started_at))
);
create unique index if not exists one_live_host_broadcast on public.host_broadcasts(state) where state='active';
create table if not exists public.broadcast_responses (
 broadcast_id uuid not null references public.host_broadcasts(id) on delete cascade,
 team_id text not null references public.teams(id) on delete cascade,
 host_status text not null default 'pending' check (host_status in ('pending','approved','denied','failed','declined')),
 dare_rejections integer not null default 0 check (dare_rejections between 0 and 3),
 media_url text,
 media_type text check (media_type in ('image','video')),
 host_comment text,
 submitted_at timestamptz not null default clock_timestamp(),
 primary key(broadcast_id,team_id)
);
alter table public.host_broadcasts enable row level security;
alter table public.broadcast_responses enable row level security;
drop policy if exists "trusted group broadcasts" on public.host_broadcasts;
create policy "trusted group broadcasts" on public.host_broadcasts for all using (true) with check (true);
drop policy if exists "trusted group broadcast responses" on public.broadcast_responses;
create policy "trusted group broadcast responses" on public.broadcast_responses for all using (true) with check (true);
grant select,insert,update,delete on public.host_broadcasts,public.broadcast_responses to anon,authenticated;
alter table public.score_events add column if not exists broadcast_id uuid;
create unique index if not exists one_broadcast_award_per_team on public.score_events(broadcast_id,team_id) where broadcast_id is not null;

create or replace function public.broadcast_is_open(b public.host_broadcasts) returns boolean language sql volatile set search_path=public as $$
 select b.state='active' and b.started_at<=clock_timestamp() and (b.deadline_at is null or b.deadline_at>clock_timestamp());
$$;
create or replace function public.require_unpaused_hunt() returns void language plpgsql set search_path=public as $$
begin
 perform pg_advisory_xact_lock_shared(hashtext('arkan-host-broadcast'));
 if exists(select 1 from public.host_broadcasts b where public.broadcast_is_open(b)) then
  raise exception 'Santa’s Emergency Broadcast is active. Normal play resumes when the host ends it or the deadline passes.';
 end if;
end $$;
create or replace function public.guard_host_broadcast() returns trigger language plpgsql set search_path=public as $$
begin
 perform pg_advisory_xact_lock(hashtext('arkan-host-broadcast'));
 if TG_OP='INSERT' then
  if NEW.state<>'draft' then raise exception 'Prepare a draft before broadcasting'; end if;
  return NEW;
 end if;
 if NEW.id<>OLD.id or NEW.created_at<>OLD.created_at then raise exception 'Broadcast identity cannot change'; end if;
 if OLD.state<>'draft' and (NEW.title<>OLD.title or NEW.instructions<>OLD.instructions or NEW.video_url<>OLD.video_url or NEW.points<>OLD.points or NEW.duration_seconds is distinct from OLD.duration_seconds) then
  raise exception 'A launched request and its points are fixed for every crew';
 end if;
 if OLD.state='draft' and NEW.state='active' then
  if not exists(select 1 from public.settings where key='hunt_started_at' and value<>'') then raise exception 'Start the hunt before broadcasting'; end if;
  if exists(select 1 from public.host_broadcasts b where b.id<>NEW.id and public.broadcast_is_open(b)) then raise exception 'End the current broadcast first'; end if;
  NEW.started_at:=clock_timestamp(); NEW.ended_at:=null;
  NEW.deadline_at:=case when NEW.duration_seconds is null then null else NEW.started_at+make_interval(secs=>NEW.duration_seconds) end;
 elsif OLD.state='active' and NEW.state='ended' then
  NEW.started_at:=OLD.started_at; NEW.deadline_at:=OLD.deadline_at;
  NEW.ended_at:=least(clock_timestamp(),coalesce(OLD.deadline_at,clock_timestamp()));
 elsif NEW.state=OLD.state then
  NEW.started_at:=OLD.started_at; NEW.deadline_at:=OLD.deadline_at; NEW.ended_at:=OLD.ended_at;
 else raise exception 'Invalid broadcast lifecycle';
 end if;
 return NEW;
end $$;
drop trigger if exists host_broadcast_guard on public.host_broadcasts;
create trigger host_broadcast_guard before insert or update on public.host_broadcasts for each row execute function public.guard_host_broadcast();
create or replace function public.start_host_broadcast(p_id uuid) returns void language plpgsql set search_path=public as $$
begin
 perform pg_advisory_xact_lock(hashtext('arkan-host-broadcast'));
 update public.host_broadcasts set state='ended' where state='active' and deadline_at<=clock_timestamp();
 update public.host_broadcasts set state='active' where id=p_id and state='draft';
 if not found then raise exception 'This draft was already launched or removed'; end if;
end $$;
create or replace function public.end_host_broadcast(p_id uuid) returns void language plpgsql set search_path=public as $$
begin
 perform pg_advisory_xact_lock(hashtext('arkan-host-broadcast'));
 update public.host_broadcasts set state='ended' where id=p_id and state='active';
end $$;
create or replace function public.read_broadcast_state() returns jsonb language sql volatile set search_path=public as $$
 select jsonb_build_object('server_now',clock_timestamp(),'broadcasts',coalesce((select jsonb_agg(b order by b.created_at) from public.host_broadcasts b),'[]'::jsonb),'responses',coalesce((select jsonb_agg(r) from public.broadcast_responses r),'[]'::jsonb));
$$;

create or replace function public.guard_broadcast_response() returns trigger language plpgsql set search_path=public as $$
declare b public.host_broadcasts; needs_open boolean;
begin
 perform pg_advisory_xact_lock_shared(hashtext('arkan-host-broadcast'));
 select * into b from public.host_broadcasts where id=NEW.broadcast_id;
 if not found then raise exception 'Broadcast not found'; end if;
 needs_open:=false;
 if TG_OP='INSERT' then
  if NEW.host_status not in ('pending','declined') or NEW.dare_rejections<>0 then raise exception 'Submit proof for review or decline without penalty'; end if;
  needs_open:=true; NEW.host_comment:=null; NEW.submitted_at:=clock_timestamp();
 else
  if NEW.broadcast_id<>OLD.broadcast_id or NEW.team_id<>OLD.team_id then raise exception 'Response identity cannot change'; end if;
  NEW.dare_rejections:=OLD.dare_rejections;
  if OLD.host_status in ('approved','failed','declined') then raise exception 'This crew’s response is closed'; end if;
  if OLD.host_status='denied' and NEW.host_status in ('pending','declined') then
   needs_open:=true; NEW.host_comment:=null; NEW.submitted_at:=clock_timestamp();
  elsif OLD.host_status='pending' and NEW.host_status in ('approved','denied') then
   if NEW.media_url is distinct from OLD.media_url or NEW.media_type is distinct from OLD.media_type then raise exception 'Review the actual submitted proof'; end if;
   NEW.submitted_at:=OLD.submitted_at;
   if NEW.host_status='denied' then
    if nullif(trim(NEW.host_comment),'') is null then raise exception 'Add feedback before rejecting'; end if;
    NEW.dare_rejections:=OLD.dare_rejections+1;
    if NEW.dare_rejections>=3 then NEW.host_status:='failed'; end if;
   end if;
  else raise exception 'Response is already waiting for review or closed'; end if;
 end if;
 if needs_open and not public.broadcast_is_open(b) then raise exception 'This broadcast has ended; new submissions and retries are closed'; end if;
 if NEW.host_status='pending' and (nullif(NEW.media_url,'') is null or NEW.media_url not like 'https://%' or NEW.media_type is null) then raise exception 'Upload photo or video proof'; end if;
 if NEW.host_status='declined' then NEW.media_url:=null; NEW.media_type:=null; end if;
 return NEW;
end $$;
drop trigger if exists broadcast_response_guard on public.broadcast_responses;
create trigger broadcast_response_guard before insert or update on public.broadcast_responses for each row execute function public.guard_broadcast_response();
create or replace function public.score_broadcast_response() returns trigger language plpgsql set search_path=public as $$
begin
 if OLD.host_status='pending' and NEW.host_status='approved' then
  insert into public.score_events(team_id,points,description,broadcast_id)
   select NEW.team_id,b.points,'Santa’s Emergency Broadcast: '||b.title,b.id from public.host_broadcasts b where b.id=NEW.broadcast_id;
 end if;
 return NEW;
end $$;
drop trigger if exists broadcast_response_score on public.broadcast_responses;
create trigger broadcast_response_score after update on public.broadcast_responses for each row execute function public.score_broadcast_response();

-- Server-side pause also protects stale clients and in-flight uploads. Host proof reviews remain available.
create or replace function public.guard_normal_play_during_broadcast() returns trigger language plpgsql set search_path=public as $$
declare block_action boolean:=true;
begin
 if TG_TABLE_NAME='stops_progress' and TG_OP='UPDATE' then
  block_action:=not(coalesce(OLD.host_status,'')='pending' and coalesce(NEW.host_status,'') in ('approved','denied'));
 elsif TG_TABLE_NAME='game_meta' then
  if TG_OP='INSERT' then block_action:=NEW.gauntlet_card is not null or NEW.gauntlet_done or NEW.finished or NEW.double_stop is not null;
  else block_action:=NEW.gauntlet_card is distinct from OLD.gauntlet_card or NEW.gauntlet_done is distinct from OLD.gauntlet_done or NEW.gauntlet_ms is distinct from OLD.gauntlet_ms or NEW.finished is distinct from OLD.finished or NEW.double_stop is distinct from OLD.double_stop or NEW.free_hints_left is distinct from OLD.free_hints_left;
  end if;
 elsif TG_TABLE_NAME='christmas_missions' and TG_OP='UPDATE' then
  block_action:=not(OLD.host_status='pending' and NEW.host_status in ('approved','denied'));
 elsif TG_TABLE_NAME='score_events' then block_action:=NEW.description like 'Hint at stop %' and NEW.points<0;
 end if;
 if block_action then perform public.require_unpaused_hunt(); end if;
 return NEW;
end $$;
drop trigger if exists christmas_broadcast_stop_pause on public.stops_progress;
create trigger christmas_broadcast_stop_pause before insert or update on public.stops_progress for each row execute function public.guard_normal_play_during_broadcast();
drop trigger if exists christmas_broadcast_meta_pause on public.game_meta;
create trigger christmas_broadcast_meta_pause before insert or update on public.game_meta for each row execute function public.guard_normal_play_during_broadcast();
drop trigger if exists christmas_broadcast_mission_pause on public.christmas_missions;
create trigger christmas_broadcast_mission_pause before insert or update on public.christmas_missions for each row execute function public.guard_normal_play_during_broadcast();
drop trigger if exists christmas_broadcast_finish_pause on public.finishes;
create trigger christmas_broadcast_finish_pause before insert on public.finishes for each row execute function public.guard_normal_play_during_broadcast();
drop trigger if exists christmas_broadcast_hint_pause on public.score_events;
create trigger christmas_broadcast_hint_pause before insert on public.score_events for each row execute function public.guard_normal_play_during_broadcast();
grant execute on function public.start_host_broadcast(uuid),public.end_host_broadcast(uuid),public.read_broadcast_state() to anon,authenticated;
-- Realtime is optional; the client also polls, rechecks on focus and handles deadlines without a cron.
do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='host_broadcasts') then alter publication supabase_realtime add table public.host_broadcasts; end if;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='broadcast_responses') then alter publication supabase_realtime add table public.broadcast_responses; end if;
 end if;
end $$;

-- Twelve-stop mixed-proof upgrade (keep original canonical IDs for history).
-- Shorter route is client content. Keep canonical venue IDs and historical rows.
-- Version 1 rows retain their submitted performance checklist and video rules.
-- New/unlocked choices use version 2 photo/video tasks. No score or reset writes.
begin;
alter table public.stops_progress add column if not exists dare_format_version integer not null default 1 check (dare_format_version in (1,2));
alter table public.stops_progress alter column dare_format_version set default 2;

create or replace function public.christmas_dare_proof(p_stop integer,p_level integer) returns text
 language sql immutable set search_path=public as $$
 select case when p_stop in (1,2,4,5,8,9,13,14,15,16,17,18) and
   (p_level=1 or (p_level=3 and p_stop in (1,4,8,13,15,17))) then 'image' else 'video' end
$$;
create or replace function public.guard_christmas_dare_level() returns trigger language plpgsql set search_path=public as $$
begin
 if TG_OP='INSERT' then
  NEW.dare_choice_locked:=false;NEW.dare_legacy:=false;NEW.dare_format_version:=2;
  return NEW;
 end if;
 if NEW.dare_legacy is distinct from OLD.dare_legacy then raise exception 'Legacy dare identity cannot change'; end if;
 if NEW.dare_format_version is distinct from OLD.dare_format_version then raise exception 'Dare format identity cannot change'; end if;
 if OLD.dare_choice_locked and NEW.dare_level<>OLD.dare_level then raise exception 'Your dare choice is locked for all three attempts'; end if;
 NEW.dare_choice_locked:=OLD.dare_choice_locked;
 if not OLD.dare_choice_locked and not OLD.dare_legacy then NEW.dare_format_version:=2; end if;
 if NEW.host_status='pending' and OLD.host_status is distinct from 'pending' then
  if not OLD.dare_legacy then
   if NEW.dare_format_version=1 then
    if NEW.media_type is distinct from 'video' then raise exception 'Submit a video showing the performance checklist'; end if;
   elsif NEW.media_type is distinct from public.christmas_dare_proof(NEW.stop_number,NEW.dare_level) then
    raise exception 'Submit the photo or video required by the selected dare';
   end if;
  end if;
  NEW.dare_choice_locked:=true;
 end if;
 return NEW;
end $$;
commit;

-- Christmas memory albums
-- Append-only keepsakes. No changes to scoring, gameplay or Storage objects.
begin;
create table if not exists public.christmas_albums (
 id uuid primary key default gen_random_uuid(),
 created_at timestamptz not null default clock_timestamp(),
 published_at timestamptz,
 is_current boolean not null default true
);
create unique index if not exists one_current_christmas_album on public.christmas_albums(is_current) where is_current;
create table if not exists public.christmas_album_media (
 id uuid primary key default gen_random_uuid(),
 album_id uuid not null references public.christmas_albums(id),
 source text not null check(source in ('dare','mission','broadcast','host')),
 source_key text not null,
 team_id text not null,
 team_name text not null,
 label text not null,
 media_url text not null,
 media_type text not null check(media_type in ('image','video')),
 created_at timestamptz not null default clock_timestamp(),
 unique(album_id,source,source_key,team_id,media_url)
);
create index if not exists christmas_album_timeline on public.christmas_album_media(album_id,created_at,id);
alter table public.christmas_albums enable row level security;
alter table public.christmas_album_media enable row level security;
drop policy if exists "album metadata" on public.christmas_albums;
create policy "album metadata" on public.christmas_albums for select using(true);
drop policy if exists "published keepsakes" on public.christmas_album_media;
create policy "published keepsakes" on public.christmas_album_media for select using(exists(select 1 from public.christmas_albums a where a.id=album_id and a.published_at is not null));
revoke all on public.christmas_albums,public.christmas_album_media from public,anon,authenticated;
grant select on public.christmas_albums,public.christmas_album_media to anon,authenticated;

create or replace function public.current_christmas_album() returns uuid
language plpgsql security definer set search_path=public as $$
declare aid uuid;
begin
 perform pg_advisory_xact_lock(hashtext('arkan-christmas-album'));
 select id into aid from public.christmas_albums where is_current;
 if aid is null then insert into public.christmas_albums default values returning id into aid; end if;
 return aid;
end $$;

create or replace function public.keep_christmas_media(kind text,j jsonb) returns void
language plpgsql security definer set search_path=public as $$
declare aid uuid; url text; typ text; tid text; k text; caption text; crew text;
begin
 url:=j->>'media_url';typ:=j->>'media_type';tid:=j->>'team_id';
 if kind='dare' then k:=j->>'stop_number';caption:='Venue ID '||k;
 elsif kind='mission' then k:=j->>'mission_id';caption:='Secret Christmas mission '||k;
 elsif kind='broadcast' then
  k:=j->>'broadcast_id';select title into caption from public.host_broadcasts where id=k::uuid;
 else
  if j->>'state'='draft' then return; end if;
  k:=j->>'id';caption:=j->>'title';url:=j->>'video_url';typ:='video';tid:='host';
 end if;
 if coalesce(url,'')='' or typ not in ('image','video') or typ is null then return; end if;
 aid:=public.current_christmas_album();
 select name into crew from public.teams where id=tid;
 insert into public.christmas_album_media(album_id,source,source_key,team_id,team_name,label,media_url,media_type)
 values(aid,kind,k,tid,coalesce(crew,'Santa’s host'),coalesce(caption,'Christmas challenge'),url,typ)
 on conflict(album_id,source,source_key,team_id,media_url) do nothing;
end $$;

create or replace function public.capture_christmas_media() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 perform public.keep_christmas_media(TG_ARGV[0],to_jsonb(NEW));
 return NEW;
end $$;
drop trigger if exists christmas_album_dare on public.stops_progress;
create trigger christmas_album_dare after insert or update of media_url on public.stops_progress for each row execute function public.capture_christmas_media('dare');
drop trigger if exists christmas_album_mission on public.christmas_missions;
create trigger christmas_album_mission after insert or update of media_url on public.christmas_missions for each row execute function public.capture_christmas_media('mission');
drop trigger if exists christmas_album_broadcast on public.broadcast_responses;
create trigger christmas_album_broadcast after insert or update of media_url on public.broadcast_responses for each row execute function public.capture_christmas_media('broadcast');
drop trigger if exists christmas_album_host on public.host_broadcasts;
create trigger christmas_album_host after insert or update of video_url,state on public.host_broadcasts for each row execute function public.capture_christmas_media('host');

create or replace function public.christmas_album_lifecycle() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 perform pg_advisory_xact_lock(hashtext('arkan-christmas-album'));
 if TG_TABLE_NAME='settings' then
  if NEW.key='hunt_started_at' then
   if NEW.value='' then
    update public.christmas_albums set is_current=false where is_current;
   else perform public.current_christmas_album();
   end if;
  end if;
 elsif (select count(*) from public.teams)>0 and not exists(
  select 1 from public.teams t where not exists(select 1 from public.finishes f where f.team_id=t.id)
 ) then
  update public.christmas_albums set published_at=coalesce(published_at,clock_timestamp()) where is_current;
 end if;
 return NEW;
end $$;
drop trigger if exists christmas_album_reset on public.settings;
create trigger christmas_album_reset after insert or update on public.settings for each row execute function public.christmas_album_lifecycle();
drop trigger if exists christmas_album_finish on public.finishes;
create trigger christmas_album_finish after insert on public.finishes for each row execute function public.christmas_album_lifecycle();

-- Same trusted-event PIN model as the existing host controls. This is not an
-- authentication/privacy boundary for the existing public source proof tables/bucket.
create or replace function public.christmas_album_host_ok(p_pin text) returns boolean
language sql stable security definer set search_path=public as $$
 select coalesce(p_pin<>'',false) and exists(select 1 from public.settings where key='host_pin_sha256' and value=encode(sha256(convert_to(p_pin,'UTF8')),'hex'));
$$;
create or replace function public.read_christmas_album(p_album uuid,p_pin text default '',p_offset integer default 0)
returns setof public.christmas_album_media language plpgsql stable security definer set search_path=public as $$
begin
 if not exists(select 1 from public.christmas_albums where id=p_album and published_at is not null) and not public.christmas_album_host_ok(p_pin) then
  raise exception 'The Christmas album opens after the game. Hosts can preview with their PIN.';
 end if;
 return query select * from public.christmas_album_media where album_id=p_album order by created_at,id offset greatest(0,p_offset) limit 60;
end $$;
create or replace function public.publish_christmas_album(p_album uuid,p_pin text) returns void
language plpgsql security definer set search_path=public as $$
begin
 if not public.christmas_album_host_ok(p_pin) then raise exception 'Wrong host PIN'; end if;
 update public.christmas_albums set published_at=coalesce(published_at,clock_timestamp()) where id=p_album;
 if not found then raise exception 'Album not found'; end if;
end $$;

revoke all on function public.current_christmas_album(),public.keep_christmas_media(text,jsonb),public.capture_christmas_media(),public.christmas_album_lifecycle(),public.christmas_album_host_ok(text),public.read_christmas_album(uuid,text,integer),public.publish_christmas_album(uuid,text) from public,anon,authenticated;
grant execute on function public.read_christmas_album(uuid,text,integer),public.publish_christmas_album(uuid,text) to anon,authenticated;

-- Recover currently referenced media only; overwritten historic attempts cannot
-- be reconstructed. Future submissions/retries are captured before replacement.
select public.keep_christmas_media('dare',to_jsonb(p)) from public.stops_progress p where coalesce(media_url,'')<>'';
select public.keep_christmas_media('mission',to_jsonb(p)) from public.christmas_missions p;
select public.keep_christmas_media('broadcast',to_jsonb(p)) from public.broadcast_responses p where coalesce(media_url,'')<>'';
select public.keep_christmas_media('host',to_jsonb(p)) from public.host_broadcasts p where state<>'draft';
-- Unlock a migrated game that has already completed.
update public.christmas_albums set published_at=coalesce(published_at,clock_timestamp()) where is_current and exists(select 1 from public.teams) and not exists(select 1 from public.teams t where not exists(select 1 from public.finishes f where f.team_id=t.id));
commit;

-- Additive realtime coverage only: no game rows, scores, settings or policies change.
begin;
do $$
declare t text;
begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  foreach t in array array['christmas_missions','christmas_albums','christmas_album_media'] loop
   if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
    execute format('alter publication supabase_realtime add table public.%I',t);
   end if;
  end loop;
 end if;
end $$;
commit;

-- Pause after Act I. Hunts already in the workshop/Act II keep their original flow.
begin;
create or replace function public.act_two_state() returns jsonb language sql stable set search_path=public as $$
 select value::jsonb from public.settings where key='hunt_act_two' and value<>'';
$$;
create or replace function public.init_act_two() returns trigger language plpgsql set search_path=public as $$
begin
 if NEW.key='hunt_started_at' then
  if NEW.value='' then delete from public.settings where key='hunt_act_two';
  elsif TG_OP='INSERT' or coalesce(OLD.value,'')='' then
   insert into public.settings(key,value) values('hunt_act_two',jsonb_build_object('id',gen_random_uuid(),'state','break')::text)
   on conflict(key) do nothing;
  end if;
 end if;
 return NEW;
end $$;
drop trigger if exists christmas_act_two_init on public.settings;
create trigger christmas_act_two_init after insert or update on public.settings for each row execute function public.init_act_two();
create or replace function public.begin_act_two() returns jsonb language plpgsql security definer set search_path=public as $$
declare phase jsonb;
begin
 perform pg_advisory_xact_lock(hashtext('arkan-hunt-prelude'));
 if not exists(select 1 from public.settings where key='hunt_started_at' and value<>'') then raise exception 'Start the hunt first'; end if;
 select public.act_two_state() into phase;
 if phase is null then raise exception 'This hunt uses the original flow; the break begins with the next fresh hunt'; end if;
 if phase->>'state' in ('cinematic','active') then return phase; end if;
 if not exists(select 1 from public.teams t where (select count(*) from public.stops_progress p where p.team_id=t.id and p.stop_number=any(array[1,2,4,5,8,9]) and p.riddle_solved and (p.dare_done or p.host_status='failed'))=6) then raise exception 'Wait for a crew to complete all six Act I stops'; end if;
 phase:=phase||jsonb_build_object('state','cinematic','started_at',to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
 update public.settings set value=phase::text where key='hunt_act_two';return phase;
end $$;
create or replace function public.complete_act_two(p_phase uuid) returns jsonb language plpgsql security definer set search_path=public as $$
declare phase jsonb;
begin
 perform pg_advisory_xact_lock(hashtext('arkan-hunt-prelude'));
 select public.act_two_state() into phase;
 if phase is null or p_phase is null or phase->>'id' is distinct from p_phase::text then raise exception 'Act II was reset or replaced'; end if;
 if phase->>'state'='active' then return phase; end if;
 if phase->>'state'<>'cinematic' or clock_timestamp()<(phase->>'started_at')::timestamptz+interval '20 seconds' then raise exception 'Let the Act II cinematic finish (20 seconds)'; end if;
 phase:=phase||jsonb_build_object('state','active');
 update public.settings set value=phase::text where key='hunt_act_two';return phase;
end $$;
create or replace function public.require_act_two() returns void language plpgsql set search_path=public as $$
begin
 if coalesce(public.act_two_state()->>'state','active')<>'active' then raise exception 'Act I break: wait for the host to finish the Act II cinematic'; end if;
end $$;
create or replace function public.guard_act_two() returns trigger language plpgsql set search_path=public as $$
begin
 if TG_TABLE_NAME='stops_progress' then
  if NEW.stop_number=any(array[13,14,15,16,17,18]) then perform public.require_act_two(); end if;
 elsif TG_TABLE_NAME='game_meta' then
  if TG_OP='INSERT' then
   if NEW.gauntlet_card is not null or NEW.gauntlet_done or NEW.finished then perform public.require_act_two(); end if;
  elsif NEW.gauntlet_card is distinct from OLD.gauntlet_card or NEW.gauntlet_done is distinct from OLD.gauntlet_done or NEW.finished is distinct from OLD.finished then perform public.require_act_two(); end if;
 else perform public.require_act_two();
 end if;
 return NEW;
end $$;
drop trigger if exists act_two_progress_guard on public.stops_progress;
create trigger act_two_progress_guard before insert or update on public.stops_progress for each row execute function public.guard_act_two();
drop trigger if exists act_two_meta_guard on public.game_meta;
create trigger act_two_meta_guard before insert or update on public.game_meta for each row execute function public.guard_act_two();
drop trigger if exists act_two_finish_guard on public.finishes;
create trigger act_two_finish_guard before insert on public.finishes for each row execute function public.guard_act_two();
revoke all on function public.begin_act_two(),public.complete_act_two(uuid) from public,anon,authenticated;
grant execute on function public.begin_act_two(),public.complete_act_two(uuid) to anon,authenticated;
-- Adopt this break safely for a current hunt still entirely in Act I. Do not
-- interrupt a crew that has already reached the workshop, Act II or the finale.
insert into public.settings(key,value)
select 'hunt_act_two',jsonb_build_object('id',gen_random_uuid(),'state','break')::text
where exists(select 1 from public.settings where key='hunt_started_at' and value<>'')
and not exists(select 1 from public.game_meta where gauntlet_card is not null or gauntlet_done or finished)
and not exists(select 1 from public.stops_progress where stop_number=any(array[13,14,15,16,17,18]))
and not exists(select 1 from public.finishes)
on conflict(key) do nothing;
-- Same trusted small-group host controls as the existing hunt. No new auth claim.
commit;

-- Exactly two current crews; archive the others without deleting their history.
-- Apply after album, roster/prelude and Act II intermission migrations.
begin;
alter table public.teams add column if not exists active boolean not null default false;
insert into public.teams(id,name,color,mascot,god,chant) values
 ('sapphire_scarabs','Snowflake Sleighs','#2b6cb0','❄️ Snowflake','The North Star','Snowflakes bright, sleigh bells ring — Arkan Christmas, do your thing!'),
 ('crimson_cobras','Sugarplum Stars','#7d3c98','⭐ Star','The Sugarplum Fairy','Sugarplum sparkle, starlight glow — Arkan Christmas, steal the show!')
on conflict(id) do nothing;
update public.teams set active=(id in ('sapphire_scarabs','crimson_cobras'))
where active is distinct from (id in ('sapphire_scarabs','crimson_cobras'));

-- Stale phones cannot register or continue writing gameplay as an archived crew.
-- DELETE remains available to the existing explicitly-confirmed game reset.
create or replace function public.guard_active_christmas_team() returns trigger language plpgsql set search_path=public as $$
begin
 if not exists(select 1 from public.teams where id=NEW.team_id and active) then
  raise exception 'That crew is archived. Choose one of the two current Christmas crews.';
 end if;
 return NEW;
end $$;
do $$
declare t text;
begin
 foreach t in array array['players','stops_progress','score_events','game_meta','finishes','christmas_missions','broadcast_responses'] loop
  execute format('drop trigger if exists current_christmas_team_guard on public.%I',t);
  execute format('create trigger current_christmas_team_guard before insert or update on public.%I for each row execute function public.guard_active_christmas_team()',t);
 end loop;
end $$;

create or replace function public.christmas_album_lifecycle() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 perform pg_advisory_xact_lock(hashtext('arkan-christmas-album'));
 if TG_TABLE_NAME='settings' then
  if NEW.key='hunt_started_at' then
   if NEW.value='' then
    update public.christmas_albums set is_current=false where is_current;
   else perform public.current_christmas_album();
   end if;
  end if;
 elsif exists(select 1 from public.teams where active) and not exists(
  select 1 from public.teams t where t.active and not exists(select 1 from public.finishes f where f.team_id=t.id)
 ) then
  update public.christmas_albums set published_at=coalesce(published_at,clock_timestamp()) where is_current;
 end if;
 return NEW;
end $$;

create or replace function public.begin_act_two() returns jsonb language plpgsql security definer set search_path=public as $$
declare phase jsonb;
begin
 perform pg_advisory_xact_lock(hashtext('arkan-hunt-prelude'));
 if not exists(select 1 from public.settings where key='hunt_started_at' and value<>'') then raise exception 'Start the hunt first'; end if;
 select public.act_two_state() into phase;
 if phase is null then raise exception 'This hunt uses the original flow; the break begins with the next fresh hunt'; end if;
 if phase->>'state' in ('cinematic','active') then return phase; end if;
 if not exists(select 1 from public.teams t where t.active and (select count(*) from public.stops_progress p where p.team_id=t.id and p.stop_number=any(array[1,2,4,5,8,9]) and p.riddle_solved and (p.dare_done or p.host_status='failed'))=6) then raise exception 'Wait for a crew to complete all six Act I stops'; end if;
 phase:=phase||jsonb_build_object('state','cinematic','started_at',to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
 update public.settings set value=phase::text where key='hunt_act_two';return phase;
end $$;
-- Publication waits for both ACTIVE crews, not the three archived rows.
update public.christmas_albums set published_at=coalesce(published_at,clock_timestamp())
where is_current and exists(select 1 from public.teams where active)
and not exists(select 1 from public.teams t where t.active and not exists(select 1 from public.finishes f where f.team_id=t.id));
commit;

-- Rename the retained second crew in place; never reactivate archived rows.
-- Apply after 20261124_two_christmas_teams.sql. No roster/score/media/reset changes.
begin;
update public.teams set name='Sugarplum Stars',color='#7d3c98',mascot='⭐ Star',
 god='The Sugarplum Fairy',
 chant='Sugarplum sparkle, starlight glow — Arkan Christmas, steal the show!'
where id='crimson_cobras';
commit;


-- Named roster and story-before-start flow
-- Additive trusted-event APIs. No reset, scoring or route changes.
begin;
create or replace function public.join_christmas_team(p_team text,p_name text,p_player uuid default null)
returns setof public.players language plpgsql security definer set search_path=public as $$
declare clean_name text:=btrim(regexp_replace(p_name,'\s+',' ','g')); saved public.players;
begin
 perform pg_advisory_xact_lock(hashtext('arkan-roster-join'));
 if exists(select 1 from public.settings where key='roster_locked' and value='true') then raise exception 'The roster is locked. Ask the host to update your name or team.'; end if;
 if clean_name is null or char_length(clean_name) not between 2 and 60 then raise exception 'Enter a name between 2 and 60 characters'; end if;
 if not exists(select 1 from public.teams where id=p_team) then raise exception 'Pick an existing crew'; end if;
 select * into saved from public.players where id=p_player;
 if saved.id is null or saved.team_id<>p_team then
  if (select count(*) from public.players where team_id=p_team)>=10 then raise exception 'That crew is full. Pick another crew.'; end if;
 end if;
 if saved.id is null then
  return query insert into public.players(name,team_id) values(clean_name,p_team) returning *;
 else
  return query update public.players set name=clean_name,team_id=p_team where id=saved.id returning *;
 end if;
end $$;

-- One shared prelude, then one actual start timestamp for all crews. The host's
-- native audio ended event completes it. No per-phone timers release clues.
create or replace function public.begin_hunt_story() returns jsonb
language plpgsql security definer set search_path=public as $$
declare intro jsonb;
begin
 perform pg_advisory_xact_lock(hashtext('arkan-hunt-prelude'));
 if exists(select 1 from public.settings where key='hunt_started_at' and value<>'') then raise exception 'The hunt has already started'; end if;
 select value::jsonb into intro from public.settings where key='hunt_opening_story' and value<>'';
 if intro->>'state'='narrating' then return intro; end if;
 intro:=jsonb_build_object('id',gen_random_uuid(),'state','narrating','started_at',to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
 insert into public.settings(key,value) values('hunt_opening_story',intro::text) on conflict(key) do update set value=excluded.value;
 return intro;
end $$;
create or replace function public.complete_hunt_story(p_intro_id uuid) returns text
language plpgsql security definer set search_path=public as $$
declare intro jsonb; started text;
begin
 perform pg_advisory_xact_lock(hashtext('arkan-hunt-prelude'));
 select value::jsonb into intro from public.settings where key='hunt_opening_story' and value<>'';
 if intro is null or intro->>'id' is distinct from p_intro_id::text or p_intro_id is null then raise exception 'This opening story was reset or replaced. Refresh the host page.'; end if;
 select value into started from public.settings where key='hunt_started_at';
 if intro->>'state'='complete' and coalesce(started,'')<>'' then return started; end if;
 if intro->>'state' is distinct from 'narrating' or coalesce(started,'')<>'' then raise exception 'The opening story is no longer active'; end if;
 if clock_timestamp()<(intro->>'started_at')::timestamptz+interval '39 seconds' then raise exception 'Let the opening story finish before starting the hunt (at least 39 seconds).'; end if;
 -- Canonical ISO 8601, including Safari-compatible UTC offset and milliseconds.
 started:=to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
 update public.settings set value=(intro||jsonb_build_object('state','complete','completed_at',started))::text where key='hunt_opening_story';
 insert into public.settings(key,value) values('hunt_started_at',started) on conflict(key) do update set value=excluded.value;
 return started;
end $$;

-- Clear a stale prelude whenever the existing full-reset flow clears the clock.
-- Lock settings statements before any row locks, keeping reset/end ordering consistent.
create or replace function public.lock_hunt_story_settings() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 perform pg_advisory_xact_lock(hashtext('arkan-hunt-prelude'));return null;
end $$;
drop trigger if exists christmas_lock_prelude_settings on public.settings;
create trigger christmas_lock_prelude_settings before insert or update or delete on public.settings for each statement execute function public.lock_hunt_story_settings();
create or replace function public.reset_hunt_story() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if NEW.key='hunt_started_at' and NEW.value<>'' and exists(select 1 from public.settings where key='hunt_opening_story' and value<>'' and value::jsonb->>'state'='narrating') then
  raise exception 'Finish the opening story before starting the shared clock.';
 end if;
 if NEW.key='hunt_started_at' and NEW.value='' then
  perform pg_advisory_xact_lock(hashtext('arkan-hunt-prelude'));
  delete from public.settings where key='hunt_opening_story';
 end if;
 return NEW;
end $$;
drop trigger if exists christmas_reset_prelude on public.settings;
create trigger christmas_reset_prelude before insert or update on public.settings for each row execute function public.reset_hunt_story();

-- Existing pause guards also protect the pre-game narration from stale clients.
create or replace function public.require_unpaused_hunt() returns void language plpgsql set search_path=public as $$
begin
 if exists(select 1 from public.settings where key='hunt_opening_story' and value<>'' and value::jsonb->>'state'='narrating') then
  raise exception 'The opening story is playing. The hunt starts when the host narration finishes.';
 end if;
 perform pg_advisory_xact_lock_shared(hashtext('arkan-host-broadcast'));
 if exists(select 1 from public.host_broadcasts b where public.broadcast_is_open(b)) then
  raise exception 'Santa’s Emergency Broadcast is active. Normal play resumes when the host ends it or the deadline passes.';
 end if;
end $$;
-- The app remains a trusted small-group event: the existing public settings/
-- roster policies and client-side host PIN are unchanged, not authentication.
revoke all on function public.join_christmas_team(text,text,uuid),public.begin_hunt_story(),public.complete_hunt_story(uuid),public.reset_hunt_story(),public.lock_hunt_story_settings() from public,anon,authenticated;
grant execute on function public.join_christmas_team(text,text,uuid),public.begin_hunt_story(),public.complete_hunt_story(uuid) to anon,authenticated;
commit;

-- New requests: per-crew countdown AFTER the video; only the host resumes play.
-- Existing launched requests retain their original lifecycle/deadline. No reset.
begin;
alter table public.host_broadcasts add column if not exists timer_after_video boolean not null default false;
alter table public.host_broadcasts alter column timer_after_video set default true;
-- Only unlaunched drafts adopt the new flow; launched history stays untouched.
update public.host_broadcasts set timer_after_video=true where state='draft';
create table if not exists public.broadcast_views (
 broadcast_id uuid not null references public.host_broadcasts(id) on delete cascade,
 team_id text not null references public.teams(id) on delete cascade,
 video_finished_at timestamptz not null,
 deadline_at timestamptz,
 primary key(broadcast_id,team_id)
);
alter table public.broadcast_views enable row level security;
drop policy if exists "trusted group read broadcast views" on public.broadcast_views;
create policy "trusted group read broadcast views" on public.broadcast_views for select using(true);
revoke all on public.broadcast_views from public,anon,authenticated;
grant select on public.broadcast_views to anon,authenticated;

create or replace function public.broadcast_is_open(b public.host_broadcasts) returns boolean language sql volatile set search_path=public as $$
 select b.state='active' and b.started_at<=clock_timestamp() and (b.timer_after_video or b.deadline_at is null or b.deadline_at>clock_timestamp());
$$;
create or replace function public.require_unpaused_hunt() returns void language plpgsql set search_path=public as $$
begin
 if exists(select 1 from public.settings where key='hunt_opening_story' and value<>'' and value::jsonb->>'state'='narrating') then
  raise exception 'The opening story is playing. The hunt starts when the host narration finishes.';
 end if;
 perform pg_advisory_xact_lock_shared(hashtext('arkan-host-broadcast'));
 if exists(select 1 from public.host_broadcasts b where public.broadcast_is_open(b)) then
  raise exception 'Santa’s Emergency Broadcast is active. Wait for the host to resume.';
 end if;
end $$;
create or replace function public.guard_host_broadcast() returns trigger language plpgsql set search_path=public as $$
begin
 perform pg_advisory_xact_lock(hashtext('arkan-host-broadcast'));
 if TG_OP='INSERT' then
  if NEW.state<>'draft' then raise exception 'Prepare a draft before broadcasting'; end if;
  return NEW;
 end if;
 if NEW.id<>OLD.id or NEW.created_at<>OLD.created_at then raise exception 'Broadcast identity cannot change'; end if;
 if OLD.state<>'draft' and (NEW.title<>OLD.title or NEW.instructions<>OLD.instructions or NEW.video_url<>OLD.video_url or NEW.points<>OLD.points or NEW.duration_seconds is distinct from OLD.duration_seconds or NEW.timer_after_video is distinct from OLD.timer_after_video) then
  raise exception 'A launched request and its points are fixed for every crew';
 end if;
 if OLD.state='draft' and NEW.state='active' then
  if not exists(select 1 from public.settings where key='hunt_started_at' and value<>'') then raise exception 'Start the hunt before broadcasting'; end if;
  if exists(select 1 from public.host_broadcasts b where b.id<>NEW.id and public.broadcast_is_open(b)) then raise exception 'End the current broadcast first'; end if;
  NEW.started_at:=clock_timestamp(); NEW.ended_at:=null;
  NEW.deadline_at:=case when NEW.timer_after_video or NEW.duration_seconds is null then null else NEW.started_at+make_interval(secs=>NEW.duration_seconds) end;
 elsif OLD.state='active' and NEW.state='ended' then
  NEW.started_at:=OLD.started_at; NEW.deadline_at:=OLD.deadline_at;
  NEW.ended_at:=least(clock_timestamp(),coalesce(OLD.deadline_at,clock_timestamp()));
 elsif NEW.state=OLD.state then
  NEW.started_at:=OLD.started_at; NEW.deadline_at:=OLD.deadline_at; NEW.ended_at:=OLD.ended_at;
 else raise exception 'Invalid broadcast lifecycle';
 end if;
 return NEW;
end $$;
create or replace function public.complete_broadcast_video(p_id uuid,p_team text) returns jsonb
language plpgsql security definer set search_path=public as $$
declare b public.host_broadcasts; v public.broadcast_views;
begin
 perform pg_advisory_xact_lock(hashtext('arkan-host-broadcast'));
 select * into b from public.host_broadcasts where id=p_id;
 if not found or not public.broadcast_is_open(b) then raise exception 'This broadcast has ended'; end if;
 if not exists(select 1 from public.teams where id=p_team and active) then raise exception 'Choose a current crew'; end if;
 if not b.timer_after_video then return '{}'::jsonb; end if;
 insert into public.broadcast_views(broadcast_id,team_id,video_finished_at,deadline_at)
 values(p_id,p_team,clock_timestamp(),case when b.duration_seconds is null then null else clock_timestamp()+make_interval(secs=>b.duration_seconds) end)
 on conflict(broadcast_id,team_id) do nothing;
 select * into v from public.broadcast_views where broadcast_id=p_id and team_id=p_team;
 return to_jsonb(v);
end $$;
revoke all on function public.complete_broadcast_video(uuid,text) from public,anon,authenticated;
grant execute on function public.complete_broadcast_video(uuid,text) to anon,authenticated;
create or replace function public.read_broadcast_state() returns jsonb language sql volatile set search_path=public as $$
 select jsonb_build_object('server_now',clock_timestamp(),
 'broadcasts',coalesce((select jsonb_agg(b order by b.created_at) from public.host_broadcasts b),'[]'::jsonb),
 'responses',coalesce((select jsonb_agg(r) from public.broadcast_responses r),'[]'::jsonb),
 'views',coalesce((select jsonb_agg(v) from public.broadcast_views v),'[]'::jsonb));
$$;
create or replace function public.guard_broadcast_response() returns trigger language plpgsql set search_path=public as $$
declare b public.host_broadcasts; needs_open boolean;
begin
 perform pg_advisory_xact_lock_shared(hashtext('arkan-host-broadcast'));
 select * into b from public.host_broadcasts where id=NEW.broadcast_id;
 if not found then raise exception 'Broadcast not found'; end if;
 needs_open:=false;
 if TG_OP='INSERT' then
  if NEW.host_status<>'pending' or NEW.dare_rejections<>0 then raise exception 'Submit proof for review'; end if;
  needs_open:=true; NEW.host_comment:=null; NEW.submitted_at:=clock_timestamp();
 else
  if NEW.broadcast_id<>OLD.broadcast_id or NEW.team_id<>OLD.team_id then raise exception 'Response identity cannot change'; end if;
  NEW.dare_rejections:=OLD.dare_rejections;
  if OLD.host_status in ('approved','failed','declined') then raise exception 'This crew’s response is closed'; end if;
  if OLD.host_status='denied' and NEW.host_status='pending' then
   needs_open:=true; NEW.host_comment:=null; NEW.submitted_at:=clock_timestamp();
  elsif OLD.host_status='pending' and NEW.host_status in ('approved','denied') then
   if NEW.media_url is distinct from OLD.media_url or NEW.media_type is distinct from OLD.media_type then raise exception 'Review the actual submitted proof'; end if;
   NEW.submitted_at:=OLD.submitted_at;
   if NEW.host_status='denied' then
    if nullif(trim(NEW.host_comment),'') is null then raise exception 'Add feedback before rejecting'; end if;
    NEW.dare_rejections:=OLD.dare_rejections+1;
    if NEW.dare_rejections>=3 then NEW.host_status:='failed'; end if;
   end if;
  else raise exception 'Response is already waiting for review or closed'; end if;
 end if;
 if needs_open and not public.broadcast_is_open(b) then raise exception 'This broadcast has ended; new submissions and retries are closed'; end if;
 if NEW.host_status='pending' and (nullif(NEW.media_url,'') is null or NEW.media_url not like 'https://%' or NEW.media_type is null) then raise exception 'Upload photo or video proof'; end if;
 if needs_open and b.timer_after_video then
  if not exists(select 1 from public.broadcast_views v where v.broadcast_id=b.id and v.team_id=NEW.team_id and (v.deadline_at is null or v.deadline_at>clock_timestamp())) then raise exception 'Finish the video first, then submit before your crew timer ends'; end if;
 end if;
 return NEW;
end $$;
do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='broadcast_views') then
  alter publication supabase_realtime add table public.broadcast_views;
 end if;
end $$;
commit;

-- Additive, trusted-event tab-away scoring. No reset or change to existing points.
-- Apply AFTER broadcast_video_timer and the two-active-crew migrations.
begin;
create table if not exists public.tab_away_events (
 id uuid primary key,
 device_id uuid not null,
 team_id text not null references public.teams(id) on delete cascade,
 hunt_start text not null,
 player_id uuid references public.players(id) on delete set null,
 departed_at timestamptz not null,
 returned_at timestamptz not null check(returned_at>=departed_at),
 charged_seconds integer not null check(charged_seconds>=0),
 points integer not null check(points=-5*charged_seconds),
 score_event_id uuid references public.score_events(id) on delete set null,
 created_at timestamptz not null default clock_timestamp()
);
create index if not exists tab_away_device_intervals on public.tab_away_events(device_id,hunt_start,departed_at,returned_at);
alter table public.tab_away_events enable row level security;
drop policy if exists "trusted group read tab away events" on public.tab_away_events;
create policy "trusted group read tab away events" on public.tab_away_events for select using(true);
revoke all on public.tab_away_events from public,anon,authenticated;
grant select on public.tab_away_events to anon,authenticated;
insert into public.settings(key,value) values('tab_away_penalty_enabled','true') on conflict(key) do nothing;

-- Report once on return/reconnect, not via a throttled hidden-tab setInterval.
-- Browser-reported visibility is NOT an authenticated anti-cheat attestation.
create or replace function public.report_tab_away(
 p_id uuid,p_device uuid,p_team text,p_hunt text,p_departed timestamptz,
 p_returned timestamptz,p_context jsonb,p_player uuid default null
) returns jsonb language plpgsql security definer set search_path=public as $$
declare
 current_hunt text; phase text; expected_context jsonb; event public.tab_away_events;
 started timestamptz; ended timestamptz; seconds integer; score_id uuid;
begin
 -- Same lock as hunt start/reset; serialize reports from duplicate phone tabs.
 perform pg_advisory_xact_lock(hashtext('arkan-hunt-prelude'));
 select value into current_hunt from public.settings where key='hunt_started_at';
 if current_hunt is null or current_hunt='' or current_hunt is distinct from p_hunt then return jsonb_build_object('status','ignored','reason','hunt_changed','points',0); end if;
 select * into event from public.tab_away_events where id=p_id;
 if found then
  if event.device_id is distinct from p_device or event.team_id is distinct from p_team or event.hunt_start is distinct from p_hunt then raise exception 'Departure identity cannot change'; end if;
  return jsonb_build_object('status','recorded','points',event.points,'seconds',event.charged_seconds);
 end if;
 if p_id is null or p_device is null or p_departed is null or p_returned is null or p_returned<p_departed then raise exception 'Invalid departure interval'; end if;
 if not exists(select 1 from public.teams where id=p_team and active) then return jsonb_build_object('status','ignored','reason','inactive_crew','points',0); end if;
 if not exists(select 1 from public.settings where key='tab_away_penalty_enabled' and value='true') then return jsonb_build_object('status','ignored','reason','disabled','points',0); end if;
 if exists(select 1 from public.finishes where team_id=p_team) or exists(select 1 from public.game_meta where team_id=p_team and finished) then return jsonb_build_object('status','ignored','reason','finished','points',0); end if;
 if exists(select 1 from public.settings where key='hunt_opening_story' and value<>'' and value::jsonb->>'state'='narrating') then return jsonb_build_object('status','ignored','reason','story','points',0); end if;
 if exists(select 1 from public.host_broadcasts b where public.broadcast_is_open(b)) then return jsonb_build_object('status','ignored','reason','paused','points',0); end if;
 select value into phase from public.settings where key='hunt_act_two';
 if coalesce(nullif(phase,'')::jsonb->>'state','active')<>'active' and (select count(*) from public.stops_progress where team_id=p_team and stop_number=any(array[1,2,4,5,8,9]) and riddle_solved and (dare_done or host_status='failed'))=6 then return jsonb_build_object('status','ignored','reason','break','points',0); end if;
 expected_context:=jsonb_build_object('act_two',coalesce(phase,''),'broadcasts',coalesce((select jsonb_agg(jsonb_build_array(id::text,state) order by id::text) from public.host_broadcasts where state<>'draft'),'[]'::jsonb));
 -- Conservatively waive the ENTIRE absence if a break/broadcast phase changed
 -- while the phone was away. Never bill paused time or guess its boundaries.
 if p_context is distinct from expected_context then return jsonb_build_object('status','ignored','reason','phase_changed','points',0); end if;
 started:=greatest(p_departed,current_hunt::timestamptz);
 ended:=least(p_returned,clock_timestamp());
 if ended<started or ended-started>interval '30 days' then raise exception 'Invalid departure interval'; end if;
 -- One browser profile is one participant device; overlapping duplicate tabs
 -- cannot multiply a penalty. Different teammate devices still score separately.
 if exists(select 1 from public.tab_away_events where device_id=p_device and hunt_start=p_hunt and departed_at<ended and returned_at>started) then return jsonb_build_object('status','ignored','reason','overlapping_tab','points',0); end if;
 seconds:=greatest(0,floor(extract(epoch from ended-started)-3)::integer);
 if p_player is not null and not exists(select 1 from public.players where id=p_player and team_id=p_team) then p_player:=null; end if;
 if seconds>0 then
  insert into public.score_events(team_id,points,description)
  values(p_team,-5*seconds,'Tab away: '||seconds||' seconds after 3-second grace') returning id into score_id;
 end if;
 insert into public.tab_away_events(id,device_id,team_id,hunt_start,player_id,departed_at,returned_at,charged_seconds,points,score_event_id)
 values(p_id,p_device,p_team,p_hunt,p_player,started,ended,seconds,-5*seconds,score_id);
 return jsonb_build_object('status','recorded','points',-5*seconds,'seconds',seconds);
end $$;
revoke all on function public.report_tab_away(uuid,uuid,text,text,timestamptz,timestamptz,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.report_tab_away(uuid,uuid,text,text,timestamptz,timestamptz,jsonb,uuid) to anon,authenticated;
commit;

-- Additive text-only crew/host chat. No gameplay rows, scores, reset or media changes.
-- This event uses self-selected crews, not authenticated player accounts. Crew
-- sessions are scoped, but choosing another crew is not an identity boundary.
begin;
create table if not exists public.crew_chat_sessions (
 id uuid primary key default gen_random_uuid(),
 token_hash text unique not null,
 role text not null check(role in ('crew','host')),
 team_id text references public.teams(id),
 player_id uuid references public.players(id) on delete set null,
 sender_name text not null,
 created_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null default clock_timestamp()+interval '7 days',
 check((role='host' and team_id is null) or (role='crew' and team_id is not null))
);
create table if not exists public.crew_chat_messages (
 seq bigint generated always as identity primary key,
 id uuid unique not null,
 team_id text not null references public.teams(id),
 session_id uuid references public.crew_chat_sessions(id) on delete set null,
 sender_role text not null check(sender_role in ('crew','host')),
 sender_name text not null,
 body text not null check(char_length(btrim(body)) between 1 and 1000),
 created_at timestamptz not null default clock_timestamp()
);
create index if not exists crew_chat_room_order on public.crew_chat_messages(team_id,seq desc);
create index if not exists crew_chat_session_rate on public.crew_chat_messages(session_id,created_at desc);
create table if not exists public.crew_chat_host_attempts (
 singleton boolean primary key default true check(singleton),
 window_at timestamptz not null default clock_timestamp(),
 attempts integer not null default 0
);
insert into public.crew_chat_host_attempts(singleton) values(true) on conflict do nothing;
alter table public.crew_chat_sessions enable row level security;
alter table public.crew_chat_messages enable row level security;
alter table public.crew_chat_host_attempts enable row level security;
revoke all on public.crew_chat_sessions,public.crew_chat_messages,public.crew_chat_host_attempts from public,anon,authenticated;
revoke all on sequence public.crew_chat_messages_seq_seq from public,anon,authenticated;
insert into public.settings(key,value) values('crew_chat_enabled','true') on conflict(key) do nothing;

create or replace function public.open_crew_chat(p_token text,p_team text default null,p_player uuid default null,p_host_pin text default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare s public.crew_chat_sessions; h text; r text:='crew'; n text:='Crew member'; a public.crew_chat_host_attempts;
begin
 if not exists(select 1 from public.settings where key='crew_chat_enabled' and value='true') then raise exception 'Chat is unavailable'; end if;
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise exception 'Invalid chat session'; end if;
 h:=encode(sha256(convert_to(p_token,'UTF8')),'hex');
 if p_host_pin is not null then
  -- Returning a failure (rather than raising) preserves the attempt counter.
  select * into a from public.crew_chat_host_attempts where singleton for update;
  if a.window_at<clock_timestamp()-interval '1 minute' then a.attempts:=0;a.window_at:=clock_timestamp();end if;
  if a.attempts>=20 then return jsonb_build_object('error','Too many chat unlock attempts. Wait a minute.');end if;
  update public.crew_chat_host_attempts set attempts=a.attempts+1,window_at=a.window_at where singleton;
  if char_length(p_host_pin)>100 or not exists(select 1 from public.settings where key='host_pin_sha256' and value=encode(sha256(convert_to(p_host_pin,'UTF8')),'hex')) then
   return jsonb_build_object('error','Wrong host PIN for chat');
  end if;
  r:='host';p_team:=null;p_player:=null;n:='Host';
 else
  if not exists(select 1 from public.teams where id=p_team and active) then raise exception 'Choose an active crew for chat'; end if;
  select name into n from public.players where id=p_player and team_id=p_team;
  if not found then p_player:=null;n:='Crew member';end if;
 end if;
 insert into public.crew_chat_sessions(token_hash,role,team_id,player_id,sender_name)
 values(h,r,p_team,p_player,n) on conflict(token_hash) do nothing;
 select * into s from public.crew_chat_sessions where token_hash=h;
 if s.role<>r or s.team_id is distinct from p_team then raise exception 'Chat session belongs to another role or crew';end if;
 if s.expires_at<=clock_timestamp() then raise exception 'Chat session expired';end if;
 return jsonb_build_object('session_id',s.id,'role',s.role,'team_id',s.team_id,'sender_name',s.sender_name,'expires_at',s.expires_at);
end $$;

-- Internal authorization helper: not executable by browser roles.
create or replace function public.require_crew_chat(p_token text)
returns public.crew_chat_sessions language plpgsql security definer set search_path=public as $$
declare s public.crew_chat_sessions;
begin
 if not exists(select 1 from public.settings where key='crew_chat_enabled' and value='true') then raise exception 'Chat is unavailable';end if;
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise exception 'Invalid chat session';end if;
 select * into s from public.crew_chat_sessions where token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex');
 if not found or s.expires_at<=clock_timestamp() then raise exception 'Chat session expired';end if;
 if s.role='crew' and not exists(select 1 from public.teams where id=s.team_id and active) then raise exception 'Choose an active crew for chat';end if;
 return s;
end $$;

create or replace function public.read_crew_chat(p_token text,p_team text default null,p_before bigint default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare s public.crew_chat_sessions; messages jsonb; rooms jsonb;
begin
 s:=public.require_crew_chat(p_token);
 if s.role='crew' then
  if p_team is not null and p_team<>s.team_id then raise exception 'This conversation belongs to another crew';end if;
  p_team:=s.team_id;
 end if;
 if p_team is not null and not exists(select 1 from public.teams where id=p_team and active) then raise exception 'Choose an active crew for chat';end if;
 select coalesce(jsonb_agg(to_jsonb(m) order by m.seq),'[]'::jsonb) into messages from (
  select id,seq,team_id,sender_role,sender_name,body,created_at from public.crew_chat_messages
  where team_id=p_team and (p_before is null or seq<p_before) order by seq desc limit 100
 )m;
 select coalesce(jsonb_agg(jsonb_build_object('team_id',t.id,'last_seq',coalesce(x.last_seq,0),'last_other_seq',coalesce(x.last_other_seq,0)) order by t.id),'[]'::jsonb) into rooms
 from public.teams t left join lateral (
  select max(seq) last_seq,max(seq) filter(where session_id is distinct from s.id) last_other_seq from public.crew_chat_messages where team_id=t.id
 )x on true where t.active and (s.role='host' or t.id=s.team_id);
 return jsonb_build_object('messages',messages,'rooms',rooms,'role',s.role,'team_id',p_team,'sender_name',s.sender_name);
end $$;

create or replace function public.send_crew_chat(p_token text,p_id uuid,p_body text,p_team text default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare s public.crew_chat_sessions; m public.crew_chat_messages; clean text:=regexp_replace(p_body,'^\s+|\s+$','','g');
begin
 s:=public.require_crew_chat(p_token);
 if s.role='crew' then
  if p_team is not null and p_team<>s.team_id then raise exception 'This conversation belongs to another crew';end if;
  p_team:=s.team_id;
 end if;
 if p_team is null or not exists(select 1 from public.teams where id=p_team and active) then raise exception 'Choose an active crew for chat';end if;
 if p_id is null or clean is null or char_length(clean) not between 1 and 1000 then raise exception 'Write a message between 1 and 1000 characters';end if;
 -- Serialize session rate checks and room sequence order (including retries).
 perform pg_advisory_xact_lock(hashtext('crew-chat-session:'||s.id::text));
 perform pg_advisory_xact_lock(hashtext('crew-chat-room:'||p_team));
 select * into m from public.crew_chat_messages where id=p_id;
 if found then
  if m.session_id is distinct from s.id or m.team_id<>p_team or m.body<>clean then raise exception 'Message identity cannot change';end if;
  return jsonb_build_object('id',m.id,'seq',m.seq,'status','sent');
 end if;
 if (select count(*) from public.crew_chat_messages where session_id=s.id and created_at>clock_timestamp()-interval '1 minute')>=15 then raise exception 'Please wait a minute before sending more messages';end if;
 insert into public.crew_chat_messages(id,team_id,session_id,sender_role,sender_name,body)
 values(p_id,p_team,s.id,s.role,s.sender_name,clean) returning * into m;
 return jsonb_build_object('id',m.id,'seq',m.seq,'status','sent');
end $$;
revoke all on function public.require_crew_chat(text) from public,anon,authenticated;
revoke all on function public.open_crew_chat(text,text,uuid,text),public.read_crew_chat(text,text,bigint),public.send_crew_chat(text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.open_crew_chat(text,text,uuid,text),public.read_crew_chat(text,text,bigint),public.send_crew_chat(text,uuid,text,text) to anon,authenticated;
commit;
