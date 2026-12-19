# ✅ Tareas completadas

Archivo histórico: aquí aterrizan las tareas al pasar a `finalizada`,
conservando su categoría para poder mirar atrás por tipo de trabajo.

> Gestionado por el script `task-manager.js` (skill **task-manager**).
> Puedes editar libremente **este preámbulo**; el resto se regenera solo.

<!-- task-manager:start -->
<!-- Bloque generado por task-manager.js: se reescribe entero en cada operación. -->
<!-- Edita el preámbulo de arriba libremente; aquí dentro, usa el script. -->

## 📖 Cómo leer este archivo

Hay **19 tareas finalizadas** repartidas en **3 categorías**: ✅ 19 finalizadas.

Cada categoría tiene su propia sección con título, descripción y tabla. La categoría de una tarea es la sección en la que vive, no una columna.

### 🗂️ Categorías

| Categoría | Tareas | Qué entra aquí |
|---|---|---|
| 🐛 **Bugs** <br>`bug` | 1 | Algo que ya existe y no funciona como debería. Corregir comportamiento incorrecto. |
| ✨ **Features** <br>`feature` | 11 | Funcionalidad nueva que el producto todavía no tiene. |
| 🚀 **Mejoras** <br>`mejora` | 7 | Algo que ya funciona y se pule: usabilidad, rendimiento, ergonomía, robustez. |
| 🎨 **Diseño y UI** <br>`diseno` | — | Estilos, layout, design system, componentes visuales y accesibilidad. |
| ♻️ **Refactor** <br>`refactor` | — | Reorganización interna sin cambiar el comportamiento observable. Deuda técnica. |
| 🏗️ **Arquitectura y fundaciones** <br>`arquitectura` | — | Estructura del proyecto, contratos de dominio, módulos base y decisiones estructurales ya tomadas. |
| 🔐 **Seguridad y privacidad** <br>`seguridad` | — | Permisos, datos sensibles, ejecución de código de terceros y políticas de privacidad. |
| 🧪 **Tests y QA** <br>`test` | — | Pruebas automáticas, fixtures, verificación y control de calidad. |
| 📚 **Documentación** <br>`docs` | — | README, guías de uso, documentación técnica y de integración. |
| 🔧 **Infraestructura y build** <br>`infra` | — | Build, empaquetado, distribución, CI, dependencias y tooling. |
| 🔍 **Investigación y decisiones** <br>`investigacion` | — | Spikes, comparativas y decisiones pendientes de confirmar antes de implementar. |
| 📌 **Sin clasificar** <br>`sin-clasificar` | — | Tareas que todavía no tienen categoría. Reclasifícalas con `update <id> category <categoría>`. |

> ¿Falta una categoría? No la metas a mano: créala usando el tipo nuevo
> (`create ... --type=<nueva>`) o con `categories add`, y el archivo se reorganiza solo.

### 🧭 Columnas

| Columna | Significado |
|---|---|
| **ID** | Identificador único de la tarea (UUID). Es el que se pasa al script. |
| **Título** | Qué hay que hacer, en una línea. |
| **Descripción** | Contexto, entregable, criterios de aceptación y dependencias. |
| **Agente** | Agente responsable de ejecutarla. Vacío = lo decide el orquestador. |
| **Nº Agentes** | Cuántos agentes se despliegan para la tarea (metadato de planificación). |
| **Estado** | 🟡 `pendiente` · 🔵 `en_progreso` · ✅ `finalizada`. |
| **Bugs** | Problemas encontrados durante la tarea: `BUG: … → SOL: …`. |
| **Creada** / **Actualizada** | Fechas (`YYYY-MM-DD`). |

> Todas las tareas de este archivo están ✅ `finalizada`. Si una vuelve a
> `pendiente` o `en_progreso`, regresa sola a `tasks.md`.

---

<!-- cat:bug -->
## 🐛 Bugs

> Algo que ya existe y no funciona como debería. Corregir comportamiento incorrecto.
>
> **1** tarea · ✅ 1 finalizada

| ID | Título | Descripción | Agente | Nº Agentes | Estado | Bugs | Creada | Actualizada |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 638b166f-0aec-4321-a0af-ce9bd221a88d | Bus con posición no fiable pintado junto a la parada | Con positionTypeBus distinto de 0 o distancia incoherente con el tiempo (p. ej. 372 m y 22 min), el mapa colocaba el bus casi en la parada. No usar esa distancia/GPS para situarlo y avisar de posición no fiable. | implementador | 1 | ✅ finalizada | BUG: con positionTypeBus distinto de 0 o distancia incoherente con el tiempo, el bus se situaba por DistanceBus junto a la parada → SOL: positionReliable/implausibleFix en busPosition.ts; sin fiabilidad no se usa la distancia, se avisa 'Posición no fiable' y se oculta la distancia | 2026-12-17 | 2026-12-17 |

