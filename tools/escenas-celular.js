// Lee la grabación Bluetooth de un celular Android (btsnoop_hci.log) y lista lo que la app
// Lotus Lamp X les mandó a las luces MELK. Sólo lee archivos: no se conecta a nada.
// Cómo hacer la grabación y usar esto: docs/PRUEBA_CELULAR.md.
//
//   node tools/escenas-celular.js marcar marcas.txt
//   node tools/escenas-celular.js leer btsnoop_hci.log --marcas marcas.txt
//
// La grabación trae todo el Bluetooth del celular. De lo que no es una luz MELK no se muestra
// ni el contenido, ni el nombre, ni la dirección: sólo cuántas conexiones se ignoraron.
const fs = require('fs');
const melk = require('../src/main/devices/protocol/melk');

const hex = (buf) => Buffer.from(buf).toString('hex').replace(/(..)(?=.)/g, '$1 ');
const hex2 = (n) => `0x${n.toString(16).padStart(2, '0')}`;
const hex4 = (n) => `0x${n.toString(16).padStart(4, '0')}`;
const pad = (n, size = 2) => String(n).padStart(size, '0');

// --- Significado de los comandos ---

const CONFIRMED = 'confirmado'; // probado con la MELK-OT21 (docs/PROTOCOLO.md)
const DOCUMENTED = 'sin confirmar'; // sale de otras fuentes (docs/FUNCIONES_MELK.md)

const DAYS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

function describeClock([h, m, s, day]) {
  if (h > 23 || m > 59 || s > 59 || day > 6) return null;
  return `Poner en hora: ${pad(h)}:${pad(m)}:${pad(s)}, ${DAYS[(day + 6) % 7]}`;
}

function describeSchedule([h, m, s, action, mask]) {
  if (h > 23 || m > 59 || s > 59 || action > 1) return null;
  const days = DAYS.filter((_, i) => mask & (1 << i)).join(', ') || 'ningún día';
  return `Horario: ${action ? 'apagar' : 'prender'} ${pad(h)}:${pad(m)}:${pad(s)}, ${days}, ${mask & 0x80 ? 'activo' : 'inactivo'}`;
}

// En cada patrón, ".." es un dato que cambia; "*" al final acepta cualquier resto.
// describe() devuelve null si los datos no tienen sentido: el comando queda como desconocido.
const COMMANDS = [
  [hex(melk.handshake()[0]), CONFIRMED, () => 'Saludo (1 de 2)'],
  [hex(melk.handshake()[1]), CONFIRMED, () => 'Saludo (2 de 2)'],
  [hex(melk.powerOn()), CONFIRMED, () => 'Prender'],
  [hex(melk.powerOff()), CONFIRMED, () => 'Apagar'],
  ['7e 00 05 03 .. .. .. 00 ef', CONFIRMED, (d) => `Color: rojo ${d[0]}, verde ${d[1]}, azul ${d[2]}`],
  ['7e 04 01 .. 01 ff ff 00 ef', CONFIRMED, ([v]) => `Brillo: ${v}`],
  ['7e 05 03 .. 06 ff ff 00 ef', DOCUMENTED, ([n]) => `Efecto de fábrica número ${n} (${hex2(n)})`],
  ['7e 04 02 .. ff ff ff 00 ef', DOCUMENTED, ([v]) => `Velocidad del efecto: ${v}`],
  ['7e 05 31 .. 07 ff ff 01 ef', DOCUMENTED, ([n]) => `Escena número ${n} (${hex2(n)})`],
  ['7e 04 07 01 ff ff ff 00 ef', DOCUMENTED, () => 'Prender el micrófono de la luz'],
  ['7e 04 06 .. *', DOCUMENTED, ([v]) => `Sensibilidad del micrófono: ${v}`],
  ['7e 05 03 .. 04 ff ff 00 ef', DOCUMENTED, ([n]) => `Estilo del micrófono (${hex2(n)})`],
  ['7e 07 83 .. .. .. .. ff ef', DOCUMENTED, describeClock],
  ['7e 08 82 .. .. .. .. .. ef', DOCUMENTED, describeSchedule],
  ['7e 07 76 *', DOCUMENTED, () => 'Temporizador (no se sabe cómo leer los datos)'],
  ['7e 06 81 .. .. .. ff 00 ef', DOCUMENTED, (d) => `Orden de colores: ${d.join(', ')}`],
  ['7e 06 05 02 .. .. ff 08 ef', DOCUMENTED, ([w, c]) => `Blanco: cálido ${w}, frío ${c}`],
].map(([pattern, status, describe]) => ({ bytes: pattern.split(' '), status, describe }));

