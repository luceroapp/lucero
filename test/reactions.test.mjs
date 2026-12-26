// Pruebas de las reacciones: destellos encima de lo que muestran las luces.
import test from 'node:test';
import assert from 'node:assert';
import { createRequire } from 'node:module';
import { REACTIONS, GAME_REACTIONS, DEFAULT_COLORS, reactionColor, reactionSeconds, envelope, ReactionMixer, FlashDetector } from '../src/renderer/js/reactions.js';

const { SETTINGS, migrateReactions } = createRequire(import.meta.url)('../src/main/defaults');

test('cada juego tiene sus opciones y sus colores', () => {
  for (const [game, types] of Object.entries(GAME_REACTIONS)) {
    for (const type of types) {
      assert.ok(REACTIONS[type] && DEFAULT_COLORS[type], type);
      assert.strictEqual(typeof SETTINGS.reactions[game][type], 'boolean', `${game}.${type}`);
    }
  }
  const cfg = { cs: { colors: { hit: '#00ff00' } }, lol: { colors: {} } };
  assert.strictEqual(reactionColor(cfg, 'cs', 'hit'), '#00ff00');
  assert.strictEqual(reactionColor(cfg, 'lol', 'hit'), DEFAULT_COLORS.hit);
});

test('la configuración de antes pasa a la de cada juego', () => {
  const old = {
    intensity: 70,
    rocketLeague: { enabled: true, demolish: true },
    screen: { hit: true, blast: false, sensitivity: 60 },
    colors: { demolished: '#ff1a1a', demolish: '#123456', hit: '#00ff00', blast: '#ffffff' },
    devices: { a: false },
  };
  assert.deepStrictEqual(migrateReactions(old), {
    intensity: 70,
    sensitivity: 60,
    rocketLeague: { enabled: true, demolish: true, colors: { demolish: '#123456' } },
    cs: { hit: true, down: false, blast: false, colors: { hit: '#00ff00' } },
    lol: { hit: true, blast: false, colors: { hit: '#00ff00' } },
    devices: { a: false },
  });
  assert.strictEqual(migrateReactions(SETTINGS.reactions), SETTINGS.reactions, 'la nueva no se toca');
});

test('cada reacción sube, se sostiene y termina a tiempo', () => {
  for (const [type, spec] of Object.entries(REACTIONS)) {
    for (const seconds of [0.5, spec.seconds, 10]) {
      assert.strictEqual(envelope(spec, -0.1, seconds), 0, `${type}: antes de empezar`);
      assert.ok(envelope(spec, Math.min(spec.attack, seconds / 4), seconds) > 0.7, `${type}: pico`);
      assert.ok(envelope(spec, seconds - 0.02, seconds) < 0.15, `${type}: se apaga de a poco`);
      assert.strictEqual(envelope(spec, seconds, seconds), 0, `${type}: termina`);
    }
  }
});

// Con la primera versión, un gol sólo tapaba más de la mitad del color durante 0,17 s por golpe.
test('un gol se ve durante casi toda su duración, también a los 16 colores por segundo del Bluetooth', () => {
  for (const type of ['goalFor', 'goalAgainst', 'win']) {
    const spec = REACTIONS[type];
    let seen = 0;
    for (let t = 0; t < spec.seconds; t += 0.06) if (envelope(spec, t) * spec.strength > 0.35) seen += 0.06;
    assert.ok(seen > spec.seconds * 0.7, `${type}: ${seen.toFixed(2)} s de ${spec.seconds}`);
  }
});

test('la duración se elige por juego y por evento', () => {
  const cfg = { rocketLeague: { seconds: { goalFor: 8, goalAgainst: 99, countdown: 9 } } };
  assert.strictEqual(reactionSeconds(cfg, 'rocketLeague', 'goalFor'), 8);
  assert.strictEqual(reactionSeconds(cfg, 'rocketLeague', 'goalAgainst'), 10);
  assert.strictEqual(reactionSeconds(cfg, 'rocketLeague', 'countdown'), 3, 'sigue al juego');
  assert.strictEqual(reactionSeconds({}, 'rocketLeague', 'save'), REACTIONS.save.seconds);
  const mixer = new ReactionMixer();
  mixer.trigger('goalAgainst', { color: '#ff0000', seconds: 8 }, 0);
  const c = new Float32Array(3);
  mixer.apply(c, { leds: [{ x: 0.5, y: 0 }] }, { now: 6 });
  assert.ok(c[0] > 200, `a los 6 s: ${c[0]}`);
});

test('el destello tapa el color y después vuelve el de antes', () => {
  const mixer = new ReactionMixer();
  const layout = { leds: [{ x: 0.5, y: 0 }, { x: 0, y: 0.5, wall: [-800, -400] }] };
  mixer.trigger('hit', { color: '#ff0000' }, 10);
  const colors = new Float32Array([0, 0, 255, 0, 0, 255]);
  assert.ok(mixer.apply(colors, layout, { now: 10 + REACTIONS.hit.attack }));
  assert.ok(colors[0] > 200 && colors[2] < 60, `rojo: ${colors.slice(0, 3)}`);
  const later = new Float32Array([0, 0, 255, 0, 0, 255]);
  assert.ok(!mixer.apply(later, layout, { now: 10 + REACTIONS.hit.seconds + 0.1 }));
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

test('un golpe de la izquierda ilumina más las luces de la izquierda', () => {
  const mixer = new ReactionMixer();
  const layout = { leds: [{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }, { x: 0.5, y: 0.5, wall: [-900, 0] }] };
  mixer.trigger('hit', { color: '#ff0000', side: 'left' }, 0);
  const c = new Float32Array(9);
  mixer.apply(c, layout, { now: REACTIONS.hit.attack, monitor: { width: 530, height: 300 } });
  assert.ok(c[0] > 200 && c[6] > 200, `izquierda: ${c[0]}, panel: ${c[6]}`);
  assert.ok(c[3] < 40, `derecha: ${c[3]}`);
});

test('pantalla blanca de golpe = destello; una escena clara quieta, no', () => {
  const frame = (v) => ({ width: 48, height: 27, data: new Uint8ClampedArray(48 * 27 * 4).fill(v) });
  const det = new FlashDetector();
  let t = 0;
  for (let i = 0; i < 30; i++) assert.ok(!det.update(frame(30), (t += 0.033)));
  assert.ok(det.update(frame(250), (t += 0.033)));
  for (let i = 0; i < 120; i++) assert.ok(!det.update(frame(250), (t += 0.033)));
});
