// Punto de entrada de Lucero (proceso principal de Electron).
//   --dev      abre las herramientas de desarrollo
//   --virtual  agrega un dispositivo virtual (probar sin hardware)
//   --hidden   arranca en la bandeja (lo usa el inicio con Windows)
// Variable de entorno LUCERO_NO_HARDWARE=1: no busca controladores USB ni Bluetooth.
// Variable de entorno LUCERO_DATA_DIR: otra carpeta de configuración (para pruebas).
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const {
  app, BrowserWindow, Tray, Menu, ipcMain, screen, powerMonitor, desktopCapturer, session, shell, nativeImage, dialog,
} = require('electron');
const { createLog } = require('./log');
const { Store } = require('./store');
const { SETTINGS, migrateReactions } = require('./defaults');
const { readSyncLight } = require('./importer');
const { DeviceManager } = require('./devices/manager');
const { Controller } = require('./controller');
const rocketLeague = require('./reactions/rocketleague');
const { GAMES, GameWatcher, findGame, needsScreen } = require('./reactions/games');
const { Scheduler } = require('./schedule');

const ARGS = process.argv;
const DEV = ARGS.includes('--dev');
const VIRTUAL = ARGS.includes('--virtual');
const HIDDEN = ARGS.includes('--hidden');
const NO_HARDWARE = process.env.LUCERO_NO_HARDWARE === '1';

if (process.env.LUCERO_DATA_DIR) app.setPath('userData', path.resolve(process.env.LUCERO_DATA_DIR));

const ROOT = path.join(__dirname, '..', '..');
const ICON = path.join(ROOT, 'assets', 'icon.png');
const EFFECTS_DIR = path.join(ROOT, 'src', 'renderer', 'effects');

let win = null;
let tray = null;
let log;
let store;
let manager;
let controller;
let rl = null; // Rocket League (reacciones)
let games = null; // qué juego conocido está abierto (detección de golpes)
let scheduler = null; // horarios y temporizador
let quitting = false;
let locked = false;
let syncLightRunning = false;
let sessionCancelTimer = null;
let captureRequest = { displayId: null, audio: false, game: false };

function send(channel, data) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
}

function displays() {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => ({
    id: String(d.id),
    label: d.label || `Pantalla ${i + 1}`,
    primary: d.id === primary,
    width: Math.round(d.size.width * d.scaleFactor),
    height: Math.round(d.size.height * d.scaleFactor),
  }));
}

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

const windowVisible = () => Boolean(win?.isVisible() && !win.isMinimized());

function createWindow() {
  win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 960,
    minHeight: 660,
    show: false,
    title: 'Lucero',
    icon: ICON,
    backgroundColor: '#0c0d12',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      // El motor de luces corre en esta ventana: tiene que seguir andando aunque esté oculta.
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  win.loadFile(path.join(ROOT, 'src', 'renderer', 'index.html'));
  win.once('ready-to-show', () => {
    if (!HIDDEN) win.show();
    if (DEV) win.webContents.openDevTools({ mode: 'detach' });
  });
  // Escondida o minimizada, la interfaz deja de dibujarse (las luces siguen).
  for (const ev of ['show', 'hide', 'minimize', 'restore']) win.on(ev, () => send('visible', windowVisible()));
  // Cerrar la ventana la esconde en la bandeja; para salir: menú de la bandeja.
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      win.hide();
    }
  });
  // Apagado de Windows. "query-session-end" llega antes de que Windows empiece a cerrar
  // programas, y ahí las luces se apagan en el acto (escritura USB sincrónica).
  // Si el apagado se cancela (otra app lo frena), a los 20 s las luces vuelven.
  const reasons = (e) => (e?.reasons?.length ? e.reasons.join(', ') : 'shutdown');
  win.on('query-session-end', (e) => {
    controller.emergencyOff(`Windows avisa que se va a apagar (${reasons(e)})`);
    clearTimeout(sessionCancelTimer);
    sessionCancelTimer = setTimeout(() => controller.resume('el apagado de Windows se canceló'), 20000);
  });
  win.on('session-end', (e) => {
    clearTimeout(sessionCancelTimer);
    controller.emergencyOff(`Windows se apaga (${reasons(e)})`);
    quit();
  });
}

