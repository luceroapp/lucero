// Tiras cableadas: HID 1a86:fe07 (la más común) y serie 1a86:fe0c.
const { BaseDevice } = require('./base');
const { HidTransport } = require('../transport/hid');
const { SerialTransport } = require('../transport/serial');
const { Link, sleep } = require('../transport/link');
const wired = require('../protocol/wired');
const { toSegments, solid } = require('../segments');
const { UNKNOWN_ID } = require('../constants');

// Compara versiones "1.9.4" >= "1.8.0".
function versionAtLeast(version, min) {
  const a = String(version).split('.').map(Number);
  const b = min.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return true;
}

const isInvalidUuid = (uuid) => !uuid || uuid === '0000000000000000' || uuid.includes(',');

class WiredLight extends BaseDevice {
  constructor(opts) {
    super({ ...opts, kind: opts.serial ? 'serial' : 'hid' });
    this.serial = Boolean(opts.serial);
  }

  async open() {
    this.transport = this.serial ? new SerialTransport(this.path) : new HidTransport(this.path);
    await this.transport.open();
    this.transport.on('error', () => this.markLost());
    this.link = new Link(this.transport);
    this.link.on('packet', (buf) => {
      const status = wired.parseSyncReport(buf);
      if (status !== null) this.emit('sync-button', status);
    });

    const info = await this.readInfo();
    if (!info) throw new Error('El dispositivo no respondió a la lectura de información');
    if (isInvalidUuid(info.uuid)) throw new Error(`UUID inválido: ${info.uuid}`);
    this.info = info;

    const v = info.version;
    this.syncFrames = versionAtLeast(v, '1.0.3');
    this.hasTurnOff = versionAtLeast(v, '1.8.0');
    this.hasLampsCmd = versionAtLeast(v, '1.7.1');
    Object.assign(this.caps, {
      color: true,
      effects: 7,
      rhythm: 7,
      pcRhythm: versionAtLeast(v, '1.8.2'),
      brightness: true,
      speed: true,
      sensitivity: true,
      lamps: true,
      autoOff: true,
      frames: true,
      layout: 'strip',
    });

    // Evita que la tira "tipee" la URL del fabricante (su interfaz 1 es un teclado).
    await sleep(80);
    await this.link.send((seq) => wired.openUrl(seq, 0), 20);
  }

  // La primera lectura a veces devuelve basura (ID 040404): se reintenta como SyncLight.
  async readInfo() {
    for (let attempt = 0; attempt < 4; attempt++) {
      const res = await this.link.request(
        (seq) => wired.readInfo(seq),
        (buf, seq) => buf[3] === seq && buf[4] !== wired.ACTION.SYNC_REPORT,
        { timeout: 500 },
      );
      if (res && res.length >= 24) {
        const info = wired.parseInfo(res);
        if (info.id !== UNKNOWN_ID) return info;
      }
      await sleep(250);
    }
    return null;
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
    if (this.hasTurnOff) await this.cmd((seq) => wired.turnOff(seq));
    await this.cmd((seq) => wired.sectionLed(seq, solid(0, 0, 0, this.info.lampsAmount)));
  }

  // Paquetes para el apagado sincrónico de emergencia (ver emergency.js). Sólo HID.
  shutdownPackets() {
    if (this.serial || !this.link) return null;
    const packets = [wired.sectionLed(this.link.nextSeq(), solid(0, 0, 0, this.info.lampsAmount))];
    if (this.hasTurnOff) packets.unshift(wired.turnOff(this.link.nextSeq()));
    return { path: this.path, packets };
  }

  async setColor(r, g, b) {
    await this.cmd((seq) => wired.sectionLed(seq, solid(r, g, b, this.info.lampsAmount)));
  }

  async setEffect(type, index) {
    await this.cmd((seq) => wired.ledEffect(seq, type, index));
  }

  async setBrightness(value) {
    await this.cmd((seq) => wired.brightness(seq, Math.max(5, Math.min(255, Math.round(value)))));
  }

  // value: el que espera el firmware (más bajo = más rápido).
  async setSpeed(value) {
    await this.cmd((seq) => wired.dynamicSpeed(seq, value));
  }

  async setSensitivity(value) {
    await this.cmd((seq) => wired.soundSensitivity(seq, value));
  }

  async setRhythmLevel(index, level) {
    if (!this.caps.pcRhythm) return;
    await this.cmd((seq) => wired.computerRhythm(seq, index, level), 0);
  }

  async setLampsAmount(n) {
    n = Math.max(1, Math.min(254, Math.round(n)));
    if (this.hasLampsCmd) {
      await this.cmd((seq) => wired.lampsAmount(seq, n), 100);
    } else {
      const id = Buffer.from(this.info.id, 'hex');
      await this.cmd((seq) => wired.writeInfo(seq, id.readUInt16BE(0), id[2], this.info.displaySize, n), 100);
    }
    this.info.lampsAmount = n;
  }

  async setAutoOff(enabled, minutes) {
    await this.cmd((seq) => wired.autoOff(seq, enabled ? 1 : 0, minutes));
  }

  async setWhite(mode, value) {
    await this.cmd((seq) => wired.whiteBright(seq, mode, value));
  }

  async writeFrame(rgb) {
    const segments = toSegments(rgb);
    if (this.syncFrames) {
      await this.link.send((seq) => wired.syncFrame(seq, segments));
      return;
    }
    // Firmware muy viejo (<= 1.0.2): se manda con SECTION_LED en tandas de 11 segmentos.
    for (let i = 0; i < segments.length; i += 11) {
      const part = segments.slice(i, i + 11);
      await this.link.send((seq) => wired.sectionLed(seq, part), 20);
    }
  }
}

module.exports = { WiredLight, versionAtLeast };
