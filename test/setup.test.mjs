// Pruebas del catálogo de formas (Mi setup) y de los colores según dónde está cada luz.
import test from 'node:test';
import assert from 'node:assert';
import {
  PRODUCTS, productById, localPolygon, pieceBounds, autoArrange, snapPiece, monitorSizeMm, wallToScreen, piecesCenter, moveGroup, barEnds,
  CUSTOM_SHAPES, buildCustomProduct, setCustomSource, allProducts, yTips, nodePolygon, hitPiece, rotateGroup,
} from '../src/renderer/js/products.js';
import { buildLayout } from '../src/renderer/js/layout.js';
import { screenColors } from '../src/renderer/js/screen.js';

const near = (a, b, tol = 0.6) => Math.abs(a - b) <= tol;
const sideLengths = (poly) => poly.map((p, i) => {
  const q = poly[(i + 1) % poly.length];
  return Math.hypot(q[0] - p[0], q[1] - p[1]);
});

test('catálogo: ids únicos y datos mínimos', () => {
  const ids = new Set(PRODUCTS.map((p) => p.id));
  assert.strictEqual(ids.size, PRODUCTS.length);
  for (const p of PRODUCTS) {
    assert.ok(p.name && p.maker && p.kind && p.defaultCount > 0, p.id);
    if (p.kind === 'tile') {
      assert.strictEqual(p.sides.length, p.turns.length, p.id);
      assert.strictEqual(p.turns.reduce((a, b) => a + b, 0), 360, `${p.id}: el polígono cierra`);
    }
  }
});

test('F6: lados de 71 y 37 mm, 108 de punta a punta y 93,5 entre lados', () => {
  const f6 = productById('kingstar-f6');
  const sides = sideLengths(localPolygon(f6));
  assert.deepStrictEqual(sides.map((s) => Math.round(s)), [71, 37, 71, 37, 71, 37]);
  const [x0, y0, x1, y1] = pieceBounds(f6, { x: 0, y: 0, rot: 0 });
  assert.ok(near(x1 - x0, 108), `ancho ${x1 - x0}`);
  assert.ok(near(y1 - y0, 93.5), `alto ${y1 - y0}`);
});

test('F1: rombo de 60° con diagonales de 144 y 84 mm', () => {
  const poly = localPolygon(productById('kingstar-f1'));
  const d1 = Math.hypot(poly[2][0] - poly[0][0], poly[2][1] - poly[0][1]);
  const d2 = Math.hypot(poly[3][0] - poly[1][0], poly[3][1] - poly[1][1]);
  const [short, long] = [d1, d2].sort((a, b) => a - b);
  assert.ok(near(short, 84), `diagonal corta ${short}`);
  assert.ok(near(long, 145.5, 2), `diagonal larga ${long}`);
});

test('F5: hexágono regular de 100 x 86,6 mm', () => {
  const [x0, y0, x1, y1] = pieceBounds(productById('kingstar-f5'), { x: 0, y: 0, rot: 0 });
  assert.ok(near(x1 - x0, 100) && near(y1 - y0, 86.6));
});

test('acomodar: las piezas quedan pegadas sin encimarse', () => {
  for (const p of PRODUCTS) {
    const pieces = autoArrange(p, 6);
    assert.strictEqual(pieces.length, 6, p.id);
    for (let i = 0; i < pieces.length; i++) {
      for (let j = i + 1; j < pieces.length; j++) {
        const d = Math.hypot(pieces[i].x - pieces[j].x, pieces[i].y - pieces[j].y);
        assert.ok(d > 40, `${p.id}: piezas ${i} y ${j} encimadas (${d.toFixed(1)} mm)`);
      }
    }
  }
});

test('Glide: barras encadenadas comparten nodo', () => {
  const g = productById('kingstar-glide');
  const pieces = autoArrange(g, 3);
  for (let i = 1; i < pieces.length; i++) {
    const [, end] = barEnds(g, pieces[i - 1]);
    const [start] = barEnds(g, pieces[i]);
    assert.ok(Math.hypot(end[0] - start[0], end[1] - start[1]) < 0.5, `barra ${i}`);
  }
});

