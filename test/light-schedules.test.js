// Horarios guardados en la luz MELK (experimental): bytes, días, driver y controlador.
// Los bytes son los que esperamos según las fuentes; no están confirmados con una luz real.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const melk = require('../src/main/devices/protocol/melk');
const { MelkLight } = require('../src/main/devices/drivers/melk');
const { Controller } = require('../src/main/controller');
const { SETTINGS } = require('../src/main/defaults');
const { Store } = require('../src/main/store');

const hex = (buf) => buf.toString('hex');
const ALL = [0, 1, 2, 3, 4, 5, 6];
const log = { info() {}, warn() {}, error() {} };

test('poner la hora: HH MM SS y el día con 0 = domingo', () => {
  // 20/12/2026 es domingo.
  assert.strictEqual(hex(melk.setClock(new Date(2026, 11, 20, 23, 59, 58))), '7e0783173b3a00ffef');
  const days = ALL.map((k) => melk.setClock(new Date(2026, 11, 20 + k, 8, 5, 0))[6]);
  assert.deepStrictEqual(days, [0, 1, 2, 3, 4, 5, 6]);
});

test('horario: prender y apagar', () => {
  assert.strictEqual(hex(melk.setTimer({ action: 'on', time: '19:30', days: ALL })), '7e0882131e0000ffef');
  assert.strictEqual(hex(melk.setTimer({ action: 'off', time: '01:00', days: [1, 2, 3, 4, 5] })), '7e0882010000019fef');
});

test('horario: cada día de schedule.js (0 = domingo) cae en su bit (0 = lunes)', () => {
  const expected = { 1: 0x01, 2: 0x02, 3: 0x04, 4: 0x08, 5: 0x10, 6: 0x20, 0: 0x40 };
  for (const [day, bit] of Object.entries(expected)) {
    assert.strictEqual(melk.dayMask([Number(day)]), bit, `día ${day}`);
    assert.strictEqual(melk.setTimer({ action: 'on', time: '07:00', days: [Number(day)] })[7], 0x80 | bit);
  }
  assert.strictEqual(melk.dayMask([6, 0]), 0x60, 'finde');
  assert.strictEqual(melk.dayMask(ALL), 0x7f);
});

test('borrar: el mismo horario, sin días ni bit de activo', () => {
  assert.strictEqual(hex(melk.clearTimer({ action: 'on', time: '19:30' })), '7e0882131e000000ef');
  assert.strictEqual(hex(melk.clearTimer({ action: 'off', time: '01:00' })), '7e08820100000100ef');
});

test('un horario inválido no genera bytes', () => {
  for (const time of ['24:00', '12:60', 'hola', '', undefined]) {
    assert.throws(() => melk.setTimer({ action: 'on', time, days: ALL }), RangeError, String(time));
  }
  assert.throws(() => melk.setTimer({ action: 'on', time: '10:00', days: [] }), RangeError);
  assert.throws(() => melk.setTimer({ action: 'on', time: '10:00', days: [7] }), RangeError);
});

// Una MELK de mentira, con el driver y el controlador de verdad.
async function setup({ enabled }) {
  const writes = [];
  const peripheral = Object.assign(new EventEmitter(), {
    address: 'aa:bb:cc:dd:ee:69',
    async connectAsync() {},
    async disconnectAsync() {},
    async discoverSomeServicesAndCharacteristicsAsync() {
      return { characteristics: [{ uuid: 'fff3', writeAsync: async (buf) => writes.push(hex(buf)) }] };
    },
  });
  const dev = new MelkLight({ path: 'ble:69', ble: { id: '69', name: 'MELK-OT21   69', peripheral } });
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lucero-')), 'lucero.json');
  const store = new Store(file, {
    settings: { ...SETTINGS, lightSchedules: enabled, schedules: [
      { id: 'a', enabled: true, action: 'on', time: '19:30', days: [1], devices: null },
      { id: 'b', enabled: true, action: 'on', time: '08:00', days: [0], devices: null },
      { id: 'otra', enabled: true, action: 'on', time: '08:00', days: [0], devices: ['tira'] },
      { id: 'apagado', enabled: false, action: 'on', time: '08:00', days: [0], devices: null },
    ] },
    devices: {},
    imported: {},
  });
  const manager = Object.assign(new EventEmitter(), { find: (u) => (u === dev.uuid ? dev : null), list: () => [dev] });
  const controller = new Controller({ store, manager, log });
  await dev.open();
  await controller.onAdded(dev);
  const timers = () => writes.filter((w) => w.startsWith('7e0882'));
  const clocks = () => writes.filter((w) => w.startsWith('7e0783') && w.length > 6);
  return { dev, store, controller, peripheral, writes, timers, clocks };
}

test('opción apagada (por defecto): a la luz le llega exactamente lo de siempre', async () => {
  assert.strictEqual(SETTINGS.lightSchedules, false);
  const { controller, writes } = await setup({ enabled: false });
  const before = ['7e0783', '7e0404', '7e04015001ffff00ef', '7e0404f00001ff00ef', '7e0005030040ff00ef'];
  assert.deepStrictEqual(writes, before);
  await controller.syncClocks();
  await controller.storeSchedule('a');
  await controller.clearStored('melk-aabbccddee69', 'on');
  assert.deepStrictEqual(writes, before);
});

test('opción prendida: pone la hora al conectar, después del saludo', async () => {
  const { writes, clocks } = await setup({ enabled: true });
  assert.deepStrictEqual(writes.slice(0, 2), ['7e0783', '7e0404']);
  assert.strictEqual(clocks().length, 1);
  assert.strictEqual(writes[2], clocks()[0]);
});

test('guardar, reemplazar y borrar', async () => {
  const { dev, store, controller, timers, clocks } = await setup({ enabled: true });
  const stored = () => store.saved.devices[dev.uuid].stored;

  assert.deepStrictEqual(await controller.storeSchedule('a'), { done: [dev.uuid], failed: [] });
  assert.deepStrictEqual(timers(), ['7e0882131e000081ef']);
  assert.strictEqual(clocks().length, 2, 'antes del horario se vuelve a poner la hora');
  assert.deepStrictEqual(stored().on, { action: 'on', time: '19:30', days: [1] });

  // El segundo de la misma acción desactiva el primero, por si la luz guarda más de uno.
  await controller.storeSchedule('b');
  assert.deepStrictEqual(timers().slice(1), ['7e0882131e000000ef', '7e088208000000c0ef']);
  assert.strictEqual(stored().on.time, '08:00');

  // Se puede borrar aunque después se apague la opción.
  store.persist(['settings', 'lightSchedules'], false);
  await controller.clearStored(dev.uuid, 'on');
  assert.strictEqual(timers().at(-1), '7e088208000000' + '00ef');
  assert.strictEqual(stored().on, null);
});

test('no se guarda un horario apagado, inexistente o de otra luz', async () => {
  const { controller, timers } = await setup({ enabled: true });
  for (const id of ['apagado', 'nada', 'otra']) {
    assert.deepStrictEqual(await controller.storeSchedule(id), { done: [], failed: [] }, id);
  }
  assert.deepStrictEqual(timers(), []);
});

test('si se corta la conexión, no queda anotado como guardado', async () => {
  const { dev, store, controller } = await setup({ enabled: true });
  dev.char.writeAsync = async () => { throw new Error('sin conexión'); };
  dev.on('io-error', () => {});
  assert.deepStrictEqual(await controller.storeSchedule('a'), { done: [], failed: [dev.uuid] });
  assert.ok(!store.get('devices')[dev.uuid].stored?.on);
});
