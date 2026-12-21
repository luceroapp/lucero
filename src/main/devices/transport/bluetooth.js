// Radio Bluetooth LE de la PC (Bluetooth de Windows, a través de @stoprocent/noble).
// Escucha los anuncios todo el tiempo y recuerda qué luces se vieron hace poco, así el
// manager las trata igual que a los dispositivos USB: aparecen, se conectan, desaparecen.
const { EventEmitter } = require('events');

// Una luz que no se anuncia hace este tiempo se da por desaparecida (salvo que esté conectada).
const SEEN_MS = 15000;

class BluetoothRadio extends EventEmitter {
  constructor({ log = console } = {}) {
    super();
    this.log = log;
    this.noble = null;
    this.state = 'off';
    this.seen = new Map(); // id -> { id, name, peripheral, lastSeen }
  }

  start() {
    if (this.noble) return;
    try {
      const { withBindings } = require('@stoprocent/noble');
      this.noble = withBindings('default');
    } catch (err) {
      this.state = 'unavailable';
      this.log.warn(`[bluetooth] no disponible: ${err.message}`);
      return;
    }
    this.noble.on('stateChange', (state) => {
      this.state = state;
      this.log.info(`[bluetooth] estado: ${state}`);
      if (state === 'poweredOn') this.scan();
    });
    this.noble.on('discover', (p) => {
      const name = p.advertisement?.localName;
      if (!name) return;
      const prev = this.seen.get(p.id);
      this.seen.set(p.id, { id: p.id, name: prev?.name || name, peripheral: p, lastSeen: Date.now() });
    });
    if (this.noble.state === 'poweredOn') this.scan();
  }

  scan() {
    // allowDuplicates: cada anuncio actualiza lastSeen.
    this.noble.startScanningAsync([], true).catch((err) => this.log.warn(`[bluetooth] no se pudo escanear: ${err.message}`));
  }

  // Luces cuyo nombre cumple "pattern", vistas hace poco o conectadas.
  list(pattern) {
    const now = Date.now();
    const out = [];
    for (const entry of this.seen.values()) {
      if (!pattern.test(entry.name)) continue;
      const state = entry.peripheral.state;
      const busy = state === 'connected' || state === 'connecting';
      if (busy || now - entry.lastSeen < SEEN_MS) out.push(entry);
    }
    return out;
  }

  async stop() {
    if (!this.noble) return;
    await this.noble.stopScanningAsync().catch(() => {});
  }
}

module.exports = { BluetoothRadio };
