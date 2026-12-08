create or replace function public.restore_assembly(p_project_id uuid, p_expected jsonb, p_target jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
declare current_config jsonb; current_rows jsonb; config_keys text[] := array['subprojects','narration_track','sync'];
begin
  if not public.owns_project(p_project_id) then raise exception 'Projeto indisponível'; end if;
  select config into current_config from public.projects where id=p_project_id for update;
  perform 1 from public.scenes where project_id=p_project_id for update;
  select coalesce(jsonb_agg(to_jsonb(s)-'updated_at' order by id),'[]') into current_rows from public.scenes s where project_id=p_project_id;
  if current_rows is distinct from (select coalesce(jsonb_agg(value-'updated_at' order by value->>'id'),'[]') from jsonb_array_elements(p_expected->'scenes'))
    or (select coalesce(jsonb_object_agg(key,value),'{}') from jsonb_each(current_config) where key=any(config_keys)) is distinct from p_expected->'config'
    then raise exception 'A montagem foi alterada após esta edição.'; end if;
  if exists(select 1 from jsonb_to_recordset(p_target->'scenes') as t(project_id uuid) where t.project_id is distinct from p_project_id) then raise exception 'Projeto inválido'; end if;
  delete from public.scenes where project_id=p_project_id;
  insert into public.scenes select * from jsonb_populate_recordset(null::public.scenes,p_target->'scenes');
  update public.projects set config=(coalesce(config,'{}')-config_keys) || (select coalesce(jsonb_object_agg(key,value),'{}') from jsonb_each(p_target->'config') where key=any(config_keys)) where id=p_project_id;
end $$;
revoke all on function public.restore_assembly(uuid,jsonb,jsonb) from public, anon;
grant execute on function public.restore_assembly(uuid,jsonb,jsonb) to authenticated;
