# Funciones de las luces MELK (Lotus Lamp X) para sumar a Lucero

Análisis de lo que hace la app original (Lotus Lamp X, `com.szelk.ledlamppro`) con las luces MELK-OT21
(hexágonos King Star F6 y barras Glide) y de qué comandos Bluetooth hay documentados para eso.

No hay documentación oficial. Los comandos salen de proyectos que los descifraron mirando el tráfico
Bluetooth, y no siempre coinciden entre sí. Antes de usar cada uno lo probamos con tus luces.

## Lo que Lucero ya hace con estas luces

- Prender y apagar, color fijo y brillo (0..100).
- Colores con la pantalla, la música de la compu (no el micrófono de la luz) y los efectos de Lucero.
- Reacciones con los juegos, Mi setup e Identificar.

## Lo que tiene Lotus Lamp X y Lucero no

| Función | Qué hace | Comando (según las fuentes) | Seguridad |
|---|---|---|---|
| **Horario de prendido/apagado** | La luz se prende o apaga sola a una hora, los días que elijas. La guarda la luz: **funciona con la compu apagada**. | `7E 08 82 HH MM SS T DD EF`. T: 0 prender, 1 apagar. DD: bit 0 lunes … bit 6 domingo, bit 7 activo. | Media: las fuentes no coinciden. **Ya está en Lucero como experimental**, falta probarlo. |
| **Poner la hora en la luz** | Necesario para que el horario funcione. | `7E 07 83 HH MM SS DS FF EF`. DS: 0 domingo. | Media: **ya está en Lucero como experimental**. Con la opción apagada sólo va el saludo `7E 07 83`, sin hora. |
| **Temporizador** ("apagar en 30 min") | Cuenta regresiva guardada en la luz. | `7E 07 76 …` (codificación poco clara). | Baja. |
| **Efectos de fábrica** | Saltos, fundidos y respiración, hechos por la propia luz. | Efecto `7E 05 03 EE 06 FF FF 00 EF`; velocidad `7E 04 02 VV FF FF FF 00 EF` (0..100). | Alta: es el mismo comando de efecto que ya tenemos en `docs/PROTOCOLO.md`. Falta la lista de qué número es cada efecto. |
| **Escenas** (28 en la app) | Escenas animadas de muchos colores. Según una fuente, sólo para modelos MELK-OC/**OT**, como los tuyos. | `7E 05 31 NN 07 FF FF 01 EF`. | Media. Es lo que hay que mirar para saber cuántas zonas maneja cada hexágono. |
| **Micrófono de la luz** | La luz baila con el sonido de la pieza, sin la compu. | Prender `7E 04 07 01 FF FF FF 00 EF`; sensibilidad `7E 04 06 NN …`; estilo `7E 05 03 (80+n) 04 FF FF 00 EF`. | Media: en algunas luces no responde. Lucero ya hace música desde la compu. |
| **Orden de colores** (RGB/GRB…) | Corrige si el rojo sale verde. | `7E 06 81 R G B FF 00 EF`. | No hace falta: tus luces ya muestran bien los colores. |
| **Blanco cálido/frío** | Temperatura de color. | `7E 06 05 02 WW CC FF 08 EF`. | Sólo para modelos "CT". Las tuyas son RGB. Se puede imitar con color. |

## Propuesta, en orden

1. **Horarios en Lucero**: "prender a las 19:00 y apagar a las 1:00, de lunes a viernes". Valen para
   *todas* las luces, la tira incluida. Lo hace Lucero, así que necesita la compu prendida. Es seguro y
   no depende de comandos dudosos.
2. **Guardar el horario en la luz MELK**, para que funcione con la compu apagada. Usa los comandos 0x83 y
   0x82. **Hecho como opción experimental, sin probar con una luz real.** Ver abajo cómo probarlo.
3. **Temporizador "apagar en…"**, con el mismo sistema que los horarios.
4. **Efectos de fábrica y escenas**, con velocidad. Para tener la lista de efectos y escenas, y saber si
   pintan zonas distintas en cada hexágono, conviene grabar lo que manda el celular (adb + registro de
   Bluetooth del Pixel) mientras tocás cada uno en Lotus Lamp X.
5. **Micrófono de la luz**: opcional, si responde en tus luces.

## Probar los horarios guardados en la luz

Qué variante se manda y por qué: `docs/PROTOCOLO.md`, "Horarios guardados en la luz".

1. **La hora.** Cerrá Lotus Lamp X. En Lucero, **Horarios**, prendé *Guardar horarios en las luces MELK* y tocá
   *Poner la hora en la luz*. No se tiene que ver nada raro, y el color tiene que seguir cambiando desde Lucero.
2. **Un horario a 2 minutos.** Agregá un horario de *Prender* para dentro de 2 o 3 minutos, con *Todos* los días y sólo
   esa luz. Tocá *Guardar en la luz*. Después **salí de Lucero** desde la bandeja: si queda abierto, la prende él y no
   sabemos quién fue. Dejá la luz apagada pero enchufada y esperá. Si se prende sola, funciona.
3. **Los días.** Repetí el paso 2 con sólo el día de hoy. Si con *Todos* anduvo y así no, los días van corridos.
4. **Borrar.** Guardá otro a 3 minutos, tocá *Borrar de la luz*, salí de Lucero y fijate que no se prenda.
5. **Cuántos guarda** (opcional). Guardá uno de prender a 3 minutos y uno de apagar a 5, y mirá si cumple los dos.

### Si Lucero y la luz disparan lo mismo

- Con Lucero abierto, los dos mandan prender o apagar: repetirlo no cambia nada. Lucero no deja de hacerlo, porque no
  puede saber si la luz cumplió. Si el reloj de la luz está unos segundos corrido y justo la cambiaste a mano, la luz
  puede volver a cambiar.
- Si borrás, apagás o cambiás un horario en Lucero, el de la luz **sigue igual** hasta que lo mandes de nuevo o toques
  *Borrar de la luz*. Si la luz se apaga sola por un horario que Lucero no tiene, Lucero la sigue creyendo prendida.
- Si la luz se prendió sola con la compu apagada, al abrir Lucero vuelve al modo que tenía en Lucero (por ejemplo,
  apagada). Lucero no se entera de lo que hizo la luz.
- Apagar la opción no borra lo guardado: la pantalla lo sigue mostrando para poder borrarlo.

## Fuentes

- [elkbledom (dave-code-ruiz)](https://github.com/dave-code-ruiz/elkbledom): modelos MELK y saludo.
- [Lotus Lantern PROTOCOL.md (bejiihiu)](https://github.com/bejiihiu/lotus-lantern/blob/main/docs/PROTOCOL.md):
  temporizador, cuenta regresiva y micrófono.
- [NeonLight_CLI (Mr-Dey)](https://github.com/Mr-Dey/NeonLight_CLI): horario con días, escenas MELK-OC/OT
  y orden de colores.
- [bledom (PyPI)](https://pypi.org/project/bledom/): hora y horarios de las ELK-BLEDOM, con otra numeración de días.
- [LotusLamp X en App Store](https://apps.apple.com/us/app/lotuslamp-x/id1581552792): música con el
  archivo, el micrófono del celular o el de la luz.
