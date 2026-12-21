// Pruebas del armado de cuadros, correcciones de color y catálogo.
const test = require('node:test');
const assert = require('node:assert');
const { toSegments, solid } = require('../src/main/devices/segments');
const { prepare, reorder } = require('../src/main/devices/color');
const catalog = require('../src/main/devices/catalog');
const { versionAtLeast } = require('../src/main/devices/drivers/wired');

test('segmentos: LEDs iguales se unen', () => {
  const rgb = new Uint8Array([255, 0, 0, 255, 0, 0, 0, 0, 255, 0, 0, 255, 0, 0, 255]);
  assert.deepStrictEqual(toSegments(rgb), [[1, 255, 0, 0, 2], [3, 0, 0, 255, 5]]);
});

test('segmentos: se respeta el máximo sin dejar huecos', () => {
  const n = 120;
  const rgb = new Uint8Array(n * 3).map((_, i) => (i * 37) % 256);
  const segs = toSegments(rgb, 50);
  assert.strictEqual(segs.length, 50);
  assert.strictEqual(segs[0][0], 1);
  assert.strictEqual(segs[segs.length - 1][4], n);
  for (let i = 1; i < segs.length; i++) assert.strictEqual(segs[i][0], segs[i - 1][4] + 1, 'sin huecos');
});

test('segmentos: al reducir se unen primero los vecinos más parecidos', () => {
  // 4 LEDs: rojo, rojo casi igual, azul, verde -> con máximo 3 se unen los dos rojos.
  const rgb = new Uint8Array([250, 0, 0, 240, 0, 0, 0, 0, 255, 0, 255, 0]);
  assert.deepStrictEqual(toSegments(rgb, 3), [[1, 245, 0, 0, 2], [3, 0, 0, 255, 3], [4, 0, 255, 0, 4]]);
});

test('color fijo como SyncLight', () => {
  assert.deepStrictEqual(solid(0, 0, 255, 57), [[1, 0, 0, 255, 57], [58, 0, 0, 0, 254]]);
  assert.deepStrictEqual(solid(1, 2, 3, 254), [[1, 1, 2, 3, 254]]);
});

test('orden de cables', () => {
  assert.deepStrictEqual(reorder(10, 20, 30, 'GRB'), [20, 10, 30]);
  assert.deepStrictEqual(reorder(10, 20, 30, 'GBR'), [20, 30, 10]);
  assert.deepStrictEqual(reorder(10, 20, 30, 'BRG'), [30, 10, 20]);
});

test('optimización USB: R+G+B nunca pasa de 255', () => {
  const out = prepare(new Uint8Array([255, 255, 255, 100, 50, 0]), { calibration: { r: 255, g: 255, b: 255 }, wireMap: 'RGB', productId: '001700', compression: true });
  assert.deepStrictEqual([...out], [85, 85, 85, 100, 50, 0]);
  const exempt = prepare(new Uint8Array([255, 255, 255]), { wireMap: 'RGB', productId: '000b00', compression: true });
  assert.deepStrictEqual([...exempt], [255, 255, 255]);
});

test('catálogo: LEDs por borde de la tira 001700', () => {
  assert.strictEqual(catalog.product('001700').name, 'Tira de iluminación trasera para monitor');
  assert.deepStrictEqual(catalog.edgeCounts({ id: '001700', displaySize: 24, lamps: 57, edges: 3 }), { left: 15, top: 27, right: 15, bottom: 0 });
  const c = catalog.edgeCounts({ id: 'desconocido', displaySize: 0, lamps: 60, edges: 4, aspect: 16 / 9 });
  assert.strictEqual(c.left + c.top + c.right + c.bottom, 60);
});

test('comparación de versiones de firmware', () => {
  assert.ok(versionAtLeast('1.9.4', '1.8.2'));
  assert.ok(versionAtLeast('1.8.0', '1.8.0'));
  assert.ok(!versionAtLeast('1.7.9', '1.8.0'));
  assert.ok(!versionAtLeast('1.0.2', '1.0.3'));
});
