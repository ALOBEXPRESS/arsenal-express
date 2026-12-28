-- Destinations are immutable by account/bucket. Only server routes may manage them.
create table public.r2_destinations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  account text not null check (account ~ '^[a-f0-9]{32}$'),
  bucket text not null,
  secret_id uuid not null references vault.secrets(id),
  legacy boolean not null default false,
  unique(account,bucket)
);
create unique index r2_single_legacy on public.r2_destinations(legacy) where legacy;
create table public.project_r2_destinations (
  project_id uuid primary key references public.projects(id) on delete cascade,
  destination_id uuid not null references public.r2_destinations(id)
);
alter table public.media_storage_reservations add column destination_id uuid references public.r2_destinations(id);
alter table public.r2_destinations enable row level security;
alter table public.project_r2_destinations enable row level security;
revoke all on public.r2_destinations, public.project_r2_destinations from public, anon, authenticated;
grant select on public.r2_destinations to service_role;
grant select,insert,update,delete on public.project_r2_destinations to service_role;

create function public.save_r2_destination(p_name text,p_account text,p_bucket text,p_credentials jsonb,p_legacy boolean)
returns void language plpgsql security definer set search_path='' as $$
declare existing public.r2_destinations;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_account || '/' || p_bucket, 0));
  select * into existing from public.r2_destinations where account=p_account and bucket=p_bucket;
  if found then
    perform vault.update_secret(existing.secret_id,p_credentials::text);
    update public.r2_destinations set name=p_name, legacy=legacy or p_legacy where id=existing.id;
  else
    insert into public.r2_destinations(name,account,bucket,secret_id,legacy)
      values(p_name,p_account,p_bucket,vault.create_secret(p_credentials::text),p_legacy);
  end if;
end $$;

create function public.read_r2_destination(p_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select v.decrypted_secret::jsonb || jsonb_build_object('account',d.account,'bucket',d.bucket)
  from public.r2_destinations d join vault.decrypted_secrets v on v.id=d.secret_id
  where d.id=p_id or (p_id is null and d.legacy)
$$;

-- Keep the original RPC usable by the previous release during deployment.
create function public.reserve_project_media(p_user_id uuid,p_project_id uuid,p_size_bytes bigint)
returns public.media_storage_reservations language plpgsql security definer set search_path='' as $$
declare r public.media_storage_reservations;
begin
  r := public.reserve_media_storage(p_user_id,p_project_id,p_size_bytes);
  update public.media_storage_reservations set destination_id=(
    select destination_id from public.project_r2_destinations where project_id=p_project_id
  ) where id=r.id returning * into strict r;
  return r;
end $$;
revoke all on function public.save_r2_destination(text,text,text,jsonb,boolean), public.read_r2_destination(uuid), public.reserve_project_media(uuid,uuid,bigint) from public, anon, authenticated;
grant execute on function public.save_r2_destination(text,text,text,jsonb,boolean), public.read_r2_destination(uuid), public.reserve_project_media(uuid,uuid,bigint) to service_role;

update public.media_storage_user_limits set limit_bytes=16000000000
where limit_bytes=8000000000 and user_id in (select id from auth.users where lower(email)='empresaalob@gmail.com');
update public.media_storage_limits set limit_bytes=greatest(limit_bytes,16000000000) where scope='global';
