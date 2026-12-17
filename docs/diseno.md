# Sistema de diseño — Bus Madrid

Estética de cómic original inspirada en Persona 5: tinta, papel recortado y rojo. Hay una sola identidad: es igual con el sistema en modo claro o en modo oscuro (`color-scheme: dark` en `:root`, sin bloques `prefers-color-scheme`). No se usan logos, tipografías, imágenes ni ningún otro recurso del juego.

Todo vive en `src/styles.css`. Los tokens están en `:root`. El contexto de papel se define en el bloque `.paper, .card, .result, …` que hay justo debajo.

## Principios

1. **Lo primero son los datos.** Los tiempos de llegada, las líneas y los nombres van siempre sobre papel blanco con tinta negra. La decoración (cortes rojos, trama, inclinaciones) se queda en el fondo o en los bordes y nunca va debajo del texto de lectura.
2. **Tinta, papel y rojo.** El negro es el fondo y el blanco es la superficie de los datos. El rojo es el acento y la señal de estado. El amarillo (`--warn-*`) solo se usa en avisos de precaución.
3. **Sin vidrio ni desenfoque.** Nada de `backdrop-filter`, nada de `blur()` y nada de sombras difusas. La profundidad se consigue con sombras duras desplazadas.
4. **Ángulos, no curvas.** Todos los radios son 0. La forma se da con `skewX`, `rotate` y `clip-path`. Los círculos se reservan para los avatares y para el punto «en vivo».

## Tokens

### Color

| Token | Valor | Uso |
| --- | --- | --- |
| `--ink` | `#0b0b0b` | Fondo de la app, tinta del papel, contornos |
| `--ink-2`, `--ink-3` | `#1c1c1c`, `#2e2e2e` | Tinta elevada y sombras discretas sobre tinta |
| `--paper` | `#fff` | Superficie de los datos (tarjetas, filas, hojas internas) |
| `--paper-2` | `#f1f0ed` | Papel secundario (estados activos suaves, desactivados) |
| `--red` | `#e5101b` | Acento, rellenos, sombras duras, línea diurna. Texto blanco sobre él: 4.75:1 |
| `--red-deep` | `#9e0009` | Rayado de «ahora» en la barra de progreso |
| `--red-on-ink` | `#ff4d55` | Texto rojo pequeño sobre tinta (6:1) |
| `--red-on-paper` | `#c8000f` | Texto rojo pequeño sobre papel (6:1) |
| `--warn-bg` / `--warn-ink` | `#ffe47a` / `#2b1d00` | Cinta de precaución (datos antiguos, incidencias) |
| `--p5-red` / `--p5-ink` | alias | Los usan los mapas y el bus 3D. No se cambia su nombre |

**Tokens semánticos que cambian según el contexto.** En la tinta toman los valores de `:root`. En el papel los redefine el bloque de papel.

| Token | Tinta | Papel |
| --- | --- | --- |
| `--label` | blanco | `--ink` |
| `--label-2` | `#e4e4e4` | `#2b2b2b` |
| `--muted` | `#b5b5b5` (9.6:1) | `#555` (7.4:1) |
| `--fill` / `--fill-2` | blanco al 10 / 20 % | negro al 7 / 16 % |
| `--separator` | blanco al 28 % | `--ink` |
| `--accent-text`, `--soon`, `--danger` | `--red-on-ink` | `--red-on-paper` |
| `--focus` | blanco | `--red` |
| `--hard` (color de la sombra dura) | `--red` | `--ink` |
| `--hard-alt` (sombra de lo que ya es rojo) | `--paper` | `--ink` |
| `--seg-thumb` (opción activa) | `--red` | `--ink` |
| `--chip-edge` (filo de la placa nocturna) | blanco | transparente |

**Regla para componentes nuevos:** usa siempre los tokens semánticos (`--label`, `--muted`, `--hard`…) y no colores fijos. Así el componente funciona tanto en tinta como en papel. Si una superficie nueva es de papel, añádele la clase `.paper` o incorpora su selector al bloque de papel. No se redefinen los colores uno a uno.

