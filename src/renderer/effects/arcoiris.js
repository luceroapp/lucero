export default {
  id: 'arcoiris',
  name: 'Arcoíris',
  description: 'Los colores del arcoíris recorren las luces',
  params: [
    { key: 'speed', name: 'Velocidad', type: 'range', min: 0, max: 100, default: 35 },
    { key: 'size', name: 'Repeticiones', type: 'range', min: 0.25, max: 4, step: 0.25, default: 1 },
    { key: 'saturation', name: 'Saturación', type: 'range', min: 0, max: 100, default: 100 },
    { key: 'reverse', name: 'Invertir sentido', type: 'toggle', default: false },
  ],
  render(ctx) {
    const { params: p } = ctx;
    const dir = p.reverse ? -1 : 1;
    const shift = ctx.time * p.speed * 0.006 * dir;
    for (const led of ctx.leds) {
      const [r, g, b] = ctx.hsv(led.u * p.size - shift, p.saturation / 100, 1);
      ctx.set(led.index, r, g, b);
    }
  },
};
