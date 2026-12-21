// Pruebas de la geometría de LEDs, la sincronización con la pantalla y los efectos.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLayout, gridSize } from '../src/renderer/js/layout.js';
import { screenColors } from '../src/renderer/js/screen.js';
import { renderEffect, resolveParams } from '../src/renderer/js/effects.js';

const here = path.dirname(fileURLToPath(import.meta.url));

// Tu tira: modelo 001700, 57 LEDs, 3 bordes, cable abajo a la derecha (installationMethod 1).
const strip = (layout) => ({
  caps: { layout: 'strip' },
  info: { lampsAmount: 57 },
  config: { lampsAmount: 57, layout: { location: 1, edges: 3, direction: 1, auto: true, ...layout }, screen: { depth: 0.15 } },
  autoCounts: { left: 15, top: 27, right: 15, bottom: 0 },
});

test('tira trasera, cable abajo a la derecha: sube por la derecha, cruza arriba, baja por la izquierda', () => {
  const { leds } = buildLayout(strip(), 16 / 9);
  assert.strictEqual(leds.length, 57);
  assert.strictEqual(leds[0].edge, 'right');
  assert.ok(leds[0].y > 0.9, 'el LED 1 está abajo');
  assert.ok(leds[14].y < 0.1 && leds[14].edge === 'right', 'el LED 15 llega arriba a la derecha');
  assert.strictEqual(leds[15].edge, 'top');
  assert.ok(leds[15].x > 0.9 && leds[41].x < 0.1, 'el borde de arriba va de derecha a izquierda');
  assert.strictEqual(leds[42].edge, 'left');
  assert.ok(leds[42].y < 0.1 && leds[56].y > 0.9, 'baja por la izquierda');
});

test('tira trasera, cable abajo a la izquierda (dirección 0) arranca a la izquierda', () => {
  const { leds } = buildLayout(strip({ direction: 0 }), 16 / 9);
  assert.strictEqual(leds[0].edge, 'left');
  assert.ok(leds[0].y > 0.9);
  assert.strictEqual(leds[56].edge, 'right');
  assert.ok(leds[56].y > 0.9);
});

test('cuatro bordes y cantidades manuales', () => {
  const dev = strip({ edges: 4, direction: 0, auto: false, counts: { left: 10, top: 20, right: 10, bottom: 17 } });
  const { leds } = buildLayout(dev, 16 / 9);
  assert.strictEqual(leds.length, 57);
  assert.strictEqual(leds[56].edge, 'bottom');
  assert.ok(leds[40].x > leds[56].x, 'abajo va de derecha a izquierda');
});

test('grilla BLE igual a la tabla de SyncLight', () => {
  assert.deepStrictEqual(gridSize(1920 / 1080), { cols: 16, rows: 9 });
  assert.deepStrictEqual(gridSize(2560 / 1600), { cols: 8, rows: 5 });
  assert.deepStrictEqual(gridSize(1280 / 1024), { cols: 10, rows: 8 });
  const ble = buildLayout({ caps: { layout: 'grid' }, info: {}, config: { screen: {} } }, 16 / 9);
  assert.strictEqual(ble.leds.length, 2 * (16 + 9) + 1);
  assert.deepStrictEqual(ble.grid, { cols: 16, rows: 9 });
});

// Imagen sintética: tercio izquierdo rojo, tercio derecho azul, franja de arriba verde, resto gris oscuro.
function synthetic(w = 192, h = 108) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let c = [10, 10, 10];
      if (y < h * 0.2) c = [0, 255, 0];
      else if (x < w / 3) c = [255, 0, 0];
      else if (x >= (2 * w) / 3) c = [0, 0, 255];
      data.set([...c, 255], (y * w + x) * 4);
    }
  }
  return { width: w, height: h, data, content: [0, 0, 1, 1] };
}

test('sincronización: cada LED toma el color de su borde', () => {
  const layout = buildLayout(strip(), 16 / 9);
  const out = screenColors(synthetic(), layout, { area: 'edge', smoothing: 0, saturation: 1, blackThreshold: 18, letterbox: false }, null);
  const rgb = (i) => [out[i * 3], out[i * 3 + 1], out[i * 3 + 2]].map(Math.round);
  assert.deepStrictEqual(rgb(5), [0, 0, 255], 'LED del borde derecho = azul');
  assert.deepStrictEqual(rgb(28), [0, 255, 0], 'LED de arriba = verde');
  assert.deepStrictEqual(rgb(50), [255, 0, 0], 'LED del borde izquierdo = rojo');
});

test('sincronización: umbral de negro y suavizado', () => {
  const layout = buildLayout(strip(), 16 / 9);
  const dark = { width: 4, height: 4, data: new Uint8ClampedArray(64).fill(12), content: [0, 0, 1, 1] };
  const out = screenColors(dark, layout, { smoothing: 0, blackThreshold: 18 }, null);
  assert.ok(out.every((v) => v === 0), 'gris muy oscuro se apaga');
  const prev = new Float32Array(57 * 3).fill(200);
  const smooth = screenColors(dark, layout, { smoothing: 0.5, blackThreshold: 18 }, prev);
  assert.strictEqual(smooth[0], 100, 'mitad del cuadro anterior');
});

test('todos los efectos corren 3 segundos sin errores ni NaN', async () => {
  const dir = path.join(here, '..', 'src', 'renderer', 'effects');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js'));
  const layout = buildLayout(strip(), 16 / 9);
  const audio = { level: 0.6, peak: 0.7, bass: 0.8, mid: 0.4, treble: 0.5, spectrum: new Float32Array(32).fill(0.5), beat: false, pulse: 0 };
  for (const file of files) {
    const fx = (await import(`../src/renderer/effects/${file}`)).default;
    const full = { id: fx.id, params: fx.params || [], setup: fx.setup, render: fx.render };
    const run = {};
    let out;
    for (let f = 0; f < 90; f++) {
      audio.beat = f % 15 === 0;
      audio.pulse = audio.beat ? 1 : audio.pulse * 0.88;
      out = renderEffect(full, run, { layout, params: resolveParams(full, {}), time: f / 30, dt: 1 / 30, audio });
    }
    assert.strictEqual(out.length, 57 * 3, file);
    assert.ok(out.every((v) => Number.isFinite(v)), `${file} produjo NaN/Infinity`);
  }
});
