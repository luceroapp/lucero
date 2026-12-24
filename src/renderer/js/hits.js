// Detector de golpes con perfil por juego.
//
// Cada juego muestra el daño a su manera, así que mirar "rojo en los bordes" para todos falla.
// Señales (cada perfil elige cuáles usa):
//   edge:  los bordes se tiñen de rojo todos a la vez y el centro no (League of Legends, con
//          los golpes fuertes)                                   -> { type: 'hit' }
//   arc:   arco rojo alrededor de la mira, del lado del disparo (Counter-Strike)
//                                                                -> { type: 'hit', side }
//   tint:  toda la imagen se tiñe de rojo (Counter-Strike, al morir) -> { type: 'down' }
//
// Rocket League y EA Sports FC no tienen perfil: no muestran daño, no hay nada que mirar.
//
// Privacidad: trabaja con una imagen de FRAME_WIDTH píxeles de ancho, donde el texto no se
// puede leer. No guarda cuadros: entre uno y otro sólo recuerda unos pocos números por zona.

export const FRAME_WIDTH = 48;

export const PROFILES = {
  lol: { label: 'League of Legends', signals: ['edge'] },
  cs: { label: 'Counter-Strike', signals: ['arc', 'tint'] },
};

const HISTORY = 1; // segundos de números por zona que se recuerdan
const COOLDOWN = { edge: 1, arc: 0.6, tint: 3 };

const CUT = 0.1; // cambio del centro entre dos cuadros que se toma como salto de cámara
const ARC_RADIUS = 0.122; // del centro al arco, en altos de pantalla
const ARC_SIDES = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };

// Bordes, sin las esquinas de abajo: ahí van el minimapa y el chat.
const EDGES = {
  left: [0, 0, 0.08, 0.58],
  right: [0.92, 0, 1, 0.62],
  top: [0, 0, 1, 0.08],
};
const CENTER = [0.25, 0.25, 0.75, 0.75];

const CENTER_CELLS = Array.from({ length: 16 }, (_, i) => {
  const x = 0.25 + (i % 4) / 8;
  const y = 0.25 + (i >> 2) / 8;
  return [x, y, x + 1 / 8, y + 1 / 8];
});

const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

function eachPixel({ width: w, height: h, data }, [x0, y0, x1, y1], fn) {
  const ex = Math.max(Math.floor(x0 * w) + 1, Math.round(x1 * w));
  const ey = Math.max(Math.floor(y0 * h) + 1, Math.round(y1 * h));
  for (let y = Math.floor(y0 * h); y < ey; y++) {
    for (let x = Math.floor(x0 * w); x < ex; x++) {
      const i = (y * w + x) * 4;
      fn(data[i], data[i + 1], data[i + 2]);
    }
  }
}

// Zona -> { red: cuánto le gana el rojo a los otros (-1..1), pure: fracción de píxeles bien rojos, light: brillo }
function measure(frame, rect) {
  let red = 0;
  let pure = 0;
  let light = 0;
  let n = 0;
  eachPixel(frame, rect, (r, g, b) => {
    red += r - (g + b) / 2;
    light += (r + g + b) / 3;
    if (r > 30 && r > 1.6 * Math.max(g, b)) pure += 1;
    n += 1;
  });
  return { red: red / n / 255, pure: pure / n, light: light / n / 255 };
}

export class HitDetector {
  constructor(profile = null) {
    this.setProfile(profile);
  }

  setProfile(profile) {
    this.signals = PROFILES[profile]?.signals || [];
    this.reset();
  }

  reset() {
    this.history = { edge: [], arc: [] };
    this.last = { edge: -Infinity, arc: -Infinity, tint: -Infinity };
    this.streak = { edge: 0, arc: 0, tint: 0 };
    this.scene = null;
    this.arcs = null;
  }

  // frame: { width, height, data } RGBA. sensitivity: 0..100. Devuelve una lista de eventos.
  update(frame, now, sensitivity = 50) {
    const events = [];
    // 50 = 1; más sensible, umbrales más bajos.
    const k = 1.5 - Math.max(0, Math.min(100, sensitivity)) / 100;
    if (this.signals.includes('edge') && this.confirm('edge', this.edge(frame, now, k), now, 3)) events.push({ type: 'hit' });
    if (this.signals.includes('tint') && this.confirm('tint', this.tint(frame, k), now, 3)) events.push({ type: 'down' });
    if (this.signals.includes('arc')) {
      const side = this.arc(frame, now, k);
      if (this.confirm('arc', side, now, 2)) events.push({ type: 'hit', side });
    }
    return events;
  }

