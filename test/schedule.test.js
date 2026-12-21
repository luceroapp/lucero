// Pruebas de los horarios y el temporizador (src/main/schedule.js).
const test = require('node:test');
const assert = require('node:assert');
const { Scheduler, cleanSchedule, dueAt, nextRun } = require('../src/main/schedule');

// Un reloj que movemos a mano.
function setup(schedules, start) {
  let now = new Date(start).getTime();
  const calls = [];
  const s = new Scheduler({
    schedules: () => schedules,
    power: async (uuid, on) => calls.push(`${uuid}:${on ? 'on' : 'off'}`),
    all: () => ['tira', 'hex'],
    log: { info() {}, warn() {} },
    now: () => new Date(now),
  });
  s.last = now;
  return { s, calls, advance: async (ms) => { now += ms; await s.tick(); } };
}

const daily = (extra) => ({ id: 'a', enabled: true, action: 'on', time: '19:00', days: [0, 1, 2, 3, 4, 5, 6], devices: null, ...extra });

test('limpia horarios: hora válida, días únicos, acción conocida', () => {
  assert.deepStrictEqual(cleanSchedule({ id: 1, time: '7:05', days: [3, 3, 9, '1'], action: 'x' }),
    { id: '1', enabled: true, action: 'on', time: '07:05', days: [1, 3], devices: null });
  assert.strictEqual(cleanSchedule({ time: '25:00', days: [1] }), null);
  assert.strictEqual(cleanSchedule(null), null);
});

test('dispara a la hora y el día justo, una sola vez', async () => {
  // Lunes 18:59:50 (hora local).
  const { calls, advance } = setup([daily({ days: [1] })], new Date(2026, 11, 21, 18, 59, 50));
  await advance(15000); // 19:00:05
  assert.deepStrictEqual(calls, ['tira:on', 'hex:on']);
  await advance(15000);
  await advance(15000);
  assert.strictEqual(calls.length, 2, 'no repite en el mismo minuto');
});

test('no dispara otro día ni apagado; elige luces', async () => {
  const { calls, advance } = setup([
    daily({ days: [2] }), // martes: hoy es lunes
    daily({ id: 'b', enabled: false }),
    daily({ id: 'c', action: 'off', devices: ['hex'] }),
  ], new Date(2026, 11, 21, 18, 59, 50));
  await advance(15000);
  assert.deepStrictEqual(calls, ['hex:off']);
});

test('después de dormir mucho rato no dispara lo que se pasó', async () => {
  const { calls, advance } = setup([daily()], new Date(2026, 11, 21, 18, 0, 0));
  await advance(2 * 60 * 60 * 1000); // vuelve a las 20:00
  assert.deepStrictEqual(calls, []);
});

test('una pausa corta (el chequeo llegó tarde) igual dispara', async () => {
  const { calls, advance } = setup([daily()], new Date(2026, 11, 21, 18, 58, 0));
  await advance(4 * 60 * 1000); // 19:02
  assert.deepStrictEqual(calls, ['tira:on', 'hex:on']);
});

test('temporizador: apaga a los N minutos y se puede cancelar', async () => {
  const { s, calls, advance } = setup([], new Date(2026, 11, 21, 23, 0, 0));
  const st = s.setTimer(30);
  assert.strictEqual(st.minutes, 30);
  await advance(29 * 60 * 1000);
  assert.deepStrictEqual(calls, []);
  await advance(60 * 1000);
  assert.deepStrictEqual(calls, ['tira:off', 'hex:off']);
  assert.strictEqual(s.timerState(), null);
  s.setTimer(10);
  s.setTimer(0);
  await advance(20 * 60 * 1000);
  assert.strictEqual(calls.length, 2);
});

test('próximo horario: salta los días que no tocan', () => {
  const now = new Date(2026, 11, 21, 20, 0, 0); // lunes 20:00
  const n = nextRun([daily({ days: [3] })], now); // miércoles
  assert.strictEqual(n.at.getDay(), 3);
  assert.strictEqual(n.at.getHours(), 19);
  assert.strictEqual(nextRun([daily({ days: [] })], now), null);
  assert.deepStrictEqual(dueAt([daily()], new Date(2026, 11, 21, 19, 0, 30)).map((s) => s.id), ['a']);
});
