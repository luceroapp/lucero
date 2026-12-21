// Transporte por puerto serie (tiras 1a86:fe0c). "serialport" es opcional:
// si no está instalado, simplemente no se detectan estas tiras.
const { EventEmitter } = require('events');

let SerialPort = null;
try {
  ({ SerialPort } = require('serialport'));
} catch {
  SerialPort = null;
}

class SerialTransport extends EventEmitter {
  constructor(path) {
    super();
    this.path = path;
    this.port = null;
  }

  async open() {
    if (!SerialPort) throw new Error('serialport no está instalado');
    this.port = new SerialPort({ path: this.path, baudRate: 115200, dataBits: 8, autoOpen: false });
    await new Promise((resolve, reject) => this.port.open((err) => (err ? reject(err) : resolve())));
    this.port.on('data', (data) => this.emit('data', data));
    this.port.on('error', (err) => this.emit('error', err));
    this.port.on('close', () => this.emit('error', new Error('puerto cerrado')));
  }

  write(buf) {
    return new Promise((resolve, reject) => {
      if (!this.port) return reject(new Error('puerto cerrado'));
      this.port.write(buf, (err) => (err ? reject(err) : this.port.drain(() => resolve())));
    });
  }

  async close() {
    const port = this.port;
    this.port = null;
    if (port && port.isOpen) await new Promise((resolve) => port.close(() => resolve()));
  }

  static async list() {
    if (!SerialPort) return [];
    try {
      return await SerialPort.list();
    } catch {
      return [];
    }
  }
}

module.exports = { SerialTransport, available: () => Boolean(SerialPort) };
