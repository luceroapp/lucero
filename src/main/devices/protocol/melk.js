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

// "MELK-OT21   69" -> { model: "MELK-OT21", suffix: "69" }
function parseName(name) {
  const parts = String(name || '').trim().split(/\s+/);
  return { model: parts[0] || 'MELK', suffix: parts.slice(1).join(' ') };
}

module.exports = { SERVICE, WRITE, NAME_PATTERN, BRIGHTNESS_MAX, handshake, powerOn, powerOff, color, brightness, parseName };
