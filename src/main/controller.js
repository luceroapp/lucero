// Une los dispositivos conectados con su configuración guardada:
// aplica modos, reenvía los cuadros que calcula la interfaz y maneja bloqueo/suspensión.
const { EventEmitter } = require('events');
const { deepMerge } = require('./store');
const { deviceConfig } = require('./defaults');
const catalog = require('./devices/catalog');
const { cleanSchedule } = require('./schedule');
const { prepare, hexToRgb } = require('./devices/color');
const { turnOffAllSync } = require('./devices/emergency');

const STREAMING = new Set(['screen', 'software', 'music']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const toByte = (pct) => Math.max(5, Math.floor((255 * pct) / 100));

class Controller extends EventEmitter {
  // aspectFor(displayId): relación ancho/alto de esa pantalla (para repartir los LEDs por borde).
  constructor({ store, manager, log = console, aspectFor = () => 16 / 9 }) {
    super();
    this.store = store;
    this.manager = manager;
    this.log = log;
    this.aspectFor = aspectFor;
    this.paused = false;
    this.testing = new Set();
    // Luces que reciben cuadros un momento por una reacción (aunque estén en color fijo o un efecto).
    this.overlay = new Set();
    manager.on('added', (dev) => this.onAdded(dev).catch((err) => log.error('[controlador]', err)));
    manager.on('removed', () => this.broadcast());
  }

  get settings() {
    return this.store.get('settings');
  }

  config(dev) {
    return this.store.get('devices')[dev.uuid];
  }

  // Un dispositivo nuevo se guarda solo; después, sus cambios esperan al botón Guardar.
  ensureConfig(dev) {
    const key = ['devices', dev.uuid];
    if (!this.store.get('devices')[dev.uuid]) {
      const imported = this.store.get('imported')?.[dev.uuid];
      this.store.persist(key, imported ? deepMerge(deviceConfig(dev), imported) : deviceConfig(dev));
    }
    // La cantidad de LEDs que guarda el firmware manda.
    const lamps = dev.info.lampsAmount;
    if (lamps && this.config(dev).lampsAmount !== lamps) this.store.persist([...key, 'lampsAmount'], lamps);
    return this.config(dev);
  }

  async onAdded(dev) {
    const cfg = this.ensureConfig(dev);
    dev.on('sync-button', (on) => this.onSyncButton(dev, on));
    this.broadcast();
    // El reloj de la luz se puede atrasar o perder: se pone en hora en cada conexión.
    if (this.settings.lightSchedules && dev.caps.storedSchedules) {
      await dev.syncClock().catch((err) => this.log.warn(`[horarios] ${dev.uuid}: ${err.message}`));
    }
    if (this.paused) return;
    await this.applyBasics(dev, cfg);
    await this.applyMode(dev, cfg);
  }

  async applyBasics(dev, cfg) {
    if (dev.caps.brightness) await dev.setBrightness(toByte(cfg.brightness));
    if (dev.caps.speed) await dev.setSpeed(100 - cfg.effect.speed);
    if (dev.caps.sensitivity) await dev.setSensitivity(cfg.rhythm.sensitivity);
  }

  // Colores listos para el hardware (calibración, orden de cables, límite USB).
  prepare(dev, cfg, rgb) {
    return prepare(rgb, {
      calibration: cfg.calibration,
      wireMap: dev.caps.hardwareWireMap ? 'RGB' : cfg.wireMap,
      productId: dev.info.id,
      compression: this.settings.compression && !dev.caps.noCompression,
    });
  }

  async applyMode(dev, cfg = this.config(dev)) {
    if (this.paused || !cfg) return;
    const streaming = STREAMING.has(cfg.mode) || this.testing.has(dev.uuid) || this.overlay.has(dev.uuid);
    if (dev.streaming && !streaming) {
      dev.streaming = false;
      dev.pendingFrame = null;
      await dev.stopStreaming();
    }
    if (streaming) {
      if (!dev.streaming) {
        dev.streaming = true;
        await dev.startStreaming();
      }
      return;
    }
    switch (cfg.mode) {
      case 'off':
        await dev.off();
        break;
      case 'color': {
        const [r, g, b] = this.prepare(dev, cfg, hexToRgb(cfg.color));
        await dev.setColor(r, g, b);
        break;
      }
      case 'effect':
        await dev.setEffect(2, cfg.effect.index);
        break;
      case 'rhythm':
        // Con audio de la PC el efecto lo eligen los mensajes de nivel (rhythmLevel);
        // si además se activara el efecto de micrófono, los dos se pisarían.
        if (cfg.rhythm.source === 'pc' && dev.caps.pcRhythm) break;
        await dev.setEffect(3, cfg.rhythm.index);
        break;
      default:
        break; // 'external': no tocamos nada
    }
  }

  async updateDevice(uuid, patch) {
    const all = this.store.get('devices');
    if (!all[uuid]) return null;
    this.store.set(['devices', uuid], deepMerge(all[uuid], patch));
    const cfg = all[uuid];
    const dev = this.manager.find(uuid);
    if (dev) await this.applyChanges(dev, cfg, patch);
    this.broadcast();
    return cfg;
  }

  // Manda al hardware sólo lo que cambió en "patch".
  async applyChanges(dev, cfg, patch) {
    if (!this.paused) {
      if (patch.brightness !== undefined && dev.caps.brightness) await dev.setBrightness(toByte(cfg.brightness));
      if (patch.effect?.speed !== undefined && dev.caps.speed) await dev.setSpeed(100 - cfg.effect.speed);
      if (patch.rhythm?.sensitivity !== undefined && dev.caps.sensitivity) await dev.setSensitivity(cfg.rhythm.sensitivity);
      if (patch.autoOff && dev.caps.autoOff) await dev.setAutoOff(cfg.autoOff.enabled, cfg.autoOff.minutes);
      if (patch.white && dev.caps.white) await dev.setWhite(cfg.white.mode, cfg.white.value);
      if (patch.wireMap && dev.setWireMap) await dev.setWireMap(cfg.wireMap);
      const remode =
        patch.mode !== undefined ||
        patch.color !== undefined ||
        patch.effect?.index !== undefined ||
        patch.rhythm?.index !== undefined ||
        patch.rhythm?.source !== undefined ||
        patch.calibration !== undefined ||
        patch.wireMap !== undefined;
      if (remode) await this.applyMode(dev, cfg);
    }
  }

  // Botón de encendido: es una acción, no un ajuste, así que se guarda en el acto
  // (sólo el modo; el resto de los cambios pendientes sigue esperando a Guardar).
  async setPower(uuid, on) {
    const dev = this.manager.find(uuid);
    const cfg = dev && this.config(dev);
    if (!cfg || (cfg.mode === 'off') === !on) return;
    const key = ['devices', uuid];
    if (on) {
      const mode = cfg.lastMode && cfg.lastMode !== 'off' ? cfg.lastMode : 'color';
      this.store.persist([...key, 'mode'], mode);
    } else {
      this.store.persist([...key, 'lastMode'], cfg.mode);
      this.store.persist([...key, 'mode'], 'off');
    }
    await this.applyMode(dev);
    this.broadcast();
  }

  // Para los horarios: si la luz no está conectada, queda anotado y se aplica cuando se conecte.
  async setPowerAnywhere(uuid, on) {
    if (this.manager.find(uuid)) return this.setPower(uuid, on);
    const cfg = this.store.get('devices')[uuid];
    if (!cfg || (cfg.mode === 'off') === !on) return;
    const key = ['devices', uuid];
    if (on) this.store.persist([...key, 'mode'], cfg.lastMode && cfg.lastMode !== 'off' ? cfg.lastMode : 'color');
    else {
      this.store.persist([...key, 'lastMode'], cfg.mode);
      this.store.persist([...key, 'mode'], 'off');
    }
  }

  // --- Horarios guardados en la luz (experimental) ---
  // En la configuración de cada luz queda anotado lo que se le mandó, porque no se puede leer:
  //   stored: { on: { action, time, days } | null, off: ... | null }
  // Uno por acción: el comando no lleva número de horario, así que no hay forma segura de sumar otro.

  // Luces conectadas que pueden guardar horarios. uuids null = todas.
  storingLights(uuids = null) {
    return this.manager.list().filter((d) => d.caps.storedSchedules && this.config(d) && (!uuids?.length || uuids.includes(d.uuid)));
  }

  // Hace "fn" en cada luz; una que falla no frena a las demás.
  async eachLight(lights, fn) {
    const result = { done: [], failed: [] };
    for (const dev of lights) {
      try {
        await fn(dev);
        result.done.push(dev.uuid);
      } catch (err) {
        this.log.warn(`[horarios] ${dev.uuid}: ${err.message}`);
        result.failed.push(dev.uuid);
      }
    }
    this.broadcast();
    return result;
  }

  async syncClocks() {
    if (!this.settings.lightSchedules) return { done: [], failed: [] };
    return this.eachLight(this.storingLights(), (dev) => dev.syncClock());
  }

  async storeSchedule(id) {
    const s = cleanSchedule((this.settings.schedules || []).find((x) => x.id === id));
    if (!this.settings.lightSchedules || !s || !s.enabled || !s.days.length) return { done: [], failed: [] };
    const { action, time, days } = s;
    return this.eachLight(this.storingLights(s.devices), async (dev) => {
      await dev.storeSchedule({ action, time, days }, this.config(dev).stored?.[action] || null);
      this.store.persist(['devices', dev.uuid, 'stored', action], { action, time, days });
      this.log.info(`[horarios] mandado a ${dev.uuid}: ${action} ${time} días ${days.join(',')}`);
    });
  }

  // Anda también con la opción apagada: si no, no habría cómo sacar lo que quedó en la luz.
  async clearStored(uuid, action) {
    const stored = this.store.get('devices')[uuid]?.stored?.[action];
    if (!stored) return { done: [], failed: [] };
    return this.eachLight(this.storingLights([uuid]), async (dev) => {
      await dev.clearSchedule(stored);
      this.store.persist(['devices', uuid, 'stored', action], null);
    });
  }

  // Todas las luces: las conectadas y las que Lucero ya conoce (menos las virtuales apagadas).
  allLights() {
    const connected = this.manager.list().map((d) => d.uuid);
    const known = Object.keys(this.store.get('devices') || {}).filter((u) => !u.startsWith('virtual-'));
    return [...new Set([...connected, ...known])];
  }

  // Botón Guardar de la luz.
  saveDevice(uuid) {
    this.store.commit(['devices', uuid]);
    this.broadcast();
  }

  // Botón Descartar de la luz: vuelve a lo guardado y lo aplica al hardware.
  async revertDevice(uuid) {
    this.store.revert(['devices', uuid]);
    const dev = this.manager.find(uuid);
    const cfg = dev && this.config(dev);
    if (cfg && !this.paused) {
      await this.applyBasics(dev, cfg);
      await this.applyChanges(dev, cfg, { autoOff: cfg.autoOff, white: dev.caps.white ? cfg.white : undefined, wireMap: cfg.wireMap });
      await this.applyMode(dev, cfg);
    }
    this.broadcast();
  }

  hasUnsaved() {
    return this.store.isDirty(['settings']) || this.store.isDirty(['devices']);
  }

  saveAll() {
    this.store.commit(['settings']);
    this.store.commit(['devices']);
    this.emitSettings(true);
    this.broadcast();
  }

  // La cantidad de LEDs queda grabada en el controlador, así que también se guarda en el acto.
  async setLamps(uuid, n) {
    const dev = this.manager.find(uuid);
    if (!dev || !dev.caps.lamps) return;
    await dev.setLampsAmount(n);
    this.store.persist(['devices', uuid, 'lampsAmount'], dev.info.lampsAmount);
    this.broadcast();
  }

  // Muestra un color unos segundos (para probar el orden de colores o la calibración).
  async flashColor(uuid, hex, ms = 2500) {
    const dev = this.manager.find(uuid);
    const cfg = dev && this.config(dev);
    if (!dev || !cfg) return;
    dev.pendingFrame = null;
    dev.flashUntil = Date.now() + ms;
    const [r, g, b] = this.prepare(dev, cfg, hexToRgb(hex));
    await dev.setColor(r, g, b);
    clearTimeout(dev.flashTimer);
    dev.flashTimer = setTimeout(() => this.applyMode(dev).catch(() => {}), ms);
  }

  // Hace parpadear la luz en blanco para saber cuál es (los nombres Bluetooth no dicen nada).
  async identify(uuid) {
    const dev = this.manager.find(uuid);
    const cfg = dev && this.config(dev);
    if (!dev || !cfg) return;
    dev.pendingFrame = null;
    dev.flashUntil = Date.now() + 3600;
    for (let i = 0; i < 3; i++) {
      await dev.setColor(255, 255, 255);
      await sleep(600);
      await dev.setColor(0, 0, 0);
      await sleep(400);
    }
    dev.flashUntil = 0;
    if (!this.paused) await this.applyMode(dev);
  }

  async setTesting(uuid, on) {
    if (on) this.testing.add(uuid);
    else this.testing.delete(uuid);
    const dev = this.manager.find(uuid);
    if (dev) await this.applyMode(dev);
    this.broadcast();
  }

  frame(uuid, rgb, grid) {
    if (this.paused) return;
    const dev = this.manager.find(uuid);
    const cfg = dev && this.config(dev);
    if (!cfg || !dev.caps.frames) return;
    if (!STREAMING.has(cfg.mode) && !this.testing.has(uuid) && !this.overlay.has(uuid)) return;
    // Mientras se muestra un color de prueba o se identifica la luz, los cuadros esperan.
    if (dev.flashUntil && Date.now() < dev.flashUntil) return;
    if (grid) dev.grid = grid;
    dev.sendFrame(this.prepare(dev, cfg, rgb));
  }

  // Reacciones: durante un destello la luz acepta cuadros; al terminar vuelve a su modo.
  async setOverlay(uuid, on) {
    const dev = this.manager.find(uuid);
    const cfg = dev && this.config(dev);
    if (!cfg || !dev.caps.frames) return;
    if (on && (this.paused || cfg.mode === 'off' || cfg.mode === 'external')) return;
    if (on === this.overlay.has(uuid)) return;
    if (on) this.overlay.add(uuid);
    else this.overlay.delete(uuid);
    await this.applyMode(dev, cfg).catch((err) => this.log.warn(`[reacciones] ${uuid}: ${err.message}`));
  }

  rhythmLevel(uuid, level) {
    if (this.paused) return;
    const dev = this.manager.find(uuid);
    const cfg = dev && this.config(dev);
    if (!cfg || cfg.mode !== 'rhythm' || cfg.rhythm.source !== 'pc') return;
    dev.setRhythmLevel(cfg.rhythm.index, Math.max(0, Math.min(100, Math.round(level))));
  }

  // El botón físico del controlador prende/apaga la sincronización.
  async onSyncButton(dev, on) {
    this.log.info(`[controlador] botón de sincronización: ${on ? 'encendido' : 'apagado'}`);
    // Si no había cambios pendientes, el modo nuevo se guarda solo (lo pidió el botón físico).
    const key = ['devices', dev.uuid];
    const wasDirty = this.store.isDirty(key);
    await this.updateDevice(dev.uuid, { mode: on ? 'screen' : 'external' });
    if (!wasDirty) this.saveDevice(dev.uuid);
  }

  // Cambios de Ajustes: se aplican en vivo y esperan al botón Guardar.
  async updateSettings(patch) {
    const before = this.settings;
    this.store.set(['settings'], deepMerge(before, patch));
    await this.applySettings(before, this.settings);
    this.emitSettings(false);
    return { settings: this.settings, dirty: this.store.isDirty(['settings']) };
  }

  // Para la bandeja: cambia un ajuste y lo guarda en el acto.
  async setSettingNow(key, value) {
    const before = this.settings;
    this.store.persist(['settings', key], value);
    await this.applySettings(before, this.settings);
    this.emitSettings(true);
  }

  saveSettings() {
    this.store.commit(['settings']);
    this.emitSettings(true);
    return { settings: this.settings, dirty: false };
  }

  async revertSettings() {
    const before = this.settings;
    this.store.revert(['settings']);
    await this.applySettings(before, this.settings);
    this.emitSettings(true);
    return { settings: this.settings, dirty: false };
  }

  async applySettings(before, after) {
    if (before.showVirtual !== after.showVirtual) this.manager.setVirtual(after.showVirtual);
    if (before.compression !== after.compression) {
      for (const dev of this.manager.list()) await this.applyMode(dev);
    }
  }

  // "saved" avisa que cambió lo guardado (por ejemplo, para el inicio con Windows).
  emitSettings(saved) {
    this.emit('settings', { settings: this.settings, dirty: this.store.isDirty(['settings']) });
    if (saved) this.emit('settings-saved', this.store.saved.settings);
  }

  async pause(reason) {
    if (this.paused) return;
    this.log.info(`[controlador] pausa (${reason})`);
    this.paused = true;
    this.overlay.clear();
    this.emit('power', { paused: true });
    if (!this.settings.turnOffOnLock) return;
    for (const dev of this.manager.list()) {
      dev.pendingFrame = null;
      dev.streaming = false;
      await dev.off().catch(() => {});
    }
  }

  async resume(reason) {
    if (!this.paused) return;
    this.log.info(`[controlador] reanudar (${reason})`);
    this.paused = false;
    await sleep(500);
    for (const dev of this.manager.list()) {
      const cfg = this.config(dev);
      if (!cfg) continue;
      await this.applyBasics(dev, cfg).catch(() => {});
      await this.applyMode(dev, cfg).catch(() => {});
    }
    this.emit('power', { paused: false });
  }

  // Windows se está por apagar: todo sincrónico (sin await), porque después de este
  // aviso Windows puede cerrar Lucero en cualquier momento.
  emergencyOff(reason) {
    this.log.info(`[apagado] ${reason}`);
    this.paused = true;
    for (const dev of this.manager.list()) {
      dev.pendingFrame = null;
      dev.streaming = false;
    }
    this.emit('power', { paused: true });
    if (!this.settings.turnOffOnExit) return 0;
    // Las luces Bluetooth no se pueden apagar de forma sincrónica: se manda el apagado y listo.
    let ble = 0;
    for (const dev of this.manager.list()) if (dev.emergencyOff?.()) ble += 1;
    const n = turnOffAllSync(this.manager.list(), this.log) + ble;
    this.log.info(`[apagado] luces apagadas: ${n}`);
    return n;
  }

  // Al salir: apagar las luces (dos veces, por las dudas) y cerrar los dispositivos.
  async shutdown() {
    this.paused = true;
    if (this.settings.turnOffOnExit) {
      for (const dev of this.manager.list()) {
        dev.pendingFrame = null;
        for (let i = 0; i < 2; i++) await dev.off().catch(() => {});
      }
    }
    await this.manager.closeAll();
  }

  view(dev) {
    const product = catalog.product(dev.info.id);
    const cfg = this.config(dev);
    return {
      uuid: dev.uuid,
      kind: dev.kind,
      info: { ...dev.info, mac: undefined },
      caps: dev.caps,
      product: product ? { id: product.id, name: product.name, whiteColor: Boolean(product.whiteColor), monitorSizes: product.monitorSizes || null } : null,
      config: cfg,
      dirty: this.store.isDirty(['devices', dev.uuid]),
      autoCounts: catalog.edgeCounts({
        id: dev.info.id,
        displaySize: cfg.displaySize,
        lamps: cfg.lampsAmount,
        edges: cfg.layout.edges,
        aspect: this.aspectFor(cfg.screen.displayId),
      }),
      testing: this.testing.has(dev.uuid),
    };
  }

  state() {
    return {
      settings: this.settings,
      settingsDirty: this.store.isDirty(['settings']),
      paused: this.paused,
      devices: this.manager.list().filter((d) => this.config(d)).map((d) => this.view(d)),
    };
  }

  broadcast() {
    this.emit('devices', this.state().devices);
  }
}

module.exports = { Controller };
