// Luces Bluetooth "MELK-*" de la app Lotus Lamp X (paneles hexagonales, barras, tiras).
// Toda la luz muestra un solo color: Lucero la trata como un único LED que cubre toda
// la pantalla (layout "single"), así que Pantalla manda el color promedio.
const { BaseDevice } = require('./base');
const melk = require('../protocol/melk');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CONNECT_MS = 15000;
const HANDSHAKE_GAP = 500;
// Espera entre los comandos de hora y horario (la misma que en el saludo, por prudencia).
const CLOCK_GAP = 500;
// Bluetooth no aguanta 30 cuadros por segundo: como máximo ~16 colores por segundo.
const FRAME_GAP = 60;

function withTimeout(promise, ms, message) {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    }),
  ]);
}

class MelkLight extends BaseDevice {
  // opts.ble: { id, name, peripheral } que encontró la radio Bluetooth.
  constructor(opts) {
    super({ ...opts, kind: 'bluetooth' });
    this.peripheral = opts.ble.peripheral;
    const { model, suffix } = melk.parseName(opts.ble.name);
    const mac = String(this.peripheral.address || opts.ble.id).replace(/[^0-9a-f]/gi, '').toLowerCase();
    this.info = {
      id: model,
      uuid: `melk-${mac}`,
      version: '',
      lampsAmount: 1,
      displaySize: 0,
      name: suffix ? `${model} ${suffix}` : model,
    };
    Object.assign(this.caps, {
      color: true,
      brightness: true,
      frames: true,
      layout: 'single',
      // Tiene su propia fuente: no hace falta limitar la potencia como en las tiras USB.
      noCompression: true,
      // Se arma con piezas: al conectarla se elige qué producto es (paneles, barras...).
      placeable: true,
      storedSchedules: true,
    });
    this.char = null;
    this.powered = null; // null = no sabemos (la luz guarda su último estado)
    this.lastColor = null;
    this.lastWrite = 0;
    this.queue = Promise.resolve();
  }

  async open() {
    const p = this.peripheral;
    await withTimeout(p.connectAsync(), CONNECT_MS, 'La luz no aceptó la conexión (¿está conectada al celular?)');
    p.once('disconnect', () => this.markLost());
    const { characteristics } = await withTimeout(
      p.discoverSomeServicesAndCharacteristicsAsync([melk.SERVICE], [melk.WRITE]),
      CONNECT_MS,
      'La luz no mostró sus servicios',
    );
    this.char = characteristics.find((c) => c.uuid === melk.WRITE) || null;
    if (!this.char) throw new Error('La luz no tiene la característica FFF3');
    for (const packet of melk.handshake()) {
      await this.write(packet);
      await sleep(HANDSHAKE_GAP);
    }
  }

  async close() {
    this.pendingFrame = null;
    this.char = null;
    await this.peripheral.disconnectAsync().catch(() => {});
  }

  // Las escrituras van de a una, en orden.
  write(packet) {
    const run = this.queue.then(async () => {
      if (this.lost || !this.char) return;
      await this.char.writeAsync(packet, true);
      this.lastWrite = Date.now();
    });
    this.queue = run.catch(() => {});
    return run.catch((err) => {
      this.emit('io-error', err);
      this.markLost();
    });
  }

  async ensureOn() {
    if (this.powered === true) return;
    await this.write(melk.powerOn());
    this.powered = true;
  }

  async off() {
    this.lastColor = null;
    this.powered = false;
    await this.write(melk.powerOff());
  }

  // Apagado de la PC: se manda sin esperar, porque Windows puede cerrar Lucero en cualquier momento.
  emergencyOff() {
    if (!this.char) return false;
    this.char.writeAsync(melk.powerOff(), true).catch(() => {});
    return true;
  }

  async setColor(r, g, b) {
    await this.ensureOn();
    this.lastColor = `${r},${g},${b}`;
    await this.write(melk.color(r, g, b));
  }

  // value: 0..255 (como el resto de los dispositivos).
  async setBrightness(value) {
    await this.write(melk.brightness(Math.max(1, Math.round((value * melk.BRIGHTNESS_MAX) / 255))));
  }

  // --- Horarios guardados en la luz (experimental, sólo si la opción está prendida) ---

  // La luz no contesta: que no falle quiere decir que se mandó, no que la luz lo haya entendido.
  async send(packet) {
    await this.write(packet);
    if (this.lost || !this.char) throw new Error('Se cortó la conexión con la luz');
  }

  async syncClock(date = new Date()) {
    await this.send(melk.setClock(date));
  }

  // previous: el horario que Lucero había guardado con esa misma acción. Se desactiva antes, por si
  // la luz guarda varios en vez de pisar el anterior.
  async storeSchedule(schedule, previous = null) {
    const packet = melk.setTimer(schedule); // si está mal, falla antes de mandar nada
    await this.syncClock();
    await sleep(CLOCK_GAP);
    if (previous) {
      await this.send(melk.clearTimer(previous));
      await sleep(CLOCK_GAP);
    }
    await this.send(packet);
  }

  async clearSchedule(stored) {
    await this.send(melk.clearTimer(stored));
  }

  async startStreaming() {
    this.lastColor = null;
    await this.ensureOn();
  }

  async writeFrame(rgb) {
    const [r, g, b] = rgb;
    const key = `${r},${g},${b}`;
    if (key === this.lastColor && this.powered) return;
    const wait = this.lastWrite + FRAME_GAP - Date.now();
    if (wait > 0) await sleep(wait);
    await this.setColor(r, g, b);
  }
}

module.exports = { MelkLight };