test('encastre: una pieza corrida unos mm vuelve a su lugar; lejos no engancha', () => {
  for (const id of ['kingstar-f6', 'kingstar-f5', 'kingstar-f1', 'smile-hex']) {
    const p = productById(id);
    const [a, b] = autoArrange(p, 2);
    const snapped = snapPiece(p, { x: b.x + 8, y: b.y - 6, rot: b.rot + 6 }, [{ product: p, piece: a }]);
    assert.ok(snapped, `${id}: no enganchó`);
    assert.ok(Math.hypot(snapped.x - b.x, snapped.y - b.y) < 1, `${id}: quedó en otro lugar`);
    assert.strictEqual(snapPiece(p, { x: 500, y: 500, rot: 0 }, [{ product: p, piece: a }]), null);
  }
  const g = productById('kingstar-glide');
  const snapped = snapPiece(g, { x: 296, y: 9, rot: 4 }, [{ product: g, piece: { x: 0, y: 0, rot: 0 } }]);
  assert.deepStrictEqual(snapped, { x: 285, y: 0, rot: 0 });
});

test('monitor de 24" 16:9: 53 x 30 cm', () => {
  const m = monitorSizeMm(24, 16 / 9);
  assert.ok(near(m.width, 531.3, 1) && near(m.height, 298.9, 1));
});

test('una luz arriba a la derecha del monitor mira la esquina de arriba a la derecha', () => {
  const monitor = monitorSizeMm(24, 16 / 9);
  const f6 = productById('kingstar-f6');
  const pieces = moveGroup(f6, autoArrange(f6, 6), monitor.width * 0.35, -monitor.height / 2 - 250);
  assert.deepStrictEqual(wallToScreen(piecesCenter(f6, pieces), monitor).map((v) => Math.round(v * 100) / 100), [0.85, 0]);
  const dev = { caps: { layout: 'single' }, info: {}, config: { product: { id: f6.id }, setup: { pieces }, screen: { depth: 0.15 } } };
  const { leds } = buildLayout(dev, 16 / 9, monitor);
  assert.strictEqual(leds.length, 1);
  const [x0, y0, x1, y1] = leds[0].rect;
  assert.ok(x0 > 0.5 && y0 === 0 && y1 < 0.5 && x1 <= 1, `zona ${leds[0].rect}`);
  assert.ok(near(leds[0].u, 0.85, 0.01), 'los efectos la ubican según su posición horizontal');

  // Pantalla: mitad izquierda azul, mitad derecha roja -> la luz se pone roja.
  const w = 32, h = 18;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      if (x < w / 2) data[p + 2] = 255; else data[p] = 255;
      data[p + 3] = 255;
    }
  }
  const out = screenColors({ width: w, height: h, data, content: [0, 0, 1, 1] }, { leds }, { area: 'edge', smoothing: 0, blackThreshold: 0, saturation: 1 });
  assert.ok(out[0] > 200 && out[2] < 30, `color ${Array.from(out)}`);
});

test('una luz sin ubicar sigue usando el promedio de toda la pantalla', () => {
  const dev = { caps: { layout: 'single' }, info: {}, config: { screen: { depth: 0.15 } } };
  const { leds } = buildLayout(dev, 16 / 9, monitorSizeMm(24));
  assert.deepStrictEqual(leds[0].rect, [0, 0, 1, 1]);
});

test('otro producto: todas las formas cierran y encastran por los lados elegidos', () => {
  for (const shape of CUSTOM_SHAPES) {
    const p = buildCustomProduct({ id: `t-${shape.id}`, shape: shape.id, a: shape.defA, b: shape.defB });
    assert.ok(p, shape.id);
    if (p.kind === 'bar') {
      assert.strictEqual(p.pitch, shape.defA);
      continue;
    }
    if (p.kind === 'y') {
      assert.strictEqual(p.arm, shape.defA);
      continue;
    }
    const lens = sideLengths(localPolygon(p));
    p.sides.forEach((len, i) => assert.ok(near(lens[i], len), `${shape.id} lado ${i}: ${lens[i]} vs ${len}`));
    const pieces = autoArrange(p, 4);
    assert.strictEqual(pieces.length, 4, `${shape.id}: se arman 4 piezas`);
  }
});

