// Importa la configuración de SyncLight (%APPDATA%\quiklight-desktop\config.json)
// para que Lucero arranque con tus mismos ajustes.
const fs = require('fs');
const path = require('path');

function syncLightConfigPath(appData) {
  return path.join(appData, 'quiklight-desktop', 'config.json');
}

function modeFrom(d) {
  if (d.isSyncScreen) return 'screen';
  if (d.effectType === 2 && d.effectIndex >= 0) return 'effect';
  if (d.effectType === 3 && d.effectIndex >= 0) return 'rhythm';
  if (d.isSwitchOn) return 'color';
  return 'off';
}

// Devuelve { settings, devices: { uuid: patch } } o null si no hay nada que importar.
function readSyncLight(appData) {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(syncLightConfigPath(appData), 'utf8'));
  } catch {
    return null;
  }
  const devices = {};
  for (const d of raw.devices || []) {
    if (!d.uuid) continue;
    const mode = modeFrom(d);
    devices[d.uuid] = {
      name: d.name || undefined,
      mode,
      color: d.hue || '#0040ff',
      brightness: Math.round((d.brightnessColor?.a ?? 0.8) * 100),
      effect: { index: mode === 'effect' ? d.effectIndex : 0, speed: d.dynamicSpeed ?? 50 },
      rhythm: {
        index: mode === 'rhythm' ? d.effectIndex : 0,
        source: d.rhythmType === 1 ? 'pc' : 'mic',
        sensitivity: d.pickupSensitivity ?? 50,
      },
      screen: {
        area: d.syncArea ? 'center' : 'edge',
        smoothing: d.syncMode === 1 ? 0.6 : 0.25,
        letterbox: d.syncMode === 1,
        saturation: raw.syncSaturation ? 1.6 : 1.2,
      },
      layout: {
        location: d.location || 1,
        edges: d.edgeNumber === 4 ? 4 : 3,
        direction: d.installationMethod ? 1 : 0,
      },
      lampsAmount: d.lampsAmount,
      displaySize: d.displaySize || 24,
      wireMap: d.wireMap || 'RGB',
      calibration: d.colorCalibration || { r: 255, g: 255, b: 255 },
      autoOff: { enabled: d.isAutoOff === 1, minutes: d.offDuration || 5 },
    };
  }
  const settings = {};
  if (raw.syncSpeed !== undefined) settings.fps = { 0: 60, 10: 30, 20: 20, 100: 10 }[raw.syncSpeed] || 30;
  if (raw.isLightCompression !== undefined) settings.compression = Boolean(raw.isLightCompression);
  return { settings, devices };
}

module.exports = { readSyncLight, syncLightConfigPath };
