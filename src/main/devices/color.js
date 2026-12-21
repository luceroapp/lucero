// Correcciones que se aplican justo antes de mandar colores al hardware.
const { NO_COMPRESSION_IDS } = require('./constants');

const ORDER = 'RGB';

// "GRB" significa que el primer byte que recibe la tira se interpreta como verde, etc.
function reorder(r, g, b, wireMap) {
  if (!wireMap || wireMap === 'RGB') return [r, g, b];
  const src = [r, g, b];
  return [src[ORDER.indexOf(wireMap[0])], src[ORDER.indexOf(wireMap[1])], src[ORDER.indexOf(wireMap[2])]];
}

// Prepara colores para un dispositivo:
//  1. calibración (multiplica cada canal por cal/255)
//  2. orden de colores del cableado
//  3. "optimización de energía USB": si R+G+B > 255 se escala para que sume 255,
//     así la tira no consume más de lo que da el puerto USB.
function prepare(rgb, { calibration, wireMap, productId, compression }) {
  const cr = (calibration?.r ?? 255) / 255;
  const cg = (calibration?.g ?? 255) / 255;
  const cb = (calibration?.b ?? 255) / 255;
  const compress = compression && !NO_COMPRESSION_IDS.includes(productId);
  const out = new Uint8Array(rgb.length);
  for (let i = 0; i + 2 < rgb.length; i += 3) {
    let [r, g, b] = reorder(Math.floor(rgb[i] * cr), Math.floor(rgb[i + 1] * cg), Math.floor(rgb[i + 2] * cb), wireMap);
    const sum = r + g + b;
    if (compress && sum > 255) {
      const k = sum / 255;
      r = Math.floor(r / k);
      g = Math.floor(g / k);
      b = Math.floor(b / k);
    }
    out[i] = r;
    out[i + 1] = g;
    out[i + 2] = b;
  }
  return out;
}

function hexToRgb(hex) {
  const h = String(hex || '#000000').replace('#', '');
  return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0];
}

module.exports = { prepare, reorder, hexToRgb };
