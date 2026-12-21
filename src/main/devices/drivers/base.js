// Clase base de todos los dispositivos. Un driver nuevo hereda de acá y
// sobreescribe sólo los comandos que su hardware entienda.
const { EventEmitter } = require('events');

class BaseDevice extends EventEmitter {
  constructor({ path, usbPid = 0, kind = 'unknown' } = {}) {
    super();
    this.path = path;
    this.usbPid = usbPid;
    this.kind = kind;
    // Lo que el dispositivo informa sobre sí mismo (se completa en open()).
    this.info = { id: '', uuid: '', version: '0.0.0', lampsAmount: 0, displaySize: 0 };
    // Qué sabe hacer. La interfaz muestra u oculta controles según esto.
    this.caps = {
      color: false,
      effects: 0, // cantidad de efectos dinámicos del firmware
      rhythm: 0, // cantidad de efectos de ritmo del firmware
      pcRhythm: false, // el firmware acepta el nivel de audio de la PC
      brightness: false,
      speed: false,
      sensitivity: false,
      lamps: false, // se puede cambiar la cantidad de LEDs
      autoOff: false,
      white: false,
      storedSchedules: false, // guarda horarios en la propia luz (experimental)
      frames: false, // acepta colores por LED (sincronización y efectos de Lucero)
      layout: 'strip', // strip | grid | keyboard | single
    };
    this.pendingFrame = null;
    this.flushing = false;
    this.lost = false;
  }

  get uuid() {
    return this.info.uuid;
  }

  async open() {}
  async close() {}

  // --- Comandos (por defecto no hacen nada) ---
  async off() {}
  async setColor(/* r, g, b, lamps */) {}
  async setEffect(/* type, index */) {}
  async setBrightness(/* 0..255 */) {}
  async setSpeed(/* valor del firmware */) {}
  async setSensitivity(/* 0..100 */) {}
  async setRhythmLevel(/* effectIndex, level 0..100 */) {}
  async setLampsAmount(/* n */) {}
  async setAutoOff(/* enabled, minutes */) {}
  async setWhite(/* mode, value */) {}
  async syncClock(/* Date */) {}
  async storeSchedule(/* { action, time, days }, anterior */) {}
  async clearSchedule(/* { action, time } */) {}
  async startStreaming() {}
  async stopStreaming() {}

  // Cuadros de colores por LED. Si llegan más rápido de lo que el USB los
  // puede mandar, se descartan los viejos y siempre se envía el último.
  sendFrame(rgb) {
    this.pendingFrame = rgb;
    if (!this.flushing) this._flush();
  }

  async _flush() {
    this.flushing = true;
    try {
      while (this.pendingFrame && !this.lost) {
        const frame = this.pendingFrame;
        this.pendingFrame = null;
        await this.writeFrame(frame);
      }
    } catch (err) {
      this.emit('io-error', err);
    } finally {
      this.flushing = false;
    }
  }

  // rgb: Uint8Array con 3 bytes por LED, ya corregido (calibración, orden de colores...).
  async writeFrame(/* rgb */) {}

  markLost() {
    if (this.lost) return;
    this.lost = true;
    this.emit('lost');
  }
}

module.exports = { BaseDevice };
