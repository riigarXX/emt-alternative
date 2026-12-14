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