function createTray() {
  const image = nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 });
  tray = new Tray(image);
  const tip = () => tray.setToolTip(games.current ? `Lucero: leyendo ${games.current.label}` : 'Lucero');
  tip();
  games.on('game', tip);
  const menu = () =>
    Menu.buildFromTemplate([
      { label: 'Abrir Lucero', click: showWindow },
      {
        label: controller.paused ? 'Reanudar luces' : 'Pausar luces',
        click: async () => {
          if (controller.paused) await controller.resume('manual');
          else await controller.pause('manual');
          tray.setContextMenu(menu());
        },
      },
      {
        label: 'Pausar lectura de pantalla',
        type: 'checkbox',
        checked: Boolean(controller.settings.captureOff),
        click: (item) => controller.setSettingNow('captureOff', item.checked),
      },
      {
        label: 'Iniciar con Windows',
        type: 'checkbox',
        checked: Boolean(controller.settings.startWithWindows),
        click: (item) => controller.setSettingNow('startWithWindows', item.checked),
      },
      { type: 'separator' },
      { label: 'Salir', click: () => quit({ ask: true }) },
    ]);
  tray.setContextMenu(menu());
  controller.on('power', () => tray.setContextMenu(menu()));
  controller.on('settings', () => tray.setContextMenu(menu()));
  tray.on('click', showWindow);
}

// Ventanas abiertas, sin miniaturas: sólo interesa el título.
const listWindows = () => desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } });

// settings.reactions si algún juego necesita que se mire su ventana; si no, null.
const gamesConfig = () => {
  const { captureOff, reactions } = controller.settings;
  if (captureOff || controller.paused) return null;
  return GAMES.some((g) => needsScreen(reactions, g.id)) ? reactions : null;
};

// getDisplayMedia() en la interfaz pide permiso acá: elegimos la pantalla sin mostrar diálogos.
function setupCapture() {
  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    const { displayId, audio, game } = captureRequest;
    try {
      if (controller.settings.captureOff && !audio) {
        callback({});
        return;
      }
      if (game) {
        // Sólo la ventana del juego. Si ya no está, no se entrega nada (nunca la pantalla entera).
        const windows = gamesConfig() ? await listWindows() : [];
        const found = findGame(windows, gamesConfig());
        const source = found && windows.find((s) => s.id === found.sourceId);
        callback(source ? { video: source } : {});
        return;
      }
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
      const primary = String(screen.getPrimaryDisplay().id);
      const source =
        sources.find((s) => s.display_id === String(displayId)) ||
        sources.find((s) => s.display_id === primary) ||
        sources[0];
      callback(audio ? { video: source, audio: 'loopback' } : { video: source });
    } catch (err) {
      log.error('[captura]', err);
      callback({});
    }
  });
}

// Inicio con Windows: una entrada "Lucero" en HKCU\...\CurrentVersion\Run.
function applyLoginItem(settings) {
  const opts = { name: 'Lucero', openAtLogin: Boolean(settings.startWithWindows), args: settings.startHidden ? ['--hidden'] : [] };
  if (!app.isPackaged) {
    opts.path = process.execPath;
    opts.args = [ROOT, ...opts.args];
  }
  app.setLoginItemSettings(opts);
}

// Sólo la primera vez, en silencio: toma los ajustes de la app anterior si estaba instalada.
function importSyncLight() {
  if (store.get('settings').importedSyncLight) return 0;
  const imported = readSyncLight(app.getPath('appData'));
  store.persist(['settings', 'importedSyncLight'], true);
  if (!imported) return 0;
  store.persist(['imported'], imported.devices);
  store.persist(['settings'], { ...store.get('settings'), ...imported.settings });
  const n = Object.keys(imported.devices).length;
  log.info(`[importar] ajustes anteriores importados (${n} dispositivo/s)`);
  return n;
}

// Si SyncLight sigue abierto, los dos programas le mandan colores a la tira y se pisan.
function watchSyncLight() {
  if (process.platform !== 'win32') return;
  const check = () =>
    execFile('tasklist', ['/FI', 'IMAGENAME eq SyncLight.exe', '/NH'], { windowsHide: true }, (err, out) => {
      const running = !err && /SyncLight\.exe/i.test(out);
      if (running === syncLightRunning) return;
      syncLightRunning = running;
      if (running) log.warn('[app] hay otra app de luces abierta: va a pelear con Lucero por la tira');
      send('conflict', { syncLight: running });
    });
  check();
  setInterval(check, 10000);
}

