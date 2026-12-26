// Luz de un solo color: se enciende cuando el cometa pasa por donde está y se apaga con la estela.
function passing(ctx) {
  const { params: p, state } = ctx;
  const { u } = ctx.leds[0];
  const tail = (0.08 + (p.tail / 100) * 0.3) / p.count;
  const sum = [0, 0, 0];
  for (let c = 0; c < p.count; c++) {
    const turn = (state.t + c / p.count) % 1;
    const since = (turn - u + 1) % 1; // cuánto avanzó desde que pasó
    let k = Math.exp(-since / tail) + Math.exp(-(1 - since) / (tail * 0.2));
    if (p.bounce) k = Math.exp(-Math.abs(1 - Math.abs(1 - 2 * ((state.t * 0.5 + c / p.count) % 1)) - u) / (tail * 0.5));
    const col = p.rainbow ? ctx.hsv(state.t * 0.3 + c / p.count) : ctx.hex(p.color);
    for (let i = 0; i < 3; i++) sum[i] += col[i] * k;
  }
  // Si se juntan varios, baja todo parejo para no cambiar el color.
  const over = Math.max(1, Math.max(...sum) / 255);
  ctx.set(0, sum[0] / over, sum[1] / over, sum[2] / over);
}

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
    if (n === 1) return passing(ctx);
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
