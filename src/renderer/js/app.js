// Interfaz de Lucero.
import { Engine, modeOf } from './engine.js';
import { Preview } from './preview.js';
import { loadEffects, resolveParams } from './effects.js';
import { h, icon, slider, toggle, select, segmented, colorField, numberField, button, toast } from './ui.js';
import { SetupView } from './setup.js';
import { mergeDevices } from './devices.js';
import { REACTIONS, GAME_REACTIONS, MIN_SECONDS, MAX_SECONDS, reactionColor, reactionSeconds } from './reactions.js';
import {
  allProducts, productById, autoArrange, moveGroup, monitorSizeMm, groupBounds, localPolygon, nodePolygon, yTips,
  CUSTOM_SHAPES, customShape, buildCustomProduct, setCustomSource,
} from './products.js';

const api = window.lucero;
const engine = new Engine(api);
const root = document.getElementById('app');

const PALETTE = ['#ff0000', '#ff5a00', '#ffb000', '#ffe600', '#7dff00', '#00ff6a', '#00ffd5', '#00a2ff', '#0040ff', '#7a00ff', '#ff00d4', '#ffd8a8', '#ffffff'];
const LOCATIONS = [
  { value: 1, label: 'Detrás del monitor (bordes)' },
  { value: 2, label: 'Arriba del monitor' },
  { value: 3, label: 'Abajo del monitor' },
  { value: 4, label: 'Izquierda del monitor' },
  { value: 5, label: 'Derecha del monitor' },
  { value: 6, label: 'Izquierda y derecha' },
  { value: 7, label: 'Color promedio de la pantalla' },
  { value: 8, label: 'Promedio izquierda / derecha' },
];
const WIRE_MAPS = ['RGB', 'RBG', 'GRB', 'GBR', 'BRG', 'BGR'];
const MODE_LABEL = {
  off: 'Apagado', color: 'Color fijo', screen: 'Sincronizado con la pantalla', software: 'Efecto',
  music: 'Música', effect: 'Efecto del controlador', rhythm: 'Ritmo del controlador',
  external: 'Botón del controlador', test: 'Prueba de ubicación',
};
const KIND_ICON = { hid: 'usb', serial: 'usb', ble: 'bluetooth', bluetooth: 'bluetooth', virtual: 'ghost' };

const ui = {
  devices: [],
  settings: {},
  displays: [],
  effects: [],
  paused: false,
  game: null, // juego conocido que está abierto
  openGame: null, // juego desplegado en Reacciones
  visible: true, // la ventana se ve (ni en la bandeja ni minimizada)
  version: '',
  packaged: false,
  syncLightRunning: false,
  settingsDirty: false,
  selected: readPref('selected'),
  installOpen: readPref('install') === '1',
  settingsOpen: false,
  view: readPref('view') === 'setup' ? 'setup' : 'device', // 'device' | 'setup' (Mi setup)
  setupSel: null, // pieza elegida en Mi setup: { uuid, index }
  wizard: {}, // uuid -> { productId, count, name } (luz nueva sin configurar)
};

// Los productos propios viven en Ajustes; el catálogo los lee de ahí.
setCustomSource(() => ui.settings?.customProducts);
let preview = null;
let meterCanvas = null;
const strips = new Map();

// ---------- utilidades ----------

function readPref(key) {
  try {
    return localStorage.getItem(`lucero.${key}`);
  } catch {
    return null;
  }
}
function writePref(key, value) {
  try {
    localStorage.setItem(`lucero.${key}`, value);
  } catch {
    // sin almacenamiento local: no pasa nada
  }
}

const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);
function deepMerge(base, patch) {
  if (!isObject(base) || !isObject(patch)) return patch === undefined ? base : patch;
  const out = { ...base };
  for (const [k, v] of Object.entries(patch)) out[k] = isObject(v) && isObject(base[k]) ? deepMerge(base[k], v) : v;
  return out;
}

function selectedDevice() {
  return ui.devices.find((d) => d.uuid === ui.selected) || ui.devices[0] || null;
}

// Cambios de configuración: se aplican al instante en la interfaz y se mandan agrupados.
const pending = new Map();
let flushTimer = null;
function patch(dev, p, { structural = false } = {}) {
  dev.config = deepMerge(dev.config, p);
  dev.dirty = true;
  pending.set(dev.uuid, deepMerge(pending.get(dev.uuid) || {}, p));
  syncMonitor();
  engine.setDevices(ui.devices);
  clearTimeout(flushTimer);
  flushTimer = setTimeout(flush, 90);
  if (structural) render();
  else updateSaveUI();
}
async function flush() {
  clearTimeout(flushTimer);
  for (const [uuid, p] of [...pending]) {
    pending.delete(uuid);
    await api.updateDevice(uuid, p);
  }
}

// ---------- guardar / descartar ----------

async function saveDevice(dev) {
  await flush();
  await api.saveDevice(dev.uuid);
  dev.dirty = false;
  updateSaveUI();
  toast('Configuración de la luz guardada');
}

async function revertDevice(dev) {
  pending.delete(dev.uuid);
  await flush();
  await api.revertDevice(dev.uuid);
  // Se redibuja todo para que los controles muestren los valores guardados.
  const state = await api.getState();
  ui.devices = state.devices;
  engine.setDevices(ui.devices);
  render();
  toast('Cambios descartados');
}

async function saveSettings() {
  const res = await api.saveSettings();
  ui.settings = res.settings;
  ui.settingsDirty = res.dirty;
  render();
  toast('Ajustes guardados');
}

async function revertSettings() {
  const res = await api.revertSettings();
  ui.settings = res.settings;
  ui.settingsDirty = res.dirty;
  engine.setFps(ui.settings.fps);
  render();
  toast('Cambios descartados');
}

// Muestra u oculta las barras de "sin guardar" sin redibujar (para no cortar un slider a la mitad).
function updateSaveUI() {
  for (const el of root.querySelectorAll('[data-dirty]')) {
    const dev = ui.devices.find((d) => d.uuid === el.dataset.dirty);
    el.hidden = !dev?.dirty;
  }
  const settingsDot = root.querySelector('[data-settings-dirty]');
  if (settingsDot) settingsDot.hidden = !ui.settingsDirty;
  const setupBar = root.querySelector('.setup-save');
  if (setupBar) setupBar.hidden = !ui.devices.some((d) => d.dirty);
}

// Sólo se redibuja todo si cambió algo "estructural"; los sliders no se tocan mientras se arrastran.
function signature(list) {
  return JSON.stringify(list.map((d) => {
    const c = d.config;
    return [d.uuid, c.mode, c.name, c.software.id, c.music.id, c.layout, c.rhythm.source, c.lampsAmount, c.displaySize,
      c.wireMap, c.screen.area, c.screen.letterbox, c.screen.displayId, c.autoOff, d.testing, d.caps, d.info.version, c.product];
  }));
}

function tabFor(mode) {
  if (mode === 'effect' || mode === 'rhythm') return 'controller';
  if (mode === 'off' || mode === 'external') return null;
  return mode;
}

// ---------- render ----------

// Lo que se puede desplazar. render() arma todo de cero, así que hay que devolver cada cosa a
// donde estaba; si no, tocar cualquier control lleva la página arriba de todo.
const SCROLLERS = ['.main', '.device-list', '.modal-body'];
let shownPage = null;

function readScroll() {
  return SCROLLERS.map((sel) => root.querySelector(sel)?.scrollTop || 0);
}

function render() {
  const dev = selectedDevice();
  if (dev) ui.selected = dev.uuid;
  const page = ui.view === 'device' ? `device:${dev?.uuid}` : ui.view;
  const scroll = readScroll();
  if (page !== shownPage) scroll[0] = 0; // otra página: arranca arriba
  shownPage = page;
  strips.clear();
  preview = null;
  meterCanvas = null;
  const conflict = ui.syncLightRunning
    ? h('div', { class: 'banner danger' }, icon('power', 18), h('div', {},
      h('strong', {}, 'Hay otra app de luces abierta.'),
      h('span', {}, ' Les manda colores a las luces al mismo tiempo que Lucero y se pisan entre sí. Cerrala desde su ícono en la bandeja.')))
    : null;
  // replaceChildren(null) escribiría el texto "null": sólo se pasan nodos.
  root.replaceChildren(...[
    h('div', { class: 'shell' }, renderSidebar(dev),
      h('main', { class: 'main' }, conflict ? h('div', { class: 'conflict-wrap' }, conflict) : null,
        ui.view === 'setup' ? renderSetup() : ui.view === 'reactions' ? renderReactions() : ui.view === 'schedules' ? renderSchedules() : dev ? renderDevice(dev) : renderEmpty())),
    ui.settingsOpen ? renderSettings() : null,
  ].filter(Boolean));
  SCROLLERS.forEach((sel, i) => {
    const el = scroll[i] && root.querySelector(sel);
    if (el) el.scrollTop = scroll[i];
  });
  const canvas = root.querySelector('canvas.preview');
  if (canvas) preview = isPlaced(dev) ? placedPreview(canvas, dev.uuid) : new Preview(canvas);
  const tab = ui.view === 'device' && dev && tabFor(dev.config.mode);
  engine.setWantAudio(tab === 'music');
  updateSetupButtons();
}

function renderSidebar(current) {
  return h('aside', { class: 'sidebar' },
    h('div', { class: 'brand' },
      h('img', { src: '../../assets/icon.png', alt: '' }),
      h('div', {}, h('strong', {}, 'Lucero'), h('span', {}, 'luces sincronizadas'))),
    h('button', {
      type: 'button',
      class: `device-item setup-item${ui.view === 'setup' ? ' active' : ''}`,
      onClick: () => showView('setup'),
    }, icon('layout', 18), h('span', { class: 'device-text' },
      h('span', { class: 'device-name' }, 'Mi setup'),
      h('span', { class: 'device-sub' }, 'Cómo están armadas tus luces'))),
    h('button', {
      type: 'button',
      class: `device-item setup-item${ui.view === 'reactions' ? ' active' : ''}`,
      onClick: () => showView('reactions'),
    }, icon('bolt', 18), h('span', { class: 'device-text' },
      h('span', { class: 'device-name' }, 'Reacciones'),
      h('span', { class: 'device-sub' }, reactionsSummary()))),
    h('button', {
      type: 'button',
      class: `device-item setup-item${ui.view === 'schedules' ? ' active' : ''}`,
      onClick: () => showView('schedules'),
    }, icon('clock', 18), h('span', { class: 'device-text' },
      h('span', { class: 'device-name' }, 'Horarios'),
      h('span', { class: 'device-sub' }, schedulesSummary()))),
    h('div', { class: 'side-title' }, 'Dispositivos'),
    h('nav', { class: 'device-list' },
      ui.devices.length
        ? ui.devices.map((d) => {
          const strip = h('span', { class: 'mini-strip' });
          strips.set(d.uuid, strip);
          return h('button', {
            type: 'button',
            class: `device-item${ui.view === 'device' && current && d.uuid === current.uuid ? ' active' : ''}`,
            onClick: () => {
              ui.selected = d.uuid;
              writePref('selected', d.uuid);
              showView('device');
            },
          },
          isPlaced(d) ? productIcon(productById(d.config.product.id), 20) : icon(d.caps.placeable ? (d.kind === 'virtual' ? 'ghost' : 'bluetooth') : d.caps.layout === 'keyboard' ? 'keyboard' : d.caps.layout === 'single' ? 'mouse' : KIND_ICON[d.kind] || 'strip', 18),
          h('span', { class: 'device-text' },
            h('span', { class: 'device-name' }, d.config.name),
            h('span', { class: 'device-sub' }, MODE_LABEL[modeOf(d)] || '')),
          h('span', { class: 'dirty-dot', title: 'Cambios sin guardar', 'data-dirty': d.uuid, hidden: !d.dirty }),
          strip);
        })
        : h('p', { class: 'side-empty' }, 'Ninguno conectado')),
    h('div', { class: 'side-footer' },
      ui.paused ? h('div', { class: 'paused-pill' }, icon('pause', 14), 'En pausa') : null,
      renderReading(),
      h('div', { class: 'settings-btn-wrap' },
        button('Ajustes', () => { ui.settingsOpen = true; render(); }, { kind: 'ghost', iconName: 'gear' }),
        h('span', { class: 'dirty-dot', title: 'Ajustes sin guardar', 'data-settings-dirty': '', hidden: !ui.settingsDirty }))));
}

