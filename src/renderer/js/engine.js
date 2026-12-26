// Motor de luces: en cada cuadro calcula los colores de cada dispositivo
// (pantalla, efecto o vista previa) y se los manda al proceso principal.
import { buildLayout } from './layout.js';
import { productById } from './products.js';
import { CaptureManager, GAME_FPS, screenColors } from './screen.js';
import { AudioAnalyzer } from './audio.js';
import { renderEffect, resolveParams } from './effects.js';
import { hexToRgb, hsv } from './color.js';
import { ReactionMixer, FlashDetector, reactionColor, reactionSeconds } from './reactions.js';
import { HitDetector } from './hits.js';
import { NitroReader } from './nitro.js';

const STREAMING = new Set(['screen', 'software', 'music', 'test']);
// Modos en los que el brillo puede seguir al nitro. Los efectos del firmware no: los reemplazaría
// la aproximación de la vista previa todo el partido.
const DIMMABLE = new Set(['color', 'screen', 'software', 'music']);
const NITRO_TEST = 3; // segundos que dura el botón Probar del nitro


export const modeOf = (dev) => (dev.testing ? 'test' : dev.config.mode);

function toBytes(colors) {
  const out = new Uint8Array(colors.length);
  for (let i = 0; i < colors.length; i++) {
    const v = colors[i];
    out[i] = v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
  }
  return out;
}

function hash(bytes) {
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 16777619);
  return h >>> 0;
}

// Patrón para ubicar la tira: primer LED rojo, último azul, esquinas blancas
// y un punto que recorre la tira en el sentido en que está numerada.
function testPattern(layout, time) {
  const leds = layout.leds;
  const n = leds.length;
  const out = new Float32Array(n * 3);
  const dot = Math.floor((time * 0.25 % 1) * n);
  leds.forEach((led, i) => {
    let c = [0, 40, 10];
    if (i > 0 && leds[i - 1].edge !== led.edge) c = [255, 255, 255];
    if (i === dot) c = [255, 200, 0];
    if (i === 0) c = [255, 0, 0];
    if (i === n - 1) c = [0, 60, 255];
    out.set(c, i * 3);
  });
  return out;
}

// Aproximación para la vista previa de los modos que resuelve el firmware.
function hardwarePreview(dev, layout, time, audio) {
  const n = layout.leds.length;
  const out = new Float32Array(n * 3);
  const cfg = dev.config;
  if (cfg.mode === 'color') {
    const c = hexToRgb(cfg.color);
    for (let i = 0; i < n; i++) out.set(c, i * 3);
  } else if (cfg.mode === 'effect') {
    const speed = 0.02 + cfg.effect.speed * 0.004;
    layout.leds.forEach((led, i) => out.set(hsv(led.u + cfg.effect.index / 7 - time * speed, 1, 0.8), i * 3));
  } else if (cfg.mode === 'rhythm') {
    const v = audio?.running ? 0.15 + audio.level * 0.85 : 0.35 + 0.25 * Math.sin(time * 3);
    layout.leds.forEach((led, i) => out.set(hsv(cfg.rhythm.index / 7 + led.u * 0.3, 1, v), i * 3));
  }
  return out;
}

