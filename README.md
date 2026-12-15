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
   (crea la tabla `public.favorites` con RLS: cada usuario solo ve y modifica su fila) y después
   `supabase/migrations/0002_auth_relay.sql` (relevo del login para la app instalada, ver abajo).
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
