// Transporte USB HID. Los paquetes largos se parten en reportes de 64 bytes,
// cada uno precedido por el report ID 0 (igual que SyncLight).
const { EventEmitter } = require('events');
const HID = require('node-hid');

const REPORT_SIZE = 64;

class HidTransport extends EventEmitter {
  constructor(path) {
    super();
    this.path = path;
    this.dev = null;
  }

  async open() {
    this.dev = await HID.HIDAsync.open(this.path);
    this.dev.on('data', (data) => this.emit('data', Buffer.from(data)));
    this.dev.on('error', (err) => this.emit('error', err));
  }

  async write(buf) {
    if (!this.dev) throw new Error('HID cerrado');
    for (let off = 0; off < buf.length; off += REPORT_SIZE) {
      const chunk = buf.subarray(off, off + REPORT_SIZE);
      const report = Buffer.alloc(chunk.length + 1);
      chunk.copy(report, 1);
      await this.dev.write(report);
    }
  }

  async close() {
    const dev = this.dev;
    this.dev = null;
    if (dev) {
      try {
        await dev.close();
      } catch {
        // ya estaba cerrado (por ejemplo, se desenchufó)
      }
    }
  }

  static async list() {
    try {
      return await HID.devicesAsync();
    } catch {
      return [];
    }
  }
}

module.exports = { HidTransport, REPORT_SIZE };
