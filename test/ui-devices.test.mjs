// La pantalla sigue escribiendo en la misma luz después de cada aviso del proceso principal.
import test from 'node:test';
import assert from 'node:assert';
import { mergeDevices } from '../src/renderer/js/devices.js';

const light = (uuid, color, extra = {}) => ({ uuid, config: { color }, ...extra });

test('una luz que ya estaba conserva su objeto y toma los datos nuevos', () => {
  const dev = light('a', '#ffe600', { testing: true });
  const [merged] = mergeDevices([dev], [light('a', '#00a2ff', { dirty: true })]);
  assert.strictEqual(merged, dev);
  assert.deepStrictEqual(dev, light('a', '#00a2ff', { dirty: true }));
});

test('entran las luces nuevas, salen las desconectadas y vale el orden que llega', () => {
  const a = light('a', '#ff0000');
  const b = light('b', '#00ff00');
  const list = mergeDevices([a, b], [light('c', '#0000ff'), light('b', '#ffffff')]);
  assert.deepStrictEqual(list.map((d) => d.uuid), ['c', 'b']);
  assert.strictEqual(list[1], b);
});