// Aviso de que Lucero está leyendo la pantalla, con el botón para pausarlo. Se ve en todas las vistas.
function renderReading() {
  const off = Boolean(ui.settings.captureOff);
  const syncing = ui.devices.some((d) => modeOf(d) === 'screen');
  const what = syncing ? 'la pantalla' : engine.gameCapture() ? ui.game.label : null;
  if (!off && (!what || ui.paused)) return null;
  return h('div', { class: `reading${off ? ' off' : ''}` },
    h('span', { class: 'reading-text' }, icon(off ? 'pause' : 'monitor', 14), off ? 'Lectura de pantalla en pausa' : `Leyendo ${what}`),
    button(off ? 'Reanudar' : 'Pausar', () => setCaptureOff(!off), { kind: 'ghost' }));
}

function setCaptureOff(off) {
  ui.settings = { ...ui.settings, captureOff: off };
  engine.setCaptureOff(off);
  api.setSettingNow('captureOff', off);
  render();
}

function renderEmpty() {
  return h('div', { class: 'empty' },
    h('img', { src: '../../assets/icon.png', alt: '', class: 'empty-icon' }),
    h('h1', {}, 'Conectá tus luces'),
    h('p', {}, 'Lucero busca solo las luces USB y Bluetooth. Apenas las enchufes aparecen acá.'),
    h('ul', { class: 'tips' },
      h('li', {}, 'Si tenés abierta otra app que controle las luces, cerrala. Las Bluetooth aceptan una sola conexión: cerrá también la app del celular.'),
      h('li', {}, 'Si una luz USB no aparece, probá otro puerto o cable.')),
    button('Probar con un dispositivo virtual', () => patchSettings({ showVirtual: true }), { kind: 'primary', iconName: 'ghost' }));
}

function renderDevice(dev) {
  const cfg = dev.config;
  const tab = tabFor(cfg.mode);
  const tabs = [
    dev.caps.color && { value: 'color', label: 'Color', icon: 'palette' },
    dev.caps.frames && { value: 'screen', label: 'Pantalla', icon: 'monitor' },
    dev.caps.frames && { value: 'software', label: 'Efectos', icon: 'sparkles' },
    dev.caps.frames && { value: 'music', label: 'Música', icon: 'music' },
    (dev.caps.effects || dev.caps.rhythm) && { value: 'controller', label: 'Controlador', icon: 'chip' },
  ].filter(Boolean);

  return h('div', { class: 'device-view' },
    renderHeader(dev),
    dev.caps.placeable && !productById(cfg.product?.id) ? renderNewLight(dev) : null,
    ui.paused ? h('div', { class: 'banner' }, icon('pause', 18), h('div', {},
      h('strong', {}, 'Luces en pausa'),
      h('span', {}, ' Se apagan al bloquear o suspender la PC y vuelven solas al desbloquear.'))) : null,
    cfg.mode === 'external' ? h('div', { class: 'banner' }, icon('chip', 18), h('div', {},
      h('strong', {}, 'Lo está manejando el botón del controlador.'),
      h('span', {}, ' Elegí un modo abajo para volver a controlarla desde acá.'))) : null,
    h('section', { class: 'card preview-card' },
      h('canvas', { class: 'preview', 'aria-label': 'Vista previa de las luces' }),
      h('div', { class: 'preview-overlay' },
        h('span', { class: 'chip' }, MODE_LABEL[modeOf(dev)] || ''),
        h('span', { class: 'chip subtle', id: 'fps' }, '')),
      dev.caps.brightness
        ? h('div', { class: 'brightness-row' }, icon('sun', 18), slider({
          label: 'Brillo', value: cfg.brightness, min: 1, max: 100, format: (v) => `${v}%`,
          onInput: (v) => patch(dev, { brightness: v }),
        }))
        : null),
    tabs.length
      ? h('section', { class: 'card' },
        segmented({ value: tab, options: tabs, onChange: (t) => selectTab(dev, t) }),
        h('div', { class: 'mode-panel' }, renderModePanel(dev, tab)))
      : null,
    renderInstall(dev),
    h('div', { class: 'save-bar', role: 'status', 'data-dirty': dev.uuid, hidden: !dev.dirty },
      h('span', { class: 'save-text' }, h('span', { class: 'dirty-dot' }), 'Cambios sin guardar en esta luz'),
      h('div', { class: 'btn-row' },
        button('Descartar', () => revertDevice(dev)),
        button('Guardar', () => saveDevice(dev), { kind: 'primary' }))));
}

function renderHeader(dev) {
  const on = dev.config.mode !== 'off';
  const info = dev.info;
  return h('header', { class: 'device-header' },
    h('div', { class: 'title' },
      h('h1', {}, dev.config.name),
      h('div', { class: 'chips' },
        dev.product ? h('span', { class: 'chip subtle' }, `Modelo ${dev.product.id}`) : h('span', { class: 'chip subtle' }, `ID ${info.id}`),
        dev.kind === 'virtual' ? h('span', { class: 'chip subtle' }, 'Virtual')
          : dev.kind === 'bluetooth' ? h('span', { class: 'chip subtle' }, 'Bluetooth')
          : h('span', { class: 'chip subtle' }, `Firmware ${info.version}`),
        dev.caps.layout === 'strip' ? h('span', { class: 'chip subtle' }, `${dev.config.lampsAmount} LEDs`) : null,
        dev.kind === 'ble' || dev.caps.layout === 'keyboard' || (dev.caps.layout === 'single' && !dev.caps.placeable)
          ? h('span', { class: 'chip warn', title: 'Traducido del código original, sin probar con hardware' }, 'Experimental')
          : null)),
    // Una luz sin producto elegido ya tiene el botón en "¿Qué luz es esta?".
    dev.caps.color && !(dev.caps.placeable && !productById(dev.config.product?.id))
      ? h('div', { class: 'header-action' },
        button('Identificar', () => api.identify(dev.uuid), { kind: 'ghost', iconName: 'target', title: 'La luz parpadea en blanco 3 veces' }))
      : null,
    h('button', {
      type: 'button',
      class: `power${on ? ' on' : ''}`,
      title: on ? 'Apagar' : 'Encender',
      'aria-pressed': String(on),
      onClick: () => togglePower(dev),
    }, icon('power', 22)));
}

// Prender/apagar se guarda solo (no es un ajuste), así que no muestra la barra de Guardar.
async function togglePower(dev) {
  await flush();
  const on = dev.config.mode !== 'off';
  const last = dev.config.lastMode;
  dev.config = on
    ? { ...dev.config, mode: 'off', lastMode: dev.config.mode }
    : { ...dev.config, mode: last && last !== 'off' ? last : 'color' };
  engine.setDevices(ui.devices);
  render();
  await api.setPower(dev.uuid, !on);
}

function selectTab(dev, tab) {
  if (tab === 'controller') {
    patch(dev, { mode: dev.config.lastController || 'effect' }, { structural: true });
  } else {
    patch(dev, { mode: tab }, { structural: true });
  }
}

function renderModePanel(dev, tab) {
  switch (tab) {
    case 'color': return renderColorPanel(dev);
    case 'screen': return renderScreenPanel(dev);
    case 'software': return renderEffectsPanel(dev, 'software');
    case 'music': return renderEffectsPanel(dev, 'music');
    case 'controller': return renderControllerPanel(dev);
    default: return h('p', { class: 'muted' }, 'Elegí un modo para encender las luces.');
  }
}

function renderColorPanel(dev) {
  return h('div', { class: 'color-panel' },
    colorField({ label: 'Color', value: dev.config.color, onInput: (v) => patch(dev, { color: v }) }),
    h('div', { class: 'swatches' }, PALETTE.map((c) => h('button', {
      type: 'button',
      class: `swatch${c === dev.config.color ? ' active' : ''}`,
      style: { background: c },
      title: c,
      'aria-label': `Color ${c}`,
      onClick: () => patch(dev, { color: c }, { structural: true }),
    }))));
}

function renderScreenPanel(dev) {
  const s = dev.config.screen;
  const primary = ui.displays.find((d) => d.primary);
  const preset = s.smoothing <= 0.2 && !s.letterbox ? 'game' : s.smoothing >= 0.55 && s.letterbox ? 'movie' : 'custom';
  const err = engine.capture.errors.get(String(engine.displayFor(dev)?.id));
  const single = dev.caps.layout === 'single';
  return h('div', { class: 'form-grid' },
    isPlaced(dev) ? h('p', { class: 'hint' }, 'Toma el color de la parte de la pantalla que le queda más cerca, según dónde la ubicaste en Mi setup.') : null,
    ui.displays.length > 1
      ? select({
        label: 'Pantalla',
        value: s.displayId ?? primary?.id,
        options: ui.displays.map((d) => ({ value: d.id, label: `${d.label}${d.primary ? ' (principal)' : ''} · ${d.width}×${d.height}` })),
        onChange: (v) => patch(dev, { screen: { displayId: v } }, { structural: true }),
      })
      : null,
    segmented({
      label: 'Estilo',
      value: preset,
      options: [
        { value: 'game', label: 'Juegos', title: 'Respuesta inmediata' },
        { value: 'movie', label: 'Películas', title: 'Más suave y sin barras negras' },
        { value: 'custom', label: 'Personalizado' },
      ],
      onChange: (v) => {
        if (v === 'game') patch(dev, { screen: { smoothing: 0.15, letterbox: false } }, { structural: true });
        if (v === 'movie') patch(dev, { screen: { smoothing: 0.65, letterbox: true } }, { structural: true });
      },
    }),
    segmented({
      label: 'Zona de la pantalla',
      value: s.area,
      options: [{ value: 'edge', label: 'Bordes' }, { value: 'center', label: 'Centro' }],
      onChange: (v) => patch(dev, { screen: { area: v } }, { structural: true }),
    }),
    slider({
      label: 'Suavizado', value: Math.round(s.smoothing * 100), min: 0, max: 90,
      format: (v) => (v === 0 ? 'Instantáneo' : `${v}%`),
      onInput: (v) => patch(dev, { screen: { smoothing: v / 100 } }),
      onChange: () => render(),
    }),
    slider({
      label: 'Profundidad', value: Math.round(s.depth * 100), min: 3, max: 50, format: (v) => `${v}%`,
      onInput: (v) => patch(dev, { screen: { depth: v / 100 } }),
      hint: single
        ? 'Qué tan grande es la parte de la pantalla que se mira para elegir el color.'
        : 'Cuánto hacia adentro de la pantalla se mira para elegir el color de cada LED.',
    }),
    slider({
      label: 'Saturación', value: Math.round(s.saturation * 100), min: 50, max: 250, format: (v) => `${v}%`,
      onInput: (v) => patch(dev, { screen: { saturation: v / 100 } }),
    }),
    slider({
      label: 'Umbral de negro', value: s.blackThreshold, min: 0, max: 60,
      onInput: (v) => patch(dev, { screen: { blackThreshold: v } }),
      hint: 'Por debajo de este brillo la luz se apaga, para que las escenas oscuras se vean oscuras.',
    }),
    toggle({
      label: 'Ignorar barras negras (películas)', checked: s.letterbox,
      onChange: (v) => patch(dev, { screen: { letterbox: v } }, { structural: true }),
    }),
    err ? h('p', { class: 'error' }, `No se pudo capturar la pantalla: ${err}`) : null);
}

