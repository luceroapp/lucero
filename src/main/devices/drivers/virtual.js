// Dispositivo de mentira para probar efectos y la interfaz sin hardware.
// Se activa en Ajustes > "Dispositivo virtual" o arrancando con "npm run virtual".
const { BaseDevice } = require('./base');

class VirtualLight extends BaseDevice {
  // single: una luz de un solo color que se arma con piezas (como las Bluetooth MELK).
  constructor({ index = 1, lamps = 57, single = false } = {}) {
    super({ path: `virtual:${index}`, kind: 'virtual' });
    this.info = { id: '001700', uuid: `virtual-${index}`, version: '9.9.9', lampsAmount: lamps, displaySize: 24 };
    if (single) {
      this.info = { id: 'VIRTUAL-BLE', uuid: `virtual-${index}`, version: '9.9.9', lampsAmount: 1, displaySize: 0, name: `Luz virtual ${index}` };
      Object.assign(this.caps, { color: true, brightness: true, frames: true, layout: 'single', noCompression: true, placeable: true });
      this.framesWritten = 0;
      return;
    }
    Object.assign(this.caps, {
      color: true,
      effects: 7,
      rhythm: 7,
      pcRhythm: true,
      brightness: true,
      speed: true,
      sensitivity: true,
      lamps: true,
      frames: true,
      layout: 'strip',
    });
    this.framesWritten = 0;
  }

  async setLampsAmount(n) {
    this.info.lampsAmount = n;
  }

  async writeFrame() {
    this.framesWritten += 1;
  }
}

module.exports = { VirtualLight };
