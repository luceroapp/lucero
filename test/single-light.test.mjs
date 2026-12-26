// Luces de un solo color (hexágonos, barras): los efectos hechos para muchos LEDs.
import test from 'node:test';
import assert from 'node:assert';
import { renderEffect, resolveParams } from '../src/renderer/js/effects.js';

const layout = { leds: [{ index: 0, x: 0.6, y: 0, u: 0.6, edge: 'top' }] };

async function play(id, frames, { params = {}, audio = () => null } = {}) {
  const fx = (await import(`../src/renderer/effects/${id}.js`)).default;
  const run = {};
  return Array.from({ length: frames }, (_, f) => [
    ...renderEffect(fx, run, { layout, params: { ...resolveParams(fx, {}), ...params }, time: f / 30, dt: 1 / 30, audio: audio(f) }),
  ]);
}
const music = (level, band = 0) => ({ level, spectrum: Float32Array.from({ length: 32 }, (_, i) => (i === band ? level : 0)) });

test('Cometa: la luz se enciende al pasar el cometa y se apaga entre uno y otro', async () => {
  for (const params of [{}, { bounce: true }, { count: 6 }, { tail: 1 }, { tail: 100 }]) {
    const blue = (await play('cometa', 600, { params })).map((c) => c[2]);
    assert.ok(Math.max(...blue) > 200 && Math.max(...blue) <= 255, `máximo ${Math.max(...blue)} con ${JSON.stringify(params)}`);
    assert.ok(Math.min(...blue) < 60, `mínimo ${Math.min(...blue)} con ${JSON.stringify(params)}`);
  }
});

test('Vúmetro: verde con poco volumen, rojo con mucho y apagado en silencio', async () => {
  const last = async (level) => (await play('vumetro', 60, { audio: () => music(level) })).at(-1);
  const low = await last(0.2);
  const high = await last(1);
  assert.ok(low[1] > low[0], `bajo: ${low}`);
  assert.ok(high[0] > 200 && high[1] < 20, `alto: ${high}`);
  assert.deepStrictEqual(await last(0), [0, 0, 0]);
});

test('Espectro: el color cambia con la frecuencia que más suena', async () => {
  const last = async (band) => (await play('espectro', 90, { audio: () => music(0.9, band) })).at(-1);
  const bass = await last(0);
  const treble = await last(31);
  assert.ok(bass[0] > 200 && bass[2] < 20, `graves: ${bass}`);
  assert.ok(treble[2] > 200 && treble[1] < 20, `agudos: ${treble}`);
});
