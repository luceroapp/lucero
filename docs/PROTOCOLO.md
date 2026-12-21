# Protocolo de las luces SyncLight / Robobloq

Todo esto se obtuvo leyendo el código de SyncLight 2.22.1 (`C:\Program Files\SyncLight\resources\app.asar`,
paquete interno `quiklight-desktop`). Los codificadores de Lucero se comparan byte a byte contra los
originales en `test/protocol.test.js`.

## Cómo está hecha la app original

| Parte | Tecnología |
|---|---|
| Ventana | Electron 22 + React + Redux (bundle de webpack) |
| USB | `node-hid` (HID) y `serialport` (CDC) |
| Captura de pantalla, mouse, audio | Módulo nativo propio `@warren-robobloq/quiklight` (`quiklight.node`), corriendo en *worker threads* |
| Configuración | `electron-store` → `%APPDATA%\quiklight-desktop\config.json` |
| Extras | Sentry (reporte de errores), auto-actualización, formulario de feedback a `feedback.robobloq.cn` |

El módulo nativo sólo expone: `getMonitors`, `startCaptureMultiScreens`/`stopCaptureMultiScreens` (devuelve los
píxeles de cada pantalla reducidos), `startMouseTracking`, `startStream` (pico de audio de Windows con
`IAudioMeterInformation`), `hasScreenRecordingPermission` y `shutdownHandler`. Lucero lo reemplaza con la captura
de Chromium (`getDisplayMedia`) y Web Audio, así que no depende de ningún binario cerrado.

## Dispositivos USB

| Constante | VID:PID | Interfaz | Tipo | Protocolo |
|---|---|---|---|---|
| `LIGHT` | `1a86:fe07` | 0, fabricante `ROBOBLOQ` | Tira cableada HID | RB / SC |
| `CDC` | `1a86:fe0c` | puerto serie 115200 8N1 | Tira cableada serie | RB / SC |
| `KEYBOARD` | `145f:0339` | 2 | Teclado | SC con CRC |
| `MOUSE` | `145f:0377` | 2 | Mouse | SC con CRC |
| `BLE` | `ffaa:5555` | 2, `ROBOBLOQ` | Adaptador USB→BLE (1 luz) | RB con MAC |
| `DONGLE` | `ffaa:5656` | 2, `ROBOBLOQ` | Dongle con varias luces BLE | RB con MAC |

La tira `1a86:fe07` tiene además una interfaz 1 que es un **teclado HID**: al enchufarla puede "tipear" la URL del
fabricante. Por eso, al conectar, se le manda `OPEN_URL 0`.

### Transporte HID

* Los paquetes se parten en trozos de 64 bytes y cada trozo se escribe como un reporte con **report ID 0**
  (o sea, `write([0x00, ...trozo])`).
* Las respuestas llegan como reportes de entrada que empiezan con `RB` o `SC`. Se reconocen por el byte de
  secuencia (`[3]`).
* SyncLight espera 200 ms fijos después de cada comando; Lucero espera la respuesta (la tira contesta en ~20 ms).

## Protocolo de las tiras cableadas (RB / SC)

### Paquete de comando `RB`

```
offset  0    1    2      3     4       5 ... n-2   n-1
        'R'  'B'  largo  seq   acción  datos       checksum
```

* `largo` = tamaño total del paquete (1 byte, máximo 255).
* `seq` = contador global 2, 3, … 254, 1, 2, … (SyncLight lo incrementa antes de usarlo y lo reinicia en 1 al llegar a 255).
* `checksum` = suma de todos los bytes anteriores, módulo 256.

### Paquete de cuadro `SC` (sincronización, firmware > 1.0.2)

```
offset  0    1    2..3          4     5      6 ... n-2    n-1
        'S'  'C'  largo (BE16)  seq   0x80   segmentos    checksum
```

### Segmentos

Cada segmento son 5 bytes: `[LED inicial, R, G, B, LED final]`, con los LEDs numerados desde 1 y el final
incluido. Ejemplo — 57 LEDs azules y el resto apagado:

```
[1, 0, 0, 255, 57,   58, 0, 0, 0, 254]
```

SyncLight manda como máximo 50 segmentos por cuadro (grilla de 16×9 de la pantalla, 4 bordes). Lucero respeta ese
límite (`MAX_SEGMENTS` en `src/main/devices/segments.js`) uniendo los LEDs vecinos más parecidos cuando hace falta.

