// Genera assets/icon.png (un "lucero": estrella brillante sobre fondo oscuro) sin dependencias.
// Uso: node tools/make-icon.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SIZE = 256;
const px = Buffer.alloc(SIZE * SIZE * 4);

for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const nx = (x + 0.5) / SIZE * 2 - 1;
    const ny = (y + 0.5) / SIZE * 2 - 1;
    const r = Math.hypot(nx, ny);
    const ang = Math.atan2(ny, nx);
    // Fondo redondeado
    const corner = Math.max(Math.abs(nx), Math.abs(ny));
    const rounded = Math.hypot(Math.max(Math.abs(nx) - 0.72, 0), Math.max(Math.abs(ny) - 0.72, 0));
    const inside = corner < 0.72 || rounded < 0.26;
    // Estrella de 4 puntas + halo
    const star = Math.pow(Math.abs(Math.cos(2 * ang)), 18) * Math.max(0, 1 - r / 0.82);
    const core = Math.exp(-r * r * 30);
    const halo = Math.exp(-r * r * 4) * 0.55;
    const glow = Math.min(1, star * 1.6 + core + halo);
    // Gradiente cálido -> violeta
    const t = (nx + ny + 2) / 4;
    const bg = [Math.round(14 + 20 * t), Math.round(12 + 6 * t), Math.round(30 + 26 * t)];
    const hot = [255, Math.round(205 + 40 * (1 - t)), Math.round(120 + 120 * core)];
    const i = (y * SIZE + x) * 4;
    px[i] = Math.round(bg[0] + (hot[0] - bg[0]) * glow);
    px[i + 1] = Math.round(bg[1] + (hot[1] - bg[1]) * glow);
    px[i + 2] = Math.round(bg[2] + (hot[2] - bg[2]) * glow);
    px[i + 3] = inside ? 255 : 0;
  }
}

function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bits
ihdr[9] = 6; // RGBA
const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
for (let y = 0; y < SIZE; y++) px.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
const out = path.join(__dirname, '..', 'assets', 'icon.png');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, png);
console.log('icono:', out, png.length, 'bytes');

// .ico (para accesos directos de Windows): un solo ícono de 256x256 con el PNG adentro.
const ico = Buffer.alloc(22);
ico.writeUInt16LE(0, 0);
ico.writeUInt16LE(1, 2); // tipo: ícono
ico.writeUInt16LE(1, 4); // cantidad
ico[6] = 0; // ancho 256
ico[7] = 0; // alto 256
ico.writeUInt16LE(1, 10); // planos
ico.writeUInt16LE(32, 12); // bits por pixel
ico.writeUInt32LE(png.length, 14);
ico.writeUInt32LE(22, 18);
const icoOut = path.join(__dirname, '..', 'assets', 'icon.ico');
fs.writeFileSync(icoOut, Buffer.concat([ico, png]));
console.log('icono:', icoOut);
