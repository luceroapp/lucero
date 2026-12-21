// El guardado explícito: lo que no se guarda nunca llega al disco.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store } = require('../src/main/store');

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lucero-')), 'lucero.json');
const onDisk = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const defaults = { settings: { fps: 30 }, devices: {} };

test('los cambios sin guardar no se escriben y se pueden descartar', () => {
  const file = tmpFile();
  const store = new Store(file, defaults);
  store.persist(['devices', 'abc'], { brightness: 80, mode: 'color' });
  assert.strictEqual(onDisk(file).devices.abc.brightness, 80);

  store.set(['devices', 'abc'], { brightness: 20, mode: 'color' });
  assert.ok(store.isDirty(['devices', 'abc']));
  assert.strictEqual(onDisk(file).devices.abc.brightness, 80, 'el disco no cambia');

  store.revert(['devices', 'abc']);
  assert.ok(!store.isDirty(['devices', 'abc']));
  assert.strictEqual(store.get('devices').abc.brightness, 80);
});

test('guardar una sección no guarda las otras', () => {
  const file = tmpFile();
  const store = new Store(file, defaults);
  store.persist(['devices', 'abc'], { brightness: 80 });
  store.set(['settings', 'fps'], 60);
  store.set(['devices', 'abc', 'brightness'], 10);

  store.commit(['settings']);
  assert.strictEqual(onDisk(file).settings.fps, 60);
  assert.strictEqual(onDisk(file).devices.abc.brightness, 80, 'la luz sigue sin guardar');
  assert.ok(store.isDirty(['devices', 'abc']));

  store.commit(['devices', 'abc']);
  assert.strictEqual(onDisk(file).devices.abc.brightness, 10);
  assert.ok(!store.isDirty(['devices']));
});

test('al reabrir se lee lo guardado', () => {
  const file = tmpFile();
  const a = new Store(file, defaults);
  a.set(['settings', 'fps'], 60);
  a.commit(['settings']);
  a.set(['settings', 'fps'], 10); // sin guardar
  const b = new Store(file, defaults);
  assert.strictEqual(b.get('settings').fps, 60);
  assert.ok(!b.isDirty(['settings']));
});
