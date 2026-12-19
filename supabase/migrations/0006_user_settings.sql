-- Ajustes de cada usuario (orden de favoritos, tamaño de letra, tema, bus del mapa): una fila por
-- usuario con un objeto JSON. La app valida cada campo al leerlo (src/lib/settings.ts).
create table if not exists public.user_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_settings enable row level security;

-- Cada usuario solo puede ver y modificar su propia fila.
drop policy if exists "user_settings_select_own" on public.user_settings;
create policy "user_settings_select_own" on public.user_settings
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "user_settings_insert_own" on public.user_settings;
create policy "user_settings_insert_own" on public.user_settings
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "user_settings_update_own" on public.user_settings;
create policy "user_settings_update_own" on public.user_settings
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "user_settings_delete_own" on public.user_settings;
create policy "user_settings_delete_own" on public.user_settings
  for delete to authenticated using (auth.uid() = user_id);

-- RLS filtra filas pero no concede acceso a la tabla: los proyectos Supabase recientes no dan
-- privilegios automáticos a los roles de la API (ver 0004_table_grants.sql).
grant select, insert, update, delete on table public.user_settings to authenticated;
