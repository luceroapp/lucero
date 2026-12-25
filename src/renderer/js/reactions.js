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
  goalFor: { label: 'Gol a favor', pulses: 3, period: 0.7, attack: 0.06, decay: 0.6, wave: true, strength: 1 },
  goalAgainst: { label: 'Gol en contra', pulses: 1, period: 1, attack: 0.15, decay: 1, wave: false, strength: 0.55 },
  demolished: { label: 'Te explotan', pulses: 2, period: 0.3, attack: 0.03, decay: 0.3, wave: false, strength: 1 },
  demolish: { label: 'Explotás a otro', pulses: 1, period: 1, attack: 0.04, decay: 0.5, wave: true, strength: 0.9 },
  crossbar: { label: 'Pelota al travesaño', pulses: 2, period: 0.18, attack: 0.02, decay: 0.25, wave: false, strength: 0.8 },
  save: { label: 'Atajás un gol', pulses: 1, period: 1, attack: 0.05, decay: 0.8, wave: true, strength: 0.85 },
  countdown: { label: 'Cuenta regresiva', pulses: 3, period: 1, attack: 0.04, decay: 0.5, wave: false, strength: 0.6 },
  overtime: { label: 'Tiempo extra', pulses: 2, period: 0.8, attack: 0.2, decay: 0.8, wave: false, strength: 0.85 },
  win: { label: 'Ganaste el partido', pulses: 5, period: 0.6, attack: 0.06, decay: 0.55, wave: true, strength: 1 },
  lose: { label: 'Perdiste el partido', pulses: 1, period: 1, attack: 0.4, decay: 2.5, wave: false, strength: 0.7 },
  hit: { label: 'Te pegaron', pulses: 1, period: 1, attack: 0.03, decay: 0.45, wave: false, strength: 0.9 },
  down: { label: 'Te eliminaron', pulses: 1, period: 1, attack: 0.1, decay: 2, wave: false, strength: 0.9 },
  blast: { label: 'Destello o explosión', pulses: 1, period: 1, attack: 0.03, decay: 0.55, wave: true, strength: 0.8 },
};

// Los colores se eligen en Reacciones; estos son los de fábrica.
export const DEFAULT_COLORS = {
  goalFor: '#1fd655', goalAgainst: '#ff1a1a', demolished: '#ff5a00', demolish: '#ffb547', crossbar: '#ffffff', save: '#00c8ff',
  countdown: '#ffd60a', overtime: '#b026ff', win: '#1fd655', lose: '#5a0000',
  hit: '#ff1a1a', down: '#a00000', blast: '#ffffff',
};

// Qué puede avisar cada juego. Las claves son las de settings.reactions.
export const GAME_REACTIONS = {
  rocketLeague: ['goalFor', 'goalAgainst', 'demolished', 'demolish', 'crossbar', 'save', 'countdown', 'overtime', 'win', 'lose'],
  cs: ['hit', 'down', 'blast'],
  lol: ['hit', 'blast'],
};

// Color elegido para una reacción de un juego.
export function reactionColor(cfg, game, type) {
  return cfg?.[game]?.colors?.[type] || DEFAULT_COLORS[type];
}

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

// Cuánto le toca a un LED un golpe que vino de un lado (1 = de ese lado, 0.1 = del opuesto).
export function sideWeight(led, side, monitor) {
  if (!side) return 1;
  const x = led.wall ? 0.5 + led.wall[0] / (monitor?.width || 530) : led.x;
  const y = led.wall ? 0.5 + led.wall[1] / (monitor?.height || 300) : led.y;
  const near = { left: 1 - x, right: x, top: 1 - y, bottom: y }[side];
  return Math.max(0.1, Math.min(1, (near - 0.3) / 0.4));
}

export class ReactionMixer {
  constructor() {
    this.active = [];
  }

  // type: una clave de REACTIONS. color: '#rrggbb' (opcional). strength: 0..1 extra.
  // side: de qué lado vino ('left', 'right', 'top', 'bottom'), o nada para todas las luces.
  trigger(type, { color, strength = 1, side = null } = {}, now = performance.now() / 1000) {
    const spec = REACTIONS[type];
    if (!spec) return false;
    const rgb = hexToRgb(color || DEFAULT_COLORS[type] || '#ffffff');
    // Dos goles no se apilan: el nuevo reemplaza al anterior del mismo tipo.
    this.active = this.active.filter((r) => r.type !== type);
    this.active.push({ type, spec, rgb, side, start: now, strength: Math.max(0, Math.min(1, strength)) });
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
        const w = envelope(rx.spec, now - rx.start - delay) * rx.spec.strength * rx.strength * intensity * sideWeight(led, rx.side, monitor);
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

// Avisa cuando toda la imagen se pone clara de golpe (explosiones, flashes). Compara contra un
// promedio lento, así una escena clara de por sí no dispara nada. Los golpes: ver hits.js.
export class FlashDetector {
  constructor() {
    this.last = -Infinity;
    this.reset();
  }

  reset() {
    this.base = null;
    // Se dispara al cruzar el umbral; para volver a dispararse tiene que bajar antes.
    this.armed = true;
  }

  // frame: { width, height, data } (RGBA). sensitivity: 0..100. Devuelve si hubo un destello.
  update(frame, now, sensitivity = 50) {
    const { data } = frame;
    let lum = 0;
    for (let i = 0; i < data.length; i += 4) lum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    lum /= (data.length / 4) * 255;
    if (this.base === null) {
      this.base = lum;
      return false;
    }
    const threshold = 0.4 - (Math.max(0, Math.min(100, sensitivity)) / 100) * 0.25;
    const rise = lum - this.base;
    if (rise < threshold * 0.5) this.armed = true;
    const fired = this.armed && rise > threshold && lum > 0.55 && now - this.last > 1;
    if (fired) {
      this.last = now;
      this.armed = false;
    }
    // Promedio lento (~1,5 s): absorbe los cambios de escena, no los destellos.
    this.base += rise * 0.04;
    return fired;
  }
}
