// Luces Bluetooth "MELK-*" (app Lotus Lamp X, com.szelk.ledlamppro). Probado con MELK-OT21.
// Todos los comandos se escriben sin respuesta en la característica FFF3 del servicio FFF0.
// Fuente: modelo MELK-OA21 de github.com/dave-code-ruiz/elkbledom (models.json), confirmado
// con la luz real. Ver docs/PROTOCOLO.md.

const SERVICE = 'fff0';
const WRITE = 'fff3';

// Nombres que anuncian estas luces, por ejemplo "MELK-OT21   69".
const NAME_PATTERN = /^MELK-/i;

const clamp = (v) => Math.max(0, Math.min(255, Math.round(v) || 0));
const frame = (...bytes) => Buffer.from(bytes.map(clamp));

// Saludo que espera el firmware antes de aceptar comandos (en este orden).
const handshake = () => [Buffer.from([0x7e, 0x07, 0x83]), Buffer.from([0x7e, 0x04, 0x04])];

const powerOn = () => frame(0x7e, 0x04, 0x04, 0xf0, 0x00, 0x01, 0xff, 0x00, 0xef);
const powerOff = () => frame(0x7e, 0x04, 0x04, 0x00, 0x00, 0x00, 0xff, 0x00, 0xef);
const color = (r, g, b) => frame(0x7e, 0x00, 0x05, 0x03, r, g, b, 0x00, 0xef);
// level: el valor que entiende el firmware (ver BRIGHTNESS_MAX).
const brightness = (level) => frame(0x7e, 0x04, 0x01, level, 0x01, 0xff, 0xff, 0x00, 0xef);

// Brillo máximo del firmware: escala 0..100 (confirmado con la MELK-OT21; más de 100 se ve igual que 100).
const BRIGHTNESS_MAX = 100;

// --- Hora y horarios guardados en la luz (EXPERIMENTAL: sin confirmar con una luz real) ---
// Las fuentes no coinciden; acá está la variante de NeonLight_CLI (familia MELK). Por qué, y qué
// dicen las otras: docs/PROTOCOLO.md, "Horarios guardados en la luz".
//
// Los días siempre entran como en Date.getDay() y en schedule.js: 0 = domingo ... 6 = sábado.
const inRange = (v, max, what) => {
  // No se recorta: una hora inventada es peor que un error, y ff ff ff es otro comando (consulta).
  if (!Number.isInteger(v) || v < 0 || v > max) throw new RangeError(`${what} fuera de rango: ${v}`);
  return v;
};

const DAY_ACTIVE = 0x80; // bit 7: horario activo

// [0..6] (0 = domingo) -> bit 0 lunes ... bit 5 sábado, bit 6 domingo.
const dayMask = (days) => days.reduce((mask, d) => mask | (1 << ((inRange(d, 6, 'día') + 6) % 7)), 0);

// Pone en hora la luz con la hora local. Acá el día va directo: 0 = domingo.
const setClock = (date) =>
  frame(0x7e, 0x07, 0x83, date.getHours(), date.getMinutes(), date.getSeconds(), date.getDay(), 0xff, 0xef);

function timer(action, time, dayByte) {
  const [h, m] = String(time).split(':').map(Number);
  return frame(0x7e, 0x08, 0x82, inRange(h, 23, 'hora'), inRange(m, 59, 'minutos'), 0, action === 'off' ? 1 : 0, dayByte, 0xef);
}

// { action: 'on' | 'off', time: 'HH:MM', days: [0..6] }
function setTimer({ action, time, days }) {
  if (!days.length) throw new RangeError('el horario no tiene días');
  return timer(action, time, DAY_ACTIVE | dayMask(days));
}

// No hay un comando de borrar: se manda el mismo horario sin días y sin el bit de activo
// (0x00 significa "nada" en todas las variantes conocidas).
const clearTimer = ({ action, time }) => timer(action, time, 0);

// "MELK-OT21   69" -> { model: "MELK-OT21", suffix: "69" }
function parseName(name) {
  const parts = String(name || '').trim().split(/\s+/);
  return { model: parts[0] || 'MELK', suffix: parts.slice(1).join(' ') };
}

module.exports = {
  SERVICE, WRITE, NAME_PATTERN, BRIGHTNESS_MAX, handshake, powerOn, powerOff, color, brightness, parseName,
  dayMask, setClock, setTimer, clearTimer,
};