### Comandos

| Acción | Nombre | Datos | Notas |
|---|---|---|---|
| `0x80` | Cuadro de sincronización | segmentos | Usa el encabezado `SC`. Firmware ≤ 1.0.2: se manda con `0x86` en tandas de 11 segmentos |
| `0x81` | Escribir información | ID (2 bytes BE), ID (1 byte), pulgadas, `1`, LEDs (BE16) | Para firmware viejo (< 1.7.1) |
| `0x82` | Leer información | — | Ver respuesta abajo |
| `0x83` | Leer UUID | — | UUID = bytes 5..12 de la respuesta |
| `0x85` | Efecto del firmware | tipo, índice | tipo 2 = dinámicos (0–6), tipo 3 = ritmo/micrófono (0–6) |
| `0x86` | Color por tramos | segmentos | Color fijo: `[1,r,g,b,N, N+1,0,0,0,254]` |
| `0x87` | Brillo | 5..255 | SyncLight manda `max(5, floor(255 × brillo%))` |
| `0x89` | Apagado automático | activado (0/1), minutos | |
| `0x8a` | Velocidad de efectos | valor | Invertido: SyncLight manda `100 − velocidad` |
| `0x8b` | Sensibilidad del micrófono | 0..100 | |
| `0x91` | Audio externo | valor (BE16) | No se usa desde la interfaz |
| `0x93` | Abrir URL | 0 / 1 | Se manda 0 al conectar |
| `0x95` | Cantidad de LEDs | 1..254 | Firmware ≥ 1.7.1 |
| `0x96` | Luz blanca | modo, valor | Sólo productos con LED blanco |
| `0x97` | Apagar | — | Firmware ≥ 1.8.0 |
| `0x98` | Ritmo con audio de la PC | índice de efecto, nivel 0..100 | Firmware ≥ 1.8.2. SyncLight lo manda cada 40 ms |

### Respuesta a `0x82` (leer información)

Ejemplo de la tira `001700` (con el UUID cambiado por uno inventado):

```
52 42 19 02 82 00 17 00 18 01 00 39 01 23 45 67 89 ab cd ef cc 01 09 04
R  B  len seq acc └─ ID ─┘ pulg       LEDs └──────── UUID ────────┘    └ versión ┘
```

| Bytes | Campo |
|---|---|
| 5..7 | ID de producto (hex, por ejemplo `001700`) |
| 8 | Tamaño del monitor en pulgadas |
| 11 | Cantidad de LEDs |
| 12..19 | UUID (hex) |
| 21..23 | Versión del firmware (`1.9.4`) |

Si el firmware no pudo leer su memoria devuelve todo `0x04` (ID `040404`); SyncLight reintenta hasta 3 veces.
Los UUID `0000000000000000` o con comas se consideran inválidos.

### Notificación del controlador

Cuando se aprieta el botón de sincronización del controlador, la tira manda un paquete con acción `0xF1`
(byte 4); el byte 6 dice si la sincronización quedó encendida (1) o apagada (0).

### Funciones según la versión de firmware

| Desde | Cambio |
|---|---|
| 1.0.3 | Cuadros con encabezado `SC` (antes, tramos `0x86` de a 11 segmentos) |
| 1.7.1 | Comando `0x95` para la cantidad de LEDs |
| 1.7.3 | Antes de esta versión el ID podía perderse; SyncLight lo reescribía desde su configuración |
| 1.8.0 | Comando `0x97` para apagar |
| 1.8.2 | Comando `0x98` (ritmo con audio de la PC) |

## Geometría de la tira trasera (ubicación 1)

LEDs por borde: tabla `monitorSizes` del catálogo (`src/main/devices/catalog.json`), por pulgadas del monitor.
Para la `001700` en 24": 15 izquierda + 27 arriba + 15 derecha = 57.

| `installationMethod` | Recorrido (visto de frente) |
|---|---|
| 0 | arranca abajo-izquierda → sube por la izquierda → arriba de izquierda a derecha → baja por la derecha (→ abajo de derecha a izquierda) |
| 1 | arranca abajo-derecha → sube por la derecha → arriba de derecha a izquierda → baja por la izquierda (→ abajo de izquierda a derecha) |

