// Pruebas de las luces Bluetooth MELK (protocolo y driver con una luz de mentira).
const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('events');
const melk = require('../src/main/devices/protocol/melk');
const { MelkLight } = require('../src/main/devices/drivers/melk');

const hex = (buf) => buf.toString('hex');

test('melk: paquetes confirmados con la MELK-OT21', () => {
  assert.deepStrictEqual(melk.handshake().map(hex), ['7e0783', '7e0404']);
  assert.strictEqual(hex(melk.powerOn()), '7e0404f00001ff00ef');
  assert.strictEqual(hex(melk.powerOff()), '7e0404000000ff00ef');
  assert.strictEqual(hex(melk.color(255, 0, 0)), '7e000503ff000000ef');
  assert.strictEqual(hex(melk.color(0, 0, 255)), '7e0005030000ff00ef');
  assert.strictEqual(hex(melk.brightness(100)), '7e040164' + '01ffff00ef');
});

test('melk: los valores fuera de rango se recortan', () => {
  assert.strictEqual(hex(melk.color(300, -4, 12.6)), '7e000503ff000d00ef');
});

test('melk: nombre anunciado', () => {
  assert.deepStrictEqual(melk.parseName('MELK-OT21   69'), { model: 'MELK-OT21', suffix: '69' });
  assert.ok(melk.NAME_PATTERN.test('MELK-OT21   F3'));
  assert.ok(!melk.NAME_PATTERN.test('ELK-BLEDOM'));
});

function fakeLight() {
  const writes = [];
  const peripheral = new EventEmitter();
  Object.assign(peripheral, {
    address: 'aa:bb:cc:dd:ee:69',
    state: 'disconnected',
    async connectAsync() {
      this.state = 'connected';
    },
    async disconnectAsync() {
      this.state = 'disconnected';
    },
    async discoverSomeServicesAndCharacteristicsAsync() {
      return { characteristics: [{ uuid: 'fff3', writeAsync: async (buf) => writes.push(hex(buf)) }] };
    },
  });
  const dev = new MelkLight({ path: 'ble:aabbccddee69', ble: { id: 'aabbccddee69', name: 'MELK-OT21   69', peripheral } });
  return { dev, writes, peripheral };
}

test('melk: datos del dispositivo', () => {
  const { dev } = fakeLight();
  assert.strictEqual(dev.uuid, 'melk-aabbccddee69');
  assert.strictEqual(dev.info.name, 'MELK-OT21 69');
  assert.strictEqual(dev.caps.layout, 'single');
  assert.strictEqual(dev.kind, 'bluetooth');
});

test('melk: color prende la luz una sola vez y los cuadros repetidos no se mandan', async () => {
  const { dev, writes } = fakeLight();
  dev.char = { writeAsync: async (buf) => writes.push(hex(buf)) };
  await dev.setColor(255, 0, 0);
  await dev.writeFrame(new Uint8Array([255, 0, 0]));
  await dev.writeFrame(new Uint8Array([0, 255, 0]));
  assert.deepStrictEqual(writes, ['7e0404f00001ff00ef', '7e000503ff000000ef', '7e00050300ff0000ef']);
  await dev.off();
  await dev.setColor(0, 0, 255);
  assert.deepStrictEqual(writes.slice(3), ['7e0404000000ff00ef', '7e0404f00001ff00ef', '7e0005030000ff00ef']);
});

test('melk: brillo de Lucero (0..255) a la escala del firmware', async () => {
  const { dev, writes } = fakeLight();
  dev.char = { writeAsync: async (buf) => writes.push(hex(buf)) };
  await dev.setBrightness(255);
  await dev.setBrightness(5);
  assert.deepStrictEqual(writes.map((w) => w.slice(6, 8)), [melk.BRIGHTNESS_MAX.toString(16).padStart(2, '0'), '02']);
});

test('melk: si se corta la conexión, el dispositivo se da por perdido', async () => {
  const { dev, peripheral } = fakeLight();
  await dev.open();
  let lost = false;
  dev.on('lost', () => (lost = true));
  peripheral.emit('disconnect');
  assert.ok(lost && dev.lost);
});
