// Catálogo de formas: qué forma tiene cada producto, cómo encastran sus piezas y dónde
// queda cada luz en la pared (vista "Mi setup").
//
// Todo se mide en milímetros, en "coordenadas de pared": el origen es el centro del
// monitor, x crece hacia la derecha e y hacia abajo. Cada pieza es { x, y, rot } (rot en grados).
//
// Para sumar un producto nuevo alcanza con agregar una entrada a PRODUCTS:
//   kind 'tile': un panel. "sides" (largo de cada lado, en orden) y "turns" (cuánto gira el
//                borde en cada esquina, en grados) arman el polígono; "ports" son los lados con encastre.
//   kind 'bar':  una barra entre dos nodos; "pitch" es la distancia entre los centros de los nodos.
//                "rotStep" es el ángulo entre barras (60° con nodos hexagonales, 90° con nodos cuadrados).
//   kind 'y':    una pieza en Y, tres brazos a 120°; "arm" es el largo de cada brazo (centro a punta).
//                Se unen punta con punta, con los brazos en línea.
//
// Lo que no está en el catálogo se carga desde la app como "Otro producto" (ver CUSTOM_SHAPES).

const HEX_TURNS = [60, 60, 60, 60, 60, 60];

export const PRODUCTS = [
  {
    id: 'kingstar-f6',
    name: 'Hexágonos F6',
    maker: 'King Star',
    model: 'F6-6',
    kind: 'tile',
    // 3 lados largos (con encastre) y 3 cortos, todos los ángulos de 120°.
    sides: [71, 37, 71, 37, 71, 37],
    turns: HEX_TURNS,
    ports: [0, 2, 4],
    depth: 16,
    defaultCount: 6,
    rotStep: 60,
    tested: true,
  },
  {
    id: 'kingstar-glide',
    name: 'Glide (barras)',
    maker: 'King Star',
    model: 'F15-6',
    kind: 'bar',
    pitch: 285, // de centro a centro de nodo (estimado de fotos)
    barWidth: 20,
    nodeSize: 48, // ancho del nodo hexagonal, entre lados opuestos
    depth: 10,
    defaultCount: 6,
    rotStep: 60,
    tested: true,
  },
  {
    id: 'kingstar-f5',
    name: 'Hexágonos finos F5',
    maker: 'King Star',
    model: 'F5-6',
    kind: 'tile',
    sides: [50, 50, 50, 50, 50, 50],
    turns: HEX_TURNS,
    ports: [0, 1, 2, 3, 4, 5],
    depth: 16,
    defaultCount: 6,
    rotStep: 60,
    tested: false,
  },
  {
    id: 'kingstar-f1',
    name: 'Rombos F1',
    maker: 'King Star',
    model: 'F1-6',
    kind: 'tile',
    // Rombo de 60° y 120° (diagonales de 144 y 84 mm).
    sides: [84, 84, 84, 84],
    turns: [120, 60, 120, 60],
    ports: [0, 1, 2, 3],
    depth: 16,
    defaultCount: 6,
    rotStep: 60,
    tested: false,
  },
  {
    id: 'smile-hex',
    name: 'Hexágonos Smile',
    maker: 'Shenzhen Smile',
    model: 'Pack x6',
    kind: 'tile',
    sides: [52, 52, 52, 52, 52, 52],
    turns: HEX_TURNS,
    ports: [0, 1, 2, 3, 4, 5],
    depth: 27,
    defaultCount: 6,
    rotStep: 60,
    // La plaquita tiene dirección (PRE -> NEXT): el orden de las piezas sigue al cableado.
    directional: true,
    tested: false,
  },
];

const BY_ID = new Map(PRODUCTS.map((p) => [p.id, p]));

// ---------- productos propios ("Otro producto") ----------
//
// Para una luz que no está en el catálogo, la persona elige una forma, sus medidas y qué
// lados tienen conector. Se guarda sólo esa descripción (en Ajustes, customProducts) y de
// ahí se arma el producto completo.

