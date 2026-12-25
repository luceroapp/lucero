// Privacidad: la imagen de la pantalla no se guarda, no se envía y se lee con la definición mínima.
// Si una de estas pruebas falla, no la cambies sin decidir antes si el cambio expone lo que
// la persona tiene en pantalla.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { FRAME_WIDTH, HitDetector } from '../src/renderer/js/hits.js';
import { CAPTURE_WIDTH, NITRO_CAPTURE_WIDTH, SCREEN_WIDTH } from '../src/renderer/js/screen.js';
import { METER_WIDTH, NitroReader, meterRect } from '../src/renderer/js/nitro.js';
import { Engine } from '../src/renderer/js/engine.js';

const { GameWatcher, findGame } = createRequire(import.meta.url)('../src/main/reactions/games');
// settings.reactions con todo lo que mira la pantalla prendido.
const ALL = { rocketLeague: { enabled: true, nitro: true }, cs: { hit: true }, lol: { hit: true } };
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = fs.readdirSync(path.join(ROOT, 'src'), { recursive: true })
  .filter((f) => /\.(js|mjs|cjs|html)$/.test(f))
  .map((f) => ({ name: f.replaceAll('\\', '/'), text: fs.readFileSync(path.join(ROOT, 'src', f), 'utf8') }));

const using = (re) => files.filter((f) => re.test(f.text)).map((f) => f.name);

test('ningún archivo convierte una captura en imagen o video', () => {
  assert.deepStrictEqual(using(/toDataURL|toBlob|convertToBlob|MediaRecorder|ImageCapture|captureStream|capturePage|createImageBitmap|\.toPNG|\.toJPEG|\.toBitmap|\.thumbnail\b/), []);
});

