// Reacciones: destellos cortos que se ponen encima de lo que estén mostrando las luces
// (un gol en Rocket League, un golpe que pinta de rojo los bordes de la pantalla...).
// Cuando termina el destello, cada luz vuelve sola a lo que estaba haciendo.

import { hexToRgb } from './color.js';

// Cómo se ve cada reacción. Los tiempos van en segundos.
//   pulses/period: cuántos golpes de luz y cada cuánto
//   attack/decay:  cuánto tarda en subir y en apagarse cada golpe
//   wave:          el destello sale del monitor y se va alejando (usa Mi setup)
//   strength:      cuánto tapa a lo que había (1 = del todo)
export const REACTIONS = {
  goalFor: { label: 'Gol a favor', source: 'rocketLeague', pulses: 3, period: 0.7, attack: 0.06, decay: 0.6, wave: true, strength: 1 },
  goalAgainst: { label: 'Gol en contra', source: 'rocketLeague', pulses: 1, period: 1, attack: 0.15, decay: 1, wave: false, strength: 0.55 },
  demolished: { label: 'Te demolieron', source: 'rocketLeague', pulses: 2, period: 0.3, attack: 0.03, decay: 0.3, wave: false, strength: 1 },
  demolish: { label: 'Demoliste a alguien', source: 'rocketLeague', pulses: 1, period: 1, attack: 0.04, decay: 0.5, wave: true, strength: 0.9 },
  hit: { label: 'Te pegaron', source: 'screen', pulses: 1, period: 1, attack: 0.03, decay: 0.45, wave: false, strength: 0.9 },
  blast: { label: 'Destello o explosión', source: 'screen', pulses: 1, period: 1, attack: 0.03, decay: 0.55, wave: true, strength: 0.8 },
};

// Color de las que no lo trae el juego (los goles usan el color del equipo que lo hizo).
export const DEFAULT_COLORS = { goalFor: '#2f7bff', goalAgainst: '#ff8a1f', demolished: '#ff1a1a', demolish: '#ffb547', hit: '#ff1a1a', blast: '#ffffff' };

const WAVE_SPEED = 1800; // mm por segundo: de la tira a los paneles en unas décimas

export function duration(spec) {
  return (spec.pulses - 1) * spec.period + spec.attack + spec.decay * 1.6;
}

// Intensidad (0..1) de una reacción "t" segundos después de empezar.
export function envelope(spec, t) {
  let v = 0;
  for (let p = 0; p < spec.pulses; p++) {
    const tp = t - p * spec.period;
    if (tp < 0) break;
    const one = tp < spec.attack ? tp / spec.attack : Math.exp(-(tp - spec.attack) / (spec.decay / 3));
    v = Math.max(v, one);
  }
  return v < 0.01 ? 0 : v;
}

// Distancia de un LED al centro del monitor, en mm (para la onda).
function distanceMm(led, monitor) {
  if (led.wall) return Math.hypot(led.wall[0], led.wall[1]);
  const w = monitor?.width || 530;
  const h = monitor?.height || 300;
  return Math.hypot((led.x - 0.5) * w, (led.y - 0.5) * h);
}

export class ReactionMixer {
  constructor() {
    this.active = [];
  }

  // type: una clave de REACTIONS. color: '#rrggbb' (opcional). strength: 0..1 extra.
  trigger(type, { color, strength = 1 } = {}, now = performance.now() / 1000) {
    const spec = REACTIONS[type];
    if (!spec) return false;
    const rgb = hexToRgb(color || DEFAULT_COLORS[type] || '#ffffff');
    // Dos goles no se apilan: el nuevo reemplaza al anterior del mismo tipo.
    this.active = this.active.filter((r) => r.type !== type);
    this.active.push({ type, spec, rgb, start: now, strength: Math.max(0, Math.min(1, strength)) });
    return true;
  }

  // ¿Queda alguna reacción sonando?
  busy(now = performance.now() / 1000) {
    this.active = this.active.filter((r) => now - r.start < duration(r.spec) + 1.5);
    return this.active.length > 0;
  }

  // Mezcla las reacciones activas sobre "colors" (Float32Array n*3, 0..255). Devuelve si cambió algo.
  apply(colors, layout, { now = performance.now() / 1000, monitor = null, intensity = 1 } = {}) {
    if (!this.busy(now)) return false;
    let touched = false;
    layout.leds.forEach((led, i) => {
      let r = colors[i * 3];
      let g = colors[i * 3 + 1];
      let b = colors[i * 3 + 2];
      for (const rx of this.active) {
        const delay = rx.spec.wave ? distanceMm(led, monitor) / WAVE_SPEED : 0;
        const w = envelope(rx.spec, now - rx.start - delay) * rx.spec.strength * rx.strength * intensity;
        if (w <= 0) continue;
        r += (rx.rgb[0] - r) * w;
        g += (rx.rgb[1] - g) * w;
        b += (rx.rgb[2] - b) * w;
        touched = true;
      }
      colors[i * 3] = r;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = b;
    });
    return touched;
  }
}

// Mira la pantalla y avisa cuando pasa algo de golpe:
//   hit:   los bordes se ponen rojos (muchos juegos lo hacen cuando te pegan)
//   blast: toda la pantalla se pone clara de golpe (explosiones, flashes)
// Compara contra un promedio lento, así una escena roja o clara de por sí no dispara nada.
export class FlashDetector {
  constructor() {
    this.redBase = null;
    this.lumBase = null;
    this.last = { hit: -Infinity, blast: -Infinity };
    // Se dispara al cruzar el umbral; para volver a dispararse tiene que bajar antes.
    this.armed = { hit: true, blast: true };
  }

  reset() {
    this.redBase = null;
    this.lumBase = null;
  }

  // frame: { width, height, data } (RGBA). sensitivity: 0..100. Devuelve una lista de tipos.
  update(frame, now, sensitivity = 50) {
    const { width: w, height: h, data } = frame;
    const bx = Math.max(1, Math.round(w * 0.1));
    const by = Math.max(1, Math.round(h * 0.12));
    let red = 0;
    let redN = 0;
    let lum = 0;
    let lumN = 0;
    for (let y = 0; y < h; y += 2) {
      const edgeRow = y < by || y >= h - by;
      for (let x = 0; x < w; x += 2) {
        const i = (y * w + x) * 4;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        lum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
        lumN += 1;
        if (edgeRow || x < bx || x >= w - bx) {
          red += Math.max(0, r - (g + b) / 2);
          redN += 1;
        }
      }
    }
    red = red / Math.max(1, redN) / 255;
    lum = lum / Math.max(1, lumN) / 255;
    const events = [];
    const s = Math.max(0, Math.min(100, sensitivity)) / 100;
    if (this.redBase === null) {
      this.redBase = red;
      this.lumBase = lum;
      return events;
    }
    const check = (type, rise, threshold, enough, cooldown) => {
      if (rise < threshold * 0.5) this.armed[type] = true;
      if (this.armed[type] && rise > threshold && enough && now - this.last[type] > cooldown) {
        events.push(type);
        this.last[type] = now;
        this.armed[type] = false;
      }
    };
    check('hit', red - this.redBase, 0.2 - s * 0.14, red > 0.08, 0.5);
    check('blast', lum - this.lumBase, 0.4 - s * 0.25, lum > 0.55, 1);
    // Promedio lento (~1,5 s): absorbe los cambios de escena, no los golpes.
    this.redBase += (red - this.redBase) * 0.04;
    this.lumBase += (lum - this.lumBase) * 0.04;
    return events;
  }
}
