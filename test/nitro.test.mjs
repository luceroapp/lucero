// Pruebas del medidor de nitro de Rocket League y del brillo que lo sigue.
import test from 'node:test';
import assert from 'node:assert';
import { METER_WIDTH as W, NitroReader, meterShown, readLevel } from '../src/renderer/js/nitro.js';
import { Engine } from '../src/renderer/js/engine.js';

// Medidor dibujado: disco oscuro, número brillante y arco naranja hasta "level" (0..1).
function meter(level, { digits = [90, 130, 255], back = [40, 90, 40], lit = [250, 170, 50] } = {}) {
  const data = new Uint8ClampedArray(W * W * 4);
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W - 0.5;
      const v = (y + 0.5) / W - 0.5;
      const r = Math.hypot(u, v);
      const a = ((Math.atan2(v, u) * 180) / Math.PI + 360) % 360;
      let c = r < 0.48 ? [25, 25, 30] : back;
      if (r > 0.41 && r < 0.49 && a >= 95 && a <= 97 + 213 * level) c = lit;
      if (Math.abs(u) < 0.2 && Math.abs(v) < 0.07) c = digits;
      data.set([...c, 255], (y * W + x) * 4);
    }
  }
  return { width: W, height: W, data };
}

test('lee cuánto nitro queda', () => {
  for (const level of [0.12, 0.33, 0.5, 0.8, 1]) {
    const got = readLevel(meter(level));
    assert.ok(Math.abs(got - level) < 0.06, `${level}: ${got}`);
  }
  assert.ok(readLevel(meter(0)) < 0.05);
  // Recién cargado el arco es casi blanco, y en el equipo azul el fondo le suma azul.
  assert.ok(Math.abs(readLevel(meter(0.8, { lit: [200, 205, 235] })) - 0.8) < 0.06);
});

test('sin el medidor en pantalla no inventa un nivel', () => {
  assert.ok(meterShown(meter(0.5)));
  const plain = { width: W, height: W, data: new Uint8ClampedArray(W * W * 4).fill(120) };
  assert.ok(!meterShown(plain));
  const nitro = new NitroReader();
  assert.strictEqual(nitro.update(plain, 0), null);
  assert.ok(nitro.update(meter(0.5), 0.05) > 0.4);
  assert.ok(nitro.update(plain, 0.4) > 0.4, 'un parpadeo no lo pierde');
  assert.strictEqual(nitro.update(plain, 1), null);
});

test('una lectura suelta equivocada no hace parpadear las luces', () => {
  const nitro = new NitroReader();
  let t = 0;
  for (let i = 0; i < 20; i++) nitro.update(meter(0.5), (t += 0.05));
  assert.ok(Math.abs(nitro.update(meter(1), (t += 0.05)) - 0.5) < 0.05);
  // Una carga de verdad se sigue en menos de medio segundo.
  let v;
  for (let i = 0; i < 10; i++) v = nitro.update(meter(1), (t += 0.05));
  assert.ok(v > 0.9, `${v}`);
});

test('el brillo va del mínimo al total y vuelve solo a lo normal', () => {
  const engine = new Engine({});
  engine.reactionCfg = { rocketLeague: { nitroMin: 40 } };
  engine.nitroLevel = 0;
  assert.strictEqual(engine.updateNitro(100, 0.03), 0.4);
  engine.nitroLevel = 1;
  assert.strictEqual(engine.updateNitro(100, 0.03), 1);
  engine.nitroLevel = 0;
  engine.updateNitro(100, 0.03);
  engine.nitroLevel = null;
  assert.ok(engine.updateNitro(100, 0.03) < 0.5, 'de a poco');
  for (let i = 0; i < 40; i++) engine.updateNitro(100, 0.03);
  assert.strictEqual(engine.nitroGain, 1);
  // El mínimo nunca apaga las luces.
  engine.reactionCfg.rocketLeague.nitroMin = 0;
  engine.nitroLevel = 0;
  assert.strictEqual(engine.updateNitro(100, 0.03), 0.1);
});
