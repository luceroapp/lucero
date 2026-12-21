export default {
  id: 'destellos',
  name: 'Destellos',
  description: 'Chispas que aparecen al azar sobre un fondo suave',
  params: [
    { key: 'background', name: 'Fondo', type: 'color', default: '#0a0630' },
    { key: 'color', name: 'Chispas', type: 'color', default: '#ffffff' },
    { key: 'rainbow', name: 'Chispas de colores', type: 'toggle', default: true },
    { key: 'density', name: 'Cantidad', type: 'range', min: 1, max: 100, default: 35 },
    { key: 'decay', name: 'Duración', type: 'range', min: 1, max: 100, default: 50 },
  ],
  setup(ctx) {
    ctx.state.sparks = new Float32Array(ctx.count * 3);
  },
  render(ctx) {
    const { params: p, state } = ctx;
    const sparks = state.sparks;
    const keep = 0.8 + (p.decay / 100) * 0.18;
    for (let i = 0; i < sparks.length; i++) sparks[i] *= keep;
    const chance = (p.density / 100) * 0.12 * (ctx.dt * 30);
    for (let i = 0; i < ctx.count; i++) {
      if (Math.random() < chance / 4) {
        const c = p.rainbow ? ctx.hsv(Math.random()) : ctx.hex(p.color);
        sparks[i * 3] = c[0]; sparks[i * 3 + 1] = c[1]; sparks[i * 3 + 2] = c[2];
      }
    }
    const bg = ctx.hex(p.background);
    for (let i = 0; i < ctx.count; i++) {
      ctx.set(i, Math.max(bg[0], sparks[i * 3]), Math.max(bg[1], sparks[i * 3 + 1]), Math.max(bg[2], sparks[i * 3 + 2]));
    }
  },
};
