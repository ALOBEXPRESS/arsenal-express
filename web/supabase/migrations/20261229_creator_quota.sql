-- Creator files share the project ledger, including pending reservations.
create table public.creator_storage_inventory (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.creator_storage_inventory enable row level security;
revoke all on public.creator_storage_inventory from public, anon, authenticated;
grant select on public.creator_storage_inventory to service_role;

create function public.reserve_creator_storage(p_user_id uuid,p_file_id text,p_size_bytes bigint,p_existing jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
  prefix text := 'creator-panel/' || p_user_id || '/files/';
  config public.media_storage_limits;
  used_global bigint;
  used_user bigint;
begin
  if p_file_id !~ '^[a-zA-Z0-9_-]{1,100}$' or p_size_bytes not between 1 and 1073741824 then
    raise exception 'Arquivo inválido';
  end if;
  perform pg_advisory_xact_lock(746210501);
  if not exists(select 1 from public.creator_storage_inventory where user_id=p_user_id) then
    if p_existing is null then raise exception 'Inventário ausente'; end if;
    insert into public.media_storage_reservations(user_id,object_key,size_bytes,state)
      select p_user_id,prefix || item.id,item.size,'complete'
      from jsonb_to_recordset(p_existing) item(id text,size bigint)
      where item.id ~ '^[a-zA-Z0-9_-]{1,100}$' and item.size>0
      on conflict (object_key) do nothing;
    insert into public.creator_storage_inventory values(p_user_id);
  end if;
  select * into strict config from public.media_storage_limits where scope='global';
  select coalesce(sum(size_bytes),0),coalesce(sum(size_bytes) filter(where user_id=p_user_id),0)
    into used_global,used_user from public.media_storage_reservations;
  if used_global+p_size_bytes>config.limit_bytes or used_user+p_size_bytes>
    coalesce((select limit_bytes from public.media_storage_user_limits where user_id=p_user_id),config.default_user_limit_bytes)
  then raise exception 'Limite de armazenamento atingido'; end if;
  insert into public.media_storage_reservations(user_id,object_key,size_bytes)
    values(p_user_id,prefix || p_file_id,p_size_bytes);
end $$;
revoke all on function public.reserve_creator_storage(uuid,text,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.reserve_creator_storage(uuid,text,bigint,jsonb) to service_role;

create function public.approve_feature_request(p_id uuid,p_admin uuid,p_expires timestamptz,p_notes text)
returns void language plpgsql security definer set search_path='' as $$
declare req public.feature_access_requests;
begin
  update public.feature_access_requests set status='approved',reviewed_by=p_admin,reviewed_at=now(),admin_notes=p_notes
    where id=p_id and status='pending' returning * into strict req;
  insert into public.feature_permissions(user_id,feature,granted_by,expires_at,notes)
    values(req.user_id,req.feature,p_admin,p_expires,p_notes);
end $$;
revoke all on function public.approve_feature_request(uuid,uuid,timestamptz,text) from public,anon,authenticated;
grant execute on function public.approve_feature_request(uuid,uuid,timestamptz,text) to service_role;