function renderEffectsPanel(dev, key) {
  const type = key === 'music' ? 'music' : 'ambient';
  const cfg = dev.config[key];
  const list = ui.effects.filter((e) => e.type === type);
  const current = list.find((e) => e.id === cfg.id && !e.error) || list.find((e) => !e.error);
  const saved = current ? cfg.params?.[current.id] || {} : {};
  const values = current ? resolveParams(current, saved) : {};

  const control = (p) => {
    const set = (v, structural) => patch(dev, { [key]: { params: { [current.id]: { [p.key]: v } } } }, { structural });
    if (p.type === 'color') return colorField({ label: p.name, value: values[p.key], onInput: (v) => set(v) });
    if (p.type === 'toggle') return toggle({ label: p.name, checked: values[p.key], onChange: (v) => set(v) });
    if (p.type === 'select') return select({ label: p.name, value: values[p.key], options: p.options, onChange: (v) => set(v) });
    return slider({ label: p.name, value: values[p.key], min: p.min ?? 0, max: p.max ?? 100, step: p.step ?? 1, onInput: (v) => set(v) });
  };

  return h('div', { class: 'effects-panel' },
    key === 'music'
      ? h('div', { class: 'meter-wrap' },
        (meterCanvas = h('canvas', { class: 'meter', 'aria-label': 'Nivel de audio' })),
        h('p', { class: 'hint', id: 'audio-status' }, 'Escuchando el sonido que sale de la PC…'))
      : null,
    h('div', { class: 'effect-grid' }, list.map((fx) => h('button', {
      type: 'button',
      class: `effect-card${current && fx.id === current.id ? ' active' : ''}${fx.error ? ' broken' : ''}`,
      disabled: Boolean(fx.error),
      onClick: () => patch(dev, { [key]: { id: fx.id } }, { structural: true }),
    },
    h('span', { class: 'effect-name' }, fx.name),
    h('span', { class: 'effect-desc' }, fx.error ? `Error en ${fx.file}: ${fx.error}` : fx.description)))),
    current && current.params.length
      ? h('div', { class: 'params' },
        h('div', { class: 'params-head' },
          h('h3', {}, current.name),
          button('Valores por defecto', () => patch(dev, { [key]: { params: { [current.id]: null } } }, { structural: true }), { kind: 'ghost' })),
        h('div', { class: 'form-grid' }, current.params.filter((p) => !p.manyLeds || dev.caps.layout !== 'single').map(control)))
      : null,
    ui.packaged
      ? null
      : h('p', { class: 'hint' },
        'Para crear un efecto nuevo copiá ', h('code', {}, 'src/renderer/effects/_plantilla.js'), ' y apretá Ctrl+R. ',
        h('a', { href: '#', onClick: (e) => { e.preventDefault(); api.openEffectsFolder(); } }, 'Abrir carpeta de efectos')));
}

function renderControllerPanel(dev) {
  const cfg = dev.config;
  const rhythm = cfg.mode === 'rhythm';
  const count = rhythm ? dev.caps.rhythm : dev.caps.effects;
  const index = rhythm ? cfg.rhythm.index : cfg.effect.index;
  const kinds = [
    dev.caps.effects && { value: 'effect', label: 'Efectos dinámicos' },
    dev.caps.rhythm && { value: 'rhythm', label: 'Ritmo (música)' },
  ].filter(Boolean);
  return h('div', { class: 'form-grid' },
    segmented({
      value: rhythm ? 'rhythm' : 'effect',
      options: kinds,
      onChange: (v) => patch(dev, { mode: v, lastController: v }, { structural: true }),
    }),
    h('div', { class: 'fx-buttons' }, Array.from({ length: count }, (_, i) => h('button', {
      type: 'button',
      class: `fx-btn${i === index ? ' active' : ''}`,
      onClick: () => patch(dev, rhythm ? { rhythm: { index: i } } : { effect: { index: i } }, { structural: true }),
    }, String(i + 1)))),
    rhythm
      ? [
        segmented({
          label: 'Sonido',
          value: cfg.rhythm.source,
          options: [
            { value: 'mic', label: 'Micrófono del controlador' },
            dev.caps.pcRhythm && { value: 'pc', label: 'Audio de la PC' },
          ].filter(Boolean),
          onChange: (v) => patch(dev, { rhythm: { source: v } }, { structural: true }),
        }),
        cfg.rhythm.source === 'mic'
          ? slider({ label: 'Sensibilidad del micrófono', value: cfg.rhythm.sensitivity, min: 5, max: 100, onInput: (v) => patch(dev, { rhythm: { sensitivity: v } }) })
          : h('p', { class: 'hint' }, 'Lucero le manda al controlador el volumen de lo que suena en la PC 25 veces por segundo.'),
      ]
      : slider({ label: 'Velocidad', value: cfg.effect.speed, min: 0, max: 100, onInput: (v) => patch(dev, { effect: { speed: v } }) }),
    h('p', { class: 'hint' }, 'Estos efectos los genera el propio controlador de la luz; la vista previa es sólo aproximada.'));
}

function renderInstall(dev) {
  const cfg = dev.config;
  const strip = dev.caps.layout === 'strip';
  const layout = cfg.layout;
  const counts = layout.auto === false && layout.counts ? layout.counts : dev.autoCounts;
  const total = counts ? counts.left + counts.top + counts.right + (layout.edges === 4 ? counts.bottom : 0) : 0;
  const sizes = dev.product?.monitorSizes ? Object.keys(dev.product.monitorSizes) : ['22', '24', '27', '28', '32', '34', '42', '49', '50'];
  let lamps = cfg.lampsAmount;

  const body = !ui.installOpen ? null : h('div', { class: 'install-body' },
    h('div', { class: 'form-grid two' },
      h('div', { class: 'field' },
        h('label', { for: 'dev-name' }, 'Nombre'),
        h('input', { id: 'dev-name', type: 'text', value: cfg.name, maxlength: 40, onChange: (e) => patch(dev, { name: e.target.value.trim() || 'Luz' }, { structural: true }) })),
      strip && dev.caps.lamps
        ? h('div', { class: 'field inline-action' },
          numberField({ label: 'Cantidad de LEDs', value: cfg.lampsAmount, min: 1, max: 254, onChange: (v) => { lamps = v; } }),
          button('Guardar en la tira', async () => {
            await api.setLamps(dev.uuid, Math.max(1, Math.min(254, lamps)));
            toast('Cantidad de LEDs guardada en el controlador');
          }))
        : null),

    dev.caps.placeable ? h('div', { class: 'form-grid two' },
      select({
        label: 'Producto',
        value: cfg.product?.id || '',
        options: [{ value: '', label: 'Sin elegir' }, ...allProducts().map((p) => ({ value: p.id, label: productLabel(p) }))],
        onChange: (v) => setProduct(dev, v, productById(v)?.defaultCount),
        hint: 'Qué luz es: define la forma de las piezas en Mi setup. Para cargar uno que no está, elegí "Sin elegir" y después "Otro producto".',
      }),
      h('div', { class: 'field' }, h('span', { class: 'label' }, 'Piezas'),
        h('div', { class: 'btn-row' },
          button('Abrir Mi setup', () => showView('setup'), { iconName: 'layout' })))) : null,

    strip ? h('div', { class: 'form-grid two' },
      select({
        label: 'Ubicación',
        value: layout.location,
        options: LOCATIONS,
        onChange: (v) => patch(dev, { layout: { location: Number(v) } }, { structural: true }),
      }),
      layout.location === 1
        ? segmented({
          label: 'Bordes',
          value: layout.edges,
          options: [{ value: 3, label: '3 (sin abajo)' }, { value: 4, label: '4 bordes' }],
          onChange: (v) => patch(dev, { layout: { edges: Number(v) } }, { structural: true }),
        })
        : null,
      segmented({
        label: layout.location === 1 ? 'Dónde está el LED 1 (el cable)' : 'Sentido',
        value: layout.direction,
        options: layout.location === 1
          ? [{ value: 0, label: 'Abajo a la izquierda' }, { value: 1, label: 'Abajo a la derecha' }]
          : [{ value: 0, label: 'Normal' }, { value: 1, label: 'Invertido' }],
        onChange: (v) => patch(dev, { layout: { direction: Number(v) } }, { structural: true }),
      }),
      layout.location === 1
        ? select({
          label: 'Tamaño del monitor',
          value: cfg.displaySize,
          options: sizes.map((s) => ({ value: s, label: `${s}"` })),
          onChange: (v) => patch(dev, { displaySize: Number(v) }, { structural: true }),
        })
        : null) : null,

    strip && layout.location === 1 ? h('div', { class: 'counts' },
      toggle({
        label: 'LEDs por borde automáticos',
        checked: layout.auto !== false,
        onChange: (v) => patch(dev, { layout: { auto: v, counts: v ? layout.counts : { ...dev.autoCounts } } }, { structural: true }),
        hint: layout.auto !== false && counts
          ? `Según el modelo y el monitor: ${counts.left} izquierda · ${counts.top} arriba · ${counts.right} derecha${layout.edges === 4 ? ` · ${counts.bottom} abajo` : ''}.`
          : null,
      }),
      layout.auto === false
        ? h('div', { class: 'form-grid four' },
          ['left', 'top', 'right', ...(layout.edges === 4 ? ['bottom'] : [])].map((side) => numberField({
            label: { left: 'Izquierda', top: 'Arriba', right: 'Derecha', bottom: 'Abajo' }[side],
            value: counts[side],
            min: 0,
            max: 254,
            onChange: (v) => patch(dev, { layout: { counts: { ...counts, [side]: Math.max(0, v) } } }, { structural: true }),
          })),
          h('p', { class: total === cfg.lampsAmount ? 'hint' : 'hint warn' }, `Total: ${total} de ${cfg.lampsAmount} LEDs`))
        : null) : null,

    // Con un solo color no hay LEDs que ubicar.
    dev.caps.layout !== 'single' && (strip || dev.caps.frames) ? h('div', { class: 'test-row' },
      button(dev.testing ? 'Terminar prueba' : 'Probar ubicación de LEDs', () => api.setTesting(dev.uuid, !dev.testing), { kind: dev.testing ? 'primary' : 'secondary', iconName: 'target' }),
      dev.testing
        ? h('p', { class: 'legend' },
          h('i', { class: 'dot red' }), 'LED 1 ', h('i', { class: 'dot blue' }), 'último LED ',
          h('i', { class: 'dot white' }), 'esquinas ', h('i', { class: 'dot yellow' }), 'recorre los LEDs en orden')
        : h('p', { class: 'hint' }, 'Muestra en la luz real dónde arranca y cómo sigue, para comparar con la vista previa.')) : null,

    h('div', { class: 'form-grid two' },
      select({
        label: 'Orden de colores del cableado',
        value: cfg.wireMap,
        options: WIRE_MAPS.map((w) => ({ value: w, label: w })),
        onChange: (v) => patch(dev, { wireMap: v }, { structural: true }),
        hint: 'Si al elegir rojo ves otro color, probá otro orden.',
      }),
      h('div', { class: 'field' }, h('span', { class: 'label' }, 'Probar'),
        h('div', { class: 'btn-row' },
          button('Rojo', () => api.flashColor(dev.uuid, '#ff0000')),
          button('Verde', () => api.flashColor(dev.uuid, '#00ff00')),
          button('Azul', () => api.flashColor(dev.uuid, '#0000ff')),
          button('Blanco', () => api.flashColor(dev.uuid, '#ffffff'))))),

    h('h3', { class: 'sub' }, 'Calibración de color'),
    h('p', { class: 'hint' }, 'Si el blanco se ve amarillento, bajá un poco el rojo y el verde.'),
    h('div', { class: 'form-grid three' },
      ['r', 'g', 'b'].map((ch) => slider({
        label: { r: 'Rojo', g: 'Verde', b: 'Azul' }[ch],
        value: cfg.calibration[ch],
        min: 0,
        max: 255,
        onInput: (v) => patch(dev, { calibration: { [ch]: v } }),
      }))),

    dev.caps.autoOff ? h('div', { class: 'form-grid two' },
      toggle({
        label: 'Apagado automático del controlador',
        checked: cfg.autoOff.enabled,
        onChange: (v) => patch(dev, { autoOff: { enabled: v } }, { structural: true }),
        hint: 'Función del firmware: apaga la tira sola después del tiempo elegido.',
      }),
      cfg.autoOff.enabled
        ? select({
          label: 'Después de',
          value: cfg.autoOff.minutes,
          options: [5, 10, 30, 60].map((m) => ({ value: m, label: `${m} minutos` })),
          onChange: (v) => patch(dev, { autoOff: { minutes: Number(v) } }),
        })
        : null) : null,

    dev.caps.white ? slider({
      label: 'Luz blanca (experimental)', value: cfg.white.value, min: 0, max: 255,
      onInput: (v) => patch(dev, { white: { mode: 1, value: v } }),
    }) : null);

  return h('section', { class: `card install${ui.installOpen ? ' open' : ''}` },
    h('button', {
      type: 'button',
      class: 'card-toggle',
      'aria-expanded': String(ui.installOpen),
      onClick: () => {
        ui.installOpen = !ui.installOpen;
        writePref('install', ui.installOpen ? '1' : '0');
        render();
      },
    }, icon('wrench', 18), h('span', {}, 'Instalación y calibración'), icon('chevron', 18)),
    body);
}

