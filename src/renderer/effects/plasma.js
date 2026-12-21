export default {
  id: 'plasma',
  name: 'Plasma',
  description: 'Ondas de color psicodélicas que se cruzan',
  params: [
    { key: 'speed', name: 'Velocidad', type: 'range', min: 1, max: 100, default: 30 },
    { key: 'scale', name: 'Tamaño de las ondas', type: 'range', min: 1, max: 100, default: 40 },
    { key: 'brightness', name: 'Intensidad', type: 'range', min: 10, max: 100, default: 100 },
  ],
  render(ctx) {
    const { params: p, time } = ctx;
    const t = time * (0.1 + p.speed * 0.02);
    const s = 2 + (100 - p.scale) * 0.12;
    for (const led of ctx.leds) {
      const x = led.x * s;
      const y = led.y * s;
      const v =
        Math.sin(x + t) +
        Math.sin((y + t) * 0.8) +
        Math.sin((x + y + t) * 0.6) +
        Math.sin(Math.hypot(x - s / 2, y - s / 2) * 1.3 - t);
      const [r, g, b] = ctx.hsv(v / 8 + t * 0.05, 1, p.brightness / 100);
      ctx.set(led.index, r, g, b);
    }
  },
};
