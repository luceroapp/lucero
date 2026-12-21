// Compara los codificadores de Lucero contra paquetes generados por el código
// original de SyncLight (test/fixtures/protocol-golden.json).
const test = require('node:test');
const assert = require('node:assert');
const golden = require('./fixtures/protocol-golden.json');

const protocols = {
  wired: require('../src/main/devices/protocol/wired'),
  ble: require('../src/main/devices/protocol/ble'),
  peripheral: require('../src/main/devices/protocol/peripheral'),
};
// Paquetes que no llevan número de secuencia.
const NO_SEQ = new Set(['peripheral.syncMode', 'peripheral.keyColors']);

for (const v of golden) {
  test(`${v.group}.${v.name}(${JSON.stringify(v.args).slice(0, 60)})`, () => {
    const fn = protocols[v.group][v.name];
    assert.strictEqual(typeof fn, 'function', `falta ${v.group}.${v.name}`);
    const buf = NO_SEQ.has(`${v.group}.${v.name}`) ? fn(...v.args) : fn(v.seq, ...v.args);
    assert.strictEqual(buf.toString('hex'), v.hex);
  });
}

test('parseInfo de la tira cableada', () => {
  const { parseInfo } = protocols.wired;
  const buf = Buffer.alloc(64);
  buf.write('RB', 0, 'latin1');
  Buffer.from('001700', 'hex').copy(buf, 5);
  buf[8] = 24;
  buf[11] = 57;
  Buffer.from('0123456789abcdef', 'hex').copy(buf, 12);
  buf[21] = 1; buf[22] = 9; buf[23] = 4;
  assert.deepStrictEqual(parseInfo(buf), {
    id: '001700', displaySize: 24, lampsAmount: 57, uuid: '0123456789abcdef', version: '1.9.4',
  });
});
