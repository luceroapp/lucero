export default {
  id: 'degradado',
  name: 'Degradado',
  description: 'Mezcla de colores fija o girando lentamente',
  params: [
    { key: 'a', name: 'Color 1', type: 'color', default: '#ff4d00' },
    { key: 'b', name: 'Color 2', type: 'color', default: '#a100ff' },
    { key: 'c', name: 'Color 3', type: 'color', default: '#00c8ff' },
    { key: 'three', name: 'Usar 3 colores', type: 'toggle', default: false },
    {
      key: 'mode', name: 'Dirección', type: 'select', default: 'strip',
      options: [
        { value: 'strip', label: 'A lo largo de las luces' },
        { value: 'horizontal', label: 'Izquierda → derecha' },
        { value: 'vertical', label: 'Arriba → abajo' },
      ],
    },
    { key: 'speed', name: 'Movimiento', type: 'range', min: 0, max: 100, default: 10 },
  ],
  render(ctx) {
    const { params: p, time } = ctx;
    const stops = p.three ? [ctx.hex(p.a), ctx.hex(p.b), ctx.hex(p.c)] : [ctx.hex(p.a), ctx.hex(p.b)];
    const shift = time * p.speed * 0.004;
    for (const led of ctx.leds) {
      let t = p.mode === 'horizontal' ? led.x : p.mode === 'vertical' ? led.y : led.u;
      // Ida y vuelta (0 -> 1 -> 0) para que el degradado cierre sin saltos al moverse.
      t = (t + shift) % 1;
      t = 1 - Math.abs(1 - 2 * t);
      const x = t * (stops.length - 1);
      const i = Math.min(stops.length - 2, Math.floor(x));
      const [r, g, b] = ctx.mix(stops[i], stops[i + 1], x - i);
      ctx.set(led.index, r, g, b);
    }
  },
};
