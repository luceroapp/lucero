// Pruebas de la conexión con Rocket League (Stats API).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { RocketLeague, RocketLeagueEvents, JsonStream, enableStatsApi, parseConfig } = require('../src/main/reactions/rocketleague');

const quietLog = { info() {}, warn() {}, error() {} };

test('separa JSON pegados aunque lleguen cortados', () => {
  const s = new JsonStream();
  assert.deepStrictEqual(s.push('{"Event":"A","Data":{"x":"}{"}}{"Ev'), [{ Event: 'A', Data: { x: '}{' } }]);
  assert.deepStrictEqual(s.push('ent":"B","Data":{}}'), [{ Event: 'B', Data: {} }]);
});

test('gol a favor, en contra y demoliciones según tu equipo', () => {
  const ev = new RocketLeagueEvents();
  const got = [];
  ev.on('reaction', (r) => got.push(r));
  // Sin saber de qué equipo sos, se festeja igual.
  ev.handle({ Event: 'GoalScored', Data: { Scorer: { Name: 'X', TeamNum: 1 } } });
  ev.handle({ Event: 'UpdateState', Data: JSON.stringify({ Game: { bHasTarget: true, Target: { Name: 'Yo', Shortcut: 3, TeamNum: 0 }, Teams: [{ TeamNum: 0, ColorPrimary: '1873FF' }, { TeamNum: 1, ColorPrimary: 'C26418' }] } }) });
  ev.handle({ Event: 'GoalScored', Data: { Scorer: { Name: 'Yo', Shortcut: 3, TeamNum: 0 } } });
  ev.handle({ Event: 'GoalScored', Data: { Scorer: { Name: 'Rival', Shortcut: 5, TeamNum: 1 } } });
  ev.handle({ Event: 'StatfeedEvent', Data: { EventName: 'Demolish', MainTarget: { Shortcut: 5, TeamNum: 1 }, SecondaryTarget: { Shortcut: 3, TeamNum: 0 } } });
  ev.handle({ Event: 'StatfeedEvent', Data: { EventName: 'Demolish', MainTarget: { Shortcut: 3, TeamNum: 0 }, SecondaryTarget: { Shortcut: 5, TeamNum: 1 } } });
  ev.handle({ Event: 'StatfeedEvent', Data: { EventName: 'Save', MainTarget: { Shortcut: 3 } } });
  assert.deepStrictEqual(got.map((r) => r.type), ['goalFor', 'goalFor', 'goalAgainst', 'demolished', 'demolish', 'save']);
  assert.strictEqual(got[1].color, '#1873FF');
  assert.strictEqual(got[2].color, '#C26418');
});

test('travesaño, cuenta regresiva, tiempo extra y resultado', () => {
  const run = (msgs) => {
    const ev = new RocketLeagueEvents();
    const got = [];
    ev.on('reaction', (r) => got.push(r.type));
    ev.on('playing', (on) => got.push(on ? 'juega' : 'no juega'));
    msgs.forEach(([Event, Data]) => ev.handle({ Event, Data }));
    return got;
  };
  const state = (game = {}) => ['UpdateState', { Game: { bHasTarget: true, Target: { Shortcut: 3, TeamNum: 0 }, bOvertime: false, bReplay: false, bHasWinner: false, ...game } }];
  assert.deepStrictEqual(run([state(), ['CountdownBegin', {}], ['CrossbarHit', {}]]), ['juega', 'countdown', 'crossbar']);
  // La atajada de otro no cuenta.
  assert.deepStrictEqual(run([state(), ['StatfeedEvent', { EventName: 'Save', MainTarget: { Shortcut: 5 } }]]), ['juega']);
  // El tiempo extra avisa una sola vez por partido, venga del estado o del reloj.
  const extra = [['ClockUpdatedSeconds', { bOvertime: true }], state({ bOvertime: true }), state({ bOvertime: true })];
  assert.deepStrictEqual(run([state(), ...extra, ['MatchDestroyed', {}], state(), ...extra]), ['juega', 'overtime', 'no juega', 'juega', 'overtime']);
  assert.deepStrictEqual(run([state(), ['MatchEnded', { WinnerTeamNum: 0 }]]), ['juega', 'no juega', 'win']);
  assert.deepStrictEqual(run([state(), ['MatchEnded', { WinnerTeamNum: 1 }]]), ['juega', 'no juega', 'lose']);
  assert.deepStrictEqual(run([['MatchEnded', { WinnerTeamNum: 1 }]]), [], 'sin saber tu equipo, no opina');
  assert.deepStrictEqual(run([state(), state({ bReplay: true }), state()]), ['juega', 'no juega', 'juega'], 'repetición');
});

test('activar la Stats API cambia sólo PacketSendRate y guarda una copia', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lucero-rl-'));
  const file = path.join(dir, 'DefaultStatsAPI.ini');
  const original = '[TAGame.MatchStatsExporter_TA]\r\n\r\n; Port\r\nPort=49123\r\n\r\nWebPort=49124\r\n\r\nPacketSendRate=0\r\n';
  fs.writeFileSync(file, original);
  assert.deepStrictEqual(parseConfig(original), { packetSendRate: 0, port: 49123 });
  const cfg = enableStatsApi(file);
  assert.strictEqual(cfg.packetSendRate, 10);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), original.replace('PacketSendRate=0', 'PacketSendRate=10'));
  assert.strictEqual(fs.readFileSync(`${file}.antes-de-lucero`, 'utf8'), original);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('se conecta al juego, recibe un gol y reintenta si se cierra', async () => {
  const server = net.createServer((sock) => {
    sock.write('{"Event":"UpdateState","Data":{"Game":{"bHasTarget":true,"Target":{"Name":"Yo","Shortcut":1,"TeamNum":1}}}}');
    setTimeout(() => sock.end('{"Event":"GoalScored","Data":{"Scorer":{"Name":"Yo","Shortcut":1,"TeamNum":1}}}'), 30);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const rl = new RocketLeague(quietLog, { port: server.address().port });
  const goal = new Promise((r) => rl.once('reaction', r));
  rl.start();
  const r = await goal;
  assert.strictEqual(r.type, 'goalFor');
  await new Promise((res) => setTimeout(res, 100));
  assert.strictEqual(rl.state, 'waiting', 'el juego se cerró: espera');
  rl.stop();
  server.close();
  assert.strictEqual(rl.state, 'off');
});
