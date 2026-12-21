# Prueba de escenas y colores con el celular: qué hay que instalar

## Para qué es

Las luces Bluetooth (hexágonos y barras) se manejan con la app **Lotus Lamp X** del celular. Esa app tiene
escenas, efectos y horarios que Lucero todavía no sabe hacer. Queremos ver **qué comandos le manda la app
a las luces** con cada escena, para copiarlos en Lucero. También queremos saber cuántas zonas de color
maneja cada hexágono.

La app no funciona en la compu: los emuladores de Android no usan el Bluetooth real. Por eso la idea es
usarla **en el celular, manejado desde la compu por el cable USB**:

1. Claude ve la pantalla del celular y toca los botones de Lotus Lamp X desde la compu.
2. El propio Android graba lo que la app le manda a las luces (lo trae Android de fábrica, para desarrolladores).
3. Alguien mira las luces y cuenta qué se ve, por ejemplo: "cada hexágono tiene 3 colores".
4. Además, se copia a la compu la Lotus Lamp X que ya está instalada en el celular y se lee su código, que
   tiene las listas de escenas y efectos.

## Qué hay que instalar en la compu

| Programa | Para qué | De dónde | Tamaño | ¿Se instala? |
|---|---|---|---|---|
| **Android Platform-Tools** (`adb`) | Hablar con el celular por USB: ver la pantalla, tocar, bajar la grabación. **Es lo único imprescindible.** | Google (developer.android.com/tools/releases/platform-tools) | ~15 MB | No: es un .zip que se descomprime en una carpeta. |
| **Driver USB de Google** | Que Windows reconozca el Pixel en modo depuración. Muchas veces Windows lo pone solo. | Google (developer.android.com/studio/run/win-usb) | ~10 MB | Sí, pero sólo si Windows no lo pone solo. |
| **jadx** (opcional) | Leer por dentro la app copiada del celular, para sacar las listas de escenas. | GitHub (github.com/skylot/jadx), código abierto | ~100 MB con Java incluido | No: .zip que se descomprime. |
| **scrcpy** (opcional) | Ver la pantalla del celular en vivo en la compu. Es cómodo pero no hace falta: sin esto, Claude saca capturas. | GitHub (github.com/Genymobile/scrcpy), código abierto | ~40 MB | No: .zip que se descomprime. |

- La compu ya tiene **Android Studio**, que puede traer `adb`, pero no lo encontré en la carpeta de siempre.
  Si está en otro lado, no hace falta bajar nada para ese punto.
- Todo se descarga sólo de la página oficial de cada programa, y Claude pide permiso antes de cada descarga.
- Al terminar se puede borrar todo: son carpetas sueltas, salvo el driver.

## Qué hay que tocar en el celular (Pixel)

No se instala nada en el celular.

1. Prender las **Opciones de desarrollador**: *Ajustes → Acerca del teléfono → tocar 7 veces "Número de compilación"*.
2. En *Ajustes → Sistema → Opciones de desarrollador*, prender:
   - **Depuración por USB**.
   - **Registro de búsqueda de HCI de Bluetooth** (es la grabación del Bluetooth). Después de prenderlo,
     apagar y prender el Bluetooth.
3. Conectar el celular por USB y aceptar el aviso **"¿Permitir depuración por USB?"**.

Al terminar se apagan las dos opciones y listo.

## Cómo sería la sesión

- Hay que **cerrar Lucero** (*Salir* desde la bandeja), porque las luces aceptan una sola conexión y la
  tiene que tener el celular.
- El celular tiene que estar cerca de las luces, enchufado a la compu.
- Alguien mira las luces y cuenta qué pasa. Unos 30 a 60 minutos para recorrer escenas, efectos y horarios.
- Después se vuelve a abrir Lucero con **Lucero.lnk**.

## A tener en cuenta

- La grabación de Bluetooth registra todo el Bluetooth del celular durante la prueba, por ejemplo unos
  auriculares si están conectados. Conviene desconectarlos. Sólo se usa la parte de las luces y el archivo
  se borra al terminar.
- Con la depuración por USB prendida, la compu conectada puede manejar el celular. Por eso se apaga al terminar.
- No se modifica ni la app del celular ni las luces: sólo se mira y se graba.