### Clases de línea

Se distinguen por la forma del relleno, no solo por el color:

- **Diurna** (`.chip`): placa roja con el número en blanco.
- **Nocturna** (`.chip.night`): placa de tinta con número blanco y una franja roja abajo. Sobre tinta lleva además un filo blanco (`--chip-edge`).
- **Especial** (`.chip.special`): placa de papel con contorno de tinta y número negro.
- **Trazo del recorrido** (`--kind`): diurna roja continua, nocturna de tinta continua y especial de tinta discontinua (`:is(.sheet, .line-view).kind-special`). Siempre se pinta sobre papel. Las paradas son rombos de papel con el anillo de la clase; la parada propia o de referencia es un rombo de tinta con anillo rojo.

### Tipografía

- `--font-display`: **Anton** (OFL, `@fontsource/anton`, solo el subconjunto latin y `font-display: swap`; unos 18 KB en woff2). Se usa para rótulos (`h1`, títulos de sección, vacíos), números de ETA, placas de línea, número de parada, botones con texto, pestañas y badges. Va siempre en mayúsculas con `letter-spacing: var(--track)`, salvo los números. Anton solo tiene peso 400: no le pongas `font-weight` alto, porque el navegador sintetizaría una negrita.
- `--font`: la fuente del sistema, para todo el texto de lectura (nombres de parada, destinos, descripciones). Los títulos van en 800 y el cuerpo en 500–700.
- Escala: `--fs-xs` 12, `--fs-sm` 13, `--fs-md` 15, `--fs-label` 16, `--fs-body` 17, `--fs-chip` 21, `--fs-eta` 34, `--fs-xl` 36 y `--fs-eta-big` 64.

### Espacio, forma y movimiento

- Espaciado: `--s1`…`--s6` = 4, 8, 12, 16, 20 y 24 px. Entre tarjetas se deja `--s6` para que la sombra dura respire.
- Radios: no hay. Solo existe `--r-dot` (50 %), para el punto «en vivo». Los avatares son el único otro círculo.
- Inclinación: `--skew` (-8°) para placas y botones, `--skew-strong` (-14°) para tajos y barras, y `--tilt` (-2°) para rótulos.
- Recorte de esquina: `--cut` (16 px).
- Sombras duras: `--sh-sm` / `--sh-md` / `--sh-lg` (3, 5 y 7 px, sin desenfoque) seguidas de un color: `box-shadow: var(--sh-md) var(--hard)`.
- Trazos: `--stroke` (2.5 px) para contornos y `--stroke-thin` (1.5 px) para filetes entre filas.
- Trama: `--halftone` con `--halftone-size` (puntos al 7 % con un gradiente CSS). Solo va en fondos de tinta.
- Movimiento: `--ease` para entradas y `--snap` para golpes secos con rebote corto. `--t-fast` 120 ms, `--t-med` 220 ms, `--t-press` 160 ms y `--t-sheet` 340 ms.

## Patrones

### Papel recortado (tarjetas)

```css
background: linear-gradient(225deg, transparent var(--cut), var(--paper) calc(var(--cut) + .5px));
box-shadow: var(--sh-lg) var(--red);
```

La esquina superior derecha queda cortada en diagonal y no hace falta `clip-path`. Se usa en `.card`, `.alert-picker` y `.sheet-eta`. Las listas (`.result`, `.bike-row`) son papel recto: cada fila lleva la sombra y la siguiente tapa la de la anterior, así que el grupo parece una sola tira.

### Sombra dura que se hunde

Al pulsar, la pieza se desplaza hacia su sombra y la sombra se encoge: `transform: … translate(2px, 2px)` y `box-shadow: 1px 1px 0 …`. No se escala el texto. Si la pieza está inclinada, el `:active` repite el `skewX`.