function setupIpc() {
  ipcMain.handle('state:get', () => ({
    ...controller.state(),
    displays: displays(),
    version: app.getVersion(),
    // En el instalador los efectos van empaquetados (no hay carpeta para editarlos).
    packaged: app.isPackaged,
    syncLightRunning,
  }));
  ipcMain.handle('game:get', () => games.current);
  ipcMain.handle('window:visible', windowVisible);
  ipcMain.handle('displays:get', () => displays());
  ipcMain.handle('reactions:rl-info', () => ({ ...rocketLeague.findInstall(), ...rl.status() }));
  ipcMain.handle('reactions:rl-enable', () => {
    const info = rocketLeague.findInstall();
    if (!info.found) return { ok: false, error: 'No encontré Rocket League instalado (Steam o Epic).' };
    try {
      rocketLeague.enableStatsApi(info.file);
      log.info(`[rocket league] Stats API activada en ${info.file}`);
      return { ok: true, ...rocketLeague.findInstall(), ...rl.status() };
    } catch (err) {
      return { ok: false, error: `No pude cambiar el archivo: ${err.message}` };
    }
  });
  ipcMain.handle('device:overlay', (_e, uuid, on) => controller.setOverlay(uuid, on));
  ipcMain.handle('timer:set', (_e, minutes, opts) => scheduler.setTimer(minutes, opts || {}));
  ipcMain.handle('timer:get', () => scheduler.timerState());
  ipcMain.handle('effects:list', () =>
    fs.readdirSync(EFFECTS_DIR).filter((f) => f.endsWith('.js') && !f.startsWith('_')).sort(),
  );
  ipcMain.handle('device:update', async (_e, uuid, patch) => {
    await controller.updateDevice(uuid, patch);
  });
  ipcMain.handle('device:power', (_e, uuid, on) => controller.setPower(uuid, on));
  ipcMain.handle('device:save', (_e, uuid) => controller.saveDevice(uuid));
  ipcMain.handle('device:revert', (_e, uuid) => controller.revertDevice(uuid));
  ipcMain.handle('device:lamps', (_e, uuid, n) => controller.setLamps(uuid, n));
  ipcMain.handle('device:flash', (_e, uuid, hex) => controller.flashColor(uuid, hex));
  ipcMain.handle('device:testing', (_e, uuid, on) => controller.setTesting(uuid, on));
  ipcMain.handle('device:identify', (_e, uuid) => controller.identify(uuid));
  ipcMain.handle('settings:set-now', (_e, key, value) => controller.setSettingNow(key, value));
  ipcMain.handle('settings:update', (_e, patch) => controller.updateSettings(patch));
  ipcMain.handle('settings:save', () => controller.saveSettings());
  ipcMain.handle('settings:revert', () => controller.revertSettings());
  ipcMain.handle('folder:data', () => shell.openPath(app.getPath('userData')));
  ipcMain.handle('folder:effects', () => (app.isPackaged ? '' : shell.openPath(EFFECTS_DIR)));
  ipcMain.handle('capture:prepare', (_e, opts) => {
    captureRequest = { displayId: opts?.displayId ?? null, audio: Boolean(opts?.audio), game: Boolean(opts?.game) };
  });
  ipcMain.on('device:frame', (_e, uuid, rgb, grid) => controller.frame(uuid, rgb, grid));
  ipcMain.on('device:rhythm-level', (_e, uuid, level) => controller.rhythmLevel(uuid, level));
  ipcMain.on('engine:stats', (_e, stats) => {
    global.luceroStats = stats;
  });
}

function setupPower() {
  powerMonitor.on('lock-screen', () => {
    locked = true;
    controller.pause('bloqueo de pantalla');
  });
  powerMonitor.on('unlock-screen', () => {
    locked = false;
    controller.resume('desbloqueo');
  });
  powerMonitor.on('suspend', () => controller.pause('suspensión'));
  powerMonitor.on('resume', () => {
    if (!locked) controller.resume('reanudación');
  });
}

