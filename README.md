# Lucero

Reescritura abierta de **SyncLight** (Robobloq) para controlar las tiras LED que se sincronizan con la pantalla.
Hace lo mismo que la app original (sincronizar con la pantalla, colores, efectos y ritmo del controlador) y suma
cosas nuevas: efectos propios que se agregan con un archivo `.js`, efectos que reaccionan a la música de la PC,
vista previa en vivo y una prueba para ubicar los LEDs.

Probado con la tira **001700 – Tira de iluminación trasera para monitor** (firmware 1.9.4, 57 LEDs, HID `1a86:fe07`).

## Usarla

Requisitos: Windows 10/11 y [Node.js](https://nodejs.org) 20 o más nuevo.

```bash
npm install
```

```bash
npm start
```

Para abrirla con doble clic, creá un acceso directo **Lucero.lnk** en esta carpeta (o con `-Escritorio`, en el escritorio):

```bash
powershell -ExecutionPolicy Bypass -File tools\crear-acceso-directo.ps1 -Escritorio
```

**Importante:** cerrá SyncLight antes (clic derecho en su ícono de la bandeja → Quit). Si los dos están abiertos le
mandan colores a la tira al mismo tiempo; Lucero lo detecta y te avisa.

La primera vez, Lucero importa tus ajustes de SyncLight (modo, brillo, cantidad de LEDs, dirección de la tira,
calibración). Cerrar la ventana la deja en la bandeja; para salir usá el ícono de la bandeja → *Salir* (al salir
apaga las luces).

Otros comandos:

| Comando | Qué hace |
|---|---|
| `npm run dev` | Abre también las herramientas de desarrollo (consola) |
| `npm run virtual` | Agrega un dispositivo virtual para probar sin la tira |
| `npm test` | Corre las pruebas (incluye la comparación byte a byte con el protocolo original) |
| `npm run probe` | Diagnóstico de sólo lectura: lista los controladores y lee su información sin cambiar las luces |
| `npm run dist` | Arma el instalador para otras PCs (ver abajo) |

## Pasárselo a otros (instalador)

```bash
npm run dist
```

Genera `dist\Lucero-Setup.exe` (~117 MB, trae todo adentro: no hace falta Node ni nada más). Ese archivo
es el único que hay que pasar. Al abrirlo se instala solo, para ese usuario, sin pedir permisos de administrador:
crea los accesos directos en el escritorio y en el menú Inicio, y abre Lucero. Se desinstala desde
*Configuración → Aplicaciones*. La configuración de cada uno queda en su `%APPDATA%\Lucero`.

Para quien lo instala:

* Windows va a mostrar **"Windows protegió tu PC"** porque el instalador no está firmado (un certificado de firma
  cuesta plata). Hay que tocar **Más información → Ejecutar de todas formas**.
* Cerrar SyncLight antes (bandeja → Quit), igual que acá. Si tenía SyncLight configurado, Lucero importa esos
  ajustes la primera vez.
* No hay que "agregar" la luz a mano: se detecta sola al enchufarla por USB.
* Si no aparece: Ajustes → *Carpeta de datos y logs* y mandar el archivo `logs\lucero.log`.

Para una versión nueva, subí `"version"` en `package.json`, corré `npm run dist` y pasá el nuevo Setup: instalarlo
encima actualiza Lucero y conserva la configuración.

En el instalador los efectos van empaquetados: crear efectos nuevos sólo se puede desde esta carpeta (con `npm start`).

### Página de descarga

La carpeta `web/` es la página para descargar la beta (un solo `index.html` + imágenes en `web/img/`). Está pensada
para GitHub Pages, con el instalador subido como archivo de un *Release* de GitHub: el botón apunta a
`https://github.com/<usuario>/<repo>/releases/latest/download/Lucero-Setup.exe`, que siempre trae el último.
La versión, el tamaño y ese enlace se cambian en el bloque `RELEASE` al final de `web/index.html`.

Para verla en tu PC: `python -m http.server 8137 --directory web` y abrir `http://localhost:8137`.

Publicada en https://luceroapp.github.io/ — `web/` es un repositorio git propio
(`github.com/luceroapp/luceroapp.github.io`) que tiene **sólo** la página, y por eso este repositorio lo ignora.
El código de la app está en `github.com/luceroapp/lucero`. Los dos usan el autor neutro "Lucero" (configurado en
cada repositorio).

* Cambiar la página: editá `web/`, y dentro de esa carpeta `git commit` + `git push`. GitHub la actualiza en ~1 minuto.
* Publicar una versión nueva: subí `"version"` en `package.json`, `npm run dist`, actualizá `RELEASE` en
  `web/index.html` (y hacé push), y subí el instalador:
  `gh release create v0.2.0 dist\Lucero-Setup.exe -R luceroapp/luceroapp.github.io --title "Lucero 0.2.0 beta" --latest`.
  El botón de descarga siempre apunta al último release.

## Modos

| Modo | Quién genera los colores |
|---|---|
| **Color** | El firmware de la tira (un comando) |
| **Pantalla** | Lucero captura la pantalla y manda el color de cada LED (estilos *Juegos* / *Películas*, saturación, umbral de negro, ignorar barras negras) |
| **Efectos** | Lucero, con los efectos de `src/renderer/effects/` |
| **Música** | Lucero, con efectos que escuchan el audio de la PC (espectro, vúmetro, pulso, chispas) |
| **Controlador** | El firmware: 7 efectos dinámicos y 7 de ritmo (con el micrófono del controlador o con el audio de la PC) |

En **Instalación y calibración** se ajusta la cantidad de LEDs, dónde está el cable (LED 1), cuántos LEDs hay en
cada borde, el orden de colores del cableado y la calibración. El botón **Probar ubicación de LEDs** pinta la tira
real: rojo = LED 1, azul = último, blanco = esquinas, y un punto amarillo que la recorre en orden.

## Mi setup

*Mi setup* (arriba de la lista de dispositivos) dibuja la pared: el monitor con su tira y las luces que se arman
con piezas (paneles hexagonales, rombos, barras), con los colores en vivo.

* Cuando se conecta una luz de piezas que Lucero no conoce, pregunta **qué producto es**. *Identificar* la hace
  parpadear en blanco para saber cuál es cuál (los nombres Bluetooth no dicen nada).
* En la pared, arrastrá cada pieza a su lugar: encastra sola con las de al lado. **R** la gira, **Supr** la quita,
  **Shift + arrastrar** mueve la luz entera, la rueda del mouse hace zoom y el doble clic encuadra todo.
* **Girar todo** (o **T**) es un modo: prendido, agarrás una luz con el mouse y la girás entera alrededor de su
  centro, al ángulo que quieras, sin desarmarla (con **Shift**, de a 15°). Sirve cuando el armado no apoya sobre
  un lado largo o está pegado chueco a propósito. Las piezas que muevas después encastran respetando ese ángulo.
  Se apaga tocándolo de nuevo o con **Esc**.
* Cada luz toma el color de la parte de la pantalla que le queda más cerca, y los efectos siguen de la tira a los
  paneles sin cortes (cada luz toma la posición del LED de la tira más cercano).
* En la página de cada luz, la vista previa muestra sólo su forma, como la armaste acá. El monitor aparece con las
  luces que van en él.
* Por ahora cada luz Bluetooth muestra un solo color para todas sus piezas.

Los productos están en `src/renderer/js/products.js`, con sus medidas en milímetros. Para sumar uno nuevo alcanza con
agregar una entrada: un panel se describe con el largo de cada lado, cuánto gira el borde en cada esquina y qué lados
tienen encastre; una barra, con la distancia entre los centros de sus nodos. Los que no se probaron con la luz real
llevan `tested: false` y aparecen como *Sin probar*.

| Producto | Forma | Probado |
|---|---|---|
| King Star F6 | hexágono irregular, lados de 71 mm (con encastre) y 37 mm | sí |
| King Star Glide (F15) | barras de 238 mm, nodos de ~48 mm, ~285 mm entre centros, a 60° | sí |
| King Star F5 | hexágono regular de 50 mm de lado | no |
| King Star F1 | rombo de 60°, 84 mm de lado | no |
| Smile (pack ×6) | hexágono regular de 52 mm de lado, encastre con dirección | no |

Si la luz no está en el catálogo, en el paso de luz nueva está **Otro producto**: elegís la forma (hexágono regular o
con lados largos y cortos, triángulo, cuadrado, rombo, barras con nodos a 60° o a 90°, o piezas en Y), cargás las medidas y **tocás los lados que
tienen conector**. Queda guardado en Ajustes y aparece en la lista para las próximas luces. Qué formas faltan está en
[docs/FORMAS.md](docs/FORMAS.md).

Para probar sin hardware: `npm run virtual` agrega una tira y dos luces de piezas virtuales.

## Reacciones

*Reacciones* (en la barra de la izquierda) hace destellos cortos **encima** de lo que estén mostrando las luces,
cuando pasa algo en un juego. Al terminar, cada luz vuelve sola a lo que estaba haciendo: color fijo, efecto o
pantalla. Los juegos aparecen plegados y se abren de a uno. Cada reacción se prende y se apaga por separado, tiene su color, su duración (de medio segundo a 10) y un botón *Probar*. Abajo se elige la
intensidad y qué luces reaccionan. Las luces apagadas no reaccionan.

* **Rocket League**: gol a favor, gol en contra, te explotan, explotás a otro, pelota al travesaño, atajás un gol,
  cuenta regresiva, tiempo extra, ganaste y perdiste. Los goles pueden usar el color elegido o el del equipo que lo
  hizo. Usa la *Stats API*, una función oficial del juego: no se mete en el juego ni lo toca el antitrampas. Viene
  apagada. Lucero la activa con el botón *Activar en Rocket League*, que cambia `PacketSendRate=0` por
  `PacketSendRate=10` en `<juego>\TAGame\Config\DefaultStatsAPI.ini` y deja una copia del original al lado
  (`DefaultStatsAPI.ini.antes-de-lucero`). El juego lee ese archivo al arrancar: si estaba abierto, hay que
  reiniciarlo. Lucero se conecta por TCP al puerto 49123.
  Para saber de qué equipo sos, mira a qué jugador sigue la cámara. Si todavía no lo sabe, festeja todos los goles y
  no avisa si ganaste o perdiste.
* **Nitro (Rocket League)**: el brillo de las luces sigue a lo que queda en el tanque, del mínimo elegido (vacío) a todo
  (lleno). La Stats API sólo manda el nitro a quien mira la partida, así que se lee el medidor de la pantalla (ver
  `src/renderer/js/nitro.js`), durante el partido y con la interfaz del juego en su tamaño normal. Viene apagado.
* **Counter-Strike y League of Legends**, cada uno con sus opciones: *te pegaron*, *te eliminaron* (Counter-Strike) y
  *destello o explosión*, mirando la imagen del juego. Cada juego lo muestra distinto, así que cada uno tiene su perfil
  en `src/renderer/js/hits.js`: LoL tiñe de rojo los bordes con los golpes fuertes; Counter-Strike dibuja un arco rojo
  alrededor de la mira, y de ahí sale el lado: se encienden más las luces de ese lado. La *sensibilidad* ajusta cuánto
  tiene que cambiar.
  EA Sports FC no muestra nada que se pueda detectar, y Rocket League usa la Stats API.

Para no afectar al juego, su ventana se copia a 20 cuadros por segundo (`GAME_FPS`), sólo si hay algo prendido que la
necesite, y Lucero dibuja su propia ventana sólo mientras se ve (10 veces por segundo si estás en otro programa).
Más definición no mejora los aciertos en Counter-Strike ni en LoL: con 48, 96 y 192 píxeles dan lo mismo.

Para medir el detector con un video: `node tools/medir-golpes.mjs video.mp4 --juego cs` (necesita ffmpeg).

La vibración del joystick no se lee: para eso habría que meter un joystick virtual entre el juego y el real, y en
los juegos online con antitrampas eso es arriesgado.

Cómo se ve cada reacción (golpes, duración, onda) está en `src/renderer/js/reactions.js`.

## Privacidad: qué lee Lucero de la pantalla

* **Nada se guarda ni se envía.** Cada imagen se usa para calcular colores y la reemplaza la siguiente.
* **La definición es la mínima que alcanza**: 64 píxeles de ancho para el modo *Pantalla* y 48 para los golpes. A ese
  tamaño no se puede leer un texto normal. Chromium entrega la imagen a 192 píxeles y Lucero la achica antes de leerla
  (más chica se perdía el color; ver `CAPTURE_WIDTH` en `src/renderer/js/screen.js`).
* **La excepción es el nitro de Rocket League**, si se prende: la imagen llega a 288 píxeles, pero sólo se lee el recorte
  del medidor (36 × 36 píxeles), y sólo durante el partido.
* **Los golpes y el nitro se buscan sólo en la ventana del juego**, y sólo mientras está abierto. Para saber si está abierto se
  comparan los títulos de las ventanas, que tampoco se guardan. El modo *Pantalla* sí lee la pantalla entera.
* **Siempre hay un aviso** abajo a la izquierda cuando se está leyendo, con el botón *Pausar*. También está en el menú
  de la bandeja, y queda pausado aunque se reinicie Lucero.
* `test/privacy.test.mjs` falla si alguien agrega código que guarde o envíe imágenes, o sube la definición.

## Horarios

En **Horarios** (barra de la izquierda):

* **Temporizador**: apaga todas las luces en 15 min, 30 min, 1 h, 1 h 30 o 2 h. Se puede cancelar.
* **Prender y apagar a una hora**: cada horario dice *Prender* o *Apagar*, la hora (24 h), los días
  (con atajos *Todos*, *Lun a vie*, *Finde*) y qué luces (todas o las que elijas).
* Lo hace Lucero, así que tiene que estar abierto (alcanza con la bandeja). Conviene **Iniciar con Windows**.
  Si una luz no está conectada a esa hora, queda anotado y se aplica cuando se conecta.
* Si la compu estuvo dormida más de 10 minutos, no dispara lo que se pasó.
* Más adelante: guardar el horario en las luces MELK para que ande con la compu apagada
  (ver `docs/FUNCIONES_MELK.md`).

## Crear un efecto nuevo

1. Copiá `src/renderer/effects/_plantilla.js` con otro nombre (sin el `_`), por ejemplo `ola.js`.
2. Editá `name`, los `params` y la función `render(ctx)`.
3. En Lucero apretá **Ctrl+R**: el efecto aparece en *Efectos* (o en *Música* si pusiste `type: 'music'`).

Ejemplo mínimo:

```js
export default {
  id: 'ola',
  name: 'Ola',
  params: [{ key: 'color', name: 'Color', type: 'color', default: '#00aaff' }],
  render(ctx) {
    const [r, g, b] = ctx.hex(ctx.params.color);
    for (const led of ctx.leds) {
      const k = (Math.sin(led.u * 12 - ctx.time * 3) + 1) / 2;
      ctx.set(led.index, r * k, g * k, b * k);
    }
  },
};
```

Cada LED trae su posición en la pantalla (`x`, `y`), a lo largo de la tira (`u`) y en qué borde está (`edge`), así
que podés hacer efectos que vayan de izquierda a derecha, de abajo hacia arriba, etc. En `ctx.audio` están el
volumen, graves/medios/agudos, el espectro y los golpes de bajo. La plantilla explica todo lo disponible.

## Agregar otra luz

* **Otra tira Robobloq/SyncLight cableada** (mismo VID:PID): ya funciona, se detecta sola. Si es un modelo con
  otra forma, elegí la *Ubicación* y los LEDs por borde en *Instalación*.
* **Luces Bluetooth "MELK" (app Lotus Lamp X)**, como los paneles hexagonales y las barras MELK-OT21: se detectan
  solas por el Bluetooth de la PC. Cerrá Lotus Lamp X en el celular (o apagale el Bluetooth): la luz acepta una sola
  conexión. Toda la luz toma un solo color; en *Pantalla* usa el color promedio. Ver `docs/PROTOCOLO.md`.
* **Luces BLE, dongle, teclado y mouse de Robobloq**: el protocolo está traducido del original
  (`src/main/devices/drivers/`) pero no se pudo probar sin el hardware; aparecen marcados como *Experimental*.
* **Un controlador de otra marca**: creá un driver en `src/main/devices/drivers/` que herede de `BaseDevice`
  (ver `virtual.js` como ejemplo mínimo e implementá `open`, `setColor`, `off` y `writeFrame`) y agregá la regla
  para detectarlo en `detect()` de `src/main/devices/manager.js`.

## Estructura

```
src/main/                  proceso principal (Node/Electron)
  main.js                  ventana, bandeja, captura, energía, IPC
  controller.js            aplica modos y reenvía los cuadros a cada dispositivo
  store.js, defaults.js    configuración (%APPDATA%\Lucero\lucero.json)
  importer.js              importa la configuración de SyncLight
  devices/
    manager.js             detección USB y conexión
    protocol/              codificadores de paquetes (cableado, BLE, teclado/mouse)
    transport/             HID, puerto serie y cola de escritura
    drivers/               un driver por tipo de dispositivo
    transport/bluetooth.js Bluetooth de Windows (luces MELK)
  reactions/rocketleague.js  Stats API de Rocket League (goles, demoliciones)
  schedule.js              horarios y temporizador (prender/apagar solas)
    segments.js, color.js  armado de cuadros y corrección de color
    catalog.json           116 modelos con LEDs por borde según el monitor
src/renderer/              interfaz (HTML/CSS/JS sin frameworks)
  js/engine.js             motor: calcula los colores ~30 veces por segundo
  js/screen.js             captura de pantalla y color de cada LED
  js/audio.js              análisis del audio de la PC
  js/layout.js             posición de cada LED
  js/products.js           catálogo de formas (paneles, barras) y encastre
  js/setup.js              vista Mi setup (la pared)
  js/reactions.js          reacciones: destellos encima de las luces
  js/hits.js               detector de golpes, con un perfil por juego
  effects/                 efectos (un archivo = un efecto)
docs/PROTOCOLO.md          el protocolo USB completo, documentado
test/                      pruebas (npm test)
tools/                     diagnóstico, ícono y acceso directo
```

## Diferencias con SyncLight

* Sin telemetría (Sentry), sin auto-actualización y sin envío de logs a servidores de Robobloq.
* Sin módulo nativo cerrado: la captura de pantalla y de audio usa Chromium.
* La sincronización calcula el color de cada LED (en vez de una grilla de 16×9) y une los LEDs parecidos para no
  pasar de 50 segmentos por cuadro, el máximo que manda SyncLight. Si querés probar con más detalle, subí
  `MAX_SEGMENTS` en `src/main/devices/segments.js`.
* No incluye: la opción de transparencia de la barra de tareas, el modo administrador ni el formulario de feedback.

Logs: `%APPDATA%\Lucero\logs\lucero.log` (Ajustes → *Carpeta de datos y logs*).

**Apagar la PC:** cuando Windows avisa que se va a apagar, Lucero apaga las luces en el acto (escritura USB
sincrónica, antes de que Windows cierre los programas). En el log queda `[apagado] luces apagadas: N`. Si el apagado
se cancela, las luces vuelven a los 20 segundos. Se puede desactivar con *Apagar las luces al salir de Lucero o apagar
la PC* en Ajustes.

## Colaborar

Cualquiera puede usar, modificar y compartir Lucero (licencia MIT, ver `LICENSE`). Para proponer un cambio: hacé un
*fork* del repositorio, trabajá en tu copia, corré `npm test` y mandá un *pull request*. Si encontrás un error y no
querés tocar el código, contalo en https://forms.gle/tchDZviJrghJFeqB8.
