create table public.creator_panel_versions(owner_id uuid primary key references auth.users on delete cascade, version uuid not null default gen_random_uuid());
create table public.creator_panel_creators(owner_id uuid references public.creator_panel_versions on delete cascade, position integer not null, data jsonb not null, primary key(owner_id,position));
create table public.creator_panel_videos(owner_id uuid references public.creator_panel_versions on delete cascade, position integer not null, data jsonb not null, primary key(owner_id,position));
create table public.creator_panel_settings(owner_id uuid references public.creator_panel_versions on delete cascade, position integer not null, data jsonb not null, primary key(owner_id,position));
alter table public.creator_panel_versions enable row level security;
revoke all on public.creator_panel_versions from public, anon, authenticated;
alter table public.creator_panel_creators enable row level security;
revoke all on public.creator_panel_creators from public, anon, authenticated;
alter table public.creator_panel_videos enable row level security;
revoke all on public.creator_panel_videos from public, anon, authenticated;
alter table public.creator_panel_settings enable row level security;
revoke all on public.creator_panel_settings from public, anon, authenticated;
create function public.creator_panel_state(expected text default null, payload jsonb default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid := auth.uid(); current_version uuid;
begin
if uid is null then raise exception 'authentication required'; end if;
perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
select version into current_version from public.creator_panel_versions where owner_id=uid;
if payload is null then
 if current_version is null then return null; end if;
 return jsonb_build_object('version',current_version,'data',jsonb_build_object('creators',(select coalesce(jsonb_agg(data order by position),'[]'::jsonb) from public.creator_panel_creators where owner_id=uid),
'videos',(select coalesce(jsonb_agg(data order by position),'[]'::jsonb) from public.creator_panel_videos where owner_id=uid),
'settings',(select coalesce(jsonb_agg(data order by position),'[]'::jsonb) from public.creator_panel_settings where owner_id=uid)));
end if;
if current_version::text is distinct from expected then return jsonb_build_object('conflict',true); end if;
current_version := gen_random_uuid();
insert into public.creator_panel_versions values(uid,current_version) on conflict(owner_id) do update set version=excluded.version;
if jsonb_typeof(payload->'creators') is distinct from 'array' then raise exception 'invalid creators'; end if;
delete from public.creator_panel_creators where owner_id=uid;
insert into public.creator_panel_creators select uid,ordinality,value from jsonb_array_elements(payload->'creators') with ordinality;
if jsonb_typeof(payload->'videos') is distinct from 'array' then raise exception 'invalid videos'; end if;
delete from public.creator_panel_videos where owner_id=uid;
insert into public.creator_panel_videos select uid,ordinality,value from jsonb_array_elements(payload->'videos') with ordinality;
if jsonb_typeof(payload->'settings') is distinct from 'array' then raise exception 'invalid settings'; end if;
delete from public.creator_panel_settings where owner_id=uid;
insert into public.creator_panel_settings select uid,ordinality,value from jsonb_array_elements(payload->'settings') with ordinality;
return jsonb_build_object('version',current_version);
end $$;
revoke all on function public.creator_panel_state(text,jsonb) from public,anon;
grant execute on function public.creator_panel_state(text,jsonb) to authenticated;