const SQUARE_TURNS = [90, 90, 90, 90];
export const CUSTOM_SHAPES = [
  { id: 'hex', label: 'Hexágono regular', a: 'Lado', defA: 50,
    sides: (a) => [a, a, a, a, a, a], turns: HEX_TURNS, rotStep: 60 },
  { id: 'hex2', label: 'Hexágono con lados largos y cortos', a: 'Lado largo', b: 'Lado corto', defA: 71, defB: 37,
    sides: (a, b) => [a, b, a, b, a, b], turns: HEX_TURNS, rotStep: 60 },
  { id: 'triangle', label: 'Triángulo', a: 'Lado', defA: 100,
    sides: (a) => [a, a, a], turns: [120, 120, 120], rotStep: 60 },
  { id: 'square', label: 'Cuadrado', a: 'Lado', defA: 100,
    sides: (a) => [a, a, a, a], turns: SQUARE_TURNS, rotStep: 90 },
  { id: 'rhombus', label: 'Rombo (60° y 120°)', a: 'Lado', defA: 84,
    sides: (a) => [a, a, a, a], turns: [120, 60, 120, 60], rotStep: 60 },
  { id: 'bar', label: 'Barras con nodos a 60°', a: 'Distancia entre nodos (centro a centro)', b: 'Ancho del nodo', defA: 285, defB: 48,
    kind: 'bar', rotStep: 60 },
  { id: 'bar90', label: 'Barras con uniones a 90°', a: 'Distancia entre uniones (centro a centro)', b: 'Ancho de la unión', defA: 300, defB: 30,
    kind: 'bar', rotStep: 90 },
  { id: 'y', label: 'Piezas en Y (tres brazos)', a: 'Largo de cada brazo (del centro a la punta)', b: 'Ancho del brazo', defA: 170, defB: 20,
    kind: 'y', rotStep: 60 },
];

export const customShape = (id) => CUSTOM_SHAPES.find((s) => s.id === id) || null;

const clampMm = (v, def) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 5 && n <= 3000 ? Math.round(n * 10) / 10 : def;
};

// Una descripción guardada -> producto completo (o null si no sirve).
export function buildCustomProduct(spec) {
  const shape = customShape(spec?.shape);
  if (!shape || typeof spec.id !== 'string') return null;
  const a = clampMm(spec.a, shape.defA);
  const b = shape.b ? clampMm(spec.b, shape.defB) : null;
  const base = {
    id: spec.id,
    name: String(spec.name || '').trim() || shape.label,
    maker: String(spec.maker || '').trim() || 'Producto propio',
    model: shape.label,
    shape: shape.id,
    defaultCount: Math.max(1, Math.min(40, Math.round(spec.defaultCount) || 6)),
    rotStep: shape.rotStep,
    directional: Boolean(spec.directional),
    depth: 16,
    tested: false,
    custom: true,
  };
  if (shape.kind === 'bar') {
    return { ...base, kind: 'bar', pitch: a, nodeSize: Math.min(b, a * 0.8), nodeSides: shape.rotStep === 90 ? 4 : 6, barWidth: Math.max(6, Math.min(20, b * 0.4)) };
  }
  if (shape.kind === 'y') return { ...base, kind: 'y', arm: a, barWidth: Math.min(b, a * 0.6) };
  const sides = shape.sides(a, b);
  const ports = [...new Set((Array.isArray(spec.ports) ? spec.ports : sides.map((_, i) => i)).map(Number))]
    .filter((i) => Number.isInteger(i) && i >= 0 && i < sides.length)
    .sort((x, y) => x - y);
  return { ...base, kind: 'tile', sides, turns: shape.turns, ports };
}

// De dónde salen las descripciones guardadas (la app lo conecta con Ajustes).
let customSource = () => [];
let customMemo = { key: null, list: [] };
export function setCustomSource(fn) {
  customSource = typeof fn === 'function' ? fn : () => [];
}

export function customProducts() {
  const specs = customSource() || [];
  const key = JSON.stringify(specs);
  if (customMemo.key !== key) customMemo = { key, list: specs.map(buildCustomProduct).filter(Boolean) };
  return customMemo.list;
}

// Catálogo + productos propios, para las listas de elección.
export function allProducts() {
  return [...PRODUCTS, ...customProducts()];
}

