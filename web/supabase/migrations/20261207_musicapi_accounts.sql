alter table public.user_api_credentials drop constraint user_api_credentials_provider_check, add constraint user_api_credentials_provider_check check(provider ~ '^(openai|(google|elevenlabs|daydream|musicapi)(:[A-Za-z0-9_@.+-]{1,128})?)$');
create or replace function public.save_user_api_credential(p_user_id uuid,p_provider text,p_key text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare secret_uuid uuid;
begin
  if p_provider !~ '^(openai|(google|elevenlabs|daydream|musicapi)(:[A-Za-z0-9_@.+-]{1,128})?)$' or p_provider is null then raise exception 'Invalid provider'; end if;
  if p_key is null or length(p_key)<20 or length(p_key)>1024 or p_key ~ '\s' then raise exception 'Invalid key'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||p_provider,0));
  select secret_id into secret_uuid from public.user_api_credentials where user_id=p_user_id and provider=p_provider;
  if secret_uuid is null then
    secret_uuid:=vault.create_secret(p_key);
    insert into public.user_api_credentials(user_id,provider,secret_id,last_four) values(p_user_id,p_provider,secret_uuid,right(p_key,4));
  else
    perform vault.update_secret(secret_uuid,p_key);
    update public.user_api_credentials set last_four=right(p_key,4),updated_at=now() where user_id=p_user_id and provider=p_provider;
  end if;
end $$;

