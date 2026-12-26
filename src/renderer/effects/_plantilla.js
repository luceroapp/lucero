// PLANTILLA PARA CREAR UN EFECTO NUEVO
// 1. Copiá este archivo con otro nombre, sin el "_" adelante (por ejemplo "mi-efecto.js").
// 2. Cambiá id, name y la función render().
// 3. En Lucero apretá Ctrl+R (o reiniciá la app) y aparece en "Efectos" (o en "Música" si type es 'music').
//
// render(ctx) se llama ~30 veces por segundo. Lo que tenés en ctx:
//   ctx.time      segundos desde que arrancó la app
//   ctx.dt        segundos desde el cuadro anterior
//   ctx.count     cantidad de LEDs
//   ctx.leds[i]   { index, x, y, u, edge }
//                   x, y: posición en la pantalla (0..1; y = 0 arriba, y = 1 abajo)
//                   u: posición a lo largo de la tira (0 = primer LED, 1 = último)
//                   edge: 'left' | 'top' | 'right' | 'bottom' | 'center'
//   ctx.params    valores de los parámetros declarados abajo
//   ctx.state     objeto libre para guardar cosas entre cuadros
//   ctx.audio     { level, bass, mid, treble, spectrum[32], beat, pulse, peak } (0..1)
//
// Para pintar (colores 0..255):
//   ctx.set(i, r, g, b)   ctx.add(i, r, g, b)   ctx.get(i)   ctx.fill(r, g, b)
//   ctx.fade(0.9)         oscurece todo (deja estelas). Los colores se conservan entre cuadros.
// Ayudas:
//   ctx.hsv(tono 0..1, saturación 0..1, brillo 0..1) -> [r, g, b]
//   ctx.hex('#ff8800') -> [r, g, b]      ctx.mix(colorA, colorB, t) -> [r, g, b]
//   ctx.noise(x, y) -> 0..1 (ruido suave, para cosas "orgánicas")
//
// Tipos de parámetro: 'range' (min, max, step), 'color', 'toggle', 'select' (options: [{ value, label }])

export default {
  id: 'plantilla',
  name: 'Plantilla',
  description: 'Un punto que da vueltas',
  type: 'ambient', // 'ambient' (pestaña Efectos) o 'music' (pestaña Música)
  params: [
    { key: 'color', name: 'Color', type: 'color', default: '#00ffaa' },
    { key: 'speed', name: 'Velocidad', type: 'range', min: 1, max: 100, default: 40 },
    // Con manyLeds: true, el ajuste no aparece en las luces de un solo color (ctx.count === 1).
  ],

  // Opcional: se llama una vez al elegir el efecto.
  setup(ctx) {
    ctx.state.pos = 0;
  },

  render(ctx) {
    const { params, state } = ctx;
    const [r, g, b] = ctx.hex(params.color);
    state.pos = (state.pos + ctx.dt * params.speed * 0.02) % 1;
    ctx.fade(0.85);
    const i = Math.floor(state.pos * ctx.count);
    ctx.set(i, r, g, b);
  },
};