export function productById(id) {
  return BY_ID.get(id) || customProducts().find((p) => p.id === id) || null;
}

// ---------- geometría básica ----------

const rad = (deg) => (deg * Math.PI) / 180;
const norm360 = (deg) => ((deg % 360) + 360) % 360;
// Diferencia de ángulos en -180..180.
const angleDiff = (a, b) => ((((a - b) % 360) + 540) % 360) - 180;

function rotate([x, y], deg) {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  return [x * c - y * s, x * s + y * c];
}

const cache = new Map();

// Vértices del polígono de un panel, centrados en (0, 0), sin girar.
export function localPolygon(product) {
  // La clave incluye las medidas: un producto propio puede editarse sin cambiar de id.
  const key = `${product.id}|${product.sides.join(',')}|${product.turns.join(',')}`;
  if (cache.has(key)) return cache.get(key);
  const pts = [[0, 0]];
  let dir = 0;
  for (let i = 0; i < product.sides.length - 1; i++) {
    const [x, y] = pts[pts.length - 1];
    pts.push([x + product.sides[i] * Math.cos(rad(dir)), y + product.sides[i] * Math.sin(rad(dir))]);
    dir += product.turns[i];
  }
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const out = pts.map(([x, y]) => [x - cx, y - cy]);
  cache.set(key, out);
  return out;
}

// Puntos del polígono de una pieza ya ubicada en la pared.
export function piecePolygon(product, piece) {
  return localPolygon(product).map((p) => {
    const [x, y] = rotate(p, piece.rot || 0);
    return [x + piece.x, y + piece.y];
  });
}

// Extremos (centros de nodo) de una barra.
export function barEnds(product, piece) {
  const [dx, dy] = rotate([product.pitch / 2, 0], piece.rot || 0);
  return [[piece.x - dx, piece.y - dy], [piece.x + dx, piece.y + dy]];
}

// Polígono de un nodo, con un lado mirando a cada barra posible: hexágono (barras a 60°,
// como el Glide) o cuadrado (barras a 90°).
export function nodePolygon(product, [x, y], rot = 0) {
  const n = product.nodeSides || 6;
  const r = product.nodeSize / 2 / Math.cos(Math.PI / n); // radio (centro a esquina)
  const out = [];
  for (let k = 0; k < n; k++) {
    const a = rad(rot + 180 / n + (k * 360) / n);
    out.push([x + r * Math.cos(a), y + r * Math.sin(a)]);
  }
  return out;
}

// Puntas de una pieza en Y: { point, dir } (dir = hacia dónde apunta el brazo, en grados).
// Sin girar, un brazo apunta para arriba y los otros dos abajo a los costados.
export function yTips(product, piece) {
  return [0, 1, 2].map((k) => {
    const dir = norm360((piece.rot || 0) - 90 + k * 120);
    const [dx, dy] = rotate([product.arm, 0], dir);
    return { point: [piece.x + dx, piece.y + dy], dir };
  });
}

// Distancia del centro a un lado (para no encimar piezas).
function inradius(product) {
  if (product.kind === 'bar' || product.kind === 'y') return product.barWidth / 2;
  const poly = localPolygon(product);
  let min = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[(i + 1) % poly.length];
    const len = Math.hypot(bx - ax, by - ay);
    min = Math.min(min, Math.abs(ax * (by - ay) - ay * (bx - ax)) / len);
  }
  return min;
}

