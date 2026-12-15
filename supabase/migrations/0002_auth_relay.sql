-- Relevo del login con Google para la app instalada (PWA en modo standalone).
-- Desde la PWA, Google se abre en un navegador externo (hoja de Safari en iOS, Custom Tab en
-- Android) con un almacenamiento distinto, así que la sesión nunca llegaría a la app. La página
-- /auth-relay.html deja aquí el ?code= de OAuth bajo un identificador aleatorio (pair) que solo
-- conoce la PWA, y la PWA lo recoge y lo canjea.
--
-- Es seguro exponerlo a anon: el code de PKCE no sirve sin el code_verifier, que solo guarda la
-- PWA que inició el login; además caduca a los 10 minutos y se borra al leerlo.
create table if not exists public.auth_relay (
  pair text primary key check (length(pair) between 32 and 128),
  code text not null check (length(code) < 512),
  created_at timestamptz not null default now()
);

-- RLS activado y sin políticas: nadie accede a la tabla directamente, solo con las funciones.
alter table public.auth_relay enable row level security;

create or replace function public.auth_relay_put(p_pair text, p_code text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.auth_relay where created_at < now() - interval '10 minutes';
  insert into public.auth_relay (pair, code) values (p_pair, p_code)
  on conflict (pair) do nothing;
end;
$$;

create or replace function public.auth_relay_take(p_pair text)
returns text
language sql
security definer
set search_path = public
as $$
  delete from public.auth_relay
  where pair = p_pair and created_at > now() - interval '10 minutes'
  returning code;
$$;

revoke all on function public.auth_relay_put(text, text) from public;
revoke all on function public.auth_relay_take(text) from public;
grant execute on function public.auth_relay_put(text, text) to anon, authenticated;
grant execute on function public.auth_relay_take(text) to anon, authenticated;
