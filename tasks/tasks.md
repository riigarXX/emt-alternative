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

Hay **2 tareas activas** repartidas en **2 categorías**: 🟡 2 pendientes.

Cada categoría tiene su propia sección con título, descripción y tabla. La categoría de una tarea es la sección en la que vive, no una columna.

### 🗂️ Categorías

| Categoría | Tareas | Qué entra aquí |
|---|---|---|
| 🐛 **Bugs** <br>`bug` | — | Algo que ya existe y no funciona como debería. Corregir comportamiento incorrecto. |
| ✨ **Features** <br>`feature` | 1 | Funcionalidad nueva que el producto todavía no tiene. |
| 🚀 **Mejoras** <br>`mejora` | 1 | Algo que ya funciona y se pule: usabilidad, rendimiento, ergonomía, robustez. |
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
> **1** tarea · 🟡 1 pendiente

| ID | Título | Descripción | Agente | Nº Agentes | Estado | Bugs | Creada | Actualizada |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| f1581306-8c6b-4413-b2bf-4a042745c5e2 | Ocupación y accesibilidad del bus | Mostrar ocupación/PMR si la API de llegadas lo devuelve. Agentes implicados: implementador, estilista. | implementador | 2 | 🟡 pendiente |  | 2026-12-16 | 2026-12-16 |

<!-- cat:mejora -->
## 🚀 Mejoras

> Algo que ya funciona y se pule: usabilidad, rendimiento, ergonomía, robustez.
>
> **1** tarea · 🟡 1 pendiente

| ID | Título | Descripción | Agente | Nº Agentes | Estado | Bugs | Creada | Actualizada |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 83cc3bad-9876-4ca3-a782-b769dc3c8cd6 | Métricas y registro de errores respetuosos con la privacidad | Añadir métricas y registro de errores respetuosos con la privacidad y actualizar public/privacidad.html. Agentes implicados: implementador. | implementador | 1 | 🟡 pendiente |  | 2026-12-16 | 2026-12-16 |

<!-- task-manager:end -->
