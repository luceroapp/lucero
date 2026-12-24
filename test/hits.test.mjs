// Pruebas del detector de golpes por juego, con imágenes armadas a mano.
import test from 'node:test';
import assert from 'node:assert';
import { FRAME_WIDTH, HitDetector } from '../src/renderer/js/hits.js';

const W = FRAME_WIDTH;
const H = (W * 9) / 16;
const BASE = [60, 70, 65];
const RED = [200, 20, 20];

// paint(x, y) en 0..1 devuelve un color o null (el fondo).
function frame(paint = () => null, base = BASE) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) data.set([...(paint((x + 0.5) / W, (y + 0.5) / H) || base), 255], (y * W + x) * 4);
  }
  return { width: W, height: H, data };
}
const edges = (x, y) => (x < 0.12 || x > 0.88 || y < 0.14 || y > 0.86 ? RED : null);
// Arco alrededor de la mira, hacia (ux, uy).
const arc = (ux, uy) => (x, y) => {
  const dx = ((x - 0.5) * 16) / 9;
  const dy = y - 0.5;
  const d = Math.hypot(dx, dy);
  return Math.abs(d - 0.122) < 0.02 && (dx * ux + dy * uy) / d > 0.8 ? RED : null;
};

// Un segundo del fondo y después "seconds" de la otra imagen.
function detect(profile, f, seconds = 1, before = frame()) {
  const det = new HitDetector(profile);
  const out = [];
  let t = 0;
  for (let i = 0; i < 30; i++) out.push(...det.update(before, (t += 1 / 30)));
  assert.deepStrictEqual(out, [], 'el fondo solo no avisa nada');
  for (let i = 0; i < Math.round(seconds * 30); i++) out.push(...det.update(f, (t += 1 / 30)));
  return out;
}

test('League of Legends: bordes rojos de golpe = un golpe', () => {
  assert.deepStrictEqual(detect('lol', frame(edges), 3), [{ type: 'hit' }]);
});

test('League of Legends: un solo borde, toda la pantalla o un salto de cámara no son golpes', () => {
  assert.deepStrictEqual(detect('lol', frame((x) => (x < 0.12 ? RED : null))), []);
  assert.deepStrictEqual(detect('lol', frame(() => RED)), []);
  assert.deepStrictEqual(detect('lol', frame(edges, [170, 180, 175])), []);
});

test('Counter-Strike: el arco dice de qué lado vino el disparo', () => {
  const lados = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };
  for (const [side, [ux, uy]] of Object.entries(lados)) {
    assert.deepStrictEqual(detect('cs', frame(arc(ux, uy))), [{ type: 'hit', side }]);
  }
});

test('Counter-Strike: algo rojo en la mira no es un arco; todo rojo = te eliminaron', () => {
  assert.deepStrictEqual(detect('cs', frame((x, y) => (Math.hypot(x - 0.5, y - 0.5) < 0.2 ? RED : null))), []);
  assert.deepStrictEqual(detect('cs', frame(() => [150, 60, 55]), 2), [{ type: 'down' }]);
});

test('un juego sin perfil no se mira', () => {
  assert.deepStrictEqual(detect(undefined, frame(edges)), []);
  assert.deepStrictEqual(detect('otro', frame(() => RED)), []);
});
