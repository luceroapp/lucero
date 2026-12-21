// Protocolo del adaptador BLE (ffaa:5555) y del dongle (ffaa:5656).
// No probado con hardware real: es una traducción directa del código de SyncLight.
//
// Casi todo es un comando de 20 bytes dirigido a una MAC:
//   'R''B' 20 seq 0x02 MAC[6] cmd a b c cmd a b c checksum
// (el bloque "cmd a b c" va repetido dos veces).

const { checksum } = require('./wired');

const ACTION = {
  DONGLE_CHILDREN: 0x00,
  MAC_COMMAND: 0x02,
  SYNC_FRAME: 0x80,
  WRITE_INFO: 0x81,
  READ_INFO: 0x82,
  AUTO_OFF: 0x89,
  EXTERNAL_AUDIO: 0x91,
};

const CMD = {
  SWITCH: 1,
  BRIGHTNESS: 2,
  COLOR: 3,
  EFFECT: 4,
  SPEED: 5,
  RHYTHM_EFFECT: 6,
  SENSITIVITY: 7,
  LED_QUANTITY: 8,
  LOCATION: 9,
  EDGE_NUMBER: 10,
  POWER_DIRECTION: 11,
  LINE_SEQUENCE: 12,
  SYNC_STATUS: 13,
  OPEN_URL: 17,
  WHITE: 24,
};

function finish(buf) {
  buf[buf.length - 1] = checksum(buf, buf.length - 1);
  return buf;
}

