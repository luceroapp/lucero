// Utilidades de color. Los colores son [r, g, b] con valores 0..255.

export function hexToRgb(hex) {
  const h = String(hex || '#000000').replace('#', '');
  return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0];
}

export function rgbToHex(r, g, b) {
  const x = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${x(r)}${x(g)}${x(b)}`;
}

// h: 0..1 (vuelta completa), s y v: 0..1
export function hsv(h, s = 1, v = 1) {
  h = ((h % 1) + 1) % 1;
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
  return [r * 255, g * 255, b * 255];
}

export function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

// Multiplica la saturación (en HSL) por k.
export function saturate(r, g, b, k) {
  if (k === 1) return [r, g, b];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [r, g, b];
  // Escalar la distancia de cada canal a la luminosidad conserva tono y luminosidad.
  let s = k;
  const room = Math.min(...[r, g, b].map((c) => (c > l ? (255 - l) / (c - l || 1) : l / (l - c || 1))));
  if (s > room) s = room;
  return [l + (r - l) * s, l + (g - l) * s, l + (b - l) * s];
}

// Ruido suave (value noise) para efectos orgánicos. Devuelve 0..1.
const PERM = Array.from({ length: 512 }, (_, i) => {
  const x = Math.sin((i % 256) * 12.9898) * 43758.5453;
  return x - Math.floor(x);
});
const fade = (t) => t * t * (3 - 2 * t);
export function noise(x, y = 0) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const v = (a, b) => PERM[((a & 255) + PERM[b & 255] * 255) & 511];
  const top = v(xi, yi) + (v(xi + 1, yi) - v(xi, yi)) * fade(xf);
  const bot = v(xi, yi + 1) + (v(xi + 1, yi + 1) - v(xi, yi + 1)) * fade(xf);
  return top + (bot - top) * fade(yf);
}
