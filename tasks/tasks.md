# 🗂️ Tareas del repositorio

Tablero de trabajo de este repositorio, agrupado por tipo de tarea.
Pensado para leerse igual de bien por una persona que por un agente.

> Gestionado por el script `task-manager.js` (skill **task-manager**).
> Puedes editar libremente **este preámbulo**; todo lo que hay entre las marcas
> `task-manager:start` / `end` se regenera solo en cada operación.

<!-- task-manager:start -->
<!-- Bloque generado por task-manager.js: se reescribe entero en cada operación. -->
<!-- Edita el preámbulo de arriba libremente; aquí dentro, usa el script. -->

## 📖 Cómo leer este archivo

Hay **13 tareas activas** repartidas en **2 categorías**: 🟡 13 pendientes.

Cada categoría tiene su propia sección con título, descripción y tabla. La categoría de una tarea es la sección en la que vive, no una columna.

### 🗂️ Categorías

| Categoría | Tareas | Qué entra aquí |
|---|---|---|
| 🐛 **Bugs** <br>`bug` | — | Algo que ya existe y no funciona como debería. Corregir comportamiento incorrecto. |
| ✨ **Features** <br>`feature` | 8 | Funcionalidad nueva que el producto todavía no tiene. |
| 🚀 **Mejoras** <br>`mejora` | 5 | Algo que ya funciona y se pule: usabilidad, rendimiento, ergonomía, robustez. |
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

> Al pasar una tarea a ✅ `finalizada` se archiva sola en `tasksDone.md`.

---

<!-- cat:feature -->
## ✨ Features

> Funcionalidad nueva que el producto todavía no tiene.
>
> **8** tareas · 🟡 8 pendientes

| ID | Título | Descripción | Agente | Nº Agentes | Estado | Bugs | Creada | Actualizada |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 624e570d-7aca-4dab-9d0e-0c3c3873b26c | Buscar por línea | El buscador reconoce números/códigos de línea (27, N2, C1) y abre su recorrido completo con los buses en directo; reutiliza el endpoint de paradas de línea. Agentes implicados: implementador, estilista. | implementador | 2 | 🟡 pendiente |  | 2026-12-16 | 2026-12-16 |
| c55ce2bb-dfba-4d08-b101-212645ea0781 | Incidencias de la EMT | Mostrar desvíos, cortes y avisos en la parada y la línea; requiere permitir el endpoint de incidencias de MobilityLabs en el proxy (api/_emt.ts). Agentes implicados: implementador, estilista. | implementador | 2 | 🟡 pendiente |  | 2026-12-16 | 2026-12-16 |
| 22c6923b-9c6d-445b-9fc5-5b55d2e72996 | Avisos recurrentes | Avisos de llegada programados (p. ej. laborables a las 8:10) además del aviso único actual (que caduca a 60 min); afecta a Supabase (push_alerts, cron, Edge Function push-alerts). Agentes implicados: implementador, estilista. | implementador | 2 | 🟡 pendiente |  | 2026-12-16 | 2026-12-16 |
| 45c263b7-360c-4835-81aa-2f82ab30c35b | Favoritos contextuales | Ordenar/destacar favoritos por cercanía y franja horaria. Agentes implicados: implementador, estilista. | implementador | 2 | 🟡 pendiente |  | 2026-12-16 | 2026-12-16 |
| ca1c9e10-407a-417d-bc08-c3a751bd8ba4 | Onboarding e invitación a instalar | Primera vez sin favoritos: proponer paradas cercanas y guía para instalar la PWA (beforeinstallprompt en Android, instrucciones en iOS, necesario para push). Agentes implicados: implementador, estilista. | implementador | 2 | 🟡 pendiente |  | 2026-12-16 | 2026-12-16 |
| f1581306-8c6b-4413-b2bf-4a042745c5e2 | Ocupación y accesibilidad del bus | Mostrar ocupación/PMR si la API de llegadas lo devuelve. Agentes implicados: implementador, estilista. | implementador | 2 | 🟡 pendiente |  | 2026-12-16 | 2026-12-16 |
| a327e133-9a02-4db2-8378-5b4c7a704eae | BiciMAD y otros transportes en Cercanas | Mostrar BiciMAD y otros transportes en la pestaña Cercanas. Agentes implicados: implementador, estilista. | implementador | 2 | 🟡 pendiente |  | 2026-12-16 | 2026-12-16 |
| c4e62de0-822f-487f-8f01-f3fd876f9637 | Planificador de A a B | Búsqueda por dirección/lugar y cálculo de ruta. Agentes implicados: implementador, estilista. | implementador | 2 | 🟡 pendiente |  | 2026-12-16 | 2026-12-16 |

<!-- cat:mejora -->
## 🚀 Mejoras

> Algo que ya funciona y se pule: usabilidad, rendimiento, ergonomía, robustez.
>
> **5** tareas · 🟡 5 pendientes

| ID | Título | Descripción | Agente | Nº Agentes | Estado | Bugs | Creada | Actualizada |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2f14cf1b-8bdc-4af7-9c0a-62cf6481e80a | Badge en el icono con minutos del aviso activo | Mostrar en el icono de la app los minutos del aviso activo usando la Badging API. Agentes implicados: implementador. | implementador | 1 | 🟡 pendiente |  | 2026-12-16 | 2026-12-16 |
| b2c77c23-b8b7-4031-a448-76fd60b58258 | Animación suave del bus en el mapa y cuenta atrás a pantalla completa | Animar suavemente el movimiento del bus en el mapa y añadir una cuenta atrás a pantalla completa. Agentes implicados: estilista, implementador. | estilista | 2 | 🟡 pendiente |  | 2026-12-16 | 2026-12-16 |
| a98e9287-0162-49ac-8fcc-36e729c5b50e | Tests de la lógica pura | Añadir runner de tests (p. ej. Vitest) y cubrir src/lib/logic.ts, format.ts, locateBus/fitGps de api.ts y la fusión de favoritos de useFavoritesSync. Agentes implicados: implementador. | implementador | 1 | 🟡 pendiente |  | 2026-12-16 | 2026-12-16 |
| 83cc3bad-9876-4ca3-a782-b769dc3c8cd6 | Métricas y registro de errores respetuosos con la privacidad | Añadir métricas y registro de errores respetuosos con la privacidad y actualizar public/privacidad.html. Agentes implicados: implementador. | implementador | 1 | 🟡 pendiente |  | 2026-12-16 | 2026-12-16 |
| 1991f694-cdd0-42f3-a120-5fb5f8fa0388 | Limpieza del repo | Eliminar sh.exe.stackdump de la raíz y comprobar que dist/ está en .gitignore. Agentes implicados: implementador. | implementador | 1 | 🟡 pendiente |  | 2026-12-16 | 2026-12-16 |

<!-- task-manager:end -->
