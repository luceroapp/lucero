// Puente seguro entre la interfaz (renderer) y el proceso principal.
const { contextBridge, ipcRenderer } = require('electron');

const EVENTS = new Set(['devices', 'settings', 'power', 'displays', 'conflict', 'reaction', 'reactions-status', 'timer', 'schedule-fired']);

contextBridge.exposeInMainWorld('lucero', {
  getState: () => ipcRenderer.invoke('state:get'),
  getDisplays: () => ipcRenderer.invoke('displays:get'),
  listEffects: () => ipcRenderer.invoke('effects:list'),

  updateDevice: (uuid, patch) => ipcRenderer.invoke('device:update', uuid, patch),
  setPower: (uuid, on) => ipcRenderer.invoke('device:power', uuid, on),
  saveDevice: (uuid) => ipcRenderer.invoke('device:save', uuid),
  revertDevice: (uuid) => ipcRenderer.invoke('device:revert', uuid),
  saveSettings: () => ipcRenderer.invoke('settings:save'),
  revertSettings: () => ipcRenderer.invoke('settings:revert'),
  setLamps: (uuid, n) => ipcRenderer.invoke('device:lamps', uuid, n),
  flashColor: (uuid, hex) => ipcRenderer.invoke('device:flash', uuid, hex),
  setTesting: (uuid, on) => ipcRenderer.invoke('device:testing', uuid, on),
  identify: (uuid) => ipcRenderer.invoke('device:identify', uuid),
  // Reacciones: la luz acepta cuadros un momento aunque esté en color fijo o un efecto.
  setOverlay: (uuid, on) => ipcRenderer.invoke('device:overlay', uuid, on),
  rocketLeagueInfo: () => ipcRenderer.invoke('reactions:rl-info'),
  enableRocketLeague: () => ipcRenderer.invoke('reactions:rl-enable'),
  setTimer: (minutes, opts) => ipcRenderer.invoke('timer:set', minutes, opts),
  getTimer: () => ipcRenderer.invoke('timer:get'),
  // Horarios guardados en la luz (experimental). Devuelven { done: [uuid], failed: [uuid] }.
  syncLightClocks: () => ipcRenderer.invoke('stored:clock'),
  storeSchedule: (id) => ipcRenderer.invoke('stored:save', id),
  clearStoredSchedule: (uuid, action) => ipcRenderer.invoke('stored:clear', uuid, action),
  // Ajuste que se guarda en el acto (sin pasar por el botón Guardar de Ajustes).
  setSettingNow: (key, value) => ipcRenderer.invoke('settings:set-now', key, value),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  openDataFolder: () => ipcRenderer.invoke('folder:data'),
  openEffectsFolder: () => ipcRenderer.invoke('folder:effects'),

  // Antes de cada captura: qué pantalla y si se quiere el audio del sistema.
  prepareCapture: (opts) => ipcRenderer.invoke('capture:prepare', opts),

  // Alta frecuencia: sin respuesta.
  frame: (uuid, rgb, grid) => ipcRenderer.send('device:frame', uuid, rgb, grid),
  rhythmLevel: (uuid, level) => ipcRenderer.send('device:rhythm-level', uuid, level),
  stats: (data) => ipcRenderer.send('engine:stats', data),

  on(event, cb) {
    if (!EVENTS.has(event)) throw new Error(`evento desconocido: ${event}`);
    const listener = (_e, data) => cb(data);
    ipcRenderer.on(event, listener);
    return () => ipcRenderer.removeListener(event, listener);
  },
});
