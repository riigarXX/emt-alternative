# EMT Alternative (PWA · React + API EMT)

App con buscador de paradas, favoritos, próximos 2 buses por línea y recorrido del bus.
Todo contra la API real de la EMT: no hay modo demo.

## Cómo funciona
El navegador llama a `/api/emt/*`; una función serverless (`api/emt.ts`) hace el login en
MobilityLabs con las credenciales guardadas **en el servidor** y reenvía la petición. Así no hay CORS
ni se exponen claves.

## Desarrollo
1. Regístrate en https://mobilitylabs.emtmadrid.es y crea una aplicación (X-ClientId y passKey).
2. `copy .env.example .env.local` y rellena `EMT_CLIENT_ID` y `EMT_PASSKEY`.
3. `npm install` y `npm run dev` (http://localhost:5173).

## Scripts
- `npm run dev`: servidor de desarrollo (con el proxy de la EMT montado como middleware).
- `npm run typecheck`: comprobación de tipos con TypeScript (`tsc --noEmit`, modo estricto).
- `npm run build`: typecheck + build de producción en `dist/`.
- `npm run preview`: sirve el build de producción.

## Estructura
- `src/lib/`: cliente de la API (`api.ts`), lógica pura, formato y tipos de dominio y de la EMT.
- `src/hooks/`: historial de pantallas, llegadas en vivo, geolocalización, paradas…
- `src/components/`: pantallas y piezas de UI; los mapas (Leaflet) se cargan en diferido.
- `api/`: proxy serverless (Vercel) hacia MobilityLabs.

## Despliegue en Vercel
Importa el repo en Vercel y añade las variables de entorno `EMT_CLIENT_ID` y `EMT_PASSKEY`
(Project Settings → Environment Variables), luego redeploy.

## Cuentas (opcional)
Sin configurar nada, la app funciona igual (favoritos solo en el navegador) y no muestra nada
de cuentas. Con Supabase + Google, el usuario puede iniciar sesión y sus favoritos se guardan
en la nube: no se pierden al borrar los datos del navegador y se comparten entre dispositivos.

1. **Proyecto Supabase**: crea uno en https://supabase.com/dashboard. Apunta la *Project URL*
   (`https://<proyecto>.supabase.co`) y la clave *anon public* (Project Settings → API).
2. **Base de datos**: en SQL Editor, pega y ejecuta `supabase/migrations/0001_favorites.sql`
   (crea la tabla `public.favorites` con RLS: cada usuario solo ve y modifica su fila, y le da
   permisos al rol `authenticated`) y después `supabase/migrations/0002_auth_relay.sql` (relevo
   del login para la app instalada, ver abajo). Si creaste las tablas con una versión anterior de
   0001/0003 y aparece `permission denied for table …`, ejecuta también
   `supabase/migrations/0004_table_grants.sql` (requiere haber ejecutado 0003; si no usas avisos
   push, ejecuta solo su grant de `favorites`).
   Para el menú de **Ajustes** (orden de favoritos, tamaño de letra, tema y bus del mapa, solo con
   sesión), ejecuta también `supabase/migrations/0006_user_settings.sql` (tabla
   `public.user_settings` con RLS y permisos para `authenticated`; se puede repetir). Hasta
   ejecutarla, los ajustes se aplican solo en el dispositivo y el menú avisa de que no se pudieron
   guardar en la cuenta.
3. **Cliente OAuth de Google**: en Google Cloud Console → APIs & Services → Credentials, crea un
   *OAuth client ID* de tipo *Web application* (configura antes la pantalla de consentimiento si
   te lo pide). En *Authorized redirect URIs* añade
   `https://<proyecto>.supabase.co/auth/v1/callback`. Copia el Client ID y el Client secret.
4. **Proveedor Google en Supabase**: Authentication → Sign In / Providers → Google → actívalo y
   pega el Client ID y el Client secret.
5. **URLs permitidas**: Authentication → URL Configuration:
   - Site URL: `https://emt-alternative.vercel.app`
   - Redirect URLs: añade `https://emt-alternative.vercel.app/**` y `http://localhost:5173/**`
     (y, si usas previews de Vercel, su dominio). El `/**` hace falta para
     `/auth-relay.html?pair=…`.
6. **Configuración en la app**: la URL del proyecto y su *publishable key* (pública por diseño) son
   los valores por defecto de `src/lib/supabase.ts`. Para usar otro proyecto, define
   `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` (en Vercel o en `.env.local`); si las defines
   vacías, las cuentas se desactivan.

Cómo sincroniza: `localStorage` sigue siendo la copia local (y la que se usa sin conexión). Al
iniciar sesión se juntan los favoritos de la nube (primero, en su orden) con los locales que
falten; después cada cambio se sube a los pocos segundos y, al volver a la app, se descargan los
cambios hechos en otros dispositivos. Cerrar sesión no borra los favoritos del dispositivo.

Login en la app instalada (PWA standalone): Google se abre en un navegador externo (hoja de
Safari en iOS, Custom Tab en Android) con otro almacenamiento, así que la sesión no volvería a
la app. En ese caso la app pide a Google volver a `/auth-relay.html?pair=<id aleatorio>`; esa
página guarda el `code` de OAuth en Supabase (`auth_relay_put`) y la app, que consulta cada 2 s
mientras está visible (`auth_relay_take`), lo recoge y lo canjea con el *code verifier* PKCE que
solo ella tiene. Si la página se abre en el mismo almacenamiento que la app, redirige a `/?code=`
y sigue el flujo normal. Los codes caducan a los 10 minutos. En una pestaña normal del navegador
el login no cambia.

## Avisos en segundo plano (Web Push)
El botón *Avísame* de una parada vigila los tiempos desde la propia app, lo que solo funciona
mientras está abierta. Con Supabase configurado, además se registra el aviso en el servidor y
llega como notificación push aunque la app esté en segundo plano o cerrada:

- La app se suscribe a push con la clave pública VAPID (`src/lib/push.ts`, se puede cambiar con
  `VITE_VAPID_PUBLIC_KEY`; vacía desactiva esta parte) y guarda el aviso con la función
  `push_alert_set` (tabla `public.push_alerts`, uno por dispositivo, caduca a los 60 minutos).
- Un cron de Postgres (`pg_cron` + `pg_net`) llama cada 30 s, solo si hay avisos activos, a la
  Edge Function `push-alerts`, que pide los tiempos al proxy público (`/api/emt/...`) una vez por
  parada y envía el push cuando el bus está a los minutos pedidos. El service worker
  (`public/sw.js`) muestra la notificación.
- **Avisos programados** (*Repetir cada semana* en el selector de la campana): parada + línea +
  minutos + días de la semana + franja horaria (hasta 3 h, sin pasar de medianoche) en hora de
  Madrid. Dentro de la franja, la misma Edge Function envía **un** push la primera vez que el bus
  está a los minutos pedidos o menos, como mucho uno por aviso y día. Se guardan en
  `public.push_schedules` (máximo 10 por dispositivo) con las funciones `push_schedule_set`,
  `push_schedule_list` y `push_schedule_delete`; se listan y borran en *Favoritos → Avisos
  programados* y en la propia campana de la parada. Van ligados a la suscripción push del
  dispositivo, no a la cuenta, y **solo existen como push**: sin push disponible la app lo indica y
  no deja guardarlos.
- Si algo falla (navegador sin push, permiso denegado, Supabase caído…), queda el aviso único dentro
  de la app como hasta ahora. En iPhone el push solo existe con la app instalada en la pantalla
  de inicio (iOS 16.4 o posterior).

Puesta en marcha (una vez, desde el Dashboard de Supabase; no hace falta la CLI):

1. **Extensiones**: Database → Extensions → activa `pg_cron` y `pg_net`.
2. **Claves VAPID**: genera un par con `npx web-push generate-vapid-keys`. La pública es la de
   `src/lib/push.ts` (o la que pongas en `VITE_VAPID_PUBLIC_KEY`); la privada **no se guarda en
   el repo**, solo como secreto de la función.
3. **Edge Function**: Edge Functions → *Deploy a new function* → *Via Editor*, con nombre
   `push-alerts`; pega el contenido de `supabase/functions/push-alerts/index.ts` y despliega.
   En los ajustes de la función desactiva **Verify JWT** (la protege la cabecera
   `x-cron-secret`).
4. **Secretos de la función** (Edge Functions → Secrets):
   - `VAPID_PUBLIC_KEY` y `VAPID_PRIVATE_KEY`: el par del paso 2.
   - `VAPID_SUBJECT`: `mailto:` con un correo de contacto.
   - `CRON_SECRET`: una cadena aleatoria larga (por ejemplo `openssl rand -hex 32`).
   - `EMT_PROXY_URL` (opcional): por defecto `https://emt-alternative.vercel.app`.
   `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` los pone Supabase.
5. **Vault**: en SQL Editor, guarda la URL de la función y el mismo valor de `CRON_SECRET`:
   ```sql
   select vault.create_secret('https://<proyecto>.supabase.co/functions/v1/push-alerts', 'push_alerts_url');
   select vault.create_secret('<el mismo valor que CRON_SECRET>', 'push_alerts_secret');
   ```
6. **Base de datos y cron**: en SQL Editor, pega y ejecuta
   `supabase/migrations/0003_push_alerts.sql` (tabla, funciones y el cron `push-alerts`; se puede
   volver a ejecutar sin duplicar el cron).

7. **Avisos programados**: en SQL Editor, pega y ejecuta
   `supabase/migrations/0005_push_schedules.sql` (tabla `push_schedules`, sus funciones y el cron
   `push-alerts` reprogramado para que también se ejecute cuando haya una franja activa; se puede
   volver a ejecutar). Después vuelve a desplegar la Edge Function `push-alerts` pegando el nuevo
   `supabase/functions/push-alerts/index.ts` (**Verify JWT** sigue desactivado; los secretos no
   cambian). Si más adelante vuelves a ejecutar 0003, ejecuta 0005 otra vez después: 0003
   reprograma el cron sin la condición de los horarios.

Para comprobarlo: `select * from cron.job_run_details order by start_time desc limit 10;` muestra
las ejecuciones del cron y `select * from net._http_response order by created desc limit 10;` las
respuestas de la función (un JSON con avisos, paradas, enviados y fallidos, y `schedules`,
`schedulesSent`, `schedulesPending`, `schedulesFailed` y `schedulesGone` para los programados).
Para pararlo: `select cron.unschedule('push-alerts');`.

Comprobar los avisos programados:

```sql
-- todos, con su estado ahora (true = el servidor lo está vigilando en este momento)
select id, stop_id, line, minutes, days, start_min, end_min, last_fired_on,
       public.push_schedule_active(days, start_min, end_min, tz, last_fired_on, now()) as activo
from public.push_schedules order by created_at desc;

-- los que la Edge Function procesará en la próxima ejecución
select * from public.push_schedules_due();

-- el cron debe incluir la condición de push_schedules
select jobname, schedule, command from cron.job where jobname = 'push-alerts';

-- volver a permitir hoy el envío de uno (para probar)
update public.push_schedules set last_fired_on = null where id = '<id>';
```
