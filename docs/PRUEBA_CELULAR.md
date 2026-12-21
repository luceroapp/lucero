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
   - **Registro de búsqueda de HCI de Bluetooth** (es la grabación del Bluetooth). Si deja elegir, va la opción
     completa (*Habilitado*), no la filtrada, que recorta los comandos. Después de prenderlo, **apagar y prender
     el Bluetooth**: sin eso no graba.
3. Conectar el celular por USB y aceptar el aviso **"¿Permitir depuración por USB?"**.

Al terminar se apagan las dos opciones y listo.

### Si es un Xiaomi (Redmi Note 8, con MIUI)

Los pasos son los mismos, pero cambian los menús:

- **Opciones de desarrollador**: *Ajustes → Acerca del teléfono → tocar 7 veces "Versión de MIUI"*. Después aparecen en
  *Ajustes → Ajustes adicionales → Opciones de desarrollador*.
- Para tocar la pantalla desde la compu, MIUI pide además **Depuración USB (Ajustes de seguridad)**. No hace falta si
  alguien toca las escenas a mano, que es lo más simple.
- No encontramos confirmado en qué carpeta guarda la grabación este modelo. Por eso conviene hacer primero una
  **prueba corta**: tocar 2 o 3 escenas, sacar el archivo, leerlo y recién después recorrer todo.

## Cómo sería la sesión

- Hay que **cerrar Lucero** (*Salir* desde la bandeja), porque las luces aceptan una sola conexión y la
  tiene que tener el celular.
- El celular tiene que estar cerca de las luces, enchufado a la compu.
- Alguien mira las luces y cuenta qué pasa. Unos 30 a 60 minutos para recorrer escenas, efectos y horarios.
- Después se vuelve a abrir Lucero con **Lucero.lnk**.

## Anotar qué se toca y cuándo

El programa `tools/escenas-celular.js` anota la hora de cada cosa que se toca y después la cruza con la grabación.
Se corre en la carpeta del proyecto y sólo necesita Node.

1. Abrir Lotus Lamp X **después** de prender el registro y reiniciar el Bluetooth, así queda grabado el nombre de la luz.
2. Comparar el reloj del celular con el de la compu. En PowerShell:

   ```powershell
   adb shell date +%H:%M:%S; Get-Date -Format HH:mm:ss
   ```

   Si no dan lo mismo, anotar la diferencia (ver `--desfase` más abajo).
3. Dejar corriendo las marcas:

   ```powershell
   node tools/escenas-celular.js marcar marcas.txt
   ```

4. Para cada escena o efecto: escribir el nombre **tal como figura en la app**, apretar Enter y **recién después**
   tocarlo en el celular. Esperar unos segundos antes del siguiente. Se termina con Ctrl+C.

`marcas.txt` también se puede escribir o corregir a mano, con una línea por marca: `HH:MM:SS nombre`.

## Sacar la grabación del celular

1. Al terminar, con el celular todavía conectado:

   ```powershell
   adb bugreport informe.zip
   ```

   Tarda unos minutos. En un Pixel sin modificar es la forma de sacar el archivo.
2. Abrir `informe.zip` y copiar sólo lo que haya en `FS\data\misc\bluetooth\logs\`: `btsnoop_hci.log` y, si está,
   `btsnoop_hci.log.last`. Android empieza otro archivo cuando la grabación es larga, y el `.last` es la parte
   anterior. En otros celulares la carpeta puede cambiar: buscar `btsnoop` dentro del .zip.
3. Borrar `informe.zip`. Trae mucha información del celular que no hace falta: **no compartirlo ni subirlo a ningún lado**.

## Leer la grabación

```powershell
node tools/escenas-celular.js leer btsnoop_hci.log --marcas marcas.txt
```

Si también está el `.last`, se pasan los dos: `leer btsnoop_hci.log.last btsnoop_hci.log --marcas marcas.txt`.

Debajo de cada marca aparecen los comandos que mandó la app hasta la marca siguiente: hora, segundos desde la marca,
luz, bytes y significado. Este ejemplo es inventado:

```
== 20:00:10.000  nombre que se anotó
  20:00:10.500    +0.5 s  MELK-OT21   69  7e 05 31 05 07 ff ff 01 ef  Escena número 5 (0x05) [sin confirmar]
  20:00:11.200    +1.2 s  MELK-OT21   69  7e 09 99 01 02 03 04 00 ef  *** DESCONOCIDO ***
```

- **[confirmado]**: ya lo probamos con la luz real.
- **[sin confirmar]**: el significado sale de otros proyectos (`docs/FUNCIONES_MELK.md`) y puede estar mal.
- **DESCONOCIDO**: no coincide exactamente con nada documentado. Al final se listan todos juntos, sin repetir.

| Si pasa esto | Qué hacer |
|---|---|
| Los comandos aparecen bajo la marca equivocada | Correr las marcas con `--desfase`. Si el celular está 2 segundos adelantado respecto de la compu, `--desfase 2`; si está atrasado, `--desfase -2`. |
| "No se encontró ninguna luz MELK" | Si sugiere `--luz …`, repetir el comando agregándolo. Si no sugiere nada, la grabación no tiene a las luces: repetir la prueba. |
| "Hay paquetes recortados" | El registro no estaba en la opción completa. Cambiarla, reiniciar el Bluetooth y repetir. |

De los demás dispositivos el programa no muestra contenido, nombre ni dirección: sólo cuántas conexiones ignoró.
Tampoco guarda nada; `marcar` es lo único que escribe, y sólo en el archivo de marcas.

**Falta probarlo con una grabación real.** Hasta ahora sólo se probó con grabaciones armadas a mano
(`test/escenas-celular.test.js`).

## A tener en cuenta

- La grabación de Bluetooth registra todo el Bluetooth del celular durante la prueba, por ejemplo unos
  auriculares si están conectados. Conviene desconectarlos. Sólo se usa la parte de las luces, y los
  archivos (`informe.zip` y los `btsnoop_hci.log`) se borran al terminar.
- Con la depuración por USB prendida, la compu conectada puede manejar el celular. Por eso se apaga al terminar.
- No se modifica ni la app del celular ni las luces: sólo se mira y se graba.