function renderSettings() {
  const s = ui.settings;
  const close = () => { ui.settingsOpen = false; render(); };
  return h('div', { class: 'modal-backdrop', onClick: (e) => { if (e.target === e.currentTarget) close(); } },
    h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Ajustes' },
      h('div', { class: 'modal-head' }, h('h2', {}, 'Ajustes'), button('', close, { kind: 'ghost', iconName: 'close', title: 'Cerrar' })),
      h('div', { class: 'modal-body' },
        segmented({
          label: 'Cuadros por segundo (pantalla y efectos)',
          value: s.fps,
          options: [10, 20, 30, 60].map((v) => ({ value: v, label: String(v) })),
          onChange: (v) => patchSettings({ fps: Number(v) }),
        }),
        toggle({
          label: 'Optimización de energía USB', checked: s.compression,
          onChange: (v) => patchSettings({ compression: v }),
          hint: 'Limita cada LED a R+G+B ≤ 255 para no exigirle al puerto USB más corriente de la que da. Apagarlo da blancos más intensos.',
        }),
        toggle({ label: 'Apagar las luces al bloquear o suspender la PC', checked: s.turnOffOnLock, onChange: (v) => patchSettings({ turnOffOnLock: v }) }),
        toggle({ label: 'Apagar las luces al salir de Lucero o apagar la PC', checked: s.turnOffOnExit, onChange: (v) => patchSettings({ turnOffOnExit: v }) }),
        toggle({ label: 'Iniciar con Windows', checked: s.startWithWindows, onChange: (v) => patchSettings({ startWithWindows: v }) }),
        s.startWithWindows ? toggle({ label: 'Arrancar minimizado en la bandeja', checked: s.startHidden, onChange: (v) => patchSettings({ startHidden: v }) }) : null,
        toggle({
          label: 'Dispositivo virtual (para probar sin hardware)', checked: s.showVirtual,
          onChange: (v) => patchSettings({ showVirtual: v }),
        }),
        h('div', { class: 'btn-row' },
          ui.packaged ? null : button('Carpeta de efectos', () => api.openEffectsFolder(), { iconName: 'folder' }),
          button('Carpeta de datos y logs', () => api.openDataFolder(), { iconName: 'folder' })),
        h('p', { class: 'about' }, `Lucero ${ui.version} beta. Cerrar la ventana la deja en la bandeja; para salir usá el ícono de la bandeja.`)),
      ui.settingsDirty
        ? h('div', { class: 'modal-foot' },
          h('span', { class: 'save-text' }, h('span', { class: 'dirty-dot' }), 'Cambios sin guardar'),
          h('div', { class: 'btn-row' },
            button('Descartar', revertSettings),
            button('Guardar', saveSettings, { kind: 'primary' })))
        : null));
}

async function patchSettings(p) {
  ui.settings = { ...ui.settings, ...p };
  ui.settingsDirty = true;
  if (p.fps) engine.setFps(p.fps);
  render();
  const res = await api.updateSettings(p);
  ui.settings = res.settings;
  ui.settingsDirty = res.dirty;
  render();
}

// ---------- Mi setup ----------

function showView(view) {
  // Al entrar a Mi setup se encuadra todo de nuevo (pudo sumarse una luz).
  if (view === 'setup') setupView.view = null;
  if (view === 'reactions') refreshRocketLeague();
  if (view === 'schedules') refreshTimer();
  ui.view = view;
  writePref('view', view);
  render();
}

// El tamaño del monitor lo da la tira trasera (Tamaño del monitor) o, si no hay, el ajuste de Mi setup.
function monitorInfo() {
  const strip = ui.devices.find((d) => d.caps.layout === 'strip' && (d.config.layout?.location ?? 1) === 1);
  const inches = strip ? Number(strip.config.displaySize) || 24 : Number(ui.settings.wall?.monitorInches) || 24;
  const aspect = engine.aspect(strip || ui.devices[0] || { config: {} });
  return { strip, inches, aspect, ...monitorSizeMm(inches, aspect) };
}

function syncMonitor() {
  const { width, height } = monitorInfo();
  engine.setMonitor({ width: Math.round(width), height: Math.round(height) });
  engine.setReactions(ui.settings?.reactions);
}

// "paneles", "barras" o "piezas", según el producto.
function pieceWord(product, capital = false) {
  const word = product.kind === 'bar' ? 'barras' : product.kind === 'y' ? 'piezas' : 'paneles';
  return capital ? word[0].toUpperCase() + word.slice(1) : word;
}

const productLabel = (p) => `${p.name} · ${p.maker}${p.tested ? '' : ' (sin probar)'}`;

// Dibujito de la forma de un producto (SVG).
function productIcon(product, size = 46) {
  let inner;
  let box;
  if (product.kind === 'bar') {
    const L = product.pitch;
    const r = product.nodeSize / Math.sqrt(3);
    const node = (cx) => nodePolygon(product, [cx, 0]).map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    box = [-L / 2 - r, -L / 2 - r, L + 2 * r, L + 2 * r];
    inner = `<line x1="${-L / 2}" y1="0" x2="${L / 2}" y2="0" stroke="currentColor" stroke-width="${product.barWidth}" />`
      + `<polygon points="${node(-L / 2)}" fill="currentColor" /><polygon points="${node(L / 2)}" fill="currentColor" />`;
  } else if (product.kind === 'y') {
    const A = product.arm + product.barWidth;
    // Centrado a la vista: el centro de la caja de la Y queda un poco más abajo que su centro.
    box = [-A, -A, 2 * A, 2 * A * 0.8];
    inner = yTips(product, { x: 0, y: 0, rot: 0 }).map(({ point: [x, y] }) =>
      `<line x1="0" y1="0" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="currentColor" stroke-width="${product.barWidth * 1.6}" stroke-linecap="round" />`).join('');
  } else {
    const pts = localPolygon(product);
    const r = Math.max(...pts.map(([x, y]) => Math.hypot(x, y)));
    box = [-r, -r, 2 * r, 2 * r];
    inner = `<polygon points="${pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')}" fill="currentColor" fill-opacity="0.25" stroke="currentColor" stroke-width="${r * 0.06}" />`;
    // Lados con encastre, marcados más gruesos.
    for (const i of product.ports) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[(i + 1) % pts.length];
      inner += `<line x1="${ax.toFixed(1)}" y1="${ay.toFixed(1)}" x2="${bx.toFixed(1)}" y2="${by.toFixed(1)}" stroke="currentColor" stroke-width="${r * 0.14}" stroke-linecap="round" />`;
    }
  }
  return h('span', {
    class: 'product-icon',
    html: `<svg width="${size}" height="${size}" viewBox="${box.join(' ')}" aria-hidden="true">${inner}</svg>`,
  });
}

// Dónde aparece una luz recién configurada: arriba del monitor, sin taparse con las que ya están.
function anchorFor(dev, product, pieces) {
  const mon = monitorInfo();
  const [, y0, , y1] = groupBounds(pieces.map((piece) => ({ product, piece })));
  const height = y1 - y0;
  const others = ui.devices
    .filter((d) => d.caps.placeable && d.uuid !== dev.uuid && productById(d.config.product?.id) && d.config.setup?.pieces?.length)
    .flatMap((d) => d.config.setup.pieces.map((piece) => ({ product: productById(d.config.product.id), piece })));
  const top = others.length ? Math.min(groupBounds(others)[1], -mon.height / 2) : -mon.height / 2;
  return [others.length ? 0 : mon.width * 0.3, top - height / 2 - 120];
}

function arranged(dev, product, count) {
  const pieces = autoArrange(product, count);
  const [x, y] = anchorFor(dev, product, pieces);
  return moveGroup(product, pieces, x, y);
}

// Cambia el producto de una luz y vuelve a armar sus piezas.
function setProduct(dev, id, count) {
  const product = productById(id);
  if (!product) {
    patch(dev, { product: null, setup: { pieces: [] } }, { structural: true });
    return;
  }
  patch(dev, { product: { id }, setup: { pieces: arranged(dev, product, count || product.defaultCount) } }, { structural: true });
}

const NEW_PRODUCT = 'nuevo';

function renderNewLight(dev) {
  const w = (ui.wizard[dev.uuid] ||= { productId: null, count: 6, name: '', custom: null });
  const chosen = productById(w.productId);
  const creating = w.productId === NEW_PRODUCT;
  if (creating && !w.custom) w.custom = blankCustom();
  const card = (p) => h('button', {
    type: 'button',
    class: `product-card${p.id === w.productId ? ' active' : ''}`,
    onClick: () => {
      w.productId = p.id;
      w.custom = null;
      w.count = p.defaultCount;
      w.name = w.name || p.name;
      render();
    },
  },
  productIcon(p),
  h('span', { class: 'product-text' },
    h('span', { class: 'product-name' }, p.name),
    h('span', { class: 'product-sub' }, `${p.maker} · ${p.model}`)),
  p.custom ? h('span', { class: 'chip subtle' }, 'Propio') : p.tested ? null : h('span', { class: 'chip warn' }, 'Sin probar'));

  return h('section', { class: 'card new-light' },
    h('div', { class: 'new-light-head' },
      h('div', {},
        h('h2', {}, '¿Qué luz es esta?'),
        h('p', { class: 'hint' }, 'El nombre Bluetooth no dice qué producto es. Elegilo para poder dibujarla y ubicarla en Mi setup.')),
      button('Identificar', () => api.identify(dev.uuid), { iconName: 'target', title: 'La luz parpadea en blanco 3 veces' })),
    h('div', { class: 'product-grid' },
      ...allProducts().map(card),
      h('button', {
        type: 'button',
        class: `product-card other${creating && !w.custom?.id ? ' active' : ''}`,
        onClick: () => {
          w.productId = NEW_PRODUCT;
          w.custom = blankCustom();
          render();
        },
      },
      h('span', { class: 'product-icon' }, icon('plus', 24)),
      h('span', { class: 'product-text' },
        h('span', { class: 'product-name' }, 'Otro producto'),
        h('span', { class: 'product-sub' }, 'Cargá la forma y los conectores')))),
    creating ? renderCustomForm(w) : null,
    chosen
      ? h('div', { class: 'form-grid two' },
        h('div', { class: 'field' },
          h('label', { for: 'wiz-name' }, 'Nombre'),
          h('input', { id: 'wiz-name', type: 'text', value: w.name, maxlength: 40, onInput: (e) => { w.name = e.target.value; } })),
        numberField({ label: `Cantidad de ${pieceWord(chosen)}`, value: w.count, min: 1, max: 40, onChange: (v) => { w.count = v; } }))
      : null,
    chosen
      ? h('div', { class: 'btn-row end' },
        chosen.custom ? button('Editar producto', () => {
          w.custom = { ...(ui.settings.customProducts || []).find((x) => x.id === chosen.id) };
          w.productId = NEW_PRODUCT;
          render();
        }, { iconName: 'gear' }) : null,
        button('Listo, ubicarla en Mi setup', () => finishNewLight(dev), { kind: 'primary', iconName: 'layout' }))
      : null);
}

