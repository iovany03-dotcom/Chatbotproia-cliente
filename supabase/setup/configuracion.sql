-- ChatbotProIA · configuración de tu instalación
-- Ejecútala UNA vez en el SQL Editor de Supabase, después del esquema inicial
-- y cuando la app ya esté publicada en Vercel.
-- Antes de ejecutarla cambia los 3 valores marcados con CAMBIA.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

do $$
declare
  v_admin_email text := 'CAMBIA@tucorreo.com';
  v_app_url     text := 'https://CAMBIA.vercel.app';
  v_cron_secret text := 'CAMBIA_por_el_mismo_valor_de_CRON_SECRET';
  v_secret_id   uuid;
  v_job record;
begin
  if v_admin_email like 'CAMBIA%' or v_app_url like '%CAMBIA%' or v_cron_secret like 'CAMBIA%' then
    raise exception 'Primero cambia los 3 valores marcados con CAMBIA al inicio de este archivo.';
  end if;
  v_app_url := regexp_replace(btrim(v_app_url), '/+$', '');

  insert into public.platform_super_admins (email)
  values (lower(btrim(v_admin_email)))
  on conflict (email) do nothing;

  select id into v_secret_id from vault.secrets where name = 'cron_secret';
  if v_secret_id is null then
    perform vault.create_secret(v_cron_secret, 'cron_secret', 'Clave con la que la base de datos llama a /api/cron de la app');
  else
    perform vault.update_secret(v_secret_id, v_cron_secret);
  end if;

  for v_job in
    select * from (values
      ('email-poll-every-5-min',                '*/5 * * * *',  '/api/cron/email-poll'),
      ('social-posts-every-5-min',              '*/5 * * * *',  '/api/cron/social-posts'),
      ('retry-failed-responses-every-5-min',    '*/5 * * * *',  '/api/cron/retry-failed-responses'),
      ('follow-up-every-10-min',                '*/10 * * * *', '/api/cron/follow-up'),
      ('superasistente-reminders-every-10-min', '*/10 * * * *', '/api/cron/superasistente-reminders')
    ) as j(name, schedule, path)
  loop
    perform cron.schedule(
      v_job.name,
      v_job.schedule,
      format(
        $cmd$select net.http_post(
  url := %L,
  headers := jsonb_build_object(
    'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret' limit 1),
    'Content-Type', 'application/json'
  ),
  timeout_milliseconds := 55000
) as request_id;$cmd$,
        v_app_url || v_job.path
      )
    );
  end loop;
end $$;

select jobname, schedule, active from cron.job order by jobname;