test('otro producto: sólo encastra por los lados con conector', () => {
  // Hexágono de lados largos (71) y cortos (37), con conector sólo en los cortos.
  const p = buildCustomProduct({ id: 't-cortos', shape: 'hex2', a: 71, b: 37, ports: [1, 3, 5] });
  assert.deepStrictEqual(p.ports, [1, 3, 5]);
  const [a, b] = autoArrange(p, 2);
  const d = Math.hypot(a.x - b.x, a.y - b.y);
  assert.ok(near(d, 103.4, 1), `pegados por el lado corto: ${d}`);
  // Datos raros: lados que no existen se descartan, medidas absurdas vuelven al valor de la forma.
  const q = buildCustomProduct({ id: 't-raro', shape: 'square', a: -3, ports: [0, 9, 'x', 2, 2] });
  assert.deepStrictEqual(q.ports, [0, 2]);
  assert.deepStrictEqual(q.sides, [100, 100, 100, 100]);
  assert.strictEqual(buildCustomProduct({ id: 't', shape: 'estrella' }), null);
});

test('otro producto: aparece en el catálogo desde Ajustes', () => {
  const specs = [{ id: 'propio-1', shape: 'triangle', a: 120, name: 'Triángulos', ports: [0, 1, 2] }];
  setCustomSource(() => specs);
  try {
    assert.strictEqual(productById('propio-1').name, 'Triángulos');
    assert.strictEqual(allProducts().length, PRODUCTS.length + 1);
    specs[0] = { ...specs[0], a: 150 };
    assert.ok(near(sideLengths(localPolygon(productById('propio-1')))[0], 150), 'editar las medidas cambia el dibujo');
  } finally {
    setCustomSource(null);
  }
  assert.strictEqual(productById('propio-1'), null);
});

test('barras a 90°: nodos cuadrados y encastre de a 90°', () => {
  const p = buildCustomProduct({ id: 't-90', shape: 'bar90', a: 300, b: 30 });
  assert.strictEqual(p.rotStep, 90);
  assert.strictEqual(nodePolygon(p, [0, 0]).length, 4);
  const pieces = autoArrange(p, 4);
  // Las barras quedan unidas por las puntas y en ángulo recto.
  for (let i = 1; i < pieces.length; i++) {
    const [, end] = barEnds(p, pieces[i - 1]);
    const [start] = barEnds(p, pieces[i]);
    assert.ok(near(end[0], start[0], 0.3) && near(end[1], start[1], 0.3), `barra ${i} unida`);
    assert.strictEqual(Math.abs(pieces[i].rot - pieces[i - 1].rot) % 90, 0);
  }
  // Suelta cerca de una punta y un poco torcida: se endereza a 90° y engancha.
  const [, end] = barEnds(p, pieces[0]);
  const snapped = snapPiece(p, { x: end[0] + 10, y: end[1] + 150 + 12, rot: 80 }, [{ product: p, piece: pieces[0] }]);
  assert.ok(snapped, 'engancha');
  assert.strictEqual(snapped.rot, 90);
  const [a] = barEnds(p, snapped);
  assert.ok(near(a[0], end[0], 0.3) && near(a[1], end[1], 0.3));
});

test('piezas en Y: se unen punta con punta con los brazos en línea', () => {
  const p = buildCustomProduct({ id: 't-y', shape: 'y', a: 170, b: 20 });
  assert.strictEqual(p.kind, 'y');
  const pieces = autoArrange(p, 5);
  assert.strictEqual(pieces.length, 5);
  for (let i = 1; i < pieces.length; i++) {
    const joined = yTips(p, pieces[i - 1]).some((t) => yTips(p, pieces[i]).some((m) =>
      Math.hypot(t.point[0] - m.point[0], t.point[1] - m.point[1]) < 0.5 && Math.abs(Math.abs(((t.dir - m.dir + 540) % 360) - 180) - 180) < 1));
    assert.ok(joined, `pieza ${i} unida a la anterior`);
  }
  // Se agarra tocando un brazo, no el hueco entre brazos.
  assert.ok(hitPiece(p, { x: 0, y: 0, rot: 0 }, [0, -120]), 'brazo de arriba');
  assert.ok(!hitPiece(p, { x: 0, y: 0, rot: 0 }, [90, -90]), 'hueco');
  // Una Y derecha suelta al lado de otra derecha: Lucero la gira 60° para que encastre.
  const base = { x: 0, y: 0, rot: 0 };
  const [, right] = yTips(p, base); // brazo que apunta abajo a la derecha (30°)
  const guess = { x: right.point[0] + 170 * Math.cos(Math.PI / 6) + 8, y: right.point[1] + 170 * Math.sin(Math.PI / 6) - 6, rot: 0 };
  const snapped = snapPiece(p, guess, [{ product: p, piece: base }]);
  assert.ok(snapped, 'engancha');
  assert.strictEqual(snapped.rot, 60);
  assert.ok(yTips(p, snapped).some((m) => Math.hypot(m.point[0] - right.point[0], m.point[1] - right.point[1]) < 0.5));
});

