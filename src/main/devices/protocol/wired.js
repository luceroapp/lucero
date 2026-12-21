// Protocolo de las tiras cableadas (HID 1a86:fe07 y serie 1a86:fe0c).
//
// Paquete "RB" (comandos):
//   [0..1] 'R''B'  [2] largo total  [3] secuencia  [4] acción  [5..n-2] datos  [n-1] checksum
// Paquete "SC" (cuadros de sincronización, firmware > 1.0.2):
//   [0..1] 'S''C'  [2..3] largo total (BE)  [4] secuencia  [5] acción 0x80  [6..n-2] segmentos  [n-1] checksum
// Checksum = suma de todos los bytes anteriores % 256.
// Un "segmento" son 5 bytes: [ledInicial, R, G, B, ledFinal] (LEDs numerados desde 1, inclusive).

const ACTION = {
  SYNC_FRAME: 0x80,
  WRITE_INFO: 0x81,
  READ_INFO: 0x82,
  READ_UUID: 0x83,
  LED_EFFECT: 0x85,
  SECTION_LED: 0x86,
  BRIGHTNESS: 0x87,
  AUTO_OFF: 0x89,
  DYNAMIC_SPEED: 0x8a,
  SOUND_SENSITIVITY: 0x8b,
  EXTERNAL_AUDIO: 0x91,
  OPEN_URL: 0x93,
  LAMPS_AMOUNT: 0x95,
  WHITE_BRIGHT: 0x96,
  TURN_OFF: 0x97,
  COMPUTER_RHYTHM: 0x98,
  // Notificación que manda el controlador cuando apretás su botón de sincronización.
  SYNC_REPORT: 0xf1,
};

const checksum = (buf, end) => {
  let sum = 0;
  for (let i = 0; i < end; i++) sum += buf[i];
  return sum % 256;
};

function rb(seq, action, data = []) {
  const len = 6 + data.length;
  const buf = Buffer.alloc(len);
  buf.write('RB', 0, 'latin1');
  buf[2] = len;
  buf[3] = seq;
  buf[4] = action;
  for (let i = 0; i < data.length; i++) buf[5 + i] = data[i];
  buf[len - 1] = checksum(buf, len - 1);
  return buf;
}

const u16 = (v) => [(v >> 8) & 0xff, v & 0xff];
const flat = (segments) => (Array.isArray(segments[0]) ? segments.flat() : segments);

module.exports = {
  ACTION,
  checksum,

  readInfo: (seq) => rb(seq, ACTION.READ_INFO),
  readUuid: (seq) => rb(seq, ACTION.READ_UUID),
  // idHigh = 2 primeros bytes del ID de producto, idLow = el tercero.
  writeInfo: (seq, idHigh, idLow, displaySize, lamps) =>
    rb(seq, ACTION.WRITE_INFO, [...u16(idHigh), idLow, displaySize, 1, ...u16(lamps)]),

  // segments: [[inicio, r, g, b, fin], ...] o el mismo arreglo aplanado.
  sectionLed: (seq, segments) => rb(seq, ACTION.SECTION_LED, flat(segments)),

  syncFrame(seq, segments) {
    const data = flat(segments);
    const len = 7 + data.length;
    const buf = Buffer.alloc(len);
    buf.write('SC', 0, 'latin1');
    buf.writeUInt16BE(len, 2);
    buf[4] = seq;
    buf[5] = ACTION.SYNC_FRAME;
    for (let i = 0; i < data.length; i++) buf[6 + i] = data[i];
    buf[len - 1] = checksum(buf, len - 1);
    return buf;
  },

  // type 2 = efectos dinámicos (0..6), type 3 = efectos de ritmo/música (0..6)
  ledEffect: (seq, type, index) => rb(seq, ACTION.LED_EFFECT, [type, index]),
  brightness: (seq, value) => rb(seq, ACTION.BRIGHTNESS, [value]),
  autoOff: (seq, enabled, minutes) => rb(seq, ACTION.AUTO_OFF, [enabled, minutes]),
  dynamicSpeed: (seq, value) => rb(seq, ACTION.DYNAMIC_SPEED, [value]),
  soundSensitivity: (seq, value) => rb(seq, ACTION.SOUND_SENSITIVITY, [value]),
  externalAudio: (seq, value) => rb(seq, ACTION.EXTERNAL_AUDIO, u16(value)),
  // 0 = no abrir la web del fabricante (la interfaz 1 del USB es un teclado que la "tipea").
  openUrl: (seq, value) => rb(seq, ACTION.OPEN_URL, [value]),
  lampsAmount: (seq, amount) => rb(seq, ACTION.LAMPS_AMOUNT, [amount]),
  whiteBright: (seq, mode, value) => rb(seq, ACTION.WHITE_BRIGHT, [mode, value]),
  turnOff: (seq) => rb(seq, ACTION.TURN_OFF),
  // level: 0..100, nivel de audio de la PC para los efectos de ritmo del firmware.
  computerRhythm: (seq, effectIndex, level) => rb(seq, ACTION.COMPUTER_RHYTHM, [effectIndex, level]),

  // Respuesta a READ_INFO.
  parseInfo(buf) {
    return {
      id: buf.subarray(5, 8).toString('hex'),
      displaySize: buf[8],
      lampsAmount: buf[11],
      uuid: buf.subarray(12, 20).toString('hex'),
      version: [buf[21], buf[22], buf[23]].join('.'),
    };
  },

  // Devuelve el estado (true/false) si el paquete es la notificación del botón de sincronización.
  parseSyncReport(buf) {
    if (buf.length > 6 && buf[4] === ACTION.SYNC_REPORT) return Boolean(buf[6]);
    return null;
  },
};
