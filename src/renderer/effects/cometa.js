export default {
  id: 'cometa',
  name: 'Cometa',
  description: 'Una o varias luces que dan la vuelta dejando una estela',
  params: [
    { key: 'color', name: 'Color', type: 'color', default: '#36c9ff' },
    { key: 'rainbow', name: 'Color arcoíris', type: 'toggle', default: false },
    { key: 'count', name: 'Cantidad', type: 'range', min: 1, max: 6, default: 2 },
    { key: 'speed', name: 'Velocidad', type: 'range', min: 1, max: 100, default: 45 },
    { key: 'tail', name: 'Estela', type: 'range', min: 1, max: 100, default: 60 },
    { key: 'bounce', name: 'Ida y vuelta', type: 'toggle', default: false },
  ],
  render(ctx) {
    const { params: p, state } = ctx;
    const n = ctx.count;
    if (!n) return;
    state.t = (state.t || 0) + ctx.dt * p.speed * 0.006;
    ctx.fade(0.55 + (p.tail / 100) * 0.42);
    for (let c = 0; c < p.count; c++) {
      let pos = (state.t + c / p.count) % 1;
      if (p.bounce) pos = 1 - Math.abs(1 - 2 * ((state.t * 0.5 + c / p.count) % 1));
      const exact = pos * (n - 1);
      const i = Math.floor(exact);
      const frac = exact - i;
      const col = p.rainbow ? ctx.hsv(state.t * 0.3 + c / p.count) : ctx.hex(p.color);
      // Se reparte entre dos LEDs para que el movimiento sea suave.
      ctx.add(i, col[0] * (1 - frac), col[1] * (1 - frac), col[2] * (1 - frac));
      ctx.add(i + 1, col[0] * frac, col[1] * frac, col[2] * frac);
    }
  },
};
