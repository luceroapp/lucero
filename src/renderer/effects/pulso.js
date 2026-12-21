// Pulso: un destello en cada golpe de bajo; el color cambia con cada golpe.
export default {
  id: 'pulso',
  name: 'Pulso',
  description: 'Destella con los golpes del bajo',
  type: 'music',
  params: [
    { key: 'mode', name: 'Color', type: 'select', default: 'cycle', options: [
      { value: 'cycle', label: 'Cambia en cada golpe' },
      { value: 'fixed', label: 'Fijo' },
    ] },
    { key: 'color', name: 'Color fijo', type: 'color', default: '#ff00aa' },
    { key: 'glow', name: 'Brillo de fondo con el bajo', type: 'range', min: 0, max: 100, default: 35 },
    { key: 'wave', name: 'Onda desde el centro', type: 'toggle', default: true },
  ],
  render(ctx) {
    const { params: p, audio, state } = ctx;
    if (audio.beat) state.hue = ((state.hue || 0) + 0.13 + Math.random() * 0.1) % 1;
    const color = p.mode === 'fixed' ? ctx.hex(p.color) : ctx.hsv(state.hue || 0, 1, 1);
    const glow = audio.bass * (p.glow / 100) * 0.5;
    for (const led of ctx.leds) {
      let k = audio.pulse;
      if (p.wave) {
        // La onda sale del centro de la tira hacia los extremos mientras el pulso decae.
        const dist = Math.abs(led.u - 0.5) * 2;
        k = audio.pulse * Math.max(0, 1 - Math.abs(dist - (1 - audio.pulse)) * 2.5);
      }
      const v = Math.min(1, k + glow);
      ctx.set(led.index, color[0] * v, color[1] * v, color[2] * v);
    }
  },
};