// ask: si hay cambios sin guardar, preguntar antes de salir (al apagar la PC no se puede preguntar
// y los cambios sin guardar se descartan).
async function quit({ ask = false } = {}) {
  if (quitting) return;
  if (ask && controller.hasUnsaved()) {
    const { response } = await dialog.showMessageBox(win && win.isVisible() ? win : undefined, {
      type: 'question',
      title: 'Lucero',
      message: 'Tenés cambios sin guardar',
      detail: '¿Querés guardarlos antes de salir?',
      buttons: ['Guardar y salir', 'Salir sin guardar', 'Cancelar'],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    });
    if (response === 2) return;
    if (response === 0) controller.saveAll();
  }
  quitting = true;
  rl?.stop();
  games?.stop();
  scheduler?.stop();
  const timeout = new Promise((r) => setTimeout(r, 3000));
  await Promise.race([controller.shutdown().catch((err) => log.error(err)), timeout]);
  if (tray) tray.destroy();
  app.exit(0);
}

function start() {
  log = createLog(path.join(app.getPath('userData'), 'logs'));
  log.info(`[app] Lucero ${app.getVersion()} (Electron ${process.versions.electron})`);
  store = new Store(path.join(app.getPath('userData'), 'lucero.json'), { settings: SETTINGS, devices: {}, imported: {} });
  importSyncLight();
  const { reactions } = store.get('settings');
  const migrated = migrateReactions(reactions);
  if (migrated !== reactions) store.persist(['settings', 'reactions'], migrated);

  manager = new DeviceManager({ log });
  const aspectFor = (displayId) => {
    const d = displays().find((x) => x.id === String(displayId)) || displays().find((x) => x.primary);
    return d ? d.width / d.height : 16 / 9;
  };
  controller = new Controller({ store, manager, log, aspectFor });
  controller.on('devices', (devices) => send('devices', devices));
  controller.on('settings', (state) => send('settings', state));
  // El inicio con Windows sigue a lo guardado, no a lo que se está probando.
  controller.on('settings-saved', (saved) => applyLoginItem(saved));
  controller.on('power', (state) => send('power', state));
  // Reacciones: Rocket League avisa lo que pasa; la interfaz hace el destello.
  rl = new rocketLeague.RocketLeague(log, { port: rocketLeague.findInstall().port || 49123 });
  rl.on('reaction', (r) => send('reaction', r));
  rl.on('status', (st) => send('reactions-status', st));
  const syncRl = () => (controller.settings.reactions?.rocketLeague?.enabled ? rl.start() : rl.stop());
  controller.on('settings', syncRl);
  syncRl();
  games = new GameWatcher({ listWindows, config: gamesConfig, log });
  games.on('game', (game) => send('game', game));
  controller.on('settings', () => games.check());
  controller.on('power', () => games.check());
  games.start();
  // Horarios y temporizador: corren acá, así funcionan con la ventana cerrada.
  scheduler = new Scheduler({
    schedules: () => controller.settings.schedules || [],
    power: (uuid, on) => controller.setPowerAnywhere(uuid, on),
    all: () => controller.allLights(),
    log,
  });
  scheduler.on('timer', (state) => send('timer', state));
  scheduler.on('fired', (info) => send('schedule-fired', info));
  scheduler.start();
  const sendDisplays = () => send('displays', displays());
  screen.on('display-added', sendDisplays);
  screen.on('display-removed', sendDisplays);
  screen.on('display-metrics-changed', sendDisplays);

  setupIpc();
  setupCapture();
  createWindow();
  createTray();
  setupPower();
  watchSyncLight();
  applyLoginItem(store.get('settings'));

  if (!NO_HARDWARE) manager.start();
  manager.setVirtual(VIRTUAL || store.get('settings').showVirtual);
}

if (!app.requestSingleInstanceLock()) {
  app.exit(0);
} else {
  app.setAppUserModelId('com.lucero.app');
  app.on('second-instance', showWindow);
  app.on('before-quit', (e) => {
    if (!quitting) {
      e.preventDefault();
      quit({ ask: true });
    }
  });
  app.on('window-all-closed', () => {});
  app.whenReady().then(start);
}
