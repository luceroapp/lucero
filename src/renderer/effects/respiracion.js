export default {
  id: 'respiracion',
  name: 'Respiración',
  description: 'Sube y baja suavemente, como respirando',
  params: [
    { key: 'color', name: 'Color', type: 'color', default: '#ff2a6d' },
    { key: 'speed', name: 'Velocidad', type: 'range', min: 1, max: 100, default: 25 },
    { key: 'min', name: 'Brillo mínimo', type: 'range', min: 0, max: 80, default: 5 },
    { key: 'cycle', name: 'Cambiar de color en cada respiración', type: 'toggle', default: false },
  ],
  render(ctx) {
    const { params: p, state } = ctx;
    state.phase = (state.phase || 0) + ctx.dt * (0.05 + p.speed * 0.012);
    // Curva tipo "respiración": más tiempo arriba y abajo que en el medio.
    const wave = (1 - Math.cos(state.phase * Math.PI * 2)) / 2;
    const k = p.min / 100 + (1 - p.min / 100) * wave * wave;
    const base = p.cycle ? ctx.hsv(Math.floor(state.phase) * 0.17, 1, 1) : ctx.hex(p.color);
    ctx.fill(base[0] * k, base[1] * k, base[2] * k);
  },
};
