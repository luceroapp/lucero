// Protocolo de teclado (145f:0339) y mouse (145f:0377).
// No probado con hardware real: es una traducción directa del código de SyncLight.
//
// Paquete "SC": 'S''C' largo seq acción datos... CRC16(BE)
// El CRC es un CRC-16 reflejado con polinomio 0x5343, valor inicial 0.

const ACTION = {
  READ_UUID: 0x80,
  READ_ACTIVATION: 0x82,
  LIGHT_EFFECT: 0x83,
  SINGLE_COLOR: 0xfd,
};

function crc16(buf, length) {
  let crc = 0;
  for (let i = 0; i < length; i++) {
    let byte = buf[i];
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >> 1) ^ ((crc ^ byte) & 1 ? 0x5343 : 0);
      byte >>= 1;
    }
  }
  return crc;
}

function sc(seq, action, data = []) {
  const len = 7 + data.length;
  const buf = Buffer.alloc(len);
  buf.write('SC', 0, 'latin1');
  buf[2] = len;
  buf[3] = seq;
  buf[4] = action;
  for (let i = 0; i < data.length; i++) buf[5 + i] = data[i];
  buf.writeUInt16BE(crc16(buf, len - 2), len - 2);
  return buf;
}

module.exports = {
  ACTION,
  crc16,

  readUuid: (seq) => sc(seq, ACTION.READ_UUID),
  readActivation: (seq) => sc(seq, ACTION.READ_ACTIVATION),
  turnOff: (seq) => sc(seq, ACTION.LIGHT_EFFECT, [0, 0, 255, 255]),
  turnOn: (seq) => sc(seq, ACTION.LIGHT_EFFECT, [0, 1, 255, 255]),
  color: (seq, r, g, b) => sc(seq, ACTION.LIGHT_EFFECT, [1, r, g, b]),
  brightness: (seq, v) => sc(seq, ACTION.LIGHT_EFFECT, [2, v, 255, 255]),
  effect: (seq, index) => sc(seq, ACTION.LIGHT_EFFECT, [3, index, 255, 255]),
  singleColor: (seq, r, g, b) => sc(seq, ACTION.SINGLE_COLOR, [r, g, b]),

  // Pone el teclado en modo "colores por tecla" (sin secuencia ni CRC).
  syncMode() {
    return Buffer.from([0x55, 0xdc, 0, 0, 0, 0, 0, 0, 0]);
  },

  // Hasta 14 colores por página. colors: [[r,g,b], ...]
  keyColors(colors, page) {
    const buf = Buffer.alloc(64);
    buf[0] = 0x55;
    buf[1] = 0xdd;
    buf[4] = 4 * colors.length;
    buf.writeUInt16LE(page, 5);
    colors.forEach(([r, g, b], i) => {
      buf[8 + 4 * i] = r;
      buf[9 + 4 * i] = g;
      buf[10 + 4 * i] = b;
      buf[11 + 4 * i] = 255;
    });
    return buf;
  },
};
