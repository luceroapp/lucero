// Vúmetro: la luz sube desde los dos extremos de la tira según el volumen.
export default {
  id: 'vumetro',
  name: 'Vúmetro',
  description: 'Barra de volumen verde → amarillo → rojo con marca de pico',
  type: 'music',
  params: [
    { key: 'sensitivity', name: 'Sensibilidad', type: 'range', min: 10, max: 100, default: 70 },
    { key: 'low', name: 'Color bajo', type: 'color', default: '#00ff40' },
    { key: 'high', name: 'Color alto', type: 'color', default: '#ff0000' },
    { key: 'peakHold', name: 'Marca de pico', type: 'toggle', default: true },
  ],
  render(ctx) {
    const { params: p, audio, state } = ctx;
    const target = Math.min(1, audio.level * (0.4 + p.sensitivity / 70));
    // Sube rápido, baja despacio.
    state.v = target > (state.v || 0) ? target : state.v * 0.92 + target * 0.08;
    state.peak = Math.max(state.v, (state.peak || 0) - ctx.dt * 0.25);
    const low = ctx.hex(p.low);
    const high = ctx.hex(p.high);
    const mid = [255, 220, 0];
    for (const led of ctx.leds) {
      const d = 1 - Math.abs(1 - 2 * led.u); // 0 en los extremos, 1 en el medio
      let c = [0, 0, 0];
      if (d <= state.v) c = d < 0.6 ? ctx.mix(low, mid, d / 0.6) : ctx.mix(mid, high, (d - 0.6) / 0.4);
      if (p.peakHold && Math.abs(d - state.peak) < 1.2 / ctx.count) c = [255, 255, 255];
      ctx.set(led.index, c[0], c[1], c[2]);
    }
  },
};