<!-- cat:feature -->
## ✨ Features

> Funcionalidad nueva que el producto todavía no tiene.
>
> **11** tareas · ✅ 11 finalizadas

| ID | Título | Descripción | Agente | Nº Agentes | Estado | Bugs | Creada | Actualizada |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ed4656bd-155d-4498-9578-93454144326a | Paradas recientes en Buscar | Guardar las últimas paradas consultadas (máx. 8) en localStorage y mostrarlas en la pestaña Buscar cuando no hay texto, con opción de borrarlas. Agentes implicados: implementador, estilista. | implementador | 2 | ✅ finalizada |  | 2026-12-16 | 2026-12-16 |
| c05eed2d-13df-4399-8d7d-2ee83c8102ce | Últimos tiempos sin conexión | Persistir los últimos tiempos recibidos por parada y mostrarlos (marcados como antiguos, con "hace X min") al abrir sin red; no mostrar datos de más de 30 min. Agentes implicados: implementador, estilista. | implementador | 2 | ✅ finalizada |  | 2026-12-16 | 2026-12-16 |
| 624e570d-7aca-4dab-9d0e-0c3c3873b26c | Buscar por línea | El buscador reconoce números/códigos de línea (27, N2, C1) y abre su recorrido completo con los buses en directo; reutiliza el endpoint de paradas de línea. Agentes implicados: implementador, estilista. Nota: Sin endpoint de buses por línea: se muestran los próximos buses de la línea en la parada más cercana (≤1,5 km) o favorita. | implementador | 2 | ✅ finalizada |  | 2026-12-16 | 2026-12-16 |
| c55ce2bb-dfba-4d08-b101-212645ea0781 | Incidencias de la EMT | Mostrar desvíos, cortes y avisos en la parada y la línea; requiere permitir el endpoint de incidencias de MobilityLabs en el proxy (api/_emt.ts). Agentes implicados: implementador, estilista. Implementado vía Text_IncidencesRequired_YN en arrives (sin cambiar el proxy). Pendiente verificar en producción el formato real de la respuesta. | implementador | 2 | ✅ finalizada |  | 2026-12-16 | 2026-12-16 |
| 45c263b7-360c-4835-81aa-2f82ab30c35b | Favoritos contextuales | Ordenar/destacar favoritos por cercanía y franja horaria. Agentes implicados: implementador, estilista. Cercanía ≤400 m (sin pedir permiso) y franjas mañana/tarde/noche por favorito; sin distinción laborables/fin de semana. | implementador | 2 | ✅ finalizada |  | 2026-12-16 | 2026-12-16 |
| 22c6923b-9c6d-445b-9fc5-5b55d2e72996 | Avisos recurrentes | Avisos de llegada programados (p. ej. laborables a las 8:10) además del aviso único actual (que caduca a 60 min); afecta a Supabase (push_alerts, cron, Edge Function push-alerts). Agentes implicados: implementador, estilista. Requiere ejecutar supabase/migrations/0005_push_schedules.sql y redesplegar la Edge Function push-alerts (ver README). | implementador | 2 | ✅ finalizada |  | 2026-12-16 | 2026-12-16 |
| ca1c9e10-407a-417d-bc08-c3a751bd8ba4 | Onboarding e invitación a instalar | Primera vez sin favoritos: proponer paradas cercanas y guía para instalar la PWA (beforeinstallprompt en Android, instrucciones en iOS, necesario para push). Agentes implicados: implementador, estilista. | implementador | 2 | ✅ finalizada |  | 2026-12-16 | 2026-12-16 |
| a327e133-9a02-4db2-8378-5b4c7a704eae | BiciMAD y otros transportes en Cercanas | Mostrar BiciMAD y otros transportes en la pestaña Cercanas. Agentes implicados: implementador, estilista. Solo BiciMAD (GET /v1/transport/bicimad/stations/ vía proxy, caché 60 s). Pendiente verificar en producción que el endpoint sigue activo y los nombres de campos. Metro/Cercanías no incluidos. | implementador | 2 | ✅ finalizada |  | 2026-12-16 | 2026-12-16 |
| c4e62de0-822f-487f-8f01-f3fd876f9637 | Planificador de A a B | Búsqueda por dirección/lugar y cálculo de ruta. Agentes implicados: implementador, estilista. Pestaña Ir: rutas propias solo bus EMT (directas y 1 transbordo, esperas en vivo), direcciones con CartoCiudad vía /api/geo, mapa del itinerario y 'Cómo llegar aquí'. Pendiente validar tiempos con datos reales. | implementador | 2 | ✅ finalizada |  | 2026-12-16 | 2026-12-17 |
| f1581306-8c6b-4413-b2bf-4a042745c5e2 | Ocupación y accesibilidad del bus | Mostrar ocupación/PMR si la API de llegadas lo devuelve. Agentes implicados: implementador, estilista. DESCARTADA: la respuesta real de /arrives/ de la EMT (2026-12-17) no trae ocupación ni accesibilidad (StopInfo y ExtraInfo vacíos); retomar solo si la EMT lo publica. | implementador | 2 | ✅ finalizada |  | 2026-12-16 | 2026-12-17 |
| 4adb2df1-a6b6-4dc6-abc9-3ff25cc16690 | Menú de Ajustes para usuarios con Google | Ajustes sincronizados en la cuenta (tabla user_settings, migración 0006 manual): orden de favoritos (guardado/alfabético/distancia), tamaño de letra 100-150 %, tema Tinta/Papel/Alto contraste y bus del mapa 3D o plano. Pendiente: ejecutar 0006 en Supabase y revisión visual en móvil. | implementador | 2 | ✅ finalizada |  | 2026-12-19 | 2026-12-19 |

