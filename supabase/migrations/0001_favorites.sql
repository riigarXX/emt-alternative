-- Favoritos de cada usuario: una fila por usuario con la lista ordenada de paradas.
create table if not exists public.favorites (
  user_id uuid primary key references auth.users (id) on delete cascade,
  stops jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.favorites enable row level security;

-- Cada usuario solo puede ver y modificar su propia fila.
drop policy if exists "favorites_select_own" on public.favorites;
create policy "favorites_select_own" on public.favorites
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "favorites_insert_own" on public.favorites;
create policy "favorites_insert_own" on public.favorites
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "favorites_update_own" on public.favorites;
create policy "favorites_update_own" on public.favorites
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "favorites_delete_own" on public.favorites;
create policy "favorites_delete_own" on public.favorites
  for delete to authenticated using (auth.uid() = user_id);

-- RLS filtra filas pero no concede acceso a la tabla: los proyectos Supabase recientes no dan
-- privilegios automáticos a los roles de la API (proyectos existentes: 0004_table_grants.sql).
grant select, insert, update, delete on table public.favorites to authenticated;
