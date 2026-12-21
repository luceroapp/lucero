// Pruebas del lector de grabaciones Bluetooth del celular. Las grabaciones se arman acá a mano,
// paquete por paquete: todavía no hay ninguna de un celular real.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const melk = require('../src/main/devices/protocol/melk');
const { analyze, describeCommand, groupByMark, parseMarks, report } = require('../tools/escenas-celular');

const START = new Date(2026, 0, 15, 20, 0, 0).getTime();
const LIGHT = 'aa:bb:cc:dd:ee:69';
const OTHER = '11:22:33:44:55:66';
const SCENE = '7e053105' + '07ffff01ef';
const UNKNOWN = '7e0999010203' + '0400ef';

const bytes = (h) => Buffer.from(h, 'hex');
const u16 = (n) => [n & 0xff, n >> 8];
const mac = (address) => address.split(':').reverse().map((b) => parseInt(b, 16));

// Cada paquete: { s: segundos desde el arranque, received, data, cut: bytes que Android recortó }
function btsnoop(packets, datalink = 1002) {
  const header = Buffer.alloc(16);
  header.write('btsnoop\0', 'latin1');
  header.writeUInt32BE(1, 8);
  header.writeUInt32BE(datalink, 12);
  return Buffer.concat([header, ...packets.flatMap(({ s = 0, received = false, data, cut = 0 }) => {
    const record = Buffer.alloc(24);
    record.writeUInt32BE(data.length, 0);
    record.writeUInt32BE(data.length - cut, 4);
    record.writeUInt32BE(received ? 1 : 0, 8);
    record.writeBigInt64BE(BigInt(START + s * 1000) * 1000n + 0x00dcddb30f2f8000n, 16);
    return [record, data.subarray(0, data.length - cut)];
  })]);
}

const event = (code, params) => ({ received: true, data: Buffer.from([4, code, params.length, ...params]) });
const localName = (name) => [name.length + 1, 9, ...Buffer.from(name)];
function advert(address, name) {
  const ad = [2, 1, 6, ...localName(name)];
  return event(0x3e, [2, 1, 0, 0, ...mac(address), ad.length, ...ad, 0xc0]);
}
function extendedAdvert(address, name) {
  const ad = localName(name);
  return event(0x3e, [0x0d, 1, 0x13, 0, 0, ...mac(address), 1, 0, 0xff, 0x7f, 0xc0, 0, 0, 0, ...Array(6).fill(0), ad.length, ...ad]);
}
const connect = (handle, address, sub = 1) => event(0x3e, [sub, 0, ...u16(handle), 0, 0, ...mac(address), ...Array(sub === 1 ? 7 : 19).fill(0)]);
const connectClassic = (handle) => event(0x03, [0, ...u16(handle), ...mac(OTHER), 1, 0]);
const disconnect = (handle) => event(0x05, [0, ...u16(handle), 0x13]);

const l2cap = (payload, cid = 4) => Buffer.from([...u16(payload.length), ...u16(cid), ...payload]);
const acl = (handle, pb, body, s, extra) => ({ s, data: Buffer.from([2, ...u16(handle | (pb << 12)), ...u16(body.length), ...body]), ...extra });
const att = (handle, payload, s, extra) => acl(handle, 0, l2cap(payload), s, extra);
const write = (handle, value, s, char = 9) => att(handle, [0x52, ...u16(char), ...bytes(value)], s);

const values = (result) => result.writes.map((w) => w.value.toString('hex'));
const session = (...packets) => btsnoop([advert(LIGHT, 'MELK-OT21   69'), connect(0x40, LIGHT), ...packets]);

test('celular: lista las escrituras a la luz con hora, bytes y significado', () => {
  const result = analyze([session(write(0x40, melk.color(1, 2, 3).toString('hex'), 1.25))]);
  assert.deepStrictEqual(result.lights, ['MELK-OT21   69']);
  assert.strictEqual(result.writes[0].time, START + 1250);
  assert.deepStrictEqual(values(result), ['7e0005030102' + '0300ef']);
  assert.match(report(result), /20:00:01\.250 .*7e 00 05 03 01 02 03 00 ef {2}Color: rojo 1, verde 2, azul 3 \[confirmado\]/);
});

test('celular: junta los comandos partidos en varios paquetes, aunque se crucen con otros', () => {
  const msg = l2cap([0x52, 9, 0, ...bytes(SCENE)]);
  const reply = l2cap([0x1b, 12, 0, 1, 2]);
  const result = analyze([session(
    connect(0x41, OTHER),
    acl(0x40, 0, msg.subarray(0, 3), 1), // cortado en medio del encabezado L2CAP
    acl(0x41, 0, l2cap([0x52, 9, 0, 0xaa]), 1.1),
    acl(0x40, 2, reply, 1.2, { received: true }),
    acl(0x40, 1, msg.subarray(3, 10), 1.3),
    acl(0x40, 1, msg.subarray(10), 1.4),
  )]);
  assert.deepStrictEqual(values(result), [SCENE]);
  assert.strictEqual(result.writes[0].time, START + 1000);
  assert.strictEqual(result.lost, 0);
});

