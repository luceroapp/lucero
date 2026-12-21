// Geometría de los LEDs. Cada LED tiene:
//   index  posición en la tira (0 = primer LED desde el controlador)
//   x, y   dónde está, en coordenadas de pantalla normalizadas (0..1)
//   u      posición a lo largo de la tira (0..1)
//   edge   'left' | 'top' | 'right' | 'bottom' | 'center' (para dibujar)
//   rect   [x0, y0, x1, y1] zona de la pantalla que le da el color al sincronizar
// Los efectos usan x/y/u; la sincronización con la pantalla usa rect.

import { productById, piecesCenter, wallToScreen } from './products.js';

const KEYBOARD = { cols: 21, rows: 6, skip: [1, 17, 18, 19, 20, 79, 80, 81, 101, 102, 110, 112, 113, 114, 115, 116, 125] };

// Recorre un borde y agrega "n" LEDs. from/to: 0..1 a lo largo del borde.
function edge(leds, side, n, from, to, depth) {
  for (let k = 0; k < n; k++) {
    const a = from + ((to - from) * k) / n;
    const b = from + ((to - from) * (k + 1)) / n;
    const c = (a + b) / 2;
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    let led;
    if (side === 'left') led = { x: 0, y: c, rect: [0, lo, depth, hi] };
    else if (side === 'right') led = { x: 1, y: c, rect: [1 - depth, lo, 1, hi] };
    else if (side === 'top') led = { x: c, y: 0, rect: [lo, 0, hi, depth] };
    else led = { x: c, y: 1, rect: [lo, 1 - depth, hi, 1] };
    led.edge = side;
    leds.push(led);
  }
}

// Tira detrás del monitor (ubicación 1). Igual que SyncLight:
//   dirección 0: arranca abajo-izquierda, sube, cruza arriba de izq. a der., baja por la derecha (y abajo de der. a izq.)
//   dirección 1: arranca abajo-derecha, sube, cruza arriba de der. a izq., baja por la izquierda (y abajo de izq. a der.)
function backStrip(leds, counts, edges, direction, depth) {
  const { left, top, right, bottom } = counts;
  if (direction === 1) {
    edge(leds, 'right', right, 1, 0, depth);
    edge(leds, 'top', top, 1, 0, depth);
    edge(leds, 'left', left, 0, 1, depth);
    if (edges === 4) edge(leds, 'bottom', bottom, 0, 1, depth);
  } else {
    edge(leds, 'left', left, 1, 0, depth);
    edge(leds, 'top', top, 0, 1, depth);
    edge(leds, 'right', right, 0, 1, depth);
    if (edges === 4) edge(leds, 'bottom', bottom, 1, 0, depth);
  }
}

function stripLayout(dev, depth) {
  const cfg = dev.config;
  const n = Math.max(0, cfg.lampsAmount || dev.info.lampsAmount || 0);
  const { location = 1, edges = 3, direction = 0 } = cfg.layout || {};
  const rev = direction === 1;
  const leds = [];
  const half = Math.floor(n / 2);
  switch (location) {
    case 2: edge(leds, 'top', n, rev ? 1 : 0, rev ? 0 : 1, depth); break;
    case 3: edge(leds, 'bottom', n, rev ? 1 : 0, rev ? 0 : 1, depth); break;
    case 4: edge(leds, 'left', n, rev ? 0 : 1, rev ? 1 : 0, depth); break;
    case 5: edge(leds, 'right', n, rev ? 0 : 1, rev ? 1 : 0, depth); break;
    case 6:
      edge(leds, rev ? 'right' : 'left', half, 1, 0, depth);
      edge(leds, rev ? 'left' : 'right', n - half, 1, 0, depth);
      break;
    case 7:
      for (let i = 0; i < n; i++) leds.push({ x: (i + 0.5) / n, y: 1, edge: 'bottom', rect: [0, 0, 1, 1] });
      break;
    case 8:
      for (let i = 0; i < n; i++) {
        const leftSide = (i < half) !== rev;
        leds.push({ x: (i + 0.5) / n, y: 1, edge: 'bottom', rect: leftSide ? [0, 0, 0.5, 1] : [0.5, 0, 1, 1] });
      }
      break;
    default: {
      const counts = cfg.layout?.auto === false && cfg.layout.counts ? cfg.layout.counts : dev.autoCounts;
      backStrip(leds, counts || { left: 0, top: n, right: 0, bottom: 0 }, edges, direction, depth);
    }
  }
  return { kind: 'strip', leds };
}

