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