test('ningún archivo se conecta a internet', () => {
  assert.deepStrictEqual(using(/\bfetch\s*\(|XMLHttpRequest|WebSocket|WebTransport|EventSource|sendBeacon|RTCPeerConnection/), []);
  assert.deepStrictEqual(using(/(require\(|from |import\()\s*['"](node:)?(http|https|http2|dgram|tls|axios|undici|ws|electron-updater)['"]/), []);
  // La única conexión es con Rocket League, en la misma compu.
  assert.deepStrictEqual(using(/(require\(|from |import\()\s*['"](node:)?net['"]/), ['main/reactions/rocketleague.js']);
  const rl = files.find((f) => f.name === 'main/reactions/rocketleague.js').text;
  assert.match(rl, /127\.0\.0\.1|localhost/);
  const csp = files.find((f) => f.name === 'renderer/index.html').text;
  assert.match(csp, /default-src 'self'/);
  assert.doesNotMatch(csp, /https?:|connect-src/);
});

test('los píxeles sólo se leen en screen.js, y reducidos', () => {
  assert.deepStrictEqual(using(/getImageData/), ['renderer/js/screen.js']);
  assert.deepStrictEqual(using(/getDisplayMedia\(\{/).sort(), ['renderer/js/audio.js', 'renderer/js/screen.js']);
  assert.ok(FRAME_WIDTH <= 48, `golpes: ${FRAME_WIDTH}`);
  assert.ok(SCREEN_WIDTH <= 64, `pantalla: ${SCREEN_WIDTH}`);
  assert.ok(CAPTURE_WIDTH <= 192, `captura: ${CAPTURE_WIDTH}`);
  // Del nitro se lee sólo el medidor: un recorte de menos del 3 % de la imagen.
  assert.ok(METER_WIDTH <= 36, `medidor: ${METER_WIDTH}`);
  assert.ok(NITRO_CAPTURE_WIDTH <= 288, `captura del nitro: ${NITRO_CAPTURE_WIDTH}`);
  const { x, y, side } = meterRect(1920, 1080);
  assert.ok(side * side < 1920 * 1080 * 0.03);
  assert.ok(x > 1920 * 0.8 && y > 1080 * 0.7 && x + side <= 1920 && y + side <= 1080, 'abajo a la derecha');
  const sizes = files.flatMap((f) => [...f.text.matchAll(/thumbnailSize:\s*(\{[^}]*\})/g)].map((m) => m[1]));
  assert.ok(sizes.length >= 1 && sizes.every((s) => s === '{ width: 0, height: 0 }'), 'sin miniaturas');
});

test('los detectores no conservan la imagen', () => {
  const det = new HitDetector('cs');
  det.signals = ['edge', 'arc', 'tint'];
  const nitro = new NitroReader();
  const data = new Uint8ClampedArray(48 * 27 * 4).fill(90);
  for (let i = 0; i < 300; i++) {
    det.update({ width: 48, height: 27, data }, i / 30);
    nitro.update({ width: 24, height: 24, data }, i / 30);
  }
  det.arcs = null; // posiciones de la mira, no colores
  let numbers = 0;
  const walk = (v) => {
    assert.ok(!ArrayBuffer.isView(v), 'guardó un cuadro');
    if (typeof v === 'number') numbers += 1;
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(det);
  walk(nitro);
  assert.ok(numbers < 400, `números guardados: ${numbers}`);
});

test('sólo cuentan las ventanas de los juegos, por su título completo', () => {
  const w = (name) => ({ id: `window:${name}`, name });
  assert.strictEqual(findGame([w('Banco - Google Chrome'), w('Counter-Strike 2 - Google Chrome'), w('Rocket League - Twitch'), w('League of Legends')], ALL), null);
  assert.strictEqual(findGame([w('Banco'), w('Counter-Strike 2')], ALL).id, 'cs');
  assert.strictEqual(findGame([w('League of Legends (TM) Client')], ALL).id, 'lol');
  assert.strictEqual(findGame([w('Rocket League (64-bit, DX11, Cooked)')], ALL).id, 'rocketLeague');
  // Un juego sin nada prendido que necesite la pantalla no se mira.
  assert.strictEqual(findGame([w('Rocket League')], { ...ALL, rocketLeague: { enabled: true, nitro: false } }), null);
  assert.strictEqual(findGame([w('Counter-Strike 2')], { ...ALL, cs: { hit: false } }), null);
});

test('pausado, no se miran ni los títulos de las ventanas', async () => {
  let on = false;
  let asked = 0;
  const watcher = new GameWatcher({
    config: () => (on ? ALL : null),
    listWindows: async () => { asked += 1; return [{ id: 'window:1', name: 'Counter-Strike 2' }]; },
    log: { info() {}, error() {} },
  });
  const seen = [];
  watcher.on('game', (g) => seen.push(g?.id ?? null));
  await watcher.check();
  assert.strictEqual(asked, 0);
  on = true;
  await watcher.check();
  on = false;
  await watcher.check();
  assert.deepStrictEqual(seen, ['cs', null]);
});

test('el motor captura sólo la ventana del juego, y nada con la lectura en pausa', () => {
  const engine = new Engine({});
  let open = null;
  engine.capture = { sync: (ids) => { open = ids; } };
  engine.setReactions(ALL);
  engine.setGame(null);
  assert.deepStrictEqual(open, [], 'sin juego no se captura');
  engine.setGame({ id: 'cs', label: 'Counter-Strike', sourceId: 'window:1' });
  assert.deepStrictEqual(open, ['game:window:1']);
  engine.setDevices([{ uuid: 'a', caps: {}, config: { mode: 'screen', screen: {} } }]);
  assert.strictEqual(open.length, 2);
  engine.setCaptureOff(true);
  assert.deepStrictEqual(open, []);
});

test('en Rocket League sólo se mira el medidor, y sólo con el brillo por nitro prendido', () => {
  const engine = new Engine({});
  let open = null;
  let reads = 0;
  engine.capture = { sync: (ids) => { open = ids; }, grab: () => { reads += 1; return null; } };
  engine.setGame({ id: 'rocketLeague', label: 'Rocket League', sourceId: 'window:1' });
  engine.setReactions({ rocketLeague: { enabled: true, nitro: false } });
  assert.deepStrictEqual(open, []);
  engine.setReactions(ALL);
  assert.deepStrictEqual(open, ['nitro:window:1']);
  engine.readGame(1);
  assert.strictEqual(reads, 0, 'en el menú o en una repetición no lee');
  engine.setPlaying(true);
  engine.readGame(2);
  assert.strictEqual(reads, 1);
});
