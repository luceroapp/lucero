// Fuego: las llamas suben desde abajo (usa la posición "y" de cada LED en la pantalla).
const PALETTE = [
  [0, 0, 0],
  [120, 6, 0],
  [220, 40, 0],
  [255, 110, 0],
  [255, 190, 40],
  [255, 245, 170],
];

function heatColor(h) {
  const x = Math.max(0, Math.min(0.999, h)) * (PALETTE.length - 1);
  const i = Math.floor(x);
  const t = x - i;
  const a = PALETTE[i];
  const b = PALETTE[i + 1];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export default {
  id: 'fuego',
  name: 'Fuego',
  description: 'Llamas que suben por los costados del monitor',
  params: [
    { key: 'speed', name: 'Velocidad', type: 'range', min: 1, max: 100, default: 50 },
    { key: 'height', name: 'Altura de las llamas', type: 'range', min: 10, max: 100, default: 60 },
    { key: 'flicker', name: 'Chispeo', type: 'range', min: 0, max: 100, default: 50 },
  ],
  render(ctx) {
    const { params: p, time } = ctx;
    const t = time * (0.4 + p.speed * 0.03);
    const reach = 0.3 + (p.height / 100) * 1.1;
    for (const led of ctx.leds) {
      // Distancia "hacia arriba" desde la base (y = 1 es abajo).
      const rise = 1 - led.y;
      const turbulence = ctx.noise(led.x * 6 + led.index * 0.37, rise * 3 + t);
      const flick = ctx.noise(led.index * 1.7, t * 3) * (p.flicker / 100) * 0.5;
      const heat = 1.15 - rise / reach + (turbulence - 0.5) * 0.9 - flick;
      const [r, g, b] = heatColor(heat);
      ctx.set(led.index, r, g, b);
    }
  },
};
