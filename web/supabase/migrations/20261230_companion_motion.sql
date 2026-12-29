create or replace function public.apply_companion_images(
  p_project uuid, p_sub text, p_track jsonb, p_snapshot jsonb, p_changes jsonb, p_motion text
) returns void language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  cfg jsonb;
  track jsonb;
  snapshot jsonb;
  affected integer;
begin
  select config into cfg from public.projects where id=p_project and user_id=auth.uid() for update;
  if not found then raise exception 'Projeto indisponível'; end if;
  select s->'narration_track' into track from jsonb_array_elements(cfg->'subprojects') s where s->>'id'=p_sub;
  if track is null and p_sub='main' then track := cfg->'narration_track'; end if;
  if track is distinct from p_track or coalesce(jsonb_array_length(track),0)=0
     or p_motion is null or p_motion not in ('zoom_suave','pan','zoom_out','none')
     or coalesce(jsonb_array_length(p_changes),0) not between 1 and 30 then
    raise exception 'Revise a narração e as imagens';
  end if;
  select jsonb_agg(jsonb_build_array(id,updated_at,video_asset_id) order by order_index)
  into snapshot from (select * from public.scenes where project_id=p_project
    and coalesce(metadata->>'sub','main')=p_sub order by order_index for update) locked;
  if snapshot is distinct from p_snapshot or jsonb_array_length(p_changes) >=
    (select count(*) from jsonb_array_elements(snapshot) e where e->>2 is not null) then
    raise exception 'A montagem mudou. Analise novamente.';
  end if;
  update public.scenes s set media_type='still_image', image_asset_id=a.id, video_asset_id=null,
    audio_duration=c.duration, animation_type=coalesce(c.motion,p_motion), updated_at=now(),
    metadata=(coalesce(s.metadata,'{}') - array['trim','trim_end','freeze_frame','speed','playback_rate','clip_duration','anim','in_point'])
      || jsonb_build_object('video_filename',a.filename)
  from jsonb_to_recordset(p_changes) c(scene_id uuid,image_id uuid,duration real,motion text)
  join public.assets a on a.id=c.image_id and a.kind='image' and a.project_id=p_project
  where s.id=c.scene_id and s.project_id=p_project and coalesce(s.metadata->>'sub','main')=p_sub
    and s.video_asset_id is not null and c.duration>0 and coalesce(c.motion,p_motion) in ('zoom_suave','zoom_out','pan','none');
  get diagnostics affected = row_count;
  if affected<>jsonb_array_length(p_changes) then raise exception 'Imagens ou cenas indisponíveis'; end if;
end $$;
revoke all on function public.apply_companion_images(uuid,text,jsonb,jsonb,jsonb,text) from public;
grant execute on function public.apply_companion_images(uuid,text,jsonb,jsonb,jsonb,text) to authenticated;

create or replace function public.default_new_video_volume() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
 if new.media_type='video_clip' and not (coalesce(new.metadata,'{}') ? 'volume') then
   new.metadata:=coalesce(new.metadata,'{}') || '{"volume":0}'::jsonb;
 end if;
 return new;
end $$;
create trigger default_new_video_volume before insert on public.scenes for each row execute function public.default_new_video_volume();
