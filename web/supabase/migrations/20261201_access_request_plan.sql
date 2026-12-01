begin;

alter table public.system_access_requests
  add column requested_plan text check (requested_plan in ('basico', 'pro'));

-- Reuse the existing validation and rate limits for both entry points.
create function public.submit_access_request(p_email text, p_name text, p_plan text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  request_id uuid;
begin
  if p_plan is null or p_plan not in ('basico', 'pro') then
    raise exception 'Plano inválido';
  end if;
  request_id := public.submit_access_request(p_email, p_name);
  update public.system_access_requests set requested_plan = p_plan where id = request_id;
  return request_id;
end;
$$;

revoke all on function public.submit_access_request(text, text, text) from public;
grant execute on function public.submit_access_request(text, text, text) to anon, authenticated;
notify pgrst, 'reload schema';

commit;
