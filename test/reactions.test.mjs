// Pruebas de las reacciones: destellos encima de lo que muestran las luces.
import test from 'node:test';
import assert from 'node:assert';
import { REACTIONS, envelope, duration, ReactionMixer, FlashDetector } from '../src/renderer/js/reactions.js';

test('cada reacción sube, baja y termina', () => {
  for (const [type, spec] of Object.entries(REACTIONS)) {
    assert.strictEqual(envelope(spec, -0.1), 0, `${type}: antes de empezar`);
    assert.ok(envelope(spec, spec.attack) > 0.95, `${type}: pico`);
    assert.strictEqual(envelope(spec, duration(spec)), 0, `${type}: termina`);
  }
  // El gol a favor tiene tres golpes de luz.
  const g = REACTIONS.goalFor;
  const peaks = [0, 1, 2].map((p) => envelope(g, p * g.period + g.attack));
  assert.ok(peaks.every((v) => v > 0.95));
  assert.ok(envelope(g, g.period - 0.01) < 0.5, 'entre golpes baja');
});

test('el destello tapa el color y después vuelve el de antes', () => {
  const mixer = new ReactionMixer();
  const layout = { leds: [{ x: 0.5, y: 0 }, { x: 0, y: 0.5, wall: [-800, -400] }] };
  mixer.trigger('hit', { color: '#ff0000' }, 10);
  const colors = new Float32Array([0, 0, 255, 0, 0, 255]);
  assert.ok(mixer.apply(colors, layout, { now: 10 + REACTIONS.hit.attack }));
  assert.ok(colors[0] > 200 && colors[2] < 60, `rojo: ${colors.slice(0, 3)}`);
  const later = new Float32Array([0, 0, 255, 0, 0, 255]);
  assert.ok(!mixer.apply(later, layout, { now: 10 + duration(REACTIONS.hit) + 0.1 }));
  assert.deepStrictEqual([...later], [0, 0, 255, 0, 0, 255]);
  // Intensidad 0: no cambia nada.
  mixer.trigger('hit', {}, 20);
  const none = new Float32Array([0, 0, 255, 0, 0, 255]);
  mixer.apply(none, layout, { now: 20.03, intensity: 0 });
  assert.deepStrictEqual([...none], [0, 0, 255, 0, 0, 255]);
});

test('la onda llega primero a lo que está cerca del monitor', () => {
  const mixer = new ReactionMixer();
  const layout = { leds: [{ x: 0.5, y: 0 }, { x: 0.5, y: 0, wall: [0, -1200] }] };
  mixer.trigger('goalFor', { color: '#ffffff' }, 0);
  const c = new Float32Array(6);
  mixer.apply(c, layout, { now: 0.15, monitor: { width: 530, height: 300 } });
  assert.ok(c[0] > 100, `la tira ya brilla: ${c[0]}`);
  assert.strictEqual(c[3], 0, 'el panel lejano todavía no');
});

test('pantalla: bordes rojos de golpe = te pegaron; escena roja quieta, no', () => {
  const frame = (edge, center = [20, 20, 20]) => {
    const w = 40;
    const h = 24;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const isEdge = x < 4 || x >= w - 4 || y < 3 || y >= h - 3;
        data.set([...(isEdge ? edge : center), 255], (y * w + x) * 4);
      }
    }
    return { width: w, height: h, data };
  };
  const det = new FlashDetector();
  let t = 0;
  for (let i = 0; i < 30; i++) assert.deepStrictEqual(det.update(frame([20, 20, 20]), (t += 0.033), 50), []);
  assert.deepStrictEqual(det.update(frame([230, 20, 20]), (t += 0.033), 50), ['hit']);
  // Si el rojo se queda, al rato ya no es novedad (y no repite antes de medio segundo).
  let again = 0;
  for (let i = 0; i < 120; i++) again += det.update(frame([230, 20, 20]), (t += 0.033), 50).length;
  assert.ok(again <= 1, `repeticiones: ${again}`);
  // Pantalla blanca de golpe = destello.
  const det2 = new FlashDetector();
  for (let i = 0; i < 30; i++) det2.update(frame([30, 30, 30], [30, 30, 30]), (t += 0.033), 50);
  assert.ok(det2.update(frame([250, 250, 250], [250, 250, 250]), (t += 0.033), 50).includes('blast'));
});
