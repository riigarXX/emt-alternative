-- Permisos de tabla que faltaban en 0001 y 0003.
-- Las políticas RLS filtran filas, pero no conceden acceso a la tabla: los proyectos Supabase
-- recientes ya no dan privilegios automáticos sobre las tablas nuevas de `public` a los roles de
-- la API, y sin estos grants se recibe `permission denied for table …` (42501). Se puede repetir.

-- Favoritos: solo authenticated (sin sesión no hay favoritos en la nube).
grant select, insert, update, delete on table public.favorites to authenticated;

-- Avisos push: la Edge Function lee y borra la tabla con la service role.
grant select, delete on table public.push_alerts to service_role;
