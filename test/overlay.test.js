// Reacciones en el proceso principal: una luz en color fijo acepta cuadros durante el destello
// y al terminar vuelve sola a su color.
const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('events');
const { Controller } = require('../src/main/controller');

function setup(mode) {
  const calls = [];
  const dev = Object.assign(new EventEmitter(), {
    uuid: 'luz', info: { id: 'X' }, caps: { frames: true }, streaming: false,
    startStreaming: async () => calls.push('start'),
    stopStreaming: async () => calls.push('stop'),
    sendFrame: (rgb) => calls.push(`frame ${[...rgb].slice(0, 3).join(',')}`),
    setColor: async (r, g, b) => calls.push(`color ${r},${g},${b}`),
    off: async () => calls.push('off'),
  });
  const data = { settings: { compression: false }, devices: { luz: { mode, color: '#00ff00', calibration: { r: 255, g: 255, b: 255 }, wireMap: 'RGB' } } };
  const store = { get: (k) => data[k], persist() {}, isDirty: () => false };
  const manager = Object.assign(new EventEmitter(), { find: (u) => (u === 'luz' ? dev : null), list: () => [dev] });
  return { controller: new Controller({ store, manager, log: { info() {}, warn() {}, error() {} } }), calls };
}

test('color fijo: durante la reacción pasan los cuadros y después vuelve el color', async () => {
  const { controller, calls } = setup('color');
  controller.frame('luz', [255, 0, 0]);
  assert.deepStrictEqual(calls, [], 'sin reacción, los cuadros no pasan');
  await controller.setOverlay('luz', true);
  controller.frame('luz', [255, 0, 0]);
  await controller.setOverlay('luz', false);
  assert.deepStrictEqual(calls, ['start', 'frame 255,0,0', 'stop', 'color 0,255,0']);
});

test('una luz apagada no reacciona, ni con las luces pausadas', async () => {
  const off = setup('off');
  await off.controller.setOverlay('luz', true);
  off.controller.frame('luz', [255, 0, 0]);
  assert.deepStrictEqual(off.calls, []);
  const paused = setup('color');
  paused.controller.paused = true;
  await paused.controller.setOverlay('luz', true);
  assert.deepStrictEqual(paused.calls, []);
});