Otras ubicaciones: 2 arriba, 3 abajo, 4 izquierda, 5 derecha, 6 izquierda+derecha, 7 color promedio, 8 promedio
izquierda/derecha.

## Corrección de color (antes de mandar)

1. Calibración: cada canal × (calibración / 255).
2. Orden de cables (`wireMap`): `GRB` significa que el primer byte se interpreta como verde, etc.
3. "Optimización de energía USB": si R+G+B > 255, se divide cada canal por (suma / 255). Exentos: `000b00` y
   `00000100`–`00000105`.

## Protocolo BLE / dongle (no probado)

Casi todos los comandos son de 20 bytes y van dirigidos a una MAC:

```
'R' 'B' 20 seq 0x02 MAC[6] cmd a b c cmd a b c checksum
```

| cmd | Función | a, b, c |
|---|---|---|
| 1 | Encender/apagar | on |
| 2 | Brillo | valor (mín. 5) |
| 3 | Color | r, g, b |
| 4 / 6 | Efecto dinámico / de ritmo | índice |
| 5 | Velocidad | 5..100 |
| 7 | Sensibilidad | 5..100 |
| 8 | Cantidad de LEDs | alto, bajo |
| 9 | Ubicación | (numeración BLE: 0 trasera, 1 arriba, 2 abajo, 3 izq, 4 der, 5 promedio, 6 izq+der) |
| 10 | Bordes | 3 / 4 |
| 11 | Sentido | 0 / 1 |
| 12 | Orden de colores | índice de `RGB, RBG, GRB, GBR, BRG, BGR` |
| 13 | Modo sincronización | on |
| 17 | Abrir URL | 0 |
| 24 | Luz blanca | modo (255 para 1 y 2), valor |

Otros paquetes: `0x00` lista de hijos del dongle (se pide la página 0, se esperan 1000 ms, se pide la página 1;
la respuesta trae registros de 28 bytes desde el byte 10), `0x80` cuadro (`RB len seq 0x80 cols rows cols rows`
+ colores RGB de la grilla), `0x82` información. Con MAC `ff:ff:ff:ff:ff:ff` el dongle lo manda a todas sus luces.

## Teclado y mouse (no probado)

```
'S' 'C' largo seq acción datos... CRC16 (BE)
```

CRC-16 reflejado, polinomio `0x5343`, valor inicial 0, sobre todo lo anterior.

| Acción | Datos |
|---|---|
| `0x80` | Leer UUID (50 bytes desde el 5) |
| `0x82` | Leer código de activación |
| `0x83` | `[0,0,255,255]` apagar · `[0,1,255,255]` encender · `[1,r,g,b]` color · `[2,v,255,255]` brillo · `[3,i,255,255]` efecto |
| `0xFD` | Color único `[r,g,b]` (mouse sincronizado) |

Colores por tecla: primero `55 DC 00 00 00 00 00 00 00`, después reportes de 64 bytes
`55 DD 00 00 (4×n) página(LE16) 00` + `r g b FF` por tecla, de a 14 teclas, sobre una grilla de 21×6 sin las
celdas 1, 17–20, 79–81, 101, 102, 110, 112–116 y 125.

## Luces Bluetooth MELK (Lotus Lamp X)

