// Dongle (ffaa:5656): no es una luz, es un puente hacia varias luces BLE.
// Cada 3 s pregunta qué luces tiene conectadas y las publica como dispositivos hijos.
// EXPERIMENTAL: no probado con hardware real.
const { EventEmitter } = require('events');
const { HidTransport } = require('../transport/hid');
const { Link, sleep } = require('../transport/link');
const ble = require('../protocol/ble');
const { BleLight } = require('./ble');

class Dongle extends EventEmitter {
  constructor({ path }) {
    super();
    this.path = path;
    this.kind = 'dongle';
    this.children = new Map(); // uuid -> BleLight
    this.missing = new Map(); // uuid -> cantidad de escaneos sin verlo
    this.timer = null;
    this.lost = false;
  }

  async open() {
    this.transport = new HidTransport(this.path);
    await this.transport.open();
    this.transport.on('error', () => {
      this.lost = true;
      this.emit('lost');
    });
    this.link = new Link(this.transport, { assemble: true });
    this.timer = setInterval(() => this.scan().catch(() => {}), 3000);
    this.scan().catch(() => {});
  }

  async scan() {
    if (this.scanning || this.lost) return;
    this.scanning = true;
    try {
      const match = (buf) => buf[5] === ble.ACTION.DONGLE_CHILDREN;
      await this.link.request((seq) => ble.dongleChildren(seq, 0), match, { timeout: 300 });
      await sleep(1000);
      const res = await this.link.request((seq) => ble.dongleChildren(seq, 1), match, { timeout: 500, settle: 80 });
      const found = ble.parseDongleChildren(res);
      for (const info of found) {
        this.missing.delete(info.uuid);
        if (this.children.has(info.uuid)) continue;
        const child = new BleLight({ path: `${this.path}#${info.uuid}`, parent: this, info });
        this.children.set(info.uuid, child);
        this.emit('child-added', child);
      }
      for (const [uuid, child] of this.children) {
        if (found.some((f) => f.uuid === uuid)) continue;
        // Se quita recién cuando falta en dos escaneos seguidos.
        const n = (this.missing.get(uuid) || 0) + 1;
        this.missing.set(uuid, n);
        if (n >= 2) {
          this.children.delete(uuid);
          this.missing.delete(uuid);
          this.emit('child-removed', child);
        }
      }
    } finally {
      this.scanning = false;
    }
  }

  async close() {
    clearInterval(this.timer);
    if (this.transport) await this.transport.close();
  }
}

module.exports = { Dongle };
