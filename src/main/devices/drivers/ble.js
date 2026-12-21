// Luces BLE: por el adaptador USB (ffaa:5555) o como hijas de un dongle (ffaa:5656).
// EXPERIMENTAL: no probado con hardware real.
const { BaseDevice } = require('./base');
const { HidTransport } = require('../transport/hid');
const { Link, sleep } = require('../transport/link');
const ble = require('../protocol/ble');
const catalog = require('../catalog');

class BleLight extends BaseDevice {
  // Si se pasa "parent" (un Dongle), los comandos viajan por el enlace del dongle.
  constructor(opts) {
    super({ ...opts, kind: 'ble' });
    this.parent = opts.parent || null;
    if (opts.info) this.setInfo(opts.info);
  }

  setInfo(info) {
    this.info = { ...info };
    this.mac = info.mac;
    Object.assign(this.caps, {
      color: true,
      effects: 7,
      rhythm: 7,
      brightness: true,
      speed: true,
      sensitivity: true,
      lamps: true,
      frames: true,
      white: Boolean(catalog.product(info.id)?.whiteColor),
      layout: 'grid',
      // El firmware BLE corrige el orden de colores él mismo (lineSequence).
      hardwareWireMap: true,
    });
  }

  get link() {
    return this.parent ? this.parent.link : this.ownLink;
  }

  async open() {
    if (this.parent) return;
    this.transport = new HidTransport(this.path);
    await this.transport.open();
    this.transport.on('error', () => this.markLost());
    this.ownLink = new Link(this.transport, { assemble: true });
    const res = await this.ownLink.request(
      (seq) => ble.readInfo(seq),
      (buf) => buf[5] === ble.ACTION.READ_INFO,
      { timeout: 600, settle: 60 },
    );
    if (!res || res.length < 31) throw new Error('El adaptador BLE no respondió');
    this.setInfo(ble.parseInfo(res));
    await sleep(80);
    await this.cmd((seq) => ble.openUrl(seq, this.mac, 0));
  }

  async close() {
    this.pendingFrame = null;
    if (this.transport) await this.transport.close();
  }

  cmd(build, gap = 30) {
    if (this.lost || !this.link) return Promise.resolve();
    return this.link.send(build, gap).catch(() => this.markLost());
  }

  async off() {
    await this.cmd((seq) => ble.switchStatus(seq, this.mac, 0));
  }

  shutdownPackets() {
    if (!this.link || !this.mac) return null;
    const path = this.parent ? this.parent.path : this.path;
    return { path, packets: [ble.switchStatus(this.link.nextSeq(), this.mac, 0)] };
  }

  async setColor(r, g, b) {
    await this.cmd((seq) => ble.color(seq, this.mac, r, g, b));
  }

  async setEffect(type, index) {
    await this.cmd((seq) => ble.effect(seq, this.mac, type, index));
  }

  async setBrightness(value) {
    await this.cmd((seq) => ble.brightness(seq, this.mac, Math.round(value)));
  }

  async setSpeed(value) {
    await this.cmd((seq) => ble.speed(seq, this.mac, value));
  }

  async setSensitivity(value) {
    await this.cmd((seq) => ble.sensitivity(seq, this.mac, value));
  }

  async setLampsAmount(n) {
    await this.cmd((seq) => ble.ledQuantity(seq, this.mac, n));
    this.info.lampsAmount = n;
  }

  async setWhite(mode, value) {
    // El firmware BLE usa 255 para los modos 1 y 2 de blanco.
    await this.cmd((seq) => ble.white(seq, this.mac, mode === 1 || mode === 2 ? 255 : 1, value));
  }

  async setWireMap(wireMap) {
    const order = ['RGB', 'RBG', 'GRB', 'GBR', 'BRG', 'BGR'].indexOf(wireMap);
    if (order >= 0) await this.cmd((seq) => ble.lineSequence(seq, this.mac, order, 0));
  }

  async startStreaming() {
    await this.cmd((seq) => ble.syncStatus(seq, this.mac, 1));
  }

  async stopStreaming() {
    await this.cmd((seq) => ble.syncStatus(seq, this.mac, 0));
  }

  // El cuadro BLE es la grilla de bordes (ver layout "grid" en el renderer).
  async writeFrame(rgb) {
    const { cols, rows } = this.grid || { cols: 16, rows: 9 };
    await this.link.send((seq) => ble.syncFrame(seq, Array.from(rgb), cols, rows, cols, rows));
  }
}

module.exports = { BleLight };
