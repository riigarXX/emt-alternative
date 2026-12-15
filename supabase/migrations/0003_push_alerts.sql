-- Avisos de llegada en segundo plano (Web Push).
-- La app guarda aquí el aviso activo de cada dispositivo (uno por suscripción push) y un cron
-- llama cada 30 s a la Edge Function `push-alerts`, que consulta los tiempos de la EMT y envía la
-- notificación cuando el bus está a los minutos pedidos.
--
-- Es seguro exponerlo a anon: solo se puede crear o borrar el aviso de una suscripción cuyo
-- endpoint se conoce (es secreto de cada navegador), los avisos caducan a los 60 minutos y la
-- tabla tiene un tope global de filas activas. Los endpoints se limitan a los servicios push de
-- los navegadores para que la Edge Function no haga peticiones a URLs arbitrarias.
--
-- Requisitos previos (Dashboard → Database → Extensions): activar pg_cron y pg_net. Las líneas
-- `create extension` de abajo hacen lo mismo si se ejecutan con permisos suficientes.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

create table if not exists public.push_alerts (
  endpoint text primary key check (length(endpoint) between 20 and 1024 and endpoint like 'https://%'),
  subscription jsonb not null check (
    pg_column_size(subscription) < 4096
    and jsonb_typeof(subscription -> 'endpoint') = 'string'
    and jsonb_typeof(subscription -> 'keys' -> 'p256dh') = 'string'
    and jsonb_typeof(subscription -> 'keys' -> 'auth') = 'string'
  ),
  stop_id text not null check (stop_id ~ '^\d{1,6}$'),
  stop_name text not null default '' check (length(stop_name) <= 200),
  line text not null check (line ~ '^[A-Za-z0-9]{1,10}$'),
  minutes int not null check (minutes in (2, 3, 5)),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '60 minutes'
);

create index if not exists push_alerts_expires_at_idx on public.push_alerts (expires_at);

-- RLS activado y sin políticas: nadie accede a la tabla directamente, solo con las funciones
-- (y la Edge Function, que usa la service role).
alter table public.push_alerts enable row level security;

create or replace function public.push_alert_set(
  p_subscription jsonb,
  p_stop text,
  p_stop_name text,
  p_line text,
  p_minutes int
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_endpoint text := p_subscription ->> 'endpoint';
begin
  if v_endpoint is null
     or v_endpoint !~ '^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)/' then
    raise exception 'Suscripción push no válida';
  end if;

  delete from public.push_alerts where expires_at <= now();

  if not exists (select 1 from public.push_alerts where endpoint = v_endpoint)
     and (select count(*) from public.push_alerts) >= 2000 then
    raise exception 'Demasiados avisos activos';
  end if;

  -- created_at se renueva al sustituir el aviso: la Edge Function solo borra la fila que envió.
  insert into public.push_alerts (endpoint, subscription, stop_id, stop_name, line, minutes, created_at, expires_at)
  values (v_endpoint, p_subscription, p_stop, left(coalesce(p_stop_name, ''), 200), p_line, p_minutes, now(), now() + interval '60 minutes')
  on conflict (endpoint) do update set
    subscription = excluded.subscription,
    stop_id = excluded.stop_id,
    stop_name = excluded.stop_name,
    line = excluded.line,
    minutes = excluded.minutes,
    created_at = excluded.created_at,
    expires_at = excluded.expires_at;
end;
$$;

create or replace function public.push_alert_cancel(p_endpoint text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.push_alerts where endpoint = p_endpoint or expires_at <= now();
$$;

revoke all on function public.push_alert_set(jsonb, text, text, text, int) from public;
revoke all on function public.push_alert_cancel(text) from public;
grant execute on function public.push_alert_set(jsonb, text, text, text, int) to anon, authenticated;
grant execute on function public.push_alert_cancel(text) to anon, authenticated;

-- La Edge Function lee y borra la tabla con la service role; los proyectos recientes no le dan
-- privilegios automáticos sobre tablas nuevas.
grant select, delete on table public.push_alerts to service_role;

-- ---------------------------------------------------------------------------------------------
-- Cron: cada 30 s llama a la Edge Function, solo si hay algún aviso activo.
--
-- ANTES de ejecutar esta parte, guarda en Vault la URL de la función y el secreto compartido
-- (el mismo valor que el secreto CRON_SECRET de la función). En SQL Editor, una sola vez:
--
--   select vault.create_secret('https://<proyecto>.supabase.co/functions/v1/push-alerts', 'push_alerts_url');
--   select vault.create_secret('<el mismo valor que CRON_SECRET>', 'push_alerts_secret');
--
-- Para cambiarlos más tarde: vault.update_secret(id, nuevo_valor) con el id de vault.secrets.
-- Si faltan, el cron fallará en cada ejecución con avisos activos (se ve en cron.job_run_details).
-- Volver a ejecutar este bloque es seguro: se desprograma el trabajo anterior antes de crearlo.
-- ---------------------------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from cron.job where jobname = 'push-alerts') then
    perform cron.unschedule('push-alerts');
  end if;
end;
$$;

select cron.schedule(
  'push-alerts',
  '30 seconds',
  $cron$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'push_alerts_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_alerts_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 25000
  )
  where exists (select 1 from public.push_alerts where expires_at > now());
  $cron$
);