test('girar la luz entera: no se desarma y vuelve igual tras una vuelta completa', () => {
  const dist = (ps) => ps.flatMap((a, i) => ps.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y)));
  const products = [productById('kingstar-f6'), PRODUCTS.find((p) => p.kind === 'bar'), buildCustomProduct({ id: 't-y', shape: 'y', a: 170, b: 20 })].filter(Boolean);
  for (const product of products) {
    const start = autoArrange(product, 5);
    let pieces = start;
    const turns = product.kind === 'y' ? 360 / product.rotStep : 360 / product.rotStep;
    pieces = rotateGroup(product, pieces, product.rotStep);
    // Las distancias entre piezas no cambian y cada pieza sigue encastrada con las demás.
    dist(start).forEach((d, i) => assert.ok(near(d, dist(pieces)[i], 0.5), product.id));
    pieces.forEach((p, i) => {
      const others = pieces.filter((_, j) => j !== i).map((piece) => ({ product, piece }));
      const snapped = snapPiece(product, p, others, 5);
      assert.ok(snapped && near(snapped.x, p.x, 0.5) && near(snapped.y, p.y, 0.5), `${product.id} pieza ${i}`);
    });
    for (let k = 1; k < turns; k++) pieces = rotateGroup(product, pieces, product.rotStep);
    pieces.forEach((p, i) => {
      assert.ok(near(p.x, start[i].x, 0.5) && near(p.y, start[i].y, 0.5), `${product.id} vuelve`);
      const m = product.kind === 'y' ? 120 : 360;
      assert.strictEqual(((p.rot % m) + m) % m, (((start[i].rot || 0) % m) + m) % m);
    });
    rotateGroup(product, rotateGroup(product, start, product.rotStep), -product.rotStep).forEach((p, i) => assert.ok(near(p.x, start[i].x, 0.5) && near(p.y, start[i].y, 0.5), `${product.id} ida y vuelta`));
  }
});

test('girar la luz chueca (7°): cada pieza sigue encastrando a ese ángulo', () => {
  const products = [productById('kingstar-f6'), PRODUCTS.find((p) => p.kind === 'bar'), buildCustomProduct({ id: 't-y2', shape: 'y', a: 170, b: 20 })];
  for (const product of products) {
    const pieces = rotateGroup(product, autoArrange(product, 5), 7);
    pieces.forEach((p, i) => {
      const others = pieces.filter((_, j) => j !== i).map((piece) => ({ product, piece }));
      // La soltamos un poco corrida y un poco girada: tiene que volver a su lugar chueco.
      const loose = { ...p, x: p.x + 6, y: p.y - 4, rot: p.rot + 3 };
      const snapped = snapPiece(product, loose, others, 30);
      assert.ok(snapped, `${product.id} pieza ${i} encastra`);
      assert.ok(near(snapped.x, p.x, 0.6) && near(snapped.y, p.y, 0.6), `${product.id} pieza ${i} lugar`);
      const m = product.kind === 'y' ? 120 : 360;
      const d = Math.abs((((snapped.rot - p.rot) % m) + m * 1.5) % m - m / 2);
      assert.ok(d < 0.1, `${product.id} pieza ${i} giro ${snapped.rot} vs ${p.rot}`);
    });
  }
});