// Datos variables del comando si coincide con el patrón; si no, null.
function matchCommand(bytes, value) {
  const open = bytes[bytes.length - 1] === '*';
  const fixed = open ? bytes.slice(0, -1) : bytes;
  if (value.length < fixed.length || (!open && value.length !== fixed.length)) return null;
  const data = [];
  for (let i = 0; i < fixed.length; i += 1) {
    if (fixed[i] === '..') data.push(value[i]);
    else if (parseInt(fixed[i], 16) !== value[i]) return null;
  }
  return data;
}

// -> { text, status }, o null si no se conoce.
function describeCommand(value) {
  for (const { bytes, status, describe } of COMMANDS) {
    const data = matchCommand(bytes, value);
    const text = data && describe(data);
    if (text) return { text, status };
  }
  return null;
}

// --- Archivo btsnoop ---

const HEADER = 16;
const RECORD = 24;
const DATALINK_H4 = 1002; // el que usa Android
const EPOCH_DELTA = 0x00dcddb30f2f8000n; // microsegundos entre el año 0 y 1970

// -> { packets: [{ time (ms), received, truncated, data }], incomplete }
function readBtsnoop(file) {
  if (file.length < HEADER || file.toString('latin1', 0, 8) !== 'btsnoop\0') {
    throw new Error('No es una grabación btsnoop (¿es el .zip entero en vez de btsnoop_hci.log?)');
  }
  const version = file.readUInt32BE(8);
  const datalink = file.readUInt32BE(12);
  if (version !== 1 || datalink !== DATALINK_H4) {
    throw new Error(`Formato btsnoop no soportado (versión ${version}, tipo ${datalink}); se esperaba el de Android`);
  }
  const packets = [];
  let pos = HEADER;
  while (pos + RECORD <= file.length) {
    const original = file.readUInt32BE(pos);
    const included = file.readUInt32BE(pos + 4);
    const start = pos + RECORD;
    if (start + included > file.length) break;
    packets.push({
      time: Number(file.readBigInt64BE(pos + 16) - EPOCH_DELTA) / 1000,
      received: (file.readUInt32BE(pos + 8) & 1) === 1,
      truncated: included < original,
      data: file.subarray(start, start + included),
    });
    pos = start + included;
  }
  return { packets, incomplete: pos !== file.length };
}

// --- Bluetooth: de paquetes HCI a escrituras en cada conexión ---

const H4 = { COMMAND: 1, ACL: 2, EVENT: 4 };
const CID_ATT = 4;
const FFF3 = parseInt(melk.WRITE, 16);

const addressAt = (buf, pos) => [...buf.subarray(pos, pos + 6)].reverse().map((b) => pad(b.toString(16))).join(':');

// Nombre dentro de un anuncio (tipos 8 y 9), sólo si es de una luz MELK.
function melkName(ad) {
  for (let pos = 0; pos + 1 < ad.length && ad[pos] > 0; pos += ad[pos] + 1) {
    if (ad[pos + 1] !== 8 && ad[pos + 1] !== 9) continue;
    const name = ad.toString('utf8', pos + 2, pos + 1 + ad[pos]).replace(/[^\x20-\x7e]/g, '').trim();
    if (melk.NAME_PATTERN.test(name)) return name;
  }
  return null;
}

