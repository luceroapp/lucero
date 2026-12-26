// Espectro: graves en los extremos de la tira, agudos en el medio.
// Luz de un solo color: toma el color de la frecuencia que más suena.
function dominant(ctx) {
  const { params: p, audio, state } = ctx;
  let sum = 0;
  let weighted = 0;
  let top = 0;
  audio.spectrum.forEach((v, i) => {
    const w = v ** 3; // que mande la más fuerte
    sum += w;
    weighted += w * i;
    top = Math.max(top, v);
  });
  const pos = sum > 1e-6 ? weighted / sum / (audio.spectrum.length - 1) : state.pos ?? 0;
  state.pos = state.pos === undefined ? pos : state.pos + (pos - state.pos) * Math.min(1, ctx.dt * 8);
  const brightness = Math.max(p.floor / 100, Math.min(1, top ** 1.8 * 1.3));
  ctx.set(0, ...ctx.hsv((p.hueStart + state.pos * p.hueRange) / 360, 1, brightness));
}

export default {
  id: 'espectro',
  name: 'Espectro',
  description: 'Cada zona de las luces reacciona a una frecuencia distinta',
  type: 'music',
  params: [
    { key: 'hueStart', name: 'Color de los graves', type: 'range', min: 0, max: 360, default: 0 },
    { key: 'hueRange', name: 'Rango de colores', type: 'range', min: 0, max: 360, default: 260 },
    { key: 'floor', name: 'Brillo de fondo', type: 'range', min: 0, max: 40, default: 4 },
    { key: 'mirror', name: 'Espejado (graves en los dos extremos)', type: 'toggle', default: true, manyLeds: true },
  ],
  render(ctx) {
    const { params: p, audio } = ctx;
    const spec = audio.spectrum;
    const bands = spec.length;
    if (ctx.count === 1) return dominant(ctx);
    for (const led of ctx.leds) {
      const pos = p.mirror ? 1 - Math.abs(1 - 2 * led.u) : led.u;
      const f = pos * (bands - 1);
      const i = Math.floor(f);
      const v0 = spec[i] || 0;
      const v1 = spec[Math.min(bands - 1, i + 1)] || 0;
      // Realza los cambios: lo débil casi no se ve, lo fuerte brilla.
      const v = Math.pow(v0 + (v1 - v0) * (f - i), 1.8);
      const brightness = Math.max(p.floor / 100, Math.min(1, v * 1.3));
      const [r, g, b] = ctx.hsv((p.hueStart + pos * p.hueRange) / 360, 1, brightness);
      ctx.set(led.index, r, g, b);
    }
  },
};