### Placa inclinada en un pseudoelemento

Los botones de icono (`.icon-btn`), la estrella, las pestañas y los segmentados dibujan la placa en `::before` (`skewX` y `z-index: -1` dentro de un elemento con `isolation: isolate`). El contenido queda recto y el contorno de foco sigue siendo el rectángulo de 44 px. La placa se configura con variables: `--btn-plate`, `--btn-edge` y `--btn-shadow`.

### Rótulo recortado (`.hero h1`)

El texto va en Anton sobre un papel irregular (`clip-path`) girado `--tilt`, con un segundo recorte rojo desplazado que hace de sombra. Las dos piezas son pseudoelementos dentro de la caja, así que el recorte no se come la sombra y sigue funcionando con `overflow: hidden`.

**Ojo:** `clip-path` recorta también las sombras, los `outline` y los `filter: drop-shadow` del propio elemento. No lo pongas en elementos que reciben foco ni en los que necesitan sombra. En esos casos, dibuja la forma en un pseudoelemento.

### Notas, casillas y avisos

- **Nota suelta** (`.hint-c`): texto `--label-2` con un tajo rojo delante. Es el único texto que va suelto sobre la tinta, junto con `.near-bar`, `.line-ends`, `.empty` y `.account-intro`.
- **Casilla** (`.alert-repeat`): un cuadrado inclinado en `::before` que se rellena al activarse. El estado se ve por la forma, no solo por el color.
- **Rótulo pequeño de formulario** (pasos de `.alert-picker`, `.fav-lines > span`, `.schedule-times label`): 12–13 px, peso 800, mayúsculas y `letter-spacing: .06em`. En el selector lleva un tajo rojo delante.
- **Cinta de precaución** (`.incidents`, `.stale-note`, `.incident-mark`): `--warn-bg` con contorno de tinta de 2 px. El recuento va en una placa de tinta en Anton.

### Marco de los mapas

`.live-map` y `.map-wrap .map-canvas` llevan un filo blanco de 3 px y sombra dura roja (`--sh-md`). Dentro, las teselas tienen un **único filtro** (blanco y negro con un leve viraje rojo, en claro), sin depender de `prefers-color-scheme`. Así el mapa es una lámina de papel más, como el resto de los datos, y los trazos y marcadores de `mapShared.ts` (pensados para fondo claro) siguen leyéndose. Los controles que van encima del mapa son placas de tinta (`.map-note`, `.map-hint`, `.live-map-note`) o rojas (`.map-locate`, `.live-map-recenter`).

### Corte decorativo del fondo

El tajo rojo y blanco del `body` solo ocupa la altura de la barra de navegación (`--nav-h` + `--safe-t`), entre el 78 % y el 88 % del ancho. Ahí solo hay botones con placa propia. **No** lo agrandes por debajo de la barra: ahí hay texto suelto (`.line-ends`, `.hint-c`, `.near-bar`).

### Páginas estáticas

`public/privacidad.html` y `public/auth-relay.html` no cargan `styles.css` ni Anton. Llevan un CSS propio con los mismos valores: tinta con trama, papel recortado con sombra roja y rótulos en `Impact` o la condensada del sistema. Si cambias la paleta, actualízalas también.

### Cuenta atrás a pantalla completa (`.countdown`)

Capa fija (`z-index` 30, por encima de `.sheet-bg`, que se oculta con `.is-covered`) de tinta con trama y márgenes seguros. El reloj (`.countdown-clock`) es una placa de papel recortado con sombra dura roja y cifras tabulares en Anton. Su tamaño sale de `--clock-fs` (34vw, limitado por 44dvh en horizontal y por 300 px en escritorio), de modo que «45:00» cabe en 320 px. Los estados son los mismos que los de la ETA: pronto, ahora, sin dato y antiguo. La distancia va suelta sobre la tinta en `--label-2`, con el tajo rojo de `.hint-c`.