test('celular: escrituras con respuesta y largas por partes', () => {
  const result = analyze([session(
    att(0x40, [0x12, 9, 0, ...bytes(SCENE)], 1),
    att(0x40, [0x16, 9, 0, 0, 0, 0x7e, 0x01], 2),
    att(0x40, [0x16, 9, 0, 2, 0, 0x02, 0xef], 2.1),
    att(0x40, [0x18, 1], 2.2),
    att(0x40, [0x16, 9, 0, 0, 0, 0x55], 3),
    att(0x40, [0x18, 0], 3.1), // cancelada
  )]);
  assert.deepStrictEqual(values(result), [SCENE, '7e0102ef']);
});

test('celular: del tráfico ajeno no sale ni contenido, ni nombre, ni dirección', () => {
  const secret = 'deadbeefcafe';
  const result = analyze([btsnoop([
    advert(OTHER, 'Reloj de Ana'),
    advert(LIGHT, 'MELK-OT21   69'),
    connect(0x41, OTHER),
    connect(0x40, LIGHT),
    connectClassic(0x42),
    write(0x41, secret, 1),
    write(0x42, secret, 1),
    write(0x43, secret, 1), // conexión anterior a la grabación
    write(0x40, SCENE, 2),
    att(0x40, [0x1b, 9, 0, ...bytes(secret)], 3, { received: true }),
  ])]);
  assert.deepStrictEqual(values(result), [SCENE]);
  assert.strictEqual(result.ignored, 3);
  const text = report(result) + JSON.stringify(result);
  assert.doesNotMatch(text, /de ?ad ?be ?ef|Ana|11:22:33/);
});

test('celular: un número de conexión reusado por otro dispositivo no se toma como la luz', () => {
  const result = analyze([session(
    write(0x40, SCENE, 1),
    disconnect(0x40),
    write(0x40, 'aa01', 2),
    connect(0x40, OTHER, 0x0a),
    write(0x40, 'aa02', 3),
    connectClassic(0x40),
    write(0x40, 'aa03', 4),
    connect(0x40, LIGHT, 0x29),
    write(0x40, UNKNOWN, 5),
  )]);
  assert.deepStrictEqual(values(result), [SCENE, UNKNOWN]);
});

test('celular: el nombre puede llegar después de conectar y en un anuncio extendido', () => {
  const result = analyze([btsnoop([connect(0x40, LIGHT), write(0x40, SCENE, 1), extendedAdvert(LIGHT, 'MELK-OT21   69')])]);
  assert.deepStrictEqual(values(result), [SCENE]);
});

test('celular: sin nombre sugiere la conexión que habla como una luz y --luz la elige', () => {
  const file = btsnoop([write(0x40, SCENE, 1), connect(0x41, OTHER), write(0x41, 'aa01', 1)]);
  const result = analyze([file]);
  assert.deepStrictEqual([result.lights, result.candidates], [[], ['0x0040']]);
  assert.match(report(result), /--luz 0x0040/);
  assert.deepStrictEqual(values(analyze([file], ['0x0040'])), [SCENE]);
  const named = btsnoop([connect(0x40, LIGHT), write(0x40, SCENE, 1)]);
  assert.deepStrictEqual(values(analyze([named], ['AA-BB-CC-DD-EE-69'])), [SCENE]);
});

test('celular: una grabación partida en dos archivos se lee como una sola', () => {
  const first = session(write(0x40, SCENE, 1));
  const second = btsnoop([write(0x40, UNKNOWN, 2)]);
  assert.deepStrictEqual(values(analyze([second, first])), [SCENE, UNKNOWN]);
});

test('celular: avisa si faltan datos', () => {
  const msg = l2cap([0x52, 9, 0, ...bytes(SCENE)]);
  const cut = analyze([session(acl(0x40, 0, msg, 1, { cut: 6 }), acl(0x40, 0, msg.subarray(0, 8), 2), write(0x40, SCENE, 3))]);
  assert.deepStrictEqual(values(cut), [SCENE]);
  assert.deepStrictEqual([cut.lost, cut.truncated], [2, 1]);
  assert.match(report(cut), /quedaron cortados[\s\S]*recortados/);

  const file = session(write(0x40, SCENE, 1), write(0x40, SCENE, 2));
  const half = analyze([file.subarray(0, file.length - 3)]);
  assert.deepStrictEqual([half.writes.length, half.incomplete], [1, true]);
});

test('celular: rechaza archivos que no son una grabación de Android', () => {
  assert.throws(() => analyze([Buffer.from('PK un zip cualquiera, no btsnoop')]), /No es una grabación/);
  assert.throws(() => analyze([btsnoop([], 1001)]), /no soportado/);
});