// ---------- "Otro producto": forma, medidas y lados con conector ----------

function blankCustom(shapeId = 'hex2') {
  const shape = customShape(shapeId);
  const sides = shape.sides ? shape.sides(shape.defA, shape.defB) : [];
  // En el hexágono de lados distintos lo común es que encastren los largos (como el F6).
  const ports = shape.id === 'hex2' ? [0, 2, 4] : sides.map((_, i) => i);
  return { id: null, shape: shape.id, name: '', maker: '', a: shape.defA, b: shape.defB ?? null, ports, directional: false, defaultCount: 6 };
}

function renderCustomForm(w) {
  const d = w.custom;
  const shape = customShape(d.shape) || CUSTOM_SHAPES[0];
  const preview = buildCustomProduct({ ...d, id: d.id || 'borrador' });
  const tile = preview.kind === 'tile';
  const setPorts = (ports) => { d.ports = ports; render(); };
  const lengths = tile ? preview.sides : [];
  const longest = Math.max(...lengths);
  const shortest = Math.min(...lengths);
  const all = lengths.map((_, i) => i);
  const inUse = d.id && ui.devices.some((x) => x.config.product?.id === d.id);

  return h('div', { class: 'custom-product' },
    h('h3', {}, d.id ? 'Editar producto propio' : 'Otro producto'),
    h('div', { class: 'custom-layout' },
      h('div', { class: 'custom-fields' },
        select({
          label: 'Forma de cada pieza',
          value: shape.id,
          options: CUSTOM_SHAPES.map((x) => ({ value: x.id, label: x.label })),
          onChange: (v) => {
            w.custom = { ...blankCustom(v), id: d.id, name: d.name, maker: d.maker, directional: d.directional, defaultCount: d.defaultCount };
            render();
          },
        }),
        h('div', { class: 'form-grid two' },
          numberField({ label: shape.a, value: d.a, min: 5, max: 3000, suffix: 'mm', onChange: (v) => { d.a = v; render(); } }),
          shape.b ? numberField({ label: shape.b, value: d.b, min: 5, max: 3000, suffix: 'mm', onChange: (v) => { d.b = v; render(); } }) : null),
        h('div', { class: 'form-grid two' },
          h('div', { class: 'field' },
            h('label', { for: 'custom-name' }, 'Nombre del producto'),
            h('input', { id: 'custom-name', type: 'text', value: d.name, maxlength: 40, placeholder: shape.label, onInput: (e) => { d.name = e.target.value; } })),
          h('div', { class: 'field' },
            h('label', { for: 'custom-maker' }, 'Marca (opcional)'),
            h('input', { id: 'custom-maker', type: 'text', value: d.maker, maxlength: 40, onInput: (e) => { d.maker = e.target.value; } }))),
        numberField({ label: `${pieceWord(preview, true)} por caja`, value: d.defaultCount, min: 1, max: 40, onChange: (v) => { d.defaultCount = v; } }),
        tile ? toggle({
          label: 'Las piezas tienen entrada y salida',
          checked: d.directional,
          onChange: (v) => { d.directional = v; },
          hint: 'Como las Smile: el conector tiene dirección (PRE → NEXT).',
        }) : null),
      tile
        ? h('div', { class: 'field port-editor' },
          h('span', { class: 'label' }, 'Lados con conector'),
          portEditor(preview, setPorts),
          h('div', { class: 'btn-row' },
            button('Todos', () => setPorts(all), { kind: 'ghost' }),
            longest !== shortest ? button('Sólo los largos', () => setPorts(all.filter((i) => lengths[i] === longest)), { kind: 'ghost' }) : null,
            longest !== shortest ? button('Sólo los cortos', () => setPorts(all.filter((i) => lengths[i] === shortest)), { kind: 'ghost' }) : null),
          h('p', { class: 'hint' }, `Tocá cada lado para marcarlo. Con conector: ${preview.ports.length} de ${lengths.length} lados. El conector va en el medio del lado.`))
        : h('div', { class: 'field port-editor' },
          h('span', { class: 'label' }, 'Cómo se unen'),
          productIcon(preview, 150),
          h('p', { class: 'hint' }, preview.kind === 'y'
            ? 'Las piezas se unen punta con punta, con los brazos en línea. Se giran de a 60°.'
            : `Las barras se unen por los nodos, en pasos de ${preview.rotStep}°.`))),
    h('div', { class: 'btn-row end' },
      d.id && !inUse ? button('Borrar producto', () => deleteCustom(w), { kind: 'ghost', iconName: 'close' }) : null,
      button('Cancelar', () => {
        w.productId = d.id;
        w.custom = null;
        render();
      }),
      button('Guardar producto', () => saveCustom(w), { kind: 'primary', iconName: 'check' })));
}

// Dibujo grande de la pieza con cada lado tocable para marcar o desmarcar el conector.
function portEditor(product, setPorts) {
  const pts = localPolygon(product);
  const r = Math.max(...pts.map(([x, y]) => Math.hypot(x, y)));
  const pad = r * 0.42;
  const f = (v) => v.toFixed(1);
  let inner = `<polygon class="port-body" points="${pts.map(([x, y]) => `${f(x)},${f(y)}`).join(' ')}" />`;
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length];
    const on = product.ports.includes(i);
    const mx = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2;
    const m = Math.hypot(mx, my) || 1;
    const tx = mx + (mx / m) * r * 0.24;
    const ty = my + (my / m) * r * 0.24;
    const line = `x1="${f(a[0])}" y1="${f(a[1])}" x2="${f(b[0])}" y2="${f(b[1])}"`;
    inner += `<g class="port-side${on ? ' on' : ''}" data-side="${i}" role="button" aria-label="Lado ${i + 1}: ${on ? 'con' : 'sin'} conector">`
      + `<line class="hit" ${line} /><line class="edge" ${line} />`
      + (on ? `<rect class="plug" x="${f(mx - r * 0.09)}" y="${f(my - r * 0.035)}" width="${f(r * 0.18)}" height="${f(r * 0.07)}" rx="${f(r * 0.02)}" transform="rotate(${f((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI)} ${f(mx)} ${f(my)})" />` : '')
      + `<text x="${f(tx)}" y="${f(ty)}" font-size="${f(r * 0.13)}">${Math.round(product.sides[i] * 10) / 10}</text></g>`;
  });
  return h('div', {
    class: 'port-canvas',
    html: `<svg viewBox="${f(-r - pad)} ${f(-r - pad)} ${f(2 * (r + pad))} ${f(2 * (r + pad))}">${inner}</svg>`,
    onClick: (e) => {
      const g = e.target.closest('[data-side]');
      if (!g) return;
      const i = Number(g.dataset.side);
      const set = new Set(product.ports);
      if (set.has(i)) set.delete(i);
      else set.add(i);
      setPorts([...set].sort((x, y) => x - y));
    },
  });
}

async function setCustomList(list) {
  ui.settings = { ...ui.settings, customProducts: list };
  await api.setSettingNow('customProducts', list);
}

async function saveCustom(w) {
  const d = w.custom;
  const id = d.id || `propio-${Date.now().toString(36)}`;
  const spec = {
    id, shape: d.shape, name: (d.name || '').trim(), maker: (d.maker || '').trim(),
    a: d.a, b: d.b, ports: d.ports, directional: Boolean(d.directional), defaultCount: d.defaultCount,
  };
  const built = buildCustomProduct(spec);
  if (!built) return;
  if (built.kind === 'tile' && !built.ports.length) {
    toast('Marcá al menos un lado con conector');
    return;
  }
  await setCustomList([...(ui.settings.customProducts || []).filter((x) => x.id !== id), spec]);
  w.custom = null;
  w.productId = id;
  w.count = built.defaultCount;
  w.name = w.name || built.name;
  render();
  toast('Producto guardado');
}

async function deleteCustom(w) {
  const id = w.custom.id;
  await setCustomList((ui.settings.customProducts || []).filter((x) => x.id !== id));
  w.custom = null;
  w.productId = null;
  render();
  toast('Producto borrado');
}

async function finishNewLight(dev) {
  const w = ui.wizard[dev.uuid];
  const product = productById(w?.productId);
  if (!product) return;
  const count = Math.max(1, Math.min(40, Math.round(w.count) || product.defaultCount));
  patch(dev, { product: { id: product.id }, name: (w.name || '').trim() || product.name, setup: { pieces: arranged(dev, product, count) } });
  delete ui.wizard[dev.uuid];
  await saveDevice(dev);
  showView('setup');
}

// Una luz de piezas como la dibuja SetupView.
function pieceLight(d) {
  const bytes = engine.frames.get(d.uuid);
  const k = d.config.mode === 'off' ? 0 : d.caps.brightness ? 0.25 + 0.75 * (d.config.brightness / 100) : 1;
  return {
    uuid: d.uuid,
    name: d.config.name,
    product: productById(d.config.product?.id),
    pieces: d.config.setup?.pieces || [],
    color: bytes ? [bytes[0] * k, bytes[1] * k, bytes[2] * k] : [0, 0, 0],
  };
}

// ¿Es una luz de piezas que ya está armada en Mi setup?
const isPlaced = (d) => Boolean(d.caps.placeable && productById(d.config.product?.id) && d.config.setup?.pieces?.length);

// Vista previa de una luz de piezas: su forma, como está armada en Mi setup.
function placedPreview(canvas, uuid) {
  return new SetupView(canvas, {
    piecesOnly: true,
    monitor: () => monitorInfo(),
    lights: () => ui.devices.filter((d) => d.uuid === uuid).map(pieceLight),
    strips: () => [],
  });
}

// Una sola instancia (y un solo canvas): así no se pierde el zoom al redibujar la interfaz.
const setupView = new SetupView(h('canvas', { class: 'setup-canvas', 'aria-label': 'Mi setup: la pared con el monitor y las luces' }), {
  monitor: () => monitorInfo(),
  lights: () => setupLights().map(pieceLight),
  strips: () => ui.devices.filter((d) => d.caps.layout === 'strip').map((d) => {
    const run = engine.runs.get(d.uuid);
    const bytes = engine.frames.get(d.uuid);
    const k = d.config.mode === 'off' ? 0 : 0.25 + 0.75 * (d.config.brightness / 100);
    if (!run?.layout || !bytes) return null;
    return { uuid: d.uuid, leds: run.layout.leds, bytes: bytes.map((v) => v * k) };
  }).filter(Boolean),
  onChange: (uuid, pieces, { final }) => {
    const dev = ui.devices.find((d) => d.uuid === uuid);
    if (!dev) return;
    if (final) patch(dev, { setup: { pieces } });
    else dev.config = { ...dev.config, setup: { ...dev.config.setup, pieces } };
    engine.setDevices(ui.devices);
    updateSetupButtons();
  },
  onSelect: (sel) => {
    ui.setupSel = sel;
    updateSetupButtons();
  },
});

function needsSelection(el) {
  el.dataset.needsSelection = '';
  el.disabled = !ui.setupSel;
  return el;
}

// "Girar todo" es un modo: prendido, arrastrar una luz la gira entera, al ángulo que quieras.
function spinButton() {
  const el = button('Girar todo', () => setSpinMode(!setupView.spinMode), {
    iconName: 'rotate',
    title: 'Prendelo y arrastrá una luz para girarla entera, a cualquier ángulo (T). Con Shift va de a 15°.',
  });
  el.classList.add('spin-toggle');
  syncSpinButton(el);
  return el;
}

