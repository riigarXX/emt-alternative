-- Avisos programados (recurrentes) por Web Push.
-- Un aviso programado es parada + línea + minutos + días de la semana + ventana horaria en la hora
-- de su zona (Europe/Madrid). Dentro de la ventana, la Edge Function `push-alerts` envía UN push la
-- primera vez que el bus está a los minutos pedidos o menos; `last_fired_on` (fecha local) impide
-- un segundo envío ese día.
--
-- Misma estrategia de seguridad que 0003: RLS sin políticas (nadie lee la tabla directamente) y
-- funciones SECURITY DEFINER que solo actúan sobre las filas de la suscripción cuyo endpoint se
-- conoce (es secreto de cada navegador). Límite de 10 por dispositivo y tope global de filas. La
-- Edge Function usa la service role.
--
-- Requiere 0003 (extensiones, Vault y Edge Function). Se puede volver a ejecutar: no duplica nada.

create table if not exists public.push_schedules (
  id uuid primary key default gen_random_uuid(),
  endpoint text not null check (length(endpoint) between 20 and 1024 and endpoint like 'https://%'),
  subscription jsonb not null check (
    pg_column_size(subscription) < 4096
    and jsonb_typeof(subscription -> 'endpoint') = 'string'
    and jsonb_typeof(subscription -> 'keys' -> 'p256dh') = 'string'
    and jsonb_typeof(subscription -> 'keys' -> 'auth') = 'string'
  ),
  stop_id text not null check (stop_id ~ '^\d{1,6}$'),
  stop_name text not null default '' check (length(stop_name) <= 200),
  line text not null check (line ~ '^[A-Za-z0-9]{1,10}$'),
  minutes int not null check (minutes between 1 and 30),
  -- bit 0 = lunes … bit 6 = domingo
  days smallint not null check (days between 1 and 127),
  -- minutos desde las 00:00 en `tz`; la ventana no cruza la medianoche
  start_min smallint not null check (start_min between 0 and 1439),
  end_min smallint not null check (end_min between 1 and 1440),
  tz text not null default 'Europe/Madrid' check (tz = 'Europe/Madrid'),
  last_fired_on date,
  created_at timestamptz not null default now(),
  check (end_min > start_min and end_min - start_min <= 180)
);

create index if not exists push_schedules_endpoint_idx on public.push_schedules (endpoint);

alter table public.push_schedules enable row level security;

-- ¿Está la ventana activa en `p_at` y aún no ha disparado ese día (en la hora local de `p_tz`)?
-- Misma regla que windowActive en src/lib/schedules.ts: [inicio, fin) en minutos locales.
create or replace function public.push_schedule_active(
  p_days int,
  p_start int,
  p_end int,
  p_tz text,
  p_last_fired_on date,
  p_at timestamptz
)
returns boolean
language sql
stable
set search_path = public
as $$
  with l as (select p_at at time zone p_tz as t)
  select (p_days & (1 << (extract(isodow from l.t)::int - 1))) <> 0
     and (extract(hour from l.t)::int * 60 + extract(minute from l.t)::int) >= p_start
     and (extract(hour from l.t)::int * 60 + extract(minute from l.t)::int) < p_end
     and (p_last_fired_on is null or p_last_fired_on < l.t::date)
  from l;
$$;

