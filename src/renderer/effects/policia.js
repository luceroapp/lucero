export default {
  id: 'policia',
  name: 'Sirena',
  description: 'Destellos alternados entre dos colores (izquierda / derecha)',
  params: [
    { key: 'colorA', name: 'Color izquierdo', type: 'color', default: '#ff0010' },
    { key: 'colorB', name: 'Color derecho', type: 'color', default: '#0030ff' },
    { key: 'speed', name: 'Velocidad', type: 'range', min: 1, max: 100, default: 55 },
  ],
  render(ctx) {
    const { params: p, time } = ctx;
    const cycle = (time * (0.3 + p.speed * 0.025)) % 1;
    // Dos destellos rápidos de un lado y dos del otro.
    const flash = (t) => (t % 0.25 < 0.12 ? 1 : 0);
    const leftOn = cycle < 0.5 ? flash(cycle) : 0;
    const rightOn = cycle >= 0.5 ? flash(cycle - 0.5) : 0;
    const a = ctx.hex(p.colorA);
    const b = ctx.hex(p.colorB);
    for (const led of ctx.leds) {
      const k = led.x < 0.5 ? leftOn : rightOn;
      const c = led.x < 0.5 ? a : b;
      ctx.set(led.index, c[0] * k, c[1] * k, c[2] * k);
    }
  },
};