class Capture {
  constructor() {
    this.names = new Map(); // dirección -> nombre, sólo luces MELK
    this.uuids = new Map(); // dirección -> Map(handle ATT -> UUID corto)
    this.connections = [];
    this.active = new Map(); // handle HCI -> conexión
    this.truncated = 0;
  }

  add({ time, received, truncated, data }) {
    if (truncated) this.truncated += 1;
    if (data[0] === H4.ACL) this.acl(data.subarray(1), time, received, truncated);
    else if (truncated) return;
    else if (data[0] === H4.EVENT) this.event(data.subarray(1));
    // Reinicio del Bluetooth: se cortan todas las conexiones.
    else if (data[0] === H4.COMMAND && data.length >= 3 && data.readUInt16LE(1) === 0x0c03) this.active.clear();
  }

  connect(handle, address, classic = false) {
    const conn = {
      handle, address, classic, writes: [], lost: 0, partial: [null, null], prepared: [], asking: 0,
      chars: (address && this.uuids.get(address)) || new Map(),
    };
    if (address) this.uuids.set(address, conn.chars);
    this.connections.push(conn);
    this.active.set(handle, conn);
    return conn;
  }

  event(buf) {
    const p = buf.subarray(2);
    if (p.length < 4) return;
    if (buf[0] === 0x05) {
      if (p[0] === 0) this.active.delete(p.readUInt16LE(1) & 0xfff);
    } else if (buf[0] === 0x03) {
      if (p[0] === 0) this.connect(p.readUInt16LE(1) & 0xfff, null, true); // Bluetooth clásico (auriculares, etc.)
    } else if (buf[0] === 0x3e) {
      this.leEvent(p);
    }
  }

  leEvent(p) {
    if (p[0] === 0x01 || p[0] === 0x0a || p[0] === 0x29) {
      if (p.length >= 12 && p[1] === 0) this.connect(p.readUInt16LE(2) & 0xfff, addressAt(p, 6));
      return;
    }
    // Anuncios: comunes y extendidos. [largo del encabezado, dónde está la dirección, bytes al final]
    const layout = { 0x02: [9, 2, 1], 0x0d: [24, 3, 0] }[p[0]];
    if (!layout) return;
    const [head, addressPos, tail] = layout;
    let pos = 2;
    for (let i = 0; i < p[1] && pos + head <= p.length; i += 1) {
      const end = pos + head + p[pos + head - 1];
      const name = melkName(p.subarray(pos + head, end));
      if (name) this.names.set(addressAt(p, pos + addressPos), name);
      pos = end + tail;
    }
  }

  // Un mensaje puede venir partido en varios paquetes ACL: se junta por conexión y sentido.
  acl(buf, time, received, truncated) {
    if (buf.length < 4) return;
    const word = buf.readUInt16LE(0);
    const handle = word & 0xfff;
    const conn = this.active.get(handle) || this.connect(handle, null);
    if (conn.classic) return;
    const side = received ? 1 : 0;
    const continues = ((word >> 12) & 3) === 1;
    let part = conn.partial[side];
    if (part && !continues) conn.lost += 1; // empezó otro sin terminar el anterior
    conn.partial[side] = null;
    if (truncated || (continues && !part)) {
      conn.lost += 1;
      return;
    }
    const body = buf.subarray(4, 4 + buf.readUInt16LE(2));
    part = continues ? { time: part.time, data: Buffer.concat([part.data, body]) } : { time, data: body };
    const { data } = part;
    if (data.length < 4 || data.length < 4 + data.readUInt16LE(0)) {
      conn.partial[side] = part;
      return;
    }
    if (data.readUInt16LE(2) !== CID_ATT) return;
    const att = data.subarray(4, 4 + data.readUInt16LE(0));
    if (att.length) this.att(conn, att, part.time, received);
  }

