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
