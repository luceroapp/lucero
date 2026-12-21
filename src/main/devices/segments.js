// Convierte un cuadro de colores por LED en segmentos [inicio, r, g, b, fin]
// (LEDs numerados desde 1). LEDs vecinos del mismo color se unen en un segmento.

// Límite de segmentos por cuadro: SyncLight nunca manda más de 50, así que es
// lo único comprobado con el firmware. Si querés más detalle, probá subirlo
// (por ejemplo a 64) y fijate que la tira no se trabe.
const MAX_SEGMENTS = 50;

function runs(rgb, count) {
  const segs = [];
  for (let i = 0; i < count; i++) {
    const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2];
    const last = segs[segs.length - 1];
    if (last && last[1] === r && last[2] === g && last[3] === b) last[4] = i + 1;
    else segs.push([i + 1, r, g, b, i + 1]);
  }
  return segs;
}

const len = (s) => s[4] - s[0] + 1;
const dist = (a, b) => Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) + Math.abs(a[3] - b[3]);

// Si hay demasiados segmentos, une los vecinos más parecidos (promediando el color)
// hasta entrar en el límite. Así se pierde el menor detalle posible.
function reduce(segs, max) {
  while (segs.length > max) {
    let best = 0;
    let bestCost = Infinity;
    for (let i = 0; i < segs.length - 1; i++) {
      const cost = dist(segs[i], segs[i + 1]) * Math.min(len(segs[i]), len(segs[i + 1]));
      if (cost < bestCost) {
        bestCost = cost;
        best = i;
      }
    }
    const a = segs[best];
    const b = segs[best + 1];
    const la = len(a), lb = len(b);
    const mix = (k) => Math.round((a[k] * la + b[k] * lb) / (la + lb));
    segs.splice(best, 2, [a[0], mix(1), mix(2), mix(3), b[4]]);
  }
  return segs;
}

function toSegments(rgb, maxSegments = MAX_SEGMENTS) {
  return reduce(runs(rgb, Math.floor(rgb.length / 3)), maxSegments);
}

// Color fijo en los primeros "lamps" LEDs y el resto apagado (como SyncLight).
function solid(r, g, b, lamps) {
  if (lamps > 0 && lamps < 254) return [[1, r, g, b, lamps], [lamps + 1, 0, 0, 0, 254]];
  return [[1, r, g, b, 254]];
}

module.exports = { toSegments, solid, MAX_SEGMENTS };