  att(conn, att, time, received) {
    const op = att[0];
    if (received) {
      if (op === 0x09 && conn.asking === 0x2803) this.characteristics(conn, att);
      return;
    }
    const write = (handle, value) => conn.writes.push({ time, handle, value: Buffer.from(value) });
    if (op === 0x08) {
      conn.asking = att.length === 7 ? att.readUInt16LE(5) : 0;
    } else if ((op === 0x52 || op === 0x12) && att.length >= 3) {
      write(att.readUInt16LE(1), att.subarray(3)); // sin y con respuesta
    } else if (op === 0xd2 && att.length >= 15) {
      write(att.readUInt16LE(1), att.subarray(3, -12)); // firmada
    } else if (op === 0x16 && att.length >= 5) {
      conn.prepared.push({ handle: att.readUInt16LE(1), data: att.subarray(5) }); // larga, por partes
    } else if (op === 0x18) {
      const values = new Map();
      for (const { handle, data } of conn.prepared) values.set(handle, [...(values.get(handle) || []), data]);
      if (att[1] === 1) for (const [handle, parts] of values) write(handle, Buffer.concat(parts));
      conn.prepared = [];
    }
  }

  // Respuesta con la lista de características: handle, propiedades, handle del valor, UUID.
  characteristics(conn, att) {
    const size = att[1];
    if (size !== 7 && size !== 21) return;
    for (let pos = 2; pos + size <= att.length; pos += size) {
      conn.chars.set(att.readUInt16LE(pos + 3), att.readUInt16LE(size === 7 ? pos + 5 : pos + 17));
    }
  }
}

// ¿Habla como una luz MELK, aunque no se sepa el nombre? Sirve sólo para sugerir --luz.
const looksLikeMelk = (conn) => conn.writes.some(({ value }) => {
  const known = describeCommand(value);
  return known && value.length === 9;
});

const connectionId = (conn) => conn.address || hex4(conn.handle);

// files: [Buffer]. lights: direcciones o conexiones elegidas a mano con --luz.
function analyze(files, lights = []) {
  const parsed = files.map(readBtsnoop).filter((f) => f.packets.length);
  // Android parte las grabaciones largas en dos archivos: se leen en orden, como si fuera uno solo.
  parsed.sort((a, b) => a.packets[0].time - b.packets[0].time);
  const capture = new Capture();
  for (const { packets } of parsed) for (const packet of packets) capture.add(packet);

  const wanted = lights.map((l) => l.toLowerCase().replace(/-/g, ':'));
  const isLight = (c) => !c.classic && (capture.names.has(c.address) || wanted.includes(connectionId(c)));
  const chosen = capture.connections.filter(isLight);
  const others = capture.connections.filter((c) => !isLight(c));
  const writes = chosen.flatMap((conn) => conn.writes.map(({ time, handle, value }) => {
    const uuid = conn.chars.get(handle);
    return {
      time,
      light: capture.names.get(conn.address) || connectionId(conn),
      value,
      // Sólo si se sabe que no es la característica de los comandos.
      other: uuid === undefined || uuid === FFF3 ? null : hex4(uuid),
      known: describeCommand(value),
    };
  }));
  writes.sort((a, b) => a.time - b.time);
  return {
    writes,
    lights: [...new Set(chosen.map((c) => capture.names.get(c.address) || connectionId(c)))],
    ignored: others.length,
    candidates: [...new Set(others.filter((c) => !c.classic && looksLikeMelk(c)).map(connectionId))],
    lost: chosen.reduce((sum, c) => sum + c.lost, 0),
    truncated: capture.truncated,
    incomplete: parsed.some((f) => f.incomplete),
  };
}

// --- Marcas: a qué hora se tocó cada cosa ---