// Caja que contiene la pieza: [x0, y0, x1, y1].
export function pieceBounds(product, piece) {
  const half = (product.barWidth || 0) / 2;
  const pts = product.kind === 'bar'
    ? barEnds(product, piece).flatMap((c) => nodePolygon(product, c, piece.rot))
    : product.kind === 'y'
      ? yTips(product, piece).flatMap(({ point: [x, y] }) => [[x - half, y - half], [x + half, y + half]])
      : piecePolygon(product, piece);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

export function pointInPolygon([x, y], poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distToSegment([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// ¿El punto (en mm) cae sobre la pieza? "slack": margen extra en mm (para barras finas).
export function hitPiece(product, piece, point, slack = 0) {
  if (product.kind === 'bar') {
    const [a, b] = barEnds(product, piece);
    return distToSegment(point, a, b) <= product.nodeSize / 2 + slack;
  }
  if (product.kind === 'y') {
    return yTips(product, piece).some((t) => distToSegment(point, [piece.x, piece.y], t.point) <= product.barWidth / 2 + 4 + slack);
  }
  return pointInPolygon(point, piecePolygon(product, piece));
}

// ---------- encastre ----------

// Lados con encastre de un panel ubicado: { a, b, len }.
function portEdges(product, piece) {
  const poly = piecePolygon(product, piece);
  return product.ports.map((i) => {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    return { a, b, len: Math.hypot(b[0] - a[0], b[1] - a[1]), local: i };
  });
}

const overlaps = (product, piece, others) =>
  others.some((o) => Math.hypot(o.piece.x - piece.x, o.piece.y - piece.y) < inradius(product) + inradius(o.product) - 2);

// Busca dónde encastrar "piece" contra las otras piezas (de la misma luz o de otras).
// others: [{ product, piece }]. tolerance: distancia máxima en mm para que enganche.
// Devuelve la pieza corregida o null si no hay nada cerca.
export function snapPiece(product, piece, others, tolerance = 30) {
  let best = null;
  if (product.kind === 'bar') {
    const rot = Math.round(norm360(quantize(piece.rot || 0, product.rotStep, nearestRot('bar', piece, others))) * 100) / 100;
    const placed = { ...piece, rot };
    const mine = barEnds(product, placed);
    for (const o of others) {
      if (o.product.kind !== 'bar') continue;
      for (const end of barEnds(o.product, o.piece)) {
        for (const m of mine) {
          const d = Math.hypot(end[0] - m[0], end[1] - m[1]);
          if (d > tolerance || (best && d >= best.d)) continue;
          const candidate = { ...placed, x: round(placed.x + end[0] - m[0]), y: round(placed.y + end[1] - m[1]) };
          // No encima de otra barra igual.
          const same = others.some((x) => x.product.kind === 'bar' && Math.hypot(x.piece.x - candidate.x, x.piece.y - candidate.y) < 5 && Math.abs(angleDiff(x.piece.rot, rot)) % 180 < 5);
          if (!same) best = { d, piece: candidate };
        }
      }
    }
    return best ? best.piece : null;
  }

  if (product.kind === 'y') {
    // Probamos el giro que tiene y los vecinos de a 60°: dos Y se unen con los brazos en línea.
    const q = quantize(piece.rot || 0, product.rotStep, nearestRot('y', piece, others));
    for (const rot of [q, q - product.rotStep, q + product.rotStep]) {
      const turn = Math.abs(angleDiff(rot, piece.rot || 0));
      if (turn > product.rotStep) continue;
      // La Y se repite cada 120°: 300° es lo mismo que 60°.
      const placed = { ...piece, rot: Math.round((norm360(rot) % 120) * 100) / 100 };
      for (const o of others) {
        if (o.product.kind !== 'y') continue;
        for (const t of yTips(o.product, o.piece)) {
          for (const m of yTips(product, placed)) {
            if (Math.abs(Math.abs(angleDiff(m.dir, t.dir)) - 180) > 1) continue;
            const d = Math.hypot(t.point[0] - m.point[0], t.point[1] - m.point[1]) + turn * 0.3;
            if (d > tolerance || (best && d >= best.d)) continue;
            const candidate = { ...placed, x: round(placed.x + t.point[0] - m.point[0]), y: round(placed.y + t.point[1] - m.point[1]) };
            if (others.some((x) => Math.hypot(x.piece.x - candidate.x, x.piece.y - candidate.y) < 5)) continue;
            best = { d, piece: candidate };
          }
        }
      }
    }
    return best ? best.piece : null;
  }

  const mine = portEdges(product, piece);
  for (const o of others) {
    if (o.product.kind !== 'tile') continue;
    for (const f of portEdges(o.product, o.piece)) {
      for (const e of mine) {
        if (Math.abs(e.len - f.len) > 3) continue;
        // Los lados quedan pegados y en sentido contrario: a de la pieza contra b del otro lado.
        const local = localPolygon(product);
        const la = local[e.local];
        const lb = local[(e.local + 1) % local.length];
        const want = Math.atan2(f.a[1] - f.b[1], f.a[0] - f.b[0]);
        const have = Math.atan2(lb[1] - la[1], lb[0] - la[0]);
        const rot = norm360(((want - have) * 180) / Math.PI);
        if (Math.abs(angleDiff(rot, piece.rot || 0)) > 31) continue;
        const [ax, ay] = rotate(la, rot);
        const candidate = { ...piece, rot: Math.round(rot * 100) / 100, x: round(f.b[0] - ax), y: round(f.b[1] - ay) };
        const em = [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2];
        const fm = [(f.a[0] + f.b[0]) / 2, (f.a[1] + f.b[1]) / 2];
        const d = Math.hypot(em[0] - fm[0], em[1] - fm[1]);
        if (d > tolerance || (best && d >= best.d)) continue;
        if (overlaps(product, candidate, others)) continue;
        best = { d, piece: candidate };
      }
    }
  }
  return best ? best.piece : null;
}

// Arma "count" piezas encastradas, compactas, alrededor de (0, 0).
export function autoArrange(product, count) {
  const n = Math.max(1, Math.min(40, Math.round(count) || 1));
  if (product.kind === 'bar') {
    // Una línea en zigzag suave: 0°, -60°, 0°, 60°... como en la foto de las Glide.
    const pieces = [];
    let end = [0, 0];
    const step = product.rotStep || 60;
    const angles = [0, -step, 0, step];
    for (let i = 0; i < n; i++) {
      const rot = angles[i % angles.length];
      const [dx, dy] = rotate([product.pitch / 2, 0], rot);
      pieces.push({ x: end[0] + dx, y: end[1] + dy, rot });
      end = [end[0] + 2 * dx, end[1] + 2 * dy];
    }
    return center(product, pieces);
  }
  if (product.kind === 'y') {
    // En fila: una Y derecha, una invertida, y así, unidas por los brazos de abajo y de arriba.
    const pieces = [{ x: 0, y: 0, rot: 0 }];
    for (let i = 1; i < n; i++) {
      const prev = pieces[i - 1];
      const [dx, dy] = rotate([2 * product.arm, 0], i % 2 ? 30 : -30);
      pieces.push({ x: prev.x + dx, y: prev.y + dy, rot: i % 2 ? 60 : 0 });
    }
    return center(product, pieces);
  }
  const pieces = [{ x: 0, y: 0, rot: 0 }];
  while (pieces.length < n) {
    const others = pieces.map((piece) => ({ product, piece }));
    let best = null;
    const cx = pieces.reduce((s, p) => s + p.x, 0) / pieces.length;
    const cy = pieces.reduce((s, p) => s + p.y, 0) / pieces.length;
    for (const o of others) {
      for (const f of portEdges(product, o.piece)) {
        for (const local of product.ports) {
          for (let rot = 0; rot < 360; rot += product.rotStep) {
            const probe = { x: 0, y: 0, rot };
            const poly = localPolygon(product);
            const la = rotate(poly[local], rot);
            const lb = rotate(poly[(local + 1) % poly.length], rot);
            // ¿Este lado de la pieza nueva queda justo al revés que el lado f?
            const dirE = Math.atan2(lb[1] - la[1], lb[0] - la[0]);
            const dirF = Math.atan2(f.a[1] - f.b[1], f.a[0] - f.b[0]);
            if (Math.abs(angleDiff((dirE * 180) / Math.PI, (dirF * 180) / Math.PI)) > 1) continue;
            const len = Math.hypot(lb[0] - la[0], lb[1] - la[1]);
            if (Math.abs(len - f.len) > 3) continue;
            probe.x = f.b[0] - la[0];
            probe.y = f.b[1] - la[1];
            if (overlaps(product, probe, others)) continue;
            // Lo más compacto posible, con preferencia a crecer a lo ancho.
            const score = Math.hypot((probe.x - cx) * 0.8, probe.y - cy);
            if (!best || score < best.score - 0.01) best = { score, piece: probe };
          }
        }
      }
    }
    if (!best) break;
    pieces.push(best.piece);
  }
  return center(product, pieces);
}

function center(product, pieces) {
  const [x0, y0, x1, y1] = groupBounds(pieces.map((piece) => ({ product, piece })));
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  return pieces.map((p) => ({ x: round(p.x - cx), y: round(p.y - cy), rot: p.rot }));
}

const round = (v) => Math.round(v * 10) / 10;

// Centro de giro de una luz: el promedio de los centros de sus piezas (no se corre al girar).
export function groupPivot(pieces) {
  if (!pieces.length) return [0, 0];
  return [pieces.reduce((s, p) => s + p.x, 0) / pieces.length, pieces.reduce((s, p) => s + p.y, 0) / pieces.length];
}

// Gira todas las piezas de una luz juntas "deg" grados (cualquier ángulo: hay quien las pega
// chuecas), alrededor de "pivot" (por defecto, el centro del grupo).
export function rotateGroup(product, pieces, deg, pivot = groupPivot(pieces)) {
  if (!pieces.length) return pieces;
  const [cx, cy] = pivot;
  return pieces.map((p) => {
    const [x, y] = rotate([p.x - cx, p.y - cy], deg);
    let rot = norm360((p.rot || 0) + deg);
    if (product.kind === 'y') rot %= 120;
    return { ...p, x: round(cx + x), y: round(cy + y), rot: Math.round(rot * 100) / 100 };
  });
}

// Lleva "rot" al paso de rotStep más cercano, pero contando desde "ref" (el giro de una pieza
// vecina): así una luz girada 7° sigue encastrando a 7°, 67°, 127°...
function quantize(rot, step, ref = 0) {
  return ref + Math.round(angleDiff(rot, ref) / step) * step;
}

// Giro de la pieza del mismo tipo más cercana (o 0 si no hay).
function nearestRot(kind, piece, others) {
  let best = null;
  for (const o of others) {
    if (o.product.kind !== kind) continue;
    const d = Math.hypot(o.piece.x - piece.x, o.piece.y - piece.y);
    if (!best || d < best.d) best = { d, rot: o.piece.rot || 0 };
  }
  return best ? best.rot : 0;
}

export function groupBounds(items) {
  if (!items.length) return [0, 0, 0, 0];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const { product, piece } of items) {
    const [a, b, c, d] = pieceBounds(product, piece);
    x0 = Math.min(x0, a); y0 = Math.min(y0, b); x1 = Math.max(x1, c); y1 = Math.max(y1, d);
  }
  return [x0, y0, x1, y1];
}

// Mueve un grupo de piezas para que su centro quede en (x, y).
export function moveGroup(product, pieces, x, y) {
  const [x0, y0, x1, y1] = groupBounds(pieces.map((piece) => ({ product, piece })));
  const dx = x - (x0 + x1) / 2;
  const dy = y - (y0 + y1) / 2;
  return pieces.map((p) => ({ ...p, x: round(p.x + dx), y: round(p.y + dy) }));
}

// ---------- monitor y pantalla ----------

// Tamaño del área visible del monitor en mm, a partir de las pulgadas (diagonal) y la proporción.
export function monitorSizeMm(inches = 24, aspect = 16 / 9) {
  const diag = Math.max(10, Number(inches) || 24) * 25.4;
  const width = (diag * aspect) / Math.sqrt(1 + aspect * aspect);
  return { width, height: width / aspect };
}

// Centro de las piezas de una luz, en mm.
export function piecesCenter(product, pieces) {
  if (!product || !pieces?.length) return null;
  const [x0, y0, x1, y1] = groupBounds(pieces.map((piece) => ({ product, piece })));
  return [(x0 + x1) / 2, (y0 + y1) / 2];
}

// Lleva un punto de la pared (mm) a la pantalla (0..1). Lo que está afuera del monitor
// se proyecta al borde más cercano: una luz arriba a la derecha toma el color de esa esquina.
export function wallToScreen([x, y], monitor) {
  const clamp = (v) => Math.max(0, Math.min(1, v));
  return [clamp(x / monitor.width + 0.5), clamp(y / monitor.height + 0.5)];
}
