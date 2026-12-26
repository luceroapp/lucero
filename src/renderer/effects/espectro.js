// Espectro: graves en los extremos de la tira, agudos en el medio.
export default {
  id: 'espectro',
  name: 'Espectro',
  description: 'Cada zona de las luces reacciona a una frecuencia distinta',
  type: 'music',
  params: [
    { key: 'hueStart', name: 'Color de los graves', type: 'range', min: 0, max: 360, default: 0 },
    { key: 'hueRange', name: 'Rango de colores', type: 'range', min: 0, max: 360, default: 260 },
    { key: 'floor', name: 'Brillo de fondo', type: 'range', min: 0, max: 40, default: 4 },
    { key: 'mirror', name: 'Espejado (graves en los dos extremos)', type: 'toggle', default: true },
  ],
  render(ctx) {
    const { params: p, audio } = ctx;
    const spec = audio.spectrum;
    const bands = spec.length;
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