// Los efectos que recorren "a lo largo" (arcoíris, aurora...) usan u. Para que sigan sin cortes
// de la tira a las luces de piezas, cada luz toma el u del LED de la tira que le queda más cerca.
function followStrip(layout, stripLayout) {
  if (!stripLayout?.leds.length) return;
  for (const led of layout.leds) {
    let best = null;
    let bestD = Infinity;
    for (const s of stripLayout.leds) {
      const d = (s.x - led.x) ** 2 + (s.y - led.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    if (best) led.u = best.u;
  }
}

export class Engine {
  constructor(api) {
    this.api = api;
    this.capture = new CaptureManager(api);
    this.audio = new AudioAnalyzer(api);
    this.effects = [];
    this.devices = [];
    this.displays = [];
    this.fps = 30;
    this.paused = false;
    this.wantAudio = false; // la interfaz lo pide para mostrar el medidor
    this.runs = new Map();
    this.frames = new Map();
    this.onFrame = null;
    this.last = performance.now();
    this.ticks = 0;
    this.monitor = null; // tamaño del monitor en mm (Mi setup)
    this.reactions = new ReactionMixer();
    this.flashes = new FlashDetector();
    this.hits = new HitDetector();
    this.nitro = new NitroReader();
    this.nitroLevel = null; // 0..1, o null si no se ve el medidor
    this.nitroGain = 1; // por cuánto se multiplica el brillo
    this.nitroTest = -Infinity;
    this.playing = false; // Rocket League avisa que hay un partido en juego
    this.nextGameRead = 0;
    this.reactionCfg = null; // settings.reactions
    this.game = null; // juego conocido que está abierto: { id, label, sourceId }
    this.captureOff = false; // lectura de pantalla en pausa
  }

  // Ajustes de las reacciones (qué está prendido, intensidad, qué luces no reaccionan).
  setReactions(cfg) {
    const before = this.gameCapture();
    this.reactionCfg = cfg || null;
    if (this.gameCapture() !== before) this.resetGame();
  }

  // Rocket League está en un partido (y no en el menú o una repetición).
  setPlaying(on) {
    this.playing = Boolean(on);
  }

  resetGame() {
    this.hits.setProfile(this.game?.id);
    this.flashes.reset();
    this.nitro.reset();
    this.nitroLevel = null;
    this.reconcile();
  }

  setGame(game) {
    this.game = game || null;
    this.resetGame();
  }

  setCaptureOff(off) {
    if (this.captureOff === Boolean(off)) return;
    this.captureOff = Boolean(off);
    // Sin lectura, las luces en modo Pantalla se apagan en vez de quedar con el último cuadro.
    if (this.captureOff) for (const run of this.runs.values()) run.prev = null;
    this.reconcile();
  }

  // Captura de la ventana del juego, o null si no corresponde mirar.
  gameCapture() {
    if (this.paused || this.captureOff || !this.game) return null;
    const { id, sourceId } = this.game;
    const cfg = this.reactionCfg?.[id];
    if (id === 'rocketLeague') return cfg?.enabled && cfg.nitro ? `nitro:${sourceId}` : null;
    return cfg && (cfg.hit || cfg.down || cfg.blast) ? `game:${sourceId}` : null;
  }

  // Mira la ventana del juego: golpes, o el nitro en Rocket League.
  readGame(time) {
    const id = this.gameCapture();
    if (!id) {
      this.nitroLevel = null;
      return;
    }
    // Al ritmo de la captura: más seguido sería leer dos veces el mismo cuadro.
    if (time < this.nextGameRead) return;
    this.nextGameRead = Math.max(this.nextGameRead + 1 / GAME_FPS, time);
    if (id.startsWith('nitro:')) {
      if (!this.playing) this.nitro.reset();
      const frame = this.playing && this.capture.grab(id);
      this.nitroLevel = frame ? this.nitro.update(frame, time) : null;
      return;
    }
    const frame = this.capture.grab(id);
    if (!frame) return;
    const cfg = this.reactionCfg[this.game.id];
    const events = this.hits.update(frame, time, this.reactionCfg.sensitivity);
    if (cfg.blast && this.flashes.update(frame, time, this.reactionCfg.sensitivity)) events.push({ type: 'blast' });
    for (const { type, side } of events) {
      if (cfg[type]) this.react(type, { color: reactionColor(this.reactionCfg, this.game.id, type), seconds: reactionSeconds(this.reactionCfg, this.game.id, type), side });
    }
  }

  // Muestra cómo se ve vaciar y volver a llenar el tanque.
  testNitro() {
    this.nitroTest = performance.now() / 1000;
  }

  // Brillo según el nitro: del mínimo elegido (tanque vacío) a todo (lleno). Sin medidor, vuelve
  // de a poco a lo normal.
  updateNitro(time, dt) {
    const t = (time - this.nitroTest) / NITRO_TEST;
    const level = t < 1 ? Math.abs(1 - 2 * t) : this.nitroLevel;
    const min = Math.max(10, Math.min(100, this.reactionCfg?.rocketLeague?.nitroMin ?? 40)) / 100;
    if (level !== null) this.nitroGain = min + (1 - min) * level;
    else if (this.nitroGain < 1) this.nitroGain = Math.min(1, this.nitroGain + dt / 0.5);
    return this.nitroGain;
  }

  // Dispara una reacción (desde un juego, la pantalla o el botón Probar).
  react(type, opts = {}) {
    if (this.paused) return false;
    return this.reactions.trigger(type, opts);
  }

  // ¿Esta luz muestra reacciones? Las apagadas o manejadas por el botón físico, no.
  reacts(dev) {
    if (!dev.caps.frames) return false;
    if (dev.config.mode === 'off' || dev.config.mode === 'external') return false;
    return this.reactionCfg?.devices?.[dev.uuid] !== false;
  }

  // Tamaño del monitor en mm, para ubicar las luces de piezas respecto de la pantalla.
  setMonitor(monitor) {
    this.monitor = monitor;
  }

  start() {
    this.restartTimer();
    // El ritmo del firmware con audio de la PC se alimenta cada 40 ms (como SyncLight).
    this.rhythmTimer = setInterval(() => this.feedRhythm(), 40);
    this.statsTimer = setInterval(() => this.reportStats(), 2000);
  }

  restartTimer() {
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), 1000 / this.fps);
  }

  setFps(fps) {
    const value = Math.max(5, Math.min(60, Number(fps) || 30));
    if (value === this.fps) return;
    this.fps = value;
    this.restartTimer();
  }

  setEffects(list) {
    this.effects = list;
  }

  setDisplays(list) {
    this.displays = list;
    this.reconcile();
  }

  setDevices(list) {
    this.devices = list;
    for (const uuid of [...this.runs.keys()]) {
      if (!list.some((d) => d.uuid === uuid)) this.runs.delete(uuid);
    }
    this.reconcile();
  }

  setPaused(paused) {
    this.paused = paused;
    this.reconcile();
  }

  setWantAudio(on) {
    this.wantAudio = on;
    this.reconcile();
  }

  displayFor(dev) {
    const id = dev.config?.screen?.displayId;
    return this.displays.find((d) => d.id === String(id)) || this.displays.find((d) => d.primary) || this.displays[0] || null;
  }

  aspect(dev) {
    const d = this.displayFor(dev);
    return d ? d.width / d.height : 16 / 9;
  }

  layoutFor(dev) {
    const run = this.run(dev);
    // Una luz de piezas depende de dónde está en la pared y de la tira que tiene cerca.
    const strip = dev.caps.layout === 'single' ? this.backStrip() : null;
    const placed = dev.caps.layout === 'single'
      ? [productById(dev.config.product?.id), dev.config.setup, this.monitor, strip && this.layoutFor(strip) && this.run(strip).layoutKey]
      : null;
    const key = JSON.stringify([dev.caps.layout, dev.config.layout, dev.config.lampsAmount, dev.config.screen?.depth, dev.autoCounts, this.aspect(dev), placed]);
    if (run.layoutKey !== key) {
      run.layout = buildLayout(dev, this.aspect(dev), this.monitor);
      if (run.layout.placed && strip) followStrip(run.layout, this.run(strip).layout);
      run.layoutKey = key;
      run.prev = null;
    }
    return run.layout;
  }

  // La tira trasera del monitor (la primera que haya), para ubicar a las luces de piezas.
  backStrip() {
    return this.devices.find((d) => d.caps.layout === 'strip') || null;
  }

  run(dev) {
    let run = this.runs.get(dev.uuid);
    if (!run) {
      run = { fx: {}, prev: null, lastHash: 0, lastSent: 0, sent: 0 };
      this.runs.set(dev.uuid, run);
    }
    return run;
  }

  // Abre sólo las capturas que hacen falta (pantallas en uso y audio).
  reconcile() {
    const active = this.paused ? [] : this.devices;
    const displays = this.captureOff ? [] : [...new Set(active.filter((d) => modeOf(d) === 'screen').map((d) => this.displayFor(d)?.id ?? 'null'))];
    // Los golpes se buscan sólo en la ventana del juego, nunca en toda la pantalla.
    const game = this.gameCapture();
    if (game) displays.push(game);
    this.capture.sync(displays);
    const needAudio =
      this.wantAudio ||
      active.some((d) => modeOf(d) === 'music' || (d.config.mode === 'rhythm' && d.config.rhythm.source === 'pc'));
    if (needAudio && !this.paused) this.audio.start();
    else if (!needAudio || this.paused) this.audio.stop();
  }

  tick() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.ticks += 1;
    const time = now / 1000;
    if (this.audio.running) this.audio.update(now);
    this.readGame(time);
    const gain = this.updateNitro(time, dt);
    const intensity = Math.max(0, Math.min(100, this.reactionCfg?.intensity ?? 100)) / 100;
    const reacting = !this.paused && this.reactions.busy(time);

    for (const dev of this.devices) {
      const run = this.run(dev);
      const layout = this.layoutFor(dev);
      const mode = modeOf(dev);
      let colors = null;
      try {
        if (mode === 'screen') {
          const frame = this.capture.grab(this.displayFor(dev)?.id ?? 'null');
          if (frame) run.prev = screenColors(frame, layout, dev.config.screen, run.prev);
          colors = run.prev;
        } else if (mode === 'software' || mode === 'music') {
          const cfg = mode === 'software' ? dev.config.software : dev.config.music;
          const type = mode === 'music' ? 'music' : 'ambient';
          const usable = this.effects.filter((e) => !e.error && e.type === type);
          const fx = usable.find((e) => e.id === cfg.id) || usable[0];
          if (fx) {
            const params = resolveParams(fx, cfg.params?.[fx.id]);
            colors = renderEffect(fx, run.fx, { layout, params, time, dt, audio: this.audio.running ? this.audio : null });
          }
        } else if (mode === 'test') {
          colors = testPattern(layout, time);
        }
      } catch (err) {
        if (!run.errorShown) console.error(`[motor] ${dev.uuid}:`, err);
        run.errorShown = true;
      }
      if (!colors) colors = hardwarePreview(dev, layout, time, this.audio);
      let overlaid = false;
      if (gain < 1 && !this.paused && DIMMABLE.has(mode) && this.reacts(dev)) {
        colors = colors.map((v) => v * gain); // copia: no tocar el cuadro guardado
        overlaid = true;
      }
      if (reacting && this.reacts(dev)) {
        colors = Float32Array.from(colors); // no tocar el cuadro guardado del efecto
        overlaid = this.reactions.apply(colors, layout, { now: time, monitor: this.monitor, intensity }) || overlaid;
      }
      this.syncOverlay(dev, run, mode, overlaid, now);
      const bytes = toBytes(colors);
      this.frames.set(dev.uuid, bytes);

      if ((STREAMING.has(mode) || run.overlay) && dev.caps.frames && !this.paused) {
        const h = hash(bytes);
        // Cuadros idénticos no se reenvían, salvo uno por segundo por las dudas.
        if (h !== run.lastHash || now - run.lastSent > 1000) {
          this.api.frame(dev.uuid, bytes, layout.grid || null);
          run.lastHash = h;
          run.lastSent = now;
          run.sent += 1;
        }
      }
    }
    this.onFrame?.();
  }

  // Una luz en color fijo o con un efecto del firmware no recibe cuadros: durante una reacción
  // se le pide al proceso principal que los acepte, y al terminar vuelve sola a su modo.
  syncOverlay(dev, run, mode, overlaid, now) {
    if (STREAMING.has(mode)) {
      if (run.overlay) run.overlay = false;
      return;
    }
    if (overlaid) {
      run.overlayUntil = now + 250;
      if (!run.overlay) {
        run.overlay = true;
        this.api.setOverlay?.(dev.uuid, true);
      }
    } else if (run.overlay && now > run.overlayUntil) {
      run.overlay = false;
      this.api.setOverlay?.(dev.uuid, false);
    }
  }

  feedRhythm() {
    if (this.paused || !this.audio.running) return;
    for (const dev of this.devices) {
      if (dev.config.mode === 'rhythm' && dev.config.rhythm.source === 'pc') {
        this.api.rhythmLevel(dev.uuid, this.audio.peak * 100);
      }
    }
  }

  reportStats() {
    const ticks = this.ticks;
    this.ticks = 0;
    const devices = this.devices.map((d) => {
      const run = this.runs.get(d.uuid);
      const sent = run?.sent || 0;
      if (run) run.sent = 0;
      return { uuid: d.uuid, mode: modeOf(d), leds: run?.layout?.leds.length || 0, sentPerSec: sent / 2 };
    });
    this.stats = {
      fps: ticks / 2,
      devices,
      captures: [...this.capture.captures.keys()],
      captureErrors: Object.fromEntries(this.capture.errors),
      audio: this.audio.running,
      audioError: this.audio.error,
    };
    this.api.stats(this.stats);
  }
}
