-- Authorization comes from the object's owner or the project in its path.
drop policy if exists media_library_select on storage.objects;
drop policy if exists media_library_delete on storage.objects;
create policy media_library_select on storage.objects for select to authenticated
  using (bucket_id = 'media' and owner_id = auth.uid()::text);
create policy media_library_delete on storage.objects for delete to authenticated
  using (bucket_id = 'media' and owner_id = auth.uid()::text);

-- Keep the legacy function signature for existing policies and older clients.
create or replace function public.is_admin(p_user_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select coalesce(p_user_id = auth.uid() and public.is_system_admin(), false)
$$;
revoke all on public.admin_users from public, anon, authenticated;
revoke all on public.feature_permissions, public.feature_access_requests from public, anon, authenticated;
grant select on public.feature_permissions, public.feature_access_requests to authenticated;
grant select,insert,update,delete on public.feature_permissions, public.feature_access_requests to service_role;
revoke execute on function public.is_admin(uuid), public.has_feature_access(uuid,public.feature_name) from public, anon;
grant execute on function public.is_admin(uuid), public.has_feature_access(uuid,public.feature_name) to authenticated, service_role;

-- Only the application may associate a shared PostZen account or remote post ID.
revoke insert,update,delete,truncate on public.tiktok_accounts, public.tiktok_posts from public, anon, authenticated;
grant select,insert,update,delete on public.tiktok_accounts, public.tiktok_posts to service_role;

-- Do not invalidate existing URLs if the bucket acquired videos since the audit.
do $$
begin
  if exists (select 1 from storage.objects where bucket_id='tiktok-videos')
    or exists (select 1 from public.tiktok_posts where video_url like '%tiktok-videos%') then
    raise exception 'Revisar mídias e agendamentos antes de tornar o bucket privado';
  end if;
end $$;
update storage.buckets set public=false where id='tiktok-videos';
drop policy if exists "Public can view tiktok videos" on storage.objects;
drop policy if exists "Users can upload their own videos" on storage.objects;
create policy tiktok_owner_read on storage.objects for select to authenticated
  using (bucket_id='tiktok-videos' and (storage.foldername(name))[1]=auth.uid()::text);