No son de Robobloq: son controladores Bluetooth LE genéricos que se manejan con la app **Lotus Lamp X**
(`com.szelk.ledlamppro`). Se anuncian con nombres como `MELK-OT21   69` (modelo + dos caracteres de la MAC).
Probado con dos **MELK-OT21** (paneles hexagonales y barras). El protocolo es el del modelo `MELK-OA21` de
[elkbledom](https://github.com/dave-code-ruiz/elkbledom) (`models.json`).

* Lucero se conecta con el Bluetooth de Windows a través de `@stoprocent/noble` (`src/main/devices/transport/bluetooth.js`).
* Servicio `FFF0`; los comandos se escriben **sin respuesta** en `FFF3`. `FFF4` notifica, pero la luz no contesta nada útil.
* La luz acepta **una sola conexión**: si Lotus Lamp X está conectada, Lucero no puede (y al revés).
* Toda la luz toma un solo color (Lucero la trata como un único LED, layout `single`).

| Comando | Bytes |
|---|---|
| Saludo (al conectar, en orden, ~0,5 s entre uno y otro) | `7e 07 83`, `7e 04 04` |
| Prender | `7e 04 04 f0 00 01 ff 00 ef` |
| Apagar | `7e 04 04 00 00 00 ff 00 ef` |
| Color | `7e 00 05 03 RR GG BB 00 ef` |
| Brillo (`NN` = 0–100; más de 100 se ve igual que 100) | `7e 04 01 NN 01 ff ff 00 ef` |
| Efecto del firmware (sin usar todavía) | `7e 05 03 EE 06 ff ff 00 ef` |
| Poner la hora (**experimental, sin confirmar**) | `7e 07 83 HH MM SS WD ff ef` |
| Guardar un horario (**experimental, sin confirmar**) | `7e 08 82 HH MM 00 T DD ef` |
| Desactivar un horario (**experimental, sin confirmar**) | `7e 08 82 HH MM 00 T 00 ef` |

Al prenderse, la luz vuelve al último color que tenía. Lucero manda como máximo ~16 colores por segundo y sólo
cuando el color cambia.

### Horarios guardados en la luz (experimental)

Nada de esto se probó con una luz real. Lucero sólo lo manda con la opción de **Horarios** prendida.

* `HH MM SS`: hora local, en 24 h. `T`: `0` prender, `1` apagar.
* `WD` (día al poner la hora): `0` domingo … `6` sábado, igual que `Date.getDay()` y que `schedule.js`.
* `DD` (días del horario): bit 0 lunes … bit 5 sábado, bit 6 domingo; bit 7 = activo. **No es la misma numeración que
  `WD`**: la conversión está en `dayMask()` y tiene una prueba por día.

**Qué dice cada fuente**

| Fuente | Hora (`0x83`) | Horario (`0x82`) |
|---|---|---|
| [NeonLight_CLI](https://github.com/Mr-Dey/NeonLight_CLI) (MELK-OA10, app Magic Lantern descompilada) | `HH MM SS WD ff`, 0 = domingo | `HH MM SS T DD`, bit 0 = lunes, bit 6 = domingo, bit 7 = activo |
| [bledom 0.0.9](https://pypi.org/project/bledom/) (ELK-BLEDOM; `device.py`) | `HH MM SS WD 00`, 1 = lunes … 7 = domingo | `HH MM 00 T DD`, bit 1 = lunes … bit 7 = domingo, y el bit 7 **también** es activo |
| [Lotus Lantern](https://github.com/bejiihiu/lotus-lantern/blob/main/docs/PROTOCOL.md) (clones ELK, otra app) | `ts0 ts1 ts2 weeks ff` | `ts0 ts1 ts2 modo weeks`; la hora es un número de 24 bits que empieza por el byte más bajo, y el modo lleva el bit alto prendido |

**Variante elegida: la de NeonLight_CLI.** Es la única fuente de la familia MELK y sale del código de una app oficial.
`bledom` coincide en la hora y en `T`. Sus días corren un bit, pero así el domingo y "activo" son el mismo bit: no se
podrían distinguir, y parece un error. Al poner la hora sólo difiere el domingo (0 o 7). Lotus Lantern no habla de MELK
ni explica cómo arma ese número. Tampoco NeonLight_CLI dice haber probado los horarios con una luz.

De NeonLight_CLI se leyó el README, no el código (`lightctl.py` no se pudo abrir al hacer esto).

**Qué no se sabe**

* **Cuántos horarios guarda la luz.** El comando no lleva número de horario. NeonLight_CLI maneja uno de prender y uno
  de apagar; Lucero también, y antes de reemplazar uno desactiva el anterior, por si la luz los acumula. Si la luz
  guardara uno solo en total, el segundo pisaría al primero.
* **Si se puede leer lo guardado.** NeonLight_CLI consulta con `ff ff ff` en el lugar de la hora y lee `FFF3`. Lucero no
  lo usa: muestra lo que mandó, no lo que la luz tiene. Por eso una hora inválida da error y no se recorta a `ff`.
* **Si la hora sobrevive a un corte de luz**, cuánto se atrasa y si el saludo `7e 07 83` (sin hora) la toca. Por eso,
  con la opción prendida, Lucero la pone en cada conexión y antes de cada horario.
* **Borrar**: no hay un comando propio. Se manda el mismo horario con `DD` = `00` (sin días ni activo), que quiere decir
  "nada" tanto en NeonLight_CLI como en `bledom`.
