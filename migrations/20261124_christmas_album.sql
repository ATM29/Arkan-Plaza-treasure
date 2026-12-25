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
