// Catálogo de productos (extraído de SyncLight). Cada entrada:
//   id: ID que reporta el firmware, name: nombre, whiteColor: tiene LED blanco,
//   monitorSizes: { pulgadas: [LEDs horizontales, LEDs verticales] }
const list = require('./catalog.json');

const byId = new Map(list.map((p) => [p.id, p]));

function product(id) {
  return byId.get(id) || null;
}

// LEDs por borde para una tira trasera de monitor.
//   edges: 3 (izq + arriba + der) o 4 (+ abajo)
//   aspect: ancho/alto de la pantalla (para productos sin tabla de tamaños)
function edgeCounts({ id, displaySize, lamps, edges = 3, aspect = 16 / 9 }) {
  const p = product(id);
  let h;
  let v;
  if (p && p.monitorSizes) {
    const sizes = p.monitorSizes;
    [h, v] = sizes[displaySize] || sizes[24] || Object.values(sizes)[0];
  } else {
    h = edges === 3 ? (lamps * aspect) / (aspect + 2) : (lamps * aspect) / (2 * (1 + aspect));
    v = h / aspect;
  }
  const total = edges === 4 ? 2 * h + 2 * v : h + 2 * v;
  // Si la cantidad real de LEDs no coincide con la tabla, se reparte en proporción.
  if (lamps > 0 && total !== lamps) {
    const k = lamps / total;
    h *= k;
    v *= k;
  }
  v = Math.max(0, Math.round(v));
  const rest = lamps - 2 * v;
  const top = edges === 4 ? Math.ceil(rest / 2) : rest;
  const bottom = edges === 4 ? rest - top : 0;
  return { left: v, top: Math.max(0, top), right: v, bottom: Math.max(0, bottom) };
}

module.exports = { list, product, edgeCounts };