  // Pide "frames" cuadros seguidos, y que la señal se apague antes de volver a avisar.
  confirm(type, on, now, frames) {
    if (!on) {
      this.streak[type] = 0;
      return false;
    }
    this.streak[type] += 1;
    if (this.streak[type] !== frames || now - this.last[type] < COOLDOWN[type]) return false;
    this.last[type] = now;
    return true;
  }

  remember(name, now, value) {
    const list = this.history[name].filter((h) => now - h.t <= HISTORY);
    this.history[name] = list;
    list.push({ t: now, value });
    return list;
  }

  // ¿Saltó la cámara? Compara el brillo de 16 partes del centro con el cuadro anterior.
  cut(frame) {
    const scene = CENTER_CELLS.map((r) => measure(frame, r).light);
    const before = this.scene;
    this.scene = scene;
    return Boolean(before) && mean(scene.map((v, i) => Math.abs(v - before[i]))) > CUT;
  }

  edge(frame, now, k) {
    if (this.cut(frame)) this.history.edge = [];
    const sides = Object.values(EDGES).map((r) => measure(frame, r).red);
    const list = this.remember('edge', now, [...sides, measure(frame, CENTER).red]);
    const rise = list[0].value.map((_, i) => list[list.length - 1].value[i] - Math.min(...list.map((h) => h.value[i])));
    const center = rise.pop();
    const weakest = Math.min(...rise);
    return weakest > 0.045 * k && mean(rise) > 0.06 * k && center < mean(rise) * 0.5;
  }

  tint(frame, k) {
    const zones = [...Object.values(EDGES), CENTER].map((r) => measure(frame, r).pure);
    return Math.min(...zones) > 0.15 * k && mean(zones) > 0.4 * k;
  }

  // Busca el arco: rojo a la distancia justa de la mira, y no más adentro ni más afuera.
  arc(frame, now, k) {
    const { width: w, height: h, data } = frame;
    if (this.arcs?.key !== `${w}x${h}`) this.arcs = { key: `${w}x${h}`, sides: arcPixels(w, h) };
    const avg = (list) => {
      let sum = 0;
      for (const i of list) sum += data[i] - Math.max(data[i + 1], data[i + 2]);
      return list.length ? sum / list.length : 0;
    };
    const names = Object.keys(ARC_SIDES);
    const now4 = names.map((n) => {
      const p = this.arcs.sides[n];
      return avg(p.on) - Math.max(0, avg(p.inside), avg(p.outside));
    });
    const list = this.remember('arc', now, now4);
    // Comparado con hace un rato: descarta lo rojo que ya estaba en la escena.
    const old = list.filter((x) => now - x.t >= 0.2);
    if (!old.length) return null;
    const score = now4.map((v, i) => Math.min(v, v - Math.min(...old.map((x) => x.value[i]))));
    const best = score.indexOf(Math.max(...score));
    return score[best] > 22 * k ? names[best] : null;
  }
}

// Índices de los píxeles del arco de cada lado, y de los de adentro y afuera para comparar.
function arcPixels(w, h) {
  const r = ARC_RADIUS * h;
  const thick = Math.max(0.8, h * 0.012);
  const out = {};
  for (const [name, [ux, uy]] of Object.entries(ARC_SIDES)) {
    const p = { on: [], inside: [], outside: [] };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = x - (w - 1) / 2;
        const dy = y - (h - 1) / 2;
        const d = Math.hypot(dx, dy);
        if (d < 0.1 || d > r * 1.7 || (dx * ux + dy * uy) / d < 0.86) continue;
        const i = (y * w + x) * 4;
        if (Math.abs(d - r) < thick * 0.75) p.on.push(i);
        else if (d < r - 1.5 * thick && d > r * 0.35) p.inside.push(i);
        else if (d > r + 1.5 * thick) p.outside.push(i);
      }
    }
    out[name] = p;
  }
  return out;
}
