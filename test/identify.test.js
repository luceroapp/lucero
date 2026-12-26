// "Identificar": la luz parpadea en blanco para saber cuál es.
const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('events');
const { Controller } = require('../src/main/controller');

function setup(mode, compression) {
  const calls = [];
  const dev = Object.assign(new EventEmitter(), {
    uuid: 'luz', info: { id: 'X' }, caps: { frames: true }, streaming: false,
    setColor: async (r, g, b) => calls.push(`${r},${g},${b}`),
    off: async () => calls.push('off'),
  });
  const data = { settings: { compression }, devices: { luz: { mode, color: '#00ff00', wireMap: 'RGB' } } };
  const store = { get: (k) => data[k], persist() {}, isDirty: () => false };
  const manager = Object.assign(new EventEmitter(), { find: () => dev, list: () => [dev] });
  return { controller: new Controller({ store, manager, log: { info() {}, warn() {}, error() {} } }), calls };
}

test('Identificar: tres parpadeos, con el límite de energía USB, y vuelve a como estaba', async () => {
  for (const [mode, end] of [['color', '0,255,0'], ['off', 'off'], ['external', '0,255,0']]) {
    const { controller, calls } = setup(mode, true);
    await controller.identify('luz');
    assert.deepStrictEqual(calls, ['85,85,85', '0,0,0', '85,85,85', '0,0,0', '85,85,85', '0,0,0', end], mode);
  }
});
