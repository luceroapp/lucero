// Chispas: el bajo pinta el fondo y los agudos hacen saltar chispas.
export default {
  id: 'chispas',
  name: 'Chispas',
  description: 'Fondo que late con el bajo y chispas con los agudos',
  type: 'music',
  params: [
    { key: 'background', name: 'Color del bajo', type: 'color', default: '#3000ff' },
    { key: 'spark', name: 'Color de las chispas', type: 'color', default: '#ffd27a' },
    { key: 'amount', name: 'Cantidad de chispas', type: 'range', min: 1, max: 100, default: 50 },
  ],
  setup(ctx) {
    ctx.state.sparks = new Float32Array(ctx.count);
  },
  render(ctx) {
    const { params: p, audio, state } = ctx;
    const sparks = state.sparks;
    const bg = ctx.hex(p.background);
    const sp = ctx.hex(p.spark);
    const chance = Math.pow(audio.treble, 2) * (p.amount / 100) * 0.35;
    for (let i = 0; i < ctx.count; i++) {
      sparks[i] *= 0.82;
      if (Math.random() < chance) sparks[i] = 1;
    }
    const base = Math.pow(audio.bass, 1.5);
    for (let i = 0; i < ctx.count; i++) {
      const c = ctx.mix([bg[0] * base, bg[1] * base, bg[2] * base], sp, sparks[i]);
      ctx.set(i, c[0], c[1], c[2]);
    }
  },
};