### Planificador «Cómo llegar» (pestaña Ir)

- **Campo con sugerencias** (`.place-field`): rótulo pequeño de formulario con tajo rojo y la caja de `.searchbox`. Las sugerencias (`.place-options`) son papel recto con contorno de tinta y sombra dura roja, en posición absoluta (`z-index` 6, bajo la barra de navegación). La opción activa es una placa de tinta con franja roja; los tipos (`kind-*`) solo tiñen el icono. La atribución, el «sin resultados» y el error van en el flujo bajo el campo, y la lista se abre debajo de ellos, así nunca los tapa. En táctil, mientras hay un campo abierto, la barra de pestañas y el aviso fijo se ocultan para no tapar la lista con el teclado abierto.
- **Fases del cálculo** (`.trip-phases`): casilla hueca (pendiente), roja con latido (en curso) o marca de verificación (hecha).
- **Tarjeta de itinerario** (`.trip-card`): papel recortado como `.card`, con golpe escalonado. El resumen es un botón con las placas pequeñas encadenadas por chevrons y el total en Anton. «En vivo» es una placa de tinta con el punto que late; «Estimado», un contorno discontinuo gris.
- **Tramos** (`.trip-steps`): carril vertical a la izquierda. A pie, punteado fino de tinta con el icono en un cuadro de papel; en bus, el trazo de la clase de línea (rojo, tinta o tinta discontinua) con un rombo de subida; el destino es el rombo de tinta con anillo rojo. Cada tramo en bus es una fila-botón de papel con contorno y sombra dura que se hunde.
- El mapa del itinerario usa el marco de los mapas, pero con filo y sombra de tinta porque va sobre papel.

### Rótulo de sección

`.recents-head h2`, `.section-title` y `.schedules-section h2` usan Anton en mayúsculas con un tajo rojo inclinado delante (`::before`).

### Estados

| Estado | Tratamiento (nunca solo el color) |
| --- | --- |
| ETA normal | Número en Anton, en tinta |
| Pronto (`.soon`) | Rojo y subrayado grueso |
| Ahora (`.now`) | Placa roja inclinada en mayúsculas con un cuadrado que parpadea y sombra dura |
| Sin dato (`.none`) | Gris (`--muted`) |
| Barra de progreso | Pletina inclinada: tinta, roja si es pronto, rayada roja si es ahora |
| En vivo / ocupado / fallo / antiguo (`.dot`) | Círculo blanco con latido rojo / anillo / rombo rojo / gris |
| Datos antiguos (`.stale-note`) | Cinta amarilla con contorno y «!» en una placa de tinta; las filas se pasan a grises |
| Error (`.err`) | Papel con franja roja a la izquierda y texto rojo; `.retry` es una placa de tinta |
| Activo / seleccionado | Placa roja (sobre tinta) o de tinta (sobre papel) con texto blanco |
| Desactivado | Papel secundario, texto `--muted` y contorno gris |

### Botones

- **Principal** (`.primary`): placa roja inclinada, contorno de tinta y sombra `--hard-alt` (blanca sobre tinta, negra sobre papel). Texto en Anton y mayúsculas.
- **Secundario** (`.first-steps-alt`): hueco, con contorno y texto del color `--label`.
- **De texto** (`.recents-clear`, `.lines-toggle`, `summary`): `--accent-text` en peso 700.
- **Icono** (`.icon-btn`): placa de papel. Con `.on` pasa a roja. Las variantes `act-*` cambian el tinte del icono y el relleno activo (`--tint-*`).
- **Botón de Google**: sigue sus guías (variante oscura) y es la excepción: ni inclinado ni rotulado.

## Movimiento

Todo se anima con `transform`, `opacity` o `clip-path`, nunca propiedades de layout. Las animaciones son cortas y secas (`--snap` / `--ease`). Los únicos bucles son el punto «en vivo», el parpadeo de «Ahora», los esqueletos y los indicadores de carga.