const dateText = (t) => `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
const timeText = (t) => `${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}.${pad(t.getMilliseconds(), 3)}`;

// Líneas "[AAAA-MM-DD ]HH:MM:SS[.mmm] nombre". Sin fecha, se usa el día más cercano a la grabación.
function parseMarks(text, reference, offsetSeconds = 0) {
  const marks = [];
  text.replace(/^\uFEFF/, '').split(/\r?\n/).forEach((line, i) => {
    if (!line.trim() || line.trim().startsWith('#')) return;
    const m = /^\s*(?:(\d{4})-(\d\d)-(\d\d)[ T])?(\d{1,2}):(\d\d):(\d\d)(?:[.,](\d{1,3}))?\s+(.+?)\s*$/.exec(line);
    if (!m || m[4] > 23 || m[5] > 59 || m[6] > 59) {
      throw new Error(`Marcas, línea ${i + 1}: se esperaba "HH:MM:SS nombre"`);
    }
    const clock = [Number(m[4]), Number(m[5]), Number(m[6]), Number((m[7] || '').padEnd(3, '0'))];
    let time;
    if (m[1]) {
      time = new Date(Number(m[1]), m[2] - 1, Number(m[3]), ...clock).getTime();
    } else {
      const day = new Date(reference);
      time = [-1, 0, 1]
        .map((d) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + d, ...clock).getTime())
        .reduce((a, b) => (Math.abs(b - reference) < Math.abs(a - reference) ? b : a));
    }
    marks.push({ time: time + offsetSeconds * 1000, name: m[8] });
  });
  return marks.sort((a, b) => a.time - b.time);
}

// Cada comando va con la última marca anterior a él.
function groupByMark(writes, marks) {
  const groups = [{ mark: null, writes: [] }, ...marks.map((mark) => ({ mark, writes: [] }))];
  let current = 0;
  for (const write of writes) {
    while (current + 1 < groups.length && groups[current + 1].mark.time <= write.time) current += 1;
    groups[current].writes.push(write);
  }
  return groups.filter((g) => g.mark || g.writes.length);
}

// --- Texto ---

function meaning({ value, known, other }) {
  if (other) return `Escritura en ${other}, que no es la característica de los comandos`;
  if (known) return `${known.text} [${known.status}]`;
  if (value.length === 2 && value[0] <= 3 && value[1] === 0) return 'DESCONOCIDO (puede ser la app pidiendo avisos, no un comando)';
  return '*** DESCONOCIDO ***';
}

function report(result, marks = []) {
  const out = [];
  if (!result.lights.length) {
    out.push('No se encontró ninguna luz MELK en la grabación.');
  } else {
    out.push(`Luces: ${result.lights.join(', ')}`);
    out.push(`Comandos: ${result.writes.length}`);
  }
  if (result.ignored) out.push(`Conexiones ignoradas (no se muestra nada de ellas): ${result.ignored}`);
  for (const id of result.candidates) {
    out.push(`Hay una conexión sin nombre que manda comandos como los de una luz MELK. Si es la luz, agregá: --luz ${id}`);
  }
  if (result.lost) out.push(`ATENCIÓN: ${result.lost} mensajes de las luces quedaron cortados y pueden faltar comandos.`);
  if (result.truncated) {
    out.push(`ATENCIÓN: hay ${result.truncated} paquetes recortados. El registro HCI no estaba completo: revisá la opción del celular y repetí la prueba.`);
  }
  if (result.incomplete) out.push('Aviso: el archivo termina a la mitad de un paquete; se leyó hasta ahí.');
  if (!result.lights.length) return out.join('\n');

  const width = Math.max(...result.lights.map((l) => l.length));
  const bytesWidth = Math.min(47, Math.max(0, ...result.writes.map((w) => w.value.length * 3 - 1)));
  let day = null;
  for (const { mark, writes } of groupByMark(result.writes, marks)) {
    out.push('');
    if (mark) out.push(`== ${timeText(new Date(mark.time))}  ${mark.name}`);
    else if (marks.length) out.push('== Antes de la primera marca');
    if (!writes.length) out.push('  (la app no mandó nada)');
    for (const write of writes) {
      const at = new Date(write.time);
      if (dateText(at) !== day) {
        day = dateText(at);
        out.push(`  ${day}`);
      }
      const delay = mark ? `  ${`+${((write.time - mark.time) / 1000).toFixed(1)} s`.padStart(8)}` : '';
      out.push(`  ${timeText(at)}${delay}  ${write.light.padEnd(width)}  ${hex(write.value).padEnd(bytesWidth)}  ${meaning(write)}`);
    }
  }

  const unknown = new Map();
  for (const { value, known, other } of result.writes) {
    if (!known && !other) unknown.set(hex(value), (unknown.get(hex(value)) || 0) + 1);
  }
  out.push('', `Comandos desconocidos distintos: ${unknown.size}`);
  for (const [bytes, count] of unknown) out.push(`  ${bytes}  (${count} ${count === 1 ? 'vez' : 'veces'})`);
  return out.join('\n');
}

// --- Línea de comandos ---

const USAGE = `Uso:
  node tools/escenas-celular.js marcar <marcas.txt>
      Anota la hora de cada cosa que se toca. Escribí el nombre y apretá Enter justo ANTES de tocarla.
  node tools/escenas-celular.js leer <btsnoop_hci.log> [más archivos] [opciones]
      --marcas <marcas.txt>   agrupa los comandos según lo que se tocó
      --desfase <segundos>    corre las marcas, si el reloj de la compu y el del celular no coinciden
      --luz <dirección>       toma esa conexión como una luz, aunque no se sepa el nombre`;

function parseArgs(args) {
  const opts = { files: [], lights: [], marks: null, offset: 0 };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (!arg.startsWith('--')) {
      opts.files.push(arg);
      continue;
    }
    i += 1;
    if (args[i] === undefined) throw new Error(`Falta el valor de ${arg}`);
    if (arg === '--marcas') opts.marks = args[i];
    else if (arg === '--luz') opts.lights.push(args[i]);
    else if (arg === '--desfase') opts.offset = Number(args[i].replace(',', '.'));
    else throw new Error(`Opción desconocida: ${arg}`);
  }
  if (!Number.isFinite(opts.offset)) throw new Error('--desfase tiene que ser un número de segundos');
  return opts;
}

function mark(file) {
  const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
  console.log(`Las marcas se agregan a ${file}. Escribí el nombre tal como figura en la app y apretá Enter justo antes de tocarlo.`);
  console.log('Para terminar: Ctrl+C.');
  rl.setPrompt('> ');
  rl.prompt();
  rl.on('line', (line) => {
    const now = new Date();
    if (line.trim()) {
      fs.appendFileSync(file, `${dateText(now)} ${timeText(now)} ${line.trim()}\n`);
      console.log(`  ${timeText(now)}  anotado, ya podés tocarlo`);
    }
    rl.prompt();
  });
}

function main([action, ...args]) {
  if (action === 'marcar' && args.length === 1) return mark(args[0]);
  if (action !== 'leer' || !args.length) {
    console.log(USAGE);
    return undefined;
  }
  const opts = parseArgs(args);
  if (!opts.files.length) throw new Error('Falta el archivo de la grabación');
  const result = analyze(opts.files.map((f) => fs.readFileSync(f)), opts.lights);
  const reference = result.writes.length ? result.writes[0].time : Date.now();
  const marks = opts.marks ? parseMarks(fs.readFileSync(opts.marks, 'utf8'), reference, opts.offset) : [];
  console.log(report(result, marks));
  return undefined;
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exitCode = 1;
  }
}

module.exports = { analyze, describeCommand, groupByMark, parseMarks, readBtsnoop, report };