test('celular: significado de los comandos documentados', () => {
  const cases = [
    [melk.handshake()[0], 'Saludo (1 de 2)', 'confirmado'],
    [melk.powerOn(), 'Prender', 'confirmado'],
    [melk.powerOff(), 'Apagar', 'confirmado'],
    [melk.brightness(50), 'Brillo: 50', 'confirmado'],
    [bytes(SCENE), 'Escena número 5 (0x05)', 'sin confirmar'],
    [bytes('7e05030a06ffff00ef'), 'Efecto de fábrica número 10 (0x0a)', 'sin confirmar'],
    [bytes('7e05038304ffff00ef'), 'Estilo del micrófono (0x83)', 'sin confirmar'],
    [bytes('7e0783141e0500ffef'), 'Poner en hora: 20:30:05, domingo', 'sin confirmar'],
    [bytes('7e0882130000009fef'), 'Horario: prender 19:00:00, lunes, martes, miércoles, jueves, viernes, activo', 'sin confirmar'],
  ];
  for (const [value, text, status] of cases) assert.deepStrictEqual(describeCommand(value), { text, status });
});

test('celular: lo que no coincide exactamente queda como desconocido', () => {
  for (const value of [UNKNOWN, '7e0783ffffffffffef', '7e070503ff000010ef', '7e0005030102' + '0300ef00', '']) {
    assert.strictEqual(describeCommand(bytes(value)), null);
  }
  const text = report(analyze([session(write(0x40, UNKNOWN, 1), write(0x40, UNKNOWN, 2))]));
  assert.match(text, /\*\*\* DESCONOCIDO \*\*\*/);
  assert.match(text, /desconocidos distintos: 1\n {2}7e 09 99 01 02 03 04 00 ef {2}\(2 veces\)/);
});

test('celular: usa la lista de características para separar lo que no son comandos', () => {
  const list = [0x09, 7, ...u16(8), 4, ...u16(9), ...u16(0xfff3), ...u16(20), 8, ...u16(21), ...u16(0x2a00)];
  const result = analyze([session(
    att(0x40, [0x08, 1, 0, 0xff, 0xff, 0x03, 0x28], 1),
    att(0x40, list, 1.1, { received: true }),
    write(0x40, SCENE, 2, 9),
    write(0x40, '01', 3, 21),
  )]);
  assert.deepStrictEqual(result.writes.map((w) => w.other), [null, '0x2a00']);
});

test('celular: relaciona cada comando con lo que se tocó', () => {
  const result = analyze([session(write(0x40, '7e0783', 1), write(0x40, SCENE, 10.5), write(0x40, UNKNOWN, 31))]);
  const text = '# prueba\n20:00:10 marca A\n2026-01-15 20:00:20.000 marca B\r\n20:00:30,5 marca C\n';
  const marks = parseMarks(text, result.writes[0].time);
  const groups = groupByMark(result.writes, marks).map((g) => [g.mark && g.mark.name, g.writes.length]);
  assert.deepStrictEqual(groups, [[null, 1], ['marca A', 1], ['marca B', 0], ['marca C', 1]]);
  assert.match(report(result, marks), /marca A\n.*\+0\.5 s .*Escena número 5[\s\S]*marca B\n {2}\(la app no mandó nada\)/);
  // Corriendo las marcas un segundo, la escena queda antes de la primera.
  assert.strictEqual(groupByMark(result.writes, parseMarks(text, START, 1))[0].writes.length, 2);
});

test('celular: marcas sin fecha cerca de medianoche y marcas mal escritas', () => {
  const midnight = new Date(2026, 0, 16, 0, 0, 5).getTime();
  assert.strictEqual(parseMarks('23:59:55 x', midnight)[0].time, midnight - 10000);
  assert.throws(() => parseMarks('20:00:00 a\nsin hora', START), /línea 2/);
  assert.throws(() => parseMarks('25:00:00 a', START), /línea 1/);
});

test('celular: programa completo, de marcar a leer', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lucero-celular-'));
  try {
    const script = path.join(__dirname, '..', 'tools', 'escenas-celular.js');
    const run = (args, input) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', input });
    const log = path.join(dir, 'btsnoop_hci.log');
    const marks = path.join(dir, 'marcas.txt');
    fs.writeFileSync(log, session(write(0x40, SCENE, 1)));
    assert.strictEqual(run(['marcar', marks], 'una marca\n').status, 0);
    assert.match(fs.readFileSync(marks, 'utf8'), /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3} una marca\n$/);
    fs.writeFileSync(marks, '20:00:00 una marca\n');
    const ok = run(['leer', log, '--marcas', marks]);
    assert.match(ok.stdout, /una marca\n[\s\S]*Escena número 5/);
    const bad = run(['leer', log, '--nada', 'x']);
    assert.strictEqual(bad.status, 1);
    assert.match(bad.stderr, /Opción desconocida/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