| Animación | Dónde | Qué hace | Con `prefers-reduced-motion` |
| --- | --- | --- | --- |
| Entrada de pantalla | `.hero`, `main` (`screen-in`) y `.navbar::after` (`sweep`) | Un tajo rojo, blanco y de tinta cruza la pantalla en 280 ms mientras el contenido se revela con un recorte inclinado. Solo al montar la pantalla: pestaña, parada, línea o volver atrás. | Fundido de 120 ms; sin tajo |
| Golpe escalonado | `.card`, `.trip-card`, `.recents .result`, `.near-bar ~ .result/.bike-row`, `.alert-picker`, `.peek` (`rise`) | Entra desplazado y girado y se asienta con un pequeño rebote. Las seis primeras se escalonan de 35 en 35 ms y el resto entra sin retraso. Los resultados de búsqueda no se animan (cambian con cada tecla). | Nada |
| Pulsación | `.primary`, `.retry`, `.icon-btn`, `.del`, `.star`, controles del mapa | La pieza se hunde 2–3 px sobre su sombra dura, que se encoge. Los segmentados bajan 1 px. | Sin transición (cambio instantáneo) |
| Golpe del minuto | `.eta b` (`eta-tick`) | El `<b>` lleva `key` con su valor: al cambiar el número se remonta y cae con un golpe de 220 ms | Nada |
| Pasa a «Ahora» | `.eta.now b` (`now-hit`) | Una sola sacudida con destello (anillo blanco y rojo) de 480 ms. Luego solo parpadea el cuadrado. | Nada |
| Hoja inferior | `.sheet` (`sheet-up`) | Sube girada −4° y se asienta con rebote. Al cerrar desaparece al momento. | Fundido de 120 ms |
| Avisos flotantes | `.toast`, `.alert-banner` (`toast`) | Barrido inclinado de izquierda a derecha | Fundido de 120 ms |
| Cuenta atrás | `.countdown` (`screen-in`); `.countdown-clock.now` (`now-hit`) | Se revela con el recorte inclinado de la entrada de pantalla; al pasar a «Ahora», la placa roja da el golpe y luego solo parpadea el cuadrado | Fundido de 120 ms; sin golpe ni parpadeo |

Las animaciones del bus 3D y de los mapas son independientes y no se tocan desde aquí.

## Icono

Fondo de tinta con un tajo rojo y un filo blanco en diagonal. Encima, el frontal de un autobús en papel, inclinado, con contorno de tinta y sombra dura roja: parabrisas de tinta con letrero rojo, franja roja, faros de tinta y ruedas de papel. Las fuentes son `public/icon.svg` y `public/icon-maskable.svg`. En el maskable, el autobús ocupa el 70 % central y el fondo llega al borde. Los PNG se generan con sharp-cli desde los SVG.

## Accesibilidad

- El texto pequeño cumple como mínimo 4.5:1. Para texto rojo usa `--red-on-ink` o `--red-on-paper`, nunca `--red` directamente sobre tinta (4.15:1).
- Las áreas táctiles miden al menos 44 × 44 px. Si la placa visible es más pequeña, va en un pseudoelemento con `inset`.
- El foco es un contorno de 3 px de `--focus` (blanco sobre tinta y rojo sobre papel) con `outline-offset: 3px`. Dentro de las filas se usa un desplazamiento negativo.
- Ningún estado depende solo del color (ver la tabla).
- `prefers-reduced-motion` anula animaciones y transiciones; las entradas de pantalla, hojas y avisos se quedan en un fundido corto. Las formas inclinadas son estáticas y se conservan.

## Rendimiento

- Ni `backdrop-filter` ni `filter: blur` en ninguna parte. `drop-shadow` solo en piezas sueltas, nunca en listas.
- Las texturas (semitono, corte rojo del fondo, rayado) son gradientes CSS. No hay imágenes.
- Las sombras son `box-shadow` sin desenfoque.
