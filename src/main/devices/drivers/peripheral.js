// Teclado (145f:0339) y mouse (145f:0377). EXPERIMENTAL: no probado con hardware.
const { BaseDevice } = require('./base');
const { HidTransport } = require('../transport/hid');
const { Link, sleep } = require('../transport/link');
const periph = require('../protocol/peripheral');
const C = require('../constants');

class Peripheral extends BaseDevice {
  constructor(opts) {
    super({ ...opts, kind: 'hid' });
    this.isKeyboard = opts.usbPid === C.KEYBOARD.pid;
  }

  async open() {
    this.transport = new HidTransport(this.path);
    await this.transport.open();
    this.transport.on('error', () => this.markLost());
    this.link = new Link(this.transport);

    const match = (buf, seq) => buf[3] === seq;
    const uuidRes = await this.link.request((seq) => periph.readUuid(seq), match, { timeout: 500 });
    if (!uuidRes) throw new Error('El periférico no respondió');
    this.info = {
      id: this.isKeyboard ? '000000000001' : '000000000002',
      uuid: uuidRes.subarray(5, 55).toString('hex'),
      version: '9.9.9',
      lampsAmount: this.isKeyboard ? C.KEYBOARD_GRID.cols * C.KEYBOARD_GRID.rows - C.KEYBOARD_SKIP_INDICES.length : 1,
      displaySize: 0,
    };
    Object.assign(this.caps, {
      color: true,
      effects: 7,
      brightness: true,
      frames: true,
      layout: this.isKeyboard ? 'keyboard' : 'single',
    });
  }

  async close() {
    this.pendingFrame = null;
    if (this.transport) await this.transport.close();
  }

  cmd(build, gap = 20) {
    if (this.lost) return Promise.resolve();
    return this.link.send(build, gap).catch(() => this.markLost());
  }

  async off() {
    await this.cmd((seq) => periph.color(seq, 0, 0, 0));
  }

  shutdownPackets() {
    if (!this.link) return null;
    return { path: this.path, packets: [periph.color(this.link.nextSeq(), 0, 0, 0)] };
  }

  async setColor(r, g, b) {
    await this.cmd((seq) => periph.color(seq, r, g, b));
  }

  async setEffect(type, index) {
    await this.cmd((seq) => periph.effect(seq, index));
  }

  async setBrightness(value) {
    await this.cmd((seq) => periph.brightness(seq, Math.round(value)));
  }

  async startStreaming() {
    await this.cmd((seq) => periph.color(seq, 0, 0, 0));
    await sleep(20);
    await this.cmd(() => periph.syncMode());
  }

  async writeFrame(rgb) {
    if (!this.isKeyboard) {
      await this.link.send((seq) => periph.singleColor(seq, rgb[0], rgb[1], rgb[2]));
      return;
    }
    const colors = [];
    for (let i = 0; i + 2 < rgb.length; i += 3) colors.push([rgb[i], rgb[i + 1], rgb[i + 2]]);
    for (let page = 0; page * 14 < colors.length; page++) {
      const chunk = colors.slice(page * 14, (page + 1) * 14);
      await this.link.send(() => periph.keyColors(chunk, page));
    }
  }
}

module.exports = { Peripheral };