function syncSpinButton(el = root.querySelector('.spin-toggle')) {
  if (!el) return;
  el.classList.toggle('btn-primary', setupView.spinMode);
  el.classList.toggle('btn-secondary', !setupView.spinMode);
  el.setAttribute('aria-pressed', String(setupView.spinMode));
}

function setSpinMode(on) {
  setupView.setSpinMode(on);
  syncSpinButton();
  updateSetupButtons();
}

function setupLights() {
  return ui.devices.filter((d) => d.caps.placeable);
}

function updateSetupButtons() {
  const sel = ui.setupSel;
  const dev = sel && ui.devices.find((d) => d.uuid === sel.uuid);
  for (const el of root.querySelectorAll('[data-needs-selection]')) el.disabled = !dev;
  const label = root.querySelector('#setup-selection');
  if (label && setupView.spinMode) {
    label.textContent = 'Girar todo: agarrá una luz y girala con el mouse, al ángulo que quieras (con Shift, de a 15°). '
      + 'Volvé a tocar "Girar todo" o Esc para terminar.';
  } else if (label) {
    label.textContent = dev
      ? `${dev.config.name}: pieza ${sel.index + 1} de ${dev.config.setup?.pieces?.length || 0}. R gira la pieza; "Girar todo" (T) gira la luz entera.`
      : 'Tocá una pieza para elegirla. Arrastrala para moverla; con Shift movés la luz entera.';
  }
  const bar = root.querySelector('.setup-save');
  if (bar) bar.hidden = !ui.devices.some((d) => d.dirty);
}

function addPiece(dev) {
  const product = productById(dev.config.product?.id);
  if (!product) return;
  const pieces = dev.config.setup?.pieces || [];
  let next;
  if (!pieces.length) {
    next = arranged(dev, product, 1);
  } else {
    // A la derecha del grupo: después se arrastra a su lugar y encastra solo.
    const [, y0, x1, y1] = groupBounds(pieces.map((piece) => ({ product, piece })));
    const size = product.kind === 'bar' ? product.pitch : product.kind === 'y' ? product.arm * 2 : 110;
    next = [...pieces, { x: Math.round(x1 + size * 0.75), y: Math.round((y0 + y1) / 2), rot: 0 }];
  }
  patch(dev, { setup: { pieces: next } });
  setupView.select({ uuid: dev.uuid, index: next.length - 1 });
}

function arrangeLight(dev) {
  const product = productById(dev.config.product?.id);
  const pieces = dev.config.setup?.pieces || [];
  if (!product || !pieces.length) return;
  const [x0, y0, x1, y1] = groupBounds(pieces.map((piece) => ({ product, piece })));
  patch(dev, { setup: { pieces: moveGroup(product, autoArrange(product, pieces.length), (x0 + x1) / 2, (y0 + y1) / 2) } });
}

async function saveSetup() {
  await flush();
  for (const d of ui.devices.filter((x) => x.dirty)) {
    await api.saveDevice(d.uuid);
    d.dirty = false;
  }
  updateSaveUI();
  updateSetupButtons();
  toast('Mi setup guardado');
}

async function revertSetup() {
  await flush();
  for (const d of ui.devices.filter((x) => x.dirty)) await api.revertDevice(d.uuid);
  pending.clear();
  const state = await api.getState();
  ui.devices = state.devices;
  syncMonitor();
  engine.setDevices(ui.devices);
  setupView.select(null);
  render();
  toast('Cambios descartados');
}

// ---------- Horarios ----------

// Lunes primero, como en un calendario de acá. Los números son los de Date.getDay() (0 = domingo).
const WEEK = [[1, 'L', 'lunes'], [2, 'M', 'martes'], [3, 'M', 'miércoles'], [4, 'J', 'jueves'], [5, 'V', 'viernes'], [6, 'S', 'sábado'], [0, 'D', 'domingo']];
const pad2 = (n) => String(n).padStart(2, '0');
const clockText = (d) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

// Próxima vez que toca algún horario prendido (igual que nextRun de src/main/schedule.js).
function nextSchedule(list, now = new Date()) {
  let best = null;
  for (const s of list || []) {
    if (s.enabled === false || !s.days?.length || !/^\d{2}:\d{2}$/.test(s.time || '')) continue;
    const [hh, mm] = s.time.split(':').map(Number);
    for (let k = 0; k < 8; k++) {
      const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + k, hh, mm);
      if (at <= now || !s.days.includes(at.getDay())) continue;
      if (!best || at < best.at) best = { at, s };
      break;
    }
  }
  return best;
}

