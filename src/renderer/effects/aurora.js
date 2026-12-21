export default {
  id: 'aurora',
  name: 'Aurora',
  description: 'Cortinas de luz verdes, azules y violetas que fluyen',
  params: [
    { key: 'speed', name: 'Velocidad', type: 'range', min: 1, max: 100, default: 30 },
    { key: 'hue', name: 'Tono', type: 'range', min: 0, max: 360, default: 150 },
    { key: 'spread', name: 'Variedad de color', type: 'range', min: 0, max: 100, default: 55 },
  ],
  render(ctx) {
    const { params: p, time } = ctx;
    const t = time * (0.05 + p.speed * 0.006);
    for (const led of ctx.leds) {
      const a = ctx.noise(led.u * 4 + t, t * 0.7);
      const b = ctx.noise(led.u * 9 - t * 1.3, 7.1);
      const hue = p.hue / 360 + (a - 0.5) * (p.spread / 100) * 0.8;
      const v = Math.pow(Math.max(0, b * 1.4 - 0.25), 1.6);
      const [r, g, bl] = ctx.hsv(hue, 0.85, Math.min(1, v));
      ctx.set(led.index, r, g, bl);
    }
  },
};
