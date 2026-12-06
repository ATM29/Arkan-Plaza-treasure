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