function whenText(at, now = new Date()) {
  const days = Math.round((new Date(at.getFullYear(), at.getMonth(), at.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
  const day = days === 0 ? 'hoy' : days === 1 ? 'mañana' : `el ${WEEK.find((w) => w[0] === at.getDay())[2]}`;
  return `${day} a las ${clockText(at)}`;
}

function lightsText(devices) {
  if (!devices?.length) return 'todas las luces';
  const names = devices.map((u) => ui.devices.find((d) => d.uuid === u)?.config.name).filter(Boolean);
  return names.length ? names.join(', ') : 'luces que no están conectadas';
}

function schedulesSummary() {
  if (ui.timer) return `Se ${ui.timer.action === 'on' ? 'prenden' : 'apagan'} a las ${clockText(new Date(ui.timer.at))}`;
  const next = nextSchedule(ui.settings?.schedules);
  return next ? `${next.s.action === 'on' ? 'Prende' : 'Apaga'} ${whenText(next.at)}` : 'Prender y apagar solas';
}

async function refreshTimer() {
  ui.timer = await api.getTimer();
  if (ui.view === 'schedules') render();
}

function setSchedules(list) {
  ui.settings = { ...ui.settings, schedules: list };
  api.setSettingNow('schedules', list);
  render();
}

function patchSchedule(id, patchObj) {
  setSchedules((ui.settings.schedules || []).map((s) => (s.id === id ? { ...s, ...patchObj } : s)));
}

function addSchedule() {
  const list = ui.settings.schedules || [];
  // El primero prende a la tarde; el que sigue apaga a la noche.
  const off = list.length % 2 === 1;
  setSchedules([...list, { id: `h-${Date.now().toString(36)}`, enabled: true, action: off ? 'off' : 'on', time: off ? '01:00' : '19:00', days: [1, 2, 3, 4, 5, 6, 0], devices: null }]);
}

// Hora en 24 h con dos listas (el selector de hora de Windows puede mostrar "p. m.").
function timePick(value, onChange) {
  const [hh, mm] = (value || '19:00').split(':');
  const pick = (cur, n, aria, set) => h('select', { 'aria-label': aria, onChange: (e) => set(e.target.value) },
    Array.from({ length: n }, (_, i) => pad2(i)).map((v) => h('option', { value: v, selected: v === cur }, v)));
  return h('span', { class: 'time-pick' },
    pick(hh, 24, 'Hora', (v) => onChange(`${v}:${mm}`)),
    h('span', { class: 'colon' }, ':'),
    pick(mm, 60, 'Minutos', (v) => onChange(`${hh}:${v}`)));
}

function chip(label, on, onClick, title) {
  return h('button', { type: 'button', class: `pick-chip${on ? ' on' : ''}`, 'aria-pressed': String(on), title, onClick }, label);
}

function scheduleRow(s) {
  const days = s.days || [];
  const devices = s.devices;
  const lights = ui.devices;
  const toggleDay = (d) => patchSchedule(s.id, { days: days.includes(d) ? days.filter((x) => x !== d) : [...days, d] });
  const toggleLight = (u) => {
    const cur = devices || [];
    const next = cur.includes(u) ? cur.filter((x) => x !== u) : [...cur, u];
    patchSchedule(s.id, { devices: next.length ? next : null });
  };
  return h('div', { class: `schedule-row${s.enabled === false ? ' disabled' : ''}` },
    h('div', { class: 'schedule-main' },
      h('label', { class: 'switch', title: s.enabled === false ? 'Apagado: no se ejecuta' : 'Prendido' },
        h('input', { type: 'checkbox', checked: s.enabled !== false, onChange: (e) => patchSchedule(s.id, { enabled: e.target.checked }) }),
        h('span', { class: 'switch-track' })),
      segmented({
        small: true,
        value: s.action,
        options: [{ value: 'on', label: 'Prender' }, { value: 'off', label: 'Apagar' }],
        onChange: (v) => patchSchedule(s.id, { action: v }),
      }),
      h('span', { class: 'schedule-word' }, 'a las'),
      timePick(s.time, (time) => patchSchedule(s.id, { time })),
      h('span', { class: 'toolbar-gap' }),
      button('', () => setSchedules((ui.settings.schedules || []).filter((x) => x.id !== s.id)), { kind: 'ghost', iconName: 'trash', title: 'Borrar este horario' })),
    h('div', { class: 'pick-row' },
      WEEK.map(([d, letter, name]) => chip(letter, days.includes(d), () => toggleDay(d), name)),
      h('span', { class: 'pick-gap' }),
      chip('Todos', days.length === 7, () => patchSchedule(s.id, { days: days.length === 7 ? [] : [1, 2, 3, 4, 5, 6, 0] })),
      chip('Lun a vie', days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d)), () => patchSchedule(s.id, { days: [1, 2, 3, 4, 5] })),
      chip('Finde', days.length === 2 && days.includes(6) && days.includes(0), () => patchSchedule(s.id, { days: [6, 0] }))),
    h('div', { class: 'pick-row' },
      chip('Todas las luces', !devices?.length, () => patchSchedule(s.id, { devices: null })),
      lights.map((d) => chip(d.config.name, Boolean(devices?.includes(d.uuid)), () => toggleLight(d.uuid)))),
    !days.length ? h('p', { class: 'hint warn-text' }, 'Elegí al menos un día.') : null);
}

function renderSchedules() {
  const list = ui.settings.schedules || [];
  const next = nextSchedule(list);
  const timer = ui.timer;
  const startsWithWindows = Boolean(ui.settings.startWithWindows);
  return h('div', { class: 'device-view schedules-view' },
    h('header', { class: 'device-header' },
      h('div', { class: 'title' },
        h('h1', {}, 'Horarios'),
        h('div', { class: 'chips' }, h('span', { class: 'chip subtle' }, next
          ? `Próximo: ${next.s.action === 'on' ? 'prender' : 'apagar'} ${lightsText(next.s.devices)} ${whenText(next.at)}`
          : 'Sin horarios activos')))),

    h('section', { class: 'card' },
      h('h2', {}, 'Temporizador'),
      timer
        ? h('div', { class: 'banner ok' }, icon('clock', 18), h('div', {},
          h('strong', {}, `Las luces se ${timer.action === 'on' ? 'prenden' : 'apagan'} a las ${clockText(new Date(timer.at))}.`),
          h('span', {}, ` Pusiste ${timer.minutes} min.`),
          h('div', { class: 'btn-row' }, button('Cancelar', async () => { ui.timer = await api.setTimer(0); render(); }, { iconName: 'close' }))))
        : h('p', { class: 'hint' }, 'Apaga todas las luces dentro de un rato. Sirve para irte a dormir con las luces prendidas.'),
      h('div', { class: 'btn-row' },
        [[15, '15 min'], [30, '30 min'], [60, '1 h'], [90, '1 h 30'], [120, '2 h']].map(([m, label]) => button(label, async () => {
          ui.timer = await api.setTimer(m, { action: 'off' });
          toast(`Las luces se apagan a las ${clockText(new Date(ui.timer.at))}.`);
          render();
        }, { iconName: 'clock' })))),

    h('section', { class: 'card' },
      h('h2', {}, 'Prender y apagar a una hora'),
      h('p', { class: 'hint' }, 'Lo hace Lucero, así que tiene que estar abierto (alcanza con que esté en la bandeja). Si una luz no está conectada a esa hora, queda anotado y se aplica cuando se conecta.'),
      !startsWithWindows && list.length
        ? h('div', { class: 'banner' }, icon('power', 18), h('div', {},
          h('strong', {}, 'Lucero no arranca con Windows.'),
          h('span', {}, ' Si reiniciás la compu, los horarios no van a andar hasta que lo abras.'),
          h('div', { class: 'btn-row' }, button('Iniciar con Windows', () => api.setSettingNow('startWithWindows', true).then(() => toast('Listo: Lucero arranca con Windows.')), { kind: 'primary', iconName: 'check' }))))
        : null,
      list.length ? h('div', { class: 'schedule-list' }, list.map(scheduleRow)) : null,
      h('div', { class: 'btn-row' }, button('Agregar horario', addSchedule, { kind: list.length ? 'secondary' : 'primary', iconName: 'plus' }))));
}

// ---------- Reacciones ----------

function reactionsSummary() {
  const rc = ui.settings?.reactions;
  const any = (game) => GAME_REACTIONS[game].some((t) => rc?.[game]?.[t]);
  const on = [rc?.rocketLeague?.enabled ? 'Rocket League' : null, any('cs') ? 'CS' : null, any('lol') ? 'LoL' : null].filter(Boolean);
  return on.length ? `Activas: ${on.join(', ')}` : 'Destellos con los juegos';
}

async function refreshRocketLeague() {
  ui.rl = await api.rocketLeagueInfo();
  if (ui.view === 'reactions') render();
}

// Cambia una parte de settings.reactions y lo guarda en el acto.
function setReactions(patchObj) {
  const next = deepMerge(ui.settings.reactions || {}, patchObj);
  ui.settings = { ...ui.settings, reactions: next };
  engine.setReactions(next);
  api.setSettingNow('reactions', next);
  render();
}

// Fila de una reacción: prenderla, elegir el color y cuánto dura, y probarla.
function reactionRow(game, type, rc) {
  return h('div', { class: 'reaction-row' },
    toggle({ label: REACTIONS[type].label, checked: rc[game]?.[type], onChange: (v) => setReactions({ [game]: { [type]: v } }) }),
    type.startsWith('goal') && rc[game]?.teamColors
      ? h('span', { class: 'hint reaction-note' }, 'Color del equipo que lo hizo')
      : colorField({ label: 'Color', value: reactionColor(rc, game, type), onInput: (v) => setReactionsQuiet({ [game]: { colors: { [type]: v } } }) }),
    REACTIONS[type].fixed
      ? h('span', { class: 'hint reaction-note' }, `Dura ${REACTIONS[type].seconds} s, como en el juego`)
      : slider({
        label: 'Dura',
        value: reactionSeconds(rc, game, type),
        min: MIN_SECONDS,
        max: MAX_SECONDS,
        step: 0.5,
        format: (v) => `${String(v).replace('.', ',')} s`,
        onInput: (v) => setReactionsQuiet({ [game]: { seconds: { [type]: v } } }),
      }),
    button('Probar', () => engine.react(type, { color: reactionColor(ui.settings.reactions, game, type), seconds: reactionSeconds(ui.settings.reactions, game, type) }), { iconName: 'bolt' }));
}

const reactionList = (game, rc) => h('div', { class: 'reaction-list' }, GAME_REACTIONS[game].map((t) => reactionRow(game, t, rc)));

// Brillo de las luces según el nitro que queda.
function nitroSettings(rc) {
  const on = Boolean(rc.rocketLeague.nitro);
  return [
    h('div', { class: 'reaction-row nitro-row' },
      toggle({ label: 'El brillo sigue al nitro', checked: on, onChange: (v) => setReactions({ rocketLeague: { nitro: v } }) }),
      h('span', { class: 'hint reaction-note' }, 'Tanque lleno, todo el brillo'),
      button('Probar', () => engine.testNitro(), { iconName: 'bolt' })),
    on ? slider({
      label: 'Brillo con el tanque vacío',
      value: rc.rocketLeague.nitroMin ?? 40,
      min: 10,
      format: (v) => `${v}%`,
      onChange: (v) => setReactions({ rocketLeague: { nitroMin: v } }),
      hint: 'Del brillo que ya tiene cada luz. No afecta a los efectos propios del controlador.',
    }) : null,
    h('p', { class: 'hint' }, 'El juego no avisa cuánto nitro queda, así que Lucero mira el medidor de abajo a la derecha: sólo ese pedacito de la ventana del juego, sin guardarlo ni enviarlo. Anda con la interfaz del juego en su tamaño normal.'),
  ];
}

// Igual que setReactions pero sin redibujar (para el selector de color, que se arrastra).
let reactionsSaveTimer = null;
function setReactionsQuiet(patchObj) {
  const next = deepMerge(ui.settings.reactions || {}, patchObj);
  ui.settings = { ...ui.settings, reactions: next };
  engine.setReactions(next);
  clearTimeout(reactionsSaveTimer);
  reactionsSaveTimer = setTimeout(() => api.setSettingNow('reactions', ui.settings.reactions), 300);
}

function rocketLeagueStatus(rc) {
  const info = ui.rl || {};
  if (!rc.rocketLeague?.enabled) return null;
  if (info.state === 'connected') return h('div', { class: 'banner ok' }, icon('bolt', 18), h('div', {}, h('strong', {}, 'Conectado con Rocket League.'), h('span', {}, ' Lo que pase en el partido se va a ver en las luces.')));
  if (info.found === false) {
    return h('div', { class: 'banner' }, icon('target', 18), h('div', {},
      h('strong', {}, 'No encontré Rocket League instalado.'),
      h('span', {}, ' Lo busco en las bibliotecas de Steam y en Epic Games. Si lo tenés en otro lado, activá la Stats API a mano (ver README).')));
  }
  if (info.found && !info.enabled) {
    return h('div', { class: 'banner' }, icon('target', 18), h('div', {},
      h('strong', {}, 'Falta activar la Stats API del juego.'),
      h('span', {}, ' Es una función oficial de Rocket League que viene apagada. Lucero cambia una línea del archivo de configuración del juego (guarda una copia antes). Si el juego está abierto, reinicialo después.'),
      h('div', { class: 'btn-row' }, button('Activar en Rocket League', async () => {
        const res = await api.enableRocketLeague();
        if (!res.ok) toast(res.error);
        else toast('Stats API activada. Abrí (o reiniciá) Rocket League.');
        ui.rl = res.ok ? res : ui.rl;
        render();
      }, { kind: 'primary', iconName: 'check' }))));
  }
  return h('div', { class: 'banner' }, icon('target', 18), h('div', {},
    h('strong', {}, 'Esperando a Rocket League.'),
    h('span', {}, ' Se conecta solo cuando abrís el juego. Si ya estaba abierto cuando se activó la Stats API, reinicialo.')));
}

// Un juego de la lista: plegado muestra el nombre y qué tiene prendido. Se abre de a uno, así la
// lista queda corta aunque haya muchos. body: () => contenido, sólo se arma si está abierto.
function gameItem(id, label, summary, body) {
  const open = ui.openGame === id;
  return h('div', { class: `game-item${open ? ' open' : ''}` },
    h('button', {
      type: 'button',
      class: 'game-head',
      id: `game-${id}`,
      'aria-expanded': String(open),
      onClick: () => {
        ui.openGame = open ? null : id;
        render();
        const head = document.getElementById(`game-${id}`);
        head.focus({ preventScroll: true });
        head.scrollIntoView({ block: 'nearest' });
      },
    }, h('span', { class: 'game-name' }, label), h('span', { class: 'game-sub' }, summary), icon('chevron', 18)),
    open ? h('div', { class: 'game-body' }, body()) : null);
}

function countOn(game, rc) {
  const n = GAME_REACTIONS[game].filter((t) => rc[game]?.[t]).length;
  return n ? `${n} de ${GAME_REACTIONS[game].length} prendidas` : 'Apagado';
}

function rocketLeagueSummary(rc) {
  if (!rc.rocketLeague?.enabled) return 'Apagado';
  if (ui.rl?.state !== 'connected') {
    if (ui.rl?.found === false) return 'No lo encontré instalado';
    if (ui.rl?.found && !ui.rl.enabled) return 'Falta activarlo en el juego';
  }
  return `${countOn('rocketLeague', rc)}${rc.rocketLeague.nitro ? ' y nitro' : ''}`;
}

// Lo que comparten los juegos que se leen de la pantalla.
function hitSettings(rc) {
  return [
    slider({
      label: 'Sensibilidad (la misma para Counter-Strike y League of Legends)',
      value: rc.sensitivity ?? 50,
      format: (v) => `${v}%`,
      onChange: (v) => setReactions({ sensitivity: v }),
      hint: 'Más alta: reacciona a cambios más chicos (y puede saltar de más).',
    }),
    h('p', { class: 'hint' }, 'Lucero mira sólo la ventana del juego, y sólo mientras está abierto. La lee muy chica (48 píxeles de ancho), así que no se puede leer un texto normal, y no la guarda ni la envía.'),
  ];
}

function renderReactions() {
  const rc = ui.settings.reactions || {};
  const lights = ui.devices.filter((d) => d.caps.frames);
  return h('div', { class: 'device-view reactions-view' },
    h('header', { class: 'device-header' },
      h('div', { class: 'title' },
        h('h1', {}, 'Reacciones'),
        h('div', { class: 'chips' }, h('span', { class: 'chip subtle' }, 'Destellos encima de lo que estén mostrando las luces')))),

    h('section', { class: 'card' },
      h('h2', {}, 'Juegos'),
      h('div', { class: 'game-list' },
        gameItem('rocketLeague', 'Rocket League', rocketLeagueSummary(rc), () => [
          h('p', { class: 'hint' }, 'Usa la Stats API oficial del juego: no toca el juego ni el antitrampas.'),
          toggle({ label: 'Reaccionar a Rocket League', checked: rc.rocketLeague?.enabled, onChange: (v) => setReactions({ rocketLeague: { enabled: v } }) }),
          rocketLeagueStatus(rc),
          rc.rocketLeague?.enabled ? [
            reactionList('rocketLeague', rc),
            toggle({ label: 'Goles con el color del equipo', checked: rc.rocketLeague.teamColors, onChange: (v) => setReactions({ rocketLeague: { teamColors: v } }) }),
            h('h3', {}, 'Nitro'),
            nitroSettings(rc),
          ] : null,
        ]),
        gameItem('cs', 'Counter-Strike', countOn('cs', rc), () => [
          h('p', { class: 'hint' }, 'También sabe de qué lado vino el disparo.'),
          reactionList('cs', rc),
          hitSettings(rc),
        ]),
        gameItem('lol', 'League of Legends', countOn('lol', rc), () => [
          h('p', { class: 'hint' }, 'Avisa los golpes fuertes, que son los que el juego marca en los bordes.'),
          reactionList('lol', rc),
          hitSettings(rc),
        ]))),

    h('section', { class: 'card' },
      h('h2', {}, 'Cómo se ven'),
      slider({
        label: 'Intensidad',
        value: rc.intensity ?? 100,
        format: (v) => `${v}%`,
        onChange: (v) => setReactions({ intensity: v }),
        hint: 'Cuánto tapa el destello a lo que estaba mostrando la luz.',
      }),
      h('h3', {}, 'Qué luces reaccionan'),
      h('div', { class: 'reaction-lights' }, lights.length
        ? lights.map((d) => toggle({
          label: d.config.name,
          checked: rc.devices?.[d.uuid] !== false,
          onChange: (v) => setReactions({ devices: { [d.uuid]: v } }),
          hint: d.config.mode === 'off' ? 'Está apagada: no reacciona hasta que la prendas.' : null,
        }))
        : h('p', { class: 'hint' }, 'No hay luces conectadas.'))));
}

function renderSetup() {
  const mon = monitorInfo();
  const lights = setupLights();
  const sizes = ['22', '24', '27', '28', '32', '34', '42', '49', '50'];
  if (!sizes.includes(String(mon.inches))) sizes.push(String(mon.inches));
  const selectedDev = () => ui.devices.find((d) => d.uuid === ui.setupSel?.uuid);

  return h('div', { class: 'device-view setup-view' },
    h('header', { class: 'device-header' },
      h('div', { class: 'title' },
        h('h1', {}, 'Mi setup'),
        h('div', { class: 'chips' },
          h('span', { class: 'chip subtle' }, `Monitor de ${mon.inches}" · ${Math.round(mon.width / 10)} × ${Math.round(mon.height / 10)} cm`),
          h('span', { class: 'chip subtle' }, `${lights.length} ${lights.length === 1 ? 'luz de piezas' : 'luces de piezas'}`)))),

    h('section', { class: 'card setup-card' },
      h('div', { class: 'setup-toolbar' },
        needsSelection(button('Girar', () => setupView.rotateSelected(1), { iconName: 'rotate', title: 'Girar la pieza (R)' })),
        spinButton(),
        needsSelection(button('Quitar pieza', () => setupView.deleteSelected(), { iconName: 'close', title: 'Quitar la pieza (Supr)' })),
        needsSelection(button('Acomodar', () => { const d = selectedDev(); if (d) arrangeLight(d); }, { iconName: 'sparkles', title: 'Vuelve a armar juntas las piezas de esta luz' })),
        h('span', { class: 'toolbar-gap' }),
        button('Ver todo', () => setupView.fit(), { kind: 'ghost', iconName: 'monitor', title: 'Encuadrar (doble clic)' })),
      setupView.canvas,
      h('p', { class: 'setup-hint', id: 'setup-selection' }, '')),

    h('section', { class: 'card' },
      h('div', { class: 'form-grid two' },
        select({
          label: 'Tamaño del monitor',
          value: String(mon.inches),
          options: sizes.map((s) => ({ value: s, label: `${s}"` })),
          onChange: (v) => {
            if (mon.strip) patch(mon.strip, { displaySize: Number(v) }, { structural: true });
            else api.setSettingNow('wall', { ...(ui.settings.wall || {}), monitorInches: Number(v) });
          },
          hint: mon.strip ? `Es el mismo ajuste que "Tamaño del monitor" de ${mon.strip.config.name}.` : 'Para dibujar el monitor a escala.',
        })),
      h('h3', { class: 'sub' }, 'Luces de piezas'),
      lights.length
        ? h('div', { class: 'setup-lights' }, lights.map((d) => {
          const product = productById(d.config.product?.id);
          const count = d.config.setup?.pieces?.length || 0;
          return h('div', { class: 'setup-light' },
            product ? productIcon(product, 34) : h('span', { class: 'product-icon' }, icon('bluetooth', 22)),
            h('div', { class: 'product-text' },
              h('span', { class: 'product-name' }, d.config.name),
              h('span', { class: 'product-sub' }, product
                ? `${product.name} · ${count} ${pieceWord(product)}${product.tested ? '' : ' · sin probar'}`
                : 'Falta elegir qué producto es')),
            h('div', { class: 'btn-row' },
              button('Identificar', () => api.identify(d.uuid), { kind: 'ghost', iconName: 'target' }),
              product
                ? button('Agregar pieza', () => addPiece(d), { iconName: 'plus' })
                : button('Configurar', () => { ui.selected = d.uuid; writePref('selected', d.uuid); showView('device'); }, { kind: 'primary' })));
        }))
        : h('p', { class: 'hint' }, 'Cuando conectes luces Bluetooth (paneles, barras) aparecen acá para ubicarlas en la pared.'),
      h('p', { class: 'hint' }, 'Cada luz toma el color de la parte de la pantalla que le queda más cerca, y los efectos la pintan según dónde está.')),

    h('div', { class: 'save-bar setup-save', role: 'status', hidden: !ui.devices.some((d) => d.dirty) },
      h('span', { class: 'save-text' }, h('span', { class: 'dirty-dot' }), 'Cambios sin guardar en Mi setup'),
      h('div', { class: 'btn-row' },
        button('Descartar', revertSetup),
        button('Guardar', saveSetup, { kind: 'primary' }))));
}

// ---------- animación (vista previa, mini tiras, medidor) ----------

// Sólo dibuja lo que se ve: con la ventana escondida, nada, y mientras se usa otro programa (un
// juego, por ejemplo), 10 veces por segundo. Las luces no dependen de esto: las mueve el motor.
let frameCount = 0;
function animate() {
  const focused = document.hasFocus();
  if (ui.visible) drawFrame(focused);
  if (ui.visible && focused) requestAnimationFrame(animate);
  else setTimeout(animate, ui.visible ? 100 : 300);
}

function drawFrame(everyFrame) {
  frameCount += 1;
  if (ui.view === 'setup' && setupView.canvas.isConnected) setupView.draw();
  const dev = selectedDevice();
  if (ui.view === 'device' && preview instanceof SetupView) {
    preview.draw();
  } else if (ui.view === 'device' && dev && preview) {
    const run = engine.runs.get(dev.uuid);
    const bytes = engine.frames.get(dev.uuid);
    if (run?.layout && bytes) {
      const b = dev.caps.brightness ? 0.25 + 0.75 * (dev.config.brightness / 100) : 1;
      preview.draw({ layout: run.layout, bytes, aspect: engine.aspect(dev), brightness: dev.config.mode === 'off' ? 0 : b, mouse: !dev.caps.placeable });
    }
  }
  if (!everyFrame || frameCount % 6 === 0) {
    for (const [uuid, el] of strips) {
      const bytes = engine.frames.get(uuid);
      if (!bytes || bytes.length < 3) continue;
      const n = bytes.length / 3;
      const stops = [];
      for (let k = 0; k < 8; k++) {
        const i = Math.floor((k / 7) * (n - 1)) * 3;
        stops.push(`rgb(${bytes[i]},${bytes[i + 1]},${bytes[i + 2]})`);
      }
      el.style.background = `linear-gradient(90deg, ${stops.join(',')})`;
    }
    const fps = document.getElementById('fps');
    if (fps && engine.stats) fps.textContent = `${Math.round(engine.stats.fps)} fps`;
    const status = document.getElementById('audio-status');
    if (status) {
      status.textContent = engine.audio.error
        ? `No se pudo capturar el audio: ${engine.audio.error}`
        : engine.audio.running ? 'Escuchando el sonido que sale de la PC.' : 'Iniciando captura de audio…';
    }
  }
  if (meterCanvas) drawMeter(meterCanvas);
}

function drawMeter(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(canvas.clientWidth * dpr);
  const hgt = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== w || canvas.height !== hgt) {
    canvas.width = w;
    canvas.height = hgt;
  }
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, hgt);
  const spec = engine.audio.spectrum;
  const n = spec.length;
  const gap = 3 * dpr;
  const bw = (w - gap * (n - 1)) / n;
  for (let i = 0; i < n; i++) {
    const v = Math.min(1, spec[i] * 1.2);
    const bh = Math.max(2 * dpr, v * hgt);
    ctx.fillStyle = `hsl(${(i / n) * 280}, 90%, ${45 + v * 20}%)`;
    ctx.fillRect(i * (bw + gap), hgt - bh, bw, bh);
  }
}