// Grilla de los dispositivos BLE: bordes de una grilla cols x rows + el promedio.
// Misma tabla que SyncLight (por relación de aspecto redondeada a 1 decimal).
const GRIDS = {
  1.7: [16, 9], 0.5: [9, 16], 1.6: [8, 5], 0.6: [5, 8], 1.5: [8, 5],
  1.3: [4, 3], 1.2: [10, 8], 2.3: [16, 9], 3.5: [16, 9],
};
export function gridSize(aspect) {
  const [cols, rows] = GRIDS[Math.floor(aspect * 10) / 10] || [6, 4];
  return { cols, rows };
}

function gridLayout(aspect) {
  const { cols, rows } = gridSize(aspect);
  const leds = [];
  const cell = (c, r, side) => {
    const x0 = c / cols, y0 = r / rows;
    leds.push({ x: (c + 0.5) / cols, y: (r + 0.5) / rows, edge: side, rect: [x0, y0, x0 + 1 / cols, y0 + 1 / rows] });
  };
  for (let r = rows - 1; r >= 0; r--) cell(0, r, 'left');
  for (let c = 0; c < cols; c++) cell(c, 0, 'top');
  for (let r = 0; r < rows; r++) cell(cols - 1, r, 'right');
  for (let c = cols - 1; c >= 0; c--) cell(c, rows - 1, 'bottom');
  leds.push({ x: 0.5, y: 0.5, edge: 'center', rect: [0, 0, 1, 1] });
  return { kind: 'grid', leds, grid: { cols, rows } };
}

function keyboardLayout() {
  const { cols, rows, skip } = KEYBOARD;
  const leds = [];
  for (let i = 0; i < cols * rows; i++) {
    if (skip.includes(i)) continue;
    const c = i % cols, r = Math.floor(i / cols);
    leds.push({ x: (c + 0.5) / cols, y: (r + 0.5) / rows, edge: 'center', rect: [c / cols, r / rows, (c + 1) / cols, (r + 1) / rows] });
  }
  return { kind: 'keyboard', leds };
}

// Luz de un solo color. Si está ubicada en Mi setup, su LED queda en el punto de la pantalla
// más cercano a donde está en la pared, y toma el color de esa zona (no de toda la pantalla).
// monitor: { width, height } en mm (ver monitorSizeMm).
function singleLayout(dev, depth, monitor) {
  const product = productById(dev.config?.product?.id);
  const center = monitor && piecesCenter(product, dev.config?.setup?.pieces);
  if (!center) return { kind: 'single', leds: [{ x: 0.5, y: 0.5, edge: 'center', rect: [0, 0, 1, 1] }] };
  const [x, y] = wallToScreen(center, monitor);
  // La zona que se mira es un poco más grande que en la tira: la luz ilumina una parte de la pared.
  const r = Math.max(0.12, Math.min(0.5, depth * 1.6));
  const clamp = (v) => Math.max(0, Math.min(1, v));
  const side = x <= 0 ? 'left' : x >= 1 ? 'right' : y <= 0 ? 'top' : y >= 1 ? 'bottom' : 'center';
  return {
    kind: 'single',
    placed: true,
    // wall: dónde está en la pared (mm), para las reacciones que salen del monitor como una onda.
    leds: [{ x, y, edge: side, wall: center, rect: [clamp(x - r), clamp(y - r), clamp(x + r), clamp(y + r)] }],
  };
}

export function buildLayout(dev, aspect = 16 / 9, monitor = null) {
  const depth = Math.max(0.02, Math.min(0.5, dev.config?.screen?.depth ?? 0.15));
  let layout;
  if (dev.caps.layout === 'grid') layout = gridLayout(aspect);
  else if (dev.caps.layout === 'keyboard') layout = keyboardLayout();
  else if (dev.caps.layout === 'single') layout = singleLayout(dev, depth, monitor);
  else layout = stripLayout(dev, depth);
  const n = layout.leds.length;
  layout.leds.forEach((led, i) => {
    led.index = i;
    // Una luz ubicada en la pared usa su posición horizontal, así los efectos que recorren
    // "a lo largo" (arcoíris, aurora...) la pintan según dónde está.
    led.u = n > 1 ? i / (n - 1) : layout.placed ? led.x : 0;
  });
  return layout;
}
