// Nitro de Rocket League: cuánto queda en el tanque, según el medidor de abajo a la derecha.
//
// La Stats API oficial sólo manda el nitro a quien mira la partida, no a quien la juega, así que
// hay que mirar el medidor: un arco que se llena de abajo hacia la izquierda y hasta arriba.
//
// Privacidad: sólo se lee ese recorte de la ventana del juego, en METER_WIDTH píxeles de lado.
// Entre un cuadro y otro se recuerdan unos pocos números, nunca la imagen.

export const METER_WIDTH = 36;

// Lado del recorte y centro del medidor (desde abajo a la derecha), en altos de pantalla.
const SIDE = 160 / 720;
const RIGHT = 114 / 720;
const BOTTOM = 110 / 720;

const RADII = [70 / 160, 74 / 160]; // del arco, en lados del recorte
const FROM = 97; // grados: 90 es abajo, 180 la izquierda
const TO = 310;
const STEPS = 72;

const HOLD = 0.7; // segundos que se mantiene la última lectura si el medidor deja de verse
const WINDOW = 0.35; // segundos de lecturas de los que se toma la del medio
const SMOOTH = 0.1; // segundos que tarda en acomodarse a la lectura nueva

// Recorte del medidor dentro de una imagen de w x h.
export function meterRect(w, h) {
  const side = SIDE * h;
  return { x: w - RIGHT * h - side / 2, y: h - BOTTOM * h - side / 2, side };
}

const ARC = Array.from({ length: STEPS }, (_, i) => {
  const a = ((FROM + ((TO - FROM) * i) / (STEPS - 1)) * Math.PI) / 180;
  return RADII.map((r) => [0.5 + r * Math.cos(a), 0.5 + r * Math.sin(a)]);
});

function sample({ width: w, height: h, data }, u, v, channel) {
  const x = Math.max(0, Math.min(w - 1, u * w - 0.5));
  const y = Math.max(0, Math.min(h - 1, v * h - 0.5));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const at = (px, py) => data[(py * w + px) * 4 + channel];
  const top = at(x0, y0) + (at(x1, y0) - at(x0, y0)) * (x - x0);
  const low = at(x0, y1) + (at(x1, y1) - at(x0, y1)) * (x - x0);
  return top + (low - top) * (y - y0);
}

// Una lectura suelta: qué parte del arco está encendida (0..1).
export function readLevel(frame) {
  // El corte que mejor separa la parte encendida (antes) de la apagada (después).
  let sum = 0;
  let best = 0;
  let cut = 0;
  ARC.forEach((points, i) => {
    const [r, g, b] = [0, 1, 2].map((c) => points.reduce((v, [x, y]) => v + sample(frame, x, y, c), 0) / points.length);
    // Encendido es naranja, o casi blanco en la parte de arriba y cuando recién se carga.
    const lit = Math.max(r - b / 2 - 85, Math.min(r, g) - 130) / 60;
    sum += Math.max(-1, Math.min(1, lit));
    if (sum > best) {
      best = sum;
      cut = i + 1;
    }
  });
  return cut / STEPS;
}

// ¿Está el medidor? Tiene un número brillante en el medio de un disco oscuro. En los menús y en
// las repeticiones no aparece.
export function meterShown({ width: w, height: h, data }) {
  const max = (x, y) => {
    const i = (Math.floor(y * h) * w + Math.floor(x * w)) * 4;
    return Math.max(data[i], data[i + 1], data[i + 2]);
  };
  let digits = 0;
  for (let y = 0.4; y < 0.6; y += 1 / h) for (let x = 0.35; x < 0.65; x += 1 / w) digits = Math.max(digits, max(x, y));
  const disc = [];
  for (let a = 0; a < 360; a += 15) disc.push(max(0.5 + 0.31 * Math.cos((a * Math.PI) / 180), 0.5 + 0.31 * Math.sin((a * Math.PI) / 180)));
  disc.sort((p, q) => p - q);
  return digits > 130 && digits - disc[12] > 50;
}

export class NitroReader {
  constructor() {
    this.reset();
  }

  reset() {
    this.recent = []; // [{ t, level }]
    this.value = null;
    this.last = 0;
  }

  // frame: el recorte del medidor (RGBA). Devuelve el nitro que queda (0..1), o null si no se ve.
  update(frame, now) {
    const dt = now - this.last;
    if (meterShown(frame)) this.recent.push({ t: now, level: readLevel(frame) });
    const seen = this.recent.at(-1);
    if (!seen || now - seen.t > HOLD) {
      this.reset();
      this.last = now;
      return null;
    }
    this.last = now;
    this.recent = this.recent.filter((r) => seen.t - r.t <= WINDOW);
    // La del medio descarta las lecturas sueltas que confunde el fondo.
    const target = this.recent.map((r) => r.level).sort((a, b) => a - b)[this.recent.length >> 1];
    this.value = this.value === null ? target : this.value + (target - this.value) * (1 - Math.exp(-dt / SMOOTH));
    return this.value;
  }
}