// ---------- arranque ----------

// Hasta que termina init() los avisos sólo actualizan el estado; la interfaz se dibuja al final.
let ready = false;

async function init() {
  // Primero los avisos y después el estado: si la tira se conecta mientras la interfaz
  // arranca (pasa al prender la PC), el aviso no se pierde.
  listen();
  const state = await api.getState();
  ui.settings = state.settings;
  ui.displays = state.displays;
  ui.devices = state.devices;
  ui.paused = state.paused;
  ui.version = state.version;
  ui.packaged = state.packaged;
  ui.syncLightRunning = state.syncLightRunning;
  ui.settingsDirty = state.settingsDirty;
  ui.effects = await loadEffects(api);

  engine.setEffects(ui.effects);
  engine.setFps(ui.settings.fps);
  engine.setCaptureOff(ui.settings.captureOff);
  engine.setDisplays(ui.displays);
  syncMonitor();
  engine.setDevices(ui.devices);
  engine.setPaused(ui.paused);
  ui.visible = await api.isVisible();
  ui.game = await api.getGame();
  engine.setGame(ui.game);
  ui.rl = await api.rocketLeagueInfo();
  engine.setPlaying(ui.rl.playing);
  engine.start();
  ready = true;
  refreshTimer();

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && ui.settingsOpen) {
      ui.settingsOpen = false;
      render();
      return;
    }
    // Atajos de Mi setup (no mientras se escribe en un campo).
    if (ui.view !== 'setup' || ui.settingsOpen || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (e.key === 'r' || e.key === 'R') setupView.rotateSelected(e.shiftKey ? -1 : 1);
    else if (e.key === 't' || e.key === 'T') setSpinMode(!setupView.spinMode);
    else if (e.key === 'Delete' || e.key === 'Backspace') setupView.deleteSelected();
    else if (e.key === 'Escape' && setupView.spinMode) setSpinMode(false);
    else if (e.key === 'Escape') setupView.select(null);
  });

  render();
  requestAnimationFrame(animate);
}

function listen() {
  api.on('devices', (list) => {
    const before = signature(ui.devices);
    // Si hay cambios propios sin mandar, no los pisa lo que llega del proceso principal.
    for (const d of list) {
      const p = pending.get(d.uuid);
      if (p) {
        d.config = deepMerge(d.config, p);
        d.dirty = true;
      }
    }
    ui.devices = mergeDevices(ui.devices, list);
    if (!ready) return;
    syncMonitor();
    engine.setDevices(ui.devices);
    if (signature(ui.devices) !== before) render();
    else updateSaveUI();
  });
  api.on('settings', ({ settings, dirty }) => {
    ui.settings = settings;
    ui.settingsDirty = dirty;
    if (!ready) return;
    syncMonitor();
    engine.setFps(settings.fps);
    const readingChanged = engine.captureOff !== Boolean(settings.captureOff);
    engine.setCaptureOff(settings.captureOff);
    if (ui.view === 'setup') render();
    if (ui.settingsOpen || readingChanged) render();
    else updateSaveUI();
  });
  api.on('reaction', (r) => {
    const rc = ui.settings.reactions;
    if (!rc?.rocketLeague?.enabled || rc.rocketLeague[r.type] === false) return;
    engine.react(r.type, { color: (rc.rocketLeague.teamColors && r.color) || reactionColor(rc, 'rocketLeague', r.type), seconds: reactionSeconds(rc, 'rocketLeague', r.type) });
  });
  api.on('visible', (on) => { ui.visible = on; });
  api.on('game', (game) => {
    ui.game = game;
    if (!ready) return;
    engine.setGame(game);
    render();
  });
  api.on('timer', (state) => {
    ui.timer = state;
    if (ready) render();
  });
  api.on('schedule-fired', ({ action, why }) => toast(`${why[0].toUpperCase()}${why.slice(1)}: ${action === 'on' ? 'se prendieron' : 'se apagaron'} las luces.`));
  api.on('reactions-status', (st) => {
    const changed = ui.rl?.state !== st.state;
    ui.rl = { ...(ui.rl || {}), ...st };
    engine.setPlaying(st.playing);
    if (ready && changed && ui.view === 'reactions') render();
  });
  api.on('power', ({ paused }) => {
    ui.paused = paused;
    if (!ready) return;
    engine.setPaused(paused);
    render();
  });
  api.on('conflict', ({ syncLight }) => {
    ui.syncLightRunning = syncLight;
    if (ready) render();
  });
  api.on('displays', (list) => {
    ui.displays = list;
    if (!ready) return;
    engine.setDisplays(list);
    render();
  });
}

init().catch((err) => {
  console.error(err);
  root.replaceChildren(h('pre', { class: 'fatal' }, String(err.stack || err)));
});