<!-- cat:mejora -->
## 🚀 Mejoras

> Algo que ya funciona y se pule: usabilidad, rendimiento, ergonomía, robustez.
>
> **7** tareas · ✅ 7 finalizadas

| ID | Título | Descripción | Agente | Nº Agentes | Estado | Bugs | Creada | Actualizada |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| a98e9287-0162-49ac-8fcc-36e729c5b50e | Tests de la lógica pura | Añadir runner de tests (p. ej. Vitest) y cubrir src/lib/logic.ts, format.ts, locateBus/fitGps de api.ts y la fusión de favoritos de useFavoritesSync. Agentes implicados: implementador. Vitest 2, 9 ficheros en src/lib (~130 tests). Ejecutar con `node node_modules/vitest/vitest.mjs run` si npm run falla. | implementador | 1 | ✅ finalizada |  | 2026-12-16 | 2026-12-16 |
| 1991f694-cdd0-42f3-a120-5fb5f8fa0388 | Limpieza del repo | Eliminar sh.exe.stackdump de la raíz y comprobar que dist/ está en .gitignore. Agentes implicados: implementador. dist/ y *.stackdump ya estaban en .gitignore; se borró el stackdump local. | implementador | 1 | ✅ finalizada |  | 2026-12-16 | 2026-12-16 |
| 2f14cf1b-8bdc-4af7-9c0a-62cf6481e80a | Badge en el icono con minutos del aviso activo | Mostrar en el icono de la app los minutos del aviso activo usando la Badging API. Agentes implicados: implementador. | implementador | 1 | ✅ finalizada |  | 2026-12-16 | 2026-12-16 |
| 1a6e930b-438d-4c14-8a85-a28f6e55f133 | Icono maskable propio | Crear public/icon-maskable-512.png (y 192) con margen de zona segura del 80 % y usarlo como purpose maskable en el manifest; añadir apple-touch-icon de 180×180. | estilista | 1 | ✅ finalizada |  | 2026-12-16 | 2026-12-16 |
| ccb21920-42a2-4fe5-924a-85111604e1df | Rediseño completo con estética de cómic | Nueva identidad visual original inspirada en Persona 5 en toda la app: tokens, tipografía Anton (OFL), componentes, pantallas, páginas estáticas, animaciones con reduced-motion, icono y manifest. Guía en docs/diseno.md. | estilista | 1 | ✅ finalizada |  | 2026-12-16 | 2026-12-16 |
| b2c77c23-b8b7-4031-a448-76fd60b58258 | Animación suave del bus en el mapa y cuenta atrás a pantalla completa | Animar suavemente el movimiento del bus en el mapa y añadir una cuenta atrás a pantalla completa. Agentes implicados: estilista, implementador. Bus animado al ritmo de la cuenta atrás (busPosition/bus 3D) y cuenta atrás m:ss a pantalla completa con Wake Lock, vibración y anuncios por minuto. | estilista | 2 | ✅ finalizada |  | 2026-12-16 | 2026-12-17 |
| 51ce1215-0a51-4615-b3b6-d8d6605f0f25 | Mapa en vivo: bus 3D y estética de cómic (seguimiento) | Revisar en dispositivo real la orientación y legibilidad del bus 3D, la legibilidad de las teselas en Cercanas (claro/oscuro) y el rendimiento; ajustar el umbral GPS_AGREE_M si sale casi siempre 'Posición estimada'. Revisado por el usuario en móvil: se ve bien. | implementador | 1 | ✅ finalizada |  | 2026-12-16 | 2026-12-17 |

<!-- task-manager:end -->