-- Crea (p_id null) o sustituye un aviso programado de esta suscripción. Devuelve su id.
create or replace function public.push_schedule_set(
  p_subscription jsonb,
  p_id uuid,
  p_stop text,
  p_stop_name text,
  p_line text,
  p_minutes int,
  p_days int,
  p_start int,
  p_end int
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_endpoint text := p_subscription ->> 'endpoint';
  v_id uuid;
begin
  -- mismos servicios push que push_alert_set (0003)
  if v_endpoint is null
     or v_endpoint !~ '^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)/' then
    raise exception 'Suscripción push no válida';
  end if;
  if p_minutes is null or p_minutes not between 1 and 30 then
    raise exception 'Minutos no válidos';
  end if;
  if p_days is null or p_days not between 1 and 127 then
    raise exception 'Días no válidos';
  end if;
  if p_start is null or p_end is null or p_start not between 0 and 1439 or p_end not between 1 and 1440
     or p_end <= p_start or p_end - p_start > 180 then
    raise exception 'Ventana horaria no válida';
  end if;

  if p_id is null then
    if (select count(*) from public.push_schedules where endpoint = v_endpoint) >= 10 then
      raise exception 'Máximo de avisos programados alcanzado';
    end if;
    if (select count(*) from public.push_schedules) >= 20000 then
      raise exception 'Demasiados avisos programados';
    end if;
    insert into public.push_schedules (endpoint, subscription, stop_id, stop_name, line, minutes, days, start_min, end_min)
    values (v_endpoint, p_subscription, p_stop, left(coalesce(p_stop_name, ''), 200), p_line, p_minutes, p_days, p_start, p_end)
    returning id into v_id;
  else
    -- al editarlo vuelve a poder avisar hoy
    update public.push_schedules set
      stop_id = p_stop,
      stop_name = left(coalesce(p_stop_name, ''), 200),
      line = p_line,
      minutes = p_minutes,
      days = p_days,
      start_min = p_start,
      end_min = p_end,
      last_fired_on = null
    where id = p_id and endpoint = v_endpoint
    returning id into v_id;
    if v_id is null then
      raise exception 'Aviso programado no encontrado';
    end if;
  end if;

  -- las claves de la suscripción pueden renovarse: todas las filas del dispositivo usan la última
  update public.push_schedules set subscription = p_subscription
  where endpoint = v_endpoint and subscription is distinct from p_subscription;

  return v_id;
end;
$$;

create or replace function public.push_schedule_list(p_endpoint text)
returns table (
  id uuid,
  stop_id text,
  stop_name text,
  line text,
  minutes int,
  days int,
  start_min int,
  end_min int,
  tz text,
  last_fired_on date
)
language sql
stable
security definer
set search_path = public
as $$
  select s.id, s.stop_id, s.stop_name, s.line, s.minutes, s.days::int, s.start_min::int, s.end_min::int, s.tz, s.last_fired_on
  from public.push_schedules s
  where s.endpoint = p_endpoint
  order by s.start_min, s.created_at;
$$;

create or replace function public.push_schedule_delete(p_endpoint text, p_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.push_schedules where endpoint = p_endpoint and id = p_id;
$$;

-- Horarios cuya ventana está activa ahora y que no han avisado hoy (solo la Edge Function).
-- `local_date` es la fecha local con la que se marca last_fired_on al enviar.
create or replace function public.push_schedules_due(p_limit int default 2000)
returns table (
  id uuid,
  endpoint text,
  subscription jsonb,
  stop_id text,
  stop_name text,
  line text,
  minutes int,
  last_fired_on date,
  local_date date
)
language sql
stable
security definer
set search_path = public
as $$
  select s.id, s.endpoint, s.subscription, s.stop_id, s.stop_name, s.line, s.minutes, s.last_fired_on,
         (now() at time zone s.tz)::date
  from public.push_schedules s
  where public.push_schedule_active(s.days, s.start_min, s.end_min, s.tz, s.last_fired_on, now())
  order by s.created_at
  limit least(greatest(coalesce(p_limit, 2000), 1), 20000);
$$;

-- Supabase concede EXECUTE a anon/authenticated por defecto en las funciones nuevas de `public`:
-- se revoca explícitamente y se da solo a quien corresponde.
revoke all on function public.push_schedule_active(int, int, int, text, date, timestamptz) from public, anon, authenticated;
revoke all on function public.push_schedule_set(jsonb, uuid, text, text, text, int, int, int, int) from public;
revoke all on function public.push_schedule_list(text) from public;
revoke all on function public.push_schedule_delete(text, uuid) from public;
revoke all on function public.push_schedules_due(int) from public, anon, authenticated;
grant execute on function public.push_schedule_set(jsonb, uuid, text, text, text, int, int, int, int) to anon, authenticated;
grant execute on function public.push_schedule_list(text) to anon, authenticated;
grant execute on function public.push_schedule_delete(text, uuid) to anon, authenticated;
grant execute on function public.push_schedules_due(int) to service_role;

-- La Edge Function marca last_fired_on y borra los horarios de suscripciones caducadas.
grant select, update, delete on table public.push_schedules to service_role;

-- ---------------------------------------------------------------------------------------------
-- Cron: sustituye el de 0003 (mismo nombre y misma llamada) para que también se ejecute cuando
-- haya algún horario con la ventana activa ahora que no haya avisado hoy. Usa los mismos
-- secretos de Vault (push_alerts_url y push_alerts_secret).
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
  where exists (select 1 from public.push_alerts where expires_at > now())
     or exists (
       select 1 from public.push_schedules s
       where public.push_schedule_active(s.days, s.start_min, s.end_min, s.tz, s.last_fired_on, now())
     );
  $cron$
);
