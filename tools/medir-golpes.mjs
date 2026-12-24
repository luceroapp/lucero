// Pasa un video de un juego por el detector de golpes y lista lo que encuentra.
//   node tools/medir-golpes.mjs video.mp4 --juego cs|lol [--desde 10] [--dura 60] [--sensibilidad 50] [--marcas marcas.json]
// marcas.json: segundos (del video) en los que hubo un golpe de verdad, por ejemplo [12.4, 31].
// Necesita ffmpeg instalado. El video no sale de la compu.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { FRAME_WIDTH, HitDetector, PROFILES } from '../src/renderer/js/hits.js';

const W = FRAME_WIDTH; // el mismo tamaño al que Lucero mira el juego
const H = Math.round((W * 9) / 16);
const FPS = 30;
const MARGEN = 1; // segundos de diferencia que se aceptan contra una marca

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    juego: { type: 'string' },
    desde: { type: 'string', default: '0' },
    dura: { type: 'string' },
    sensibilidad: { type: 'string', default: '50' },
    marcas: { type: 'string' },
  },
});
const [video] = positionals;
if (!video || !PROFILES[opt.juego]) {
  console.error(`Uso: node tools/medir-golpes.mjs video.mp4 --juego ${Object.keys(PROFILES).join('|')}`);
  process.exit(1);
}
const desde = Number(opt.desde);

const ff = spawn('ffmpeg', ['-v', 'error', '-ss', String(desde), ...(opt.dura ? ['-t', opt.dura] : []), '-i', video,
  '-vf', `fps=${FPS},scale=${W}:${H}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { stdio: ['ignore', 'pipe', 'inherit'] });
const ended = new Promise((resolve, reject) => {
  ff.on('error', reject);
  ff.on('close', resolve);
});

const detector = new HitDetector(opt.juego);
const eventos = [];
let cuadros = 0;
let ms = 0;
const size = W * H * 4;
let buf = Buffer.alloc(0);
for await (const chunk of ff.stdout) {
  buf = Buffer.concat([buf, chunk]);
  while (buf.length >= size) {
    const t = desde + cuadros / FPS;
    const start = performance.now();
    const found = detector.update({ width: W, height: H, data: buf.subarray(0, size) }, t, Number(opt.sensibilidad));
    ms += performance.now() - start;
    buf = buf.subarray(size);
    for (const e of found) eventos.push({ t: Number(t.toFixed(2)), ...e });
    cuadros += 1;
  }
}
if ((await ended) !== 0 || !cuadros) {
  console.error('ffmpeg no pudo leer el video.');
  process.exit(1);
}
const res = { video, juego: opt.juego, segundos: cuadros / FPS, msPorCuadro: ms / cuadros, eventos };

if (opt.marcas) {
  const libres = new Set(JSON.parse(fs.readFileSync(opt.marcas, 'utf8')));
  const golpes = libres.size;
  const falsas = [];
  for (const { t } of eventos.filter((e) => e.type === 'hit')) {
    const m = [...libres].find((x) => Math.abs(x - t) <= MARGEN);
    if (m === undefined) falsas.push(t);
    else libres.delete(m);
  }
  res.medicion = { golpes, aciertos: golpes - libres.size, perdidos: [...libres], falsasAlarmas: falsas };
}
console.log(JSON.stringify(res, null, 1));