function macCommand(seq, mac, cmd, a = 255, b = 255, c = 255) {
  const buf = Buffer.alloc(20);
  buf.write('RB', 0, 'latin1');
  buf[2] = 20;
  buf[3] = seq;
  buf[4] = ACTION.MAC_COMMAND;
  for (let i = 0; i < 6; i++) buf[5 + i] = mac[i];
  buf[11] = cmd; buf[12] = a; buf[13] = b; buf[14] = c;
  buf[15] = cmd; buf[16] = a; buf[17] = b; buf[18] = c;
  return finish(buf);
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

module.exports = {
  ACTION,
  CMD,
  macCommand,

  // El dongle se consulta dos veces (page 0 y 1); la segunda respuesta trae la lista de hijos.
  dongleChildren(seq, page) {
    const buf = Buffer.alloc(7);
    buf.write('RB', 0, 'latin1');
    buf[2] = 7; buf[3] = seq; buf[4] = ACTION.DONGLE_CHILDREN; buf[5] = page;
    return finish(buf);
  },

  readInfo(seq) {
    const buf = Buffer.alloc(6);
    buf.write('RB', 0, 'latin1');
    buf[2] = 6; buf[3] = seq; buf[4] = ACTION.READ_INFO;
    return finish(buf);
  },

  writeInfo(seq, a, b, c, d, lamps) {
    const buf = Buffer.alloc(13);
    buf.write('RB', 0, 'latin1');
    buf[2] = 13; buf[3] = seq; buf[4] = ACTION.WRITE_INFO;
    buf[5] = a; buf[6] = b; buf[7] = c; buf[8] = d; buf[9] = 1;
    buf.writeUInt16BE(lamps, 10);
    return finish(buf);
  },

  // colors: [r,g,b, r,g,b, ...] por zona de la grilla cols x rows.
  syncFrame(seq, colors, cols, rows, cols2, rows2) {
    const len = 10 + colors.length;
    const buf = Buffer.alloc(len);
    buf.write('RB', 0, 'latin1');
    buf[2] = len; buf[3] = seq; buf[4] = ACTION.SYNC_FRAME;
    buf[5] = cols; buf[6] = rows; buf[7] = cols2; buf[8] = rows2;
    for (let i = 0; i < colors.length; i++) buf[9 + i] = colors[i];
    return finish(buf);
  },

  autoOff(seq, enabled, minutes) {
    const buf = Buffer.alloc(8);
    buf.write('RB', 0, 'latin1');
    buf[2] = 8; buf[3] = seq; buf[4] = ACTION.AUTO_OFF; buf[5] = enabled; buf[6] = minutes;
    return finish(buf);
  },

  switchStatus: (seq, mac, on) => macCommand(seq, mac, CMD.SWITCH, on),
  color: (seq, mac, r, g, b) => macCommand(seq, mac, CMD.COLOR, r, g, b),
  syncStatus: (seq, mac, on) => macCommand(seq, mac, CMD.SYNC_STATUS, on),
  effect: (seq, mac, type, index) => macCommand(seq, mac, type === 3 ? CMD.RHYTHM_EFFECT : CMD.EFFECT, index),
  brightness: (seq, mac, v) => macCommand(seq, mac, CMD.BRIGHTNESS, v < 5 ? 5 : v),
  speed: (seq, mac, v) => macCommand(seq, mac, CMD.SPEED, clamp(v, 5, 100)),
  sensitivity: (seq, mac, v) => macCommand(seq, mac, CMD.SENSITIVITY, clamp(v, 5, 100)),
  openUrl: (seq, mac, v) => macCommand(seq, mac, CMD.OPEN_URL, v),
  ledQuantity: (seq, mac, n) => macCommand(seq, mac, CMD.LED_QUANTITY, (n >> 8) & 0xff, n & 0xff),
  lineSequence: (seq, mac, a, b) => macCommand(seq, mac, CMD.LINE_SEQUENCE, a, b),
  location: (seq, mac, v) => macCommand(seq, mac, CMD.LOCATION, v),
  edgeNumber: (seq, mac, v) => macCommand(seq, mac, CMD.EDGE_NUMBER, v),
  powerDirection: (seq, mac, v) => macCommand(seq, mac, CMD.POWER_DIRECTION, v),
  white: (seq, mac, mode, v) => macCommand(seq, mac, CMD.WHITE, mode, v),

  // Respuesta a READ_INFO del adaptador BLE.
  parseInfo(buf) {
    return {
      id: buf.subarray(15, 19).toString('hex'),
      mac: Array.from(buf.subarray(6, 12)),
      uuid: buf.subarray(6, 12).toString('hex'),
      version: [buf[12], buf[13], buf[14]].join('.'),
      displaySize: buf[8],
      lampsAmount: buf[20],
      location: fromBleLocation(buf[21]),
      edgeNumber: buf[22],
      installationMethod: buf[23],
      wireMap: fromBleWireMap(buf[24]),
      whiteColorDriver: buf[30],
    };
  },

  // Lista de hijos del dongle: registros de 28 bytes a partir del byte 10.
  parseDongleChildren(buf) {
    if (!buf || buf.length < 12) return [];
    const total = buf.readUInt16BE(2);
    const body = buf.subarray(10, total - 1);
    if (body.length % 28 !== 0) return [];
    const out = [];
    for (let off = 0; off < body.length; off += 28) {
      const r = body.subarray(off, off + 28);
      const mac = Array.from(r.subarray(0, 6));
      out.push({
        mac,
        uuid: r.subarray(0, 6).toString('hex'),
        version: [r[6], r[7], r[8]].join('.'),
        id: r.subarray(9, 13).toString('hex'),
        displaySize: 0,
        lampsAmount: r[14],
        location: fromBleLocation(r[15]),
        edgeNumber: r[16],
        installationMethod: r[17],
        wireMap: fromBleWireMap(r[18]),
        whiteColorDriver: r[24],
      });
    }
    return out;
  },

  toBleLocation,
};

// La ubicación del firmware BLE usa otra numeración que la app.
function fromBleLocation(v) {
  return { 0: 1, 1: 2, 2: 3, 3: 4, 4: 5, 5: 7, 6: 6 }[v] ?? 0;
}
function toBleLocation(v) {
  return { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 6, 7: 5 }[v] ?? 0;
}
function fromBleWireMap(v) {
  return ['RGB', 'RBG', 'GRB', 'GBR', 'BRG', 'BGR'][v] || 'RGB';
}
