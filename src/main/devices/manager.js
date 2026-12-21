// Descubre controladores conectados, los abre y avisa cuando aparecen o desaparecen.
// Para agregar un tipo de controlador nuevo: sumá una regla en detect() y su driver.
const { EventEmitter } = require('events');
const C = require('./constants');
const { HidTransport } = require('./transport/hid');
const { SerialTransport } = require('./transport/serial');
const { WiredLight } = require('./drivers/wired');
const { Peripheral } = require('./drivers/peripheral');
const { BleLight } = require('./drivers/ble');
const { Dongle } = require('./drivers/dongle');
const { VirtualLight } = require('./drivers/virtual');
const { MelkLight } = require('./drivers/melk');
const { BluetoothRadio } = require('./transport/bluetooth');
const melk = require('./protocol/melk');

const SCAN_MS = 2000;
const RETRY_MS = 10000;

const is = (d, k) => d.vendorId === k.vid && d.productId === k.pid;

async function detect(radio) {
  const found = [];
  const hid = await HidTransport.list();
  for (const d of hid) {
    if (is(d, C.LIGHT) && d.interface === 0 && d.manufacturer === C.MANUFACTURER) {
      found.push({ path: d.path, usbPid: d.productId, Driver: WiredLight });
    } else if ((is(d, C.KEYBOARD) || is(d, C.MOUSE)) && d.interface === 2) {
      found.push({ path: d.path, usbPid: d.productId, Driver: Peripheral });
    } else if (is(d, C.DONGLE) && d.interface === 2 && d.manufacturer === C.MANUFACTURER) {
      found.push({ path: d.path, usbPid: d.productId, Driver: Dongle });
    } else if (is(d, C.BLE) && d.interface === 2 && d.manufacturer === C.MANUFACTURER) {
      found.push({ path: d.path, usbPid: d.productId, Driver: BleLight });
    }
  }
  // Con un dongle conectado, SyncLight ignora los adaptadores BLE sueltos.
  const result = found.some((f) => f.Driver === Dongle) ? found.filter((f) => f.Driver !== BleLight) : found;

  for (const p of await SerialTransport.list()) {
    const pid = p.productId && parseInt(p.productId, 16);
    const vid = p.vendorId && parseInt(p.vendorId, 16);
    if (vid === C.CDC.vid && pid === C.CDC.pid) {
      result.push({ path: p.path, usbPid: pid, Driver: WiredLight, serial: true });
    }
  }

  // Luces Bluetooth que se anunciaron hace poco (o que ya están conectadas).
  if (radio) {
    for (const ble of radio.list(melk.NAME_PATTERN)) {
      result.push({ path: `ble:${ble.id}`, Driver: MelkLight, ble });
    }
  }
  return result;
}

class DeviceManager extends EventEmitter {
  constructor({ log = console } = {}) {
    super();
    this.log = log;
    this.byPath = new Map(); // path -> driver (incluye dongles)
    this.failed = new Map(); // path -> momento del último intento fallido
    this.virtual = new Map();
    this.timer = null;
    this.radio = new BluetoothRadio({ log });
  }

  start() {
    this.radio.start();
    this.scan();
    this.timer = setInterval(() => this.scan(), SCAN_MS);
  }

  // Luces utilizables (sin los dongles, con sus hijos y los virtuales).
  list() {
    const out = [];
    for (const dev of this.byPath.values()) {
      if (dev instanceof Dongle) out.push(...dev.children.values());
      else out.push(dev);
    }
    return out.concat([...this.virtual.values()]);
  }

  find(uuid) {
    return this.list().find((d) => d.uuid === uuid) || null;
  }

  async scan() {
    if (this.scanning) return;
    this.scanning = true;
    try {
      const found = await detect(this.radio);
      const paths = new Set(found.map((f) => f.path));
      for (const [path, dev] of this.byPath) {
        if (!paths.has(path) || dev.lost) await this.remove(path);
      }
      for (const f of found) {
        if (this.byPath.has(f.path)) continue;
        const lastFail = this.failed.get(f.path);
        if (lastFail && Date.now() - lastFail < RETRY_MS) continue;
        await this.connect(f);
      }
    } catch (err) {
      this.log.error('[dispositivos] error al escanear:', err);
    } finally {
      this.scanning = false;
    }
  }

  async connect(found) {
    const { path, Driver } = found;
    const dev = new Driver(found);
    try {
      await dev.open();
    } catch (err) {
      this.log.warn(`[dispositivos] no se pudo abrir ${path}: ${err.message}`);
      this.failed.set(path, Date.now());
      await dev.close().catch(() => {});
      return;
    }
    this.failed.delete(path);

    if (dev instanceof Dongle) {
      this.byPath.set(path, dev);
      dev.on('child-added', (child) => this.added(child));
      dev.on('child-removed', (child) => this.emit('removed', child));
      dev.on('lost', () => this.remove(path));
      this.log.info('[dispositivos] dongle conectado');
      return;
    }
    // El mismo dispositivo no se agrega dos veces (por ejemplo por HID y serie).
    if (this.list().some((d) => d.uuid === dev.uuid)) {
      await dev.close();
      return;
    }
    this.byPath.set(path, dev);
    dev.on('lost', () => this.remove(path));
    this.added(dev);
  }

  added(dev) {
    const { id, uuid, version, lampsAmount } = dev.info;
    this.log.info(`[dispositivos] conectado ${id} uuid=${uuid} fw=${version} leds=${lampsAmount} (${dev.kind})`);
    this.emit('added', dev);
  }

  async remove(path) {
    const dev = this.byPath.get(path);
    if (!dev) return;
    this.byPath.delete(path);
    if (dev instanceof Dongle) {
      for (const child of dev.children.values()) this.emit('removed', child);
    } else {
      this.emit('removed', dev);
    }
    await dev.close().catch(() => {});
    this.log.info(`[dispositivos] desconectado ${path}`);
  }

  setVirtual(enabled) {
    if (enabled && !this.virtual.size) {
      // Una tira y dos luces de piezas, para probar Mi setup sin hardware.
      for (const dev of [new VirtualLight({ index: 1 }), new VirtualLight({ index: 2, single: true }), new VirtualLight({ index: 3, single: true })]) {
        this.virtual.set(dev.path, dev);
        this.added(dev);
      }
    } else if (!enabled) {
      for (const dev of this.virtual.values()) this.emit('removed', dev);
      this.virtual.clear();
    }
  }

  async closeAll() {
    clearInterval(this.timer);
    await this.radio.stop();
    for (const path of [...this.byPath.keys()]) await this.remove(path);
  }
}

module.exports = { DeviceManager };
