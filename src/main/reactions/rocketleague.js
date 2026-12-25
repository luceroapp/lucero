// Rocket League: escucha la "Stats API" oficial del juego y avisa goles, demoliciones, etc.
//
// El juego, con la Stats API activada, abre un socket TCP local (puerto 49123) y manda
// objetos JSON pegados uno atrás del otro: { "Event": "GoalScored", "Data": { ... } }.
// Se activa en <juego>\TAGame\Config\DefaultStatsAPI.ini poniendo PacketSendRate mayor que 0
// (con el juego cerrado: lo lee al arrancar). Es una función oficial, no toca el juego en sí.
const net = require('net');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

const DEFAULT_PORT = 49123;
const RETRY_MS = 3000;
const ENABLED_RATE = 10; // estados por segundo: alcanza para saber de qué equipo sos

// Separa objetos JSON pegados uno atrás del otro (sin separador), aunque lleguen cortados.
class JsonStream {
  constructor() {
    this.buf = '';
  }

  push(chunk) {
    this.buf += chunk;
    const out = [];
    let depth = 0;
    let inString = false;
    let escaped = false;
    let start = -1;
    let consumed = 0;
    for (let i = 0; i < this.buf.length; i++) {
      const c = this.buf[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (c === '\\') escaped = true;
        else if (c === '"') inString = false;
        continue;
      }
      if (c === '"') inString = true;
      else if (c === '{') {
        if (depth === 0) start = i;
        depth += 1;
      } else if (c === '}' && depth > 0) {
        depth -= 1;
        if (depth === 0) {
          try {
            out.push(JSON.parse(this.buf.slice(start, i + 1)));
          } catch {
            // objeto roto: se descarta
          }
          consumed = i + 1;
        }
      }
    }
    this.buf = this.buf.slice(consumed);
    if (this.buf.length > 1 << 20) this.buf = ''; // algo raro: no acumular sin fin
    return out;
  }
}

const TEAM_COLORS = ['#2f7bff', '#ff8a1f']; // azul y naranja, si el juego no manda los suyos

// Traduce los mensajes del juego a reacciones. Separado del socket para poder probarlo.
class RocketLeagueEvents extends EventEmitter {
  constructor() {
    super();
    this.teams = [];
    this.target = null; // jugador que mira la cámara: jugando, sos vos
    this.overtime = false;
    this.playing = false; // en un partido: ni menú, ni repetición, ni partido terminado
  }

  setPlaying(on) {
    if (this.playing === on) return;
    this.playing = on;
    this.emit('playing', on);
  }

  // El tiempo extra no tiene evento propio: se nota cuando aparece la marca.
  setOvertime(on) {
    if (on && !this.overtime) this.emit('reaction', { type: 'overtime' });
    this.overtime = on;
  }

  reset() {
    this.target = null;
    this.teams = [];
    this.overtime = false;
    this.setPlaying(false);
  }

  teamColor(num) {
    const hex = this.teams.find((t) => t.TeamNum === num)?.ColorPrimary;
    return /^[0-9a-f]{6}$/i.test(hex || '') ? `#${hex}` : TEAM_COLORS[num] || '#ffffff';
  }

  isMe(player) {
    if (!player || !this.target) return false;
    if (player.Shortcut !== undefined && this.target.Shortcut !== undefined) return player.Shortcut === this.target.Shortcut;
    return player.Name === this.target.Name;
  }

  handle(msg) {
    if (!msg || typeof msg.Event !== 'string') return;
    let data = msg.Data;
    if (typeof data === 'string') {
      try {
        data = JSON.parse(data);
      } catch {
        data = {};
      }
    }
    data = data || {};
    switch (msg.Event) {
      case 'UpdateState': {
        const game = data.Game || {};
        if (Array.isArray(game.Teams)) this.teams = game.Teams;
        if (game.bHasTarget && game.Target) this.target = game.Target;
        if (typeof game.bOvertime === 'boolean') this.setOvertime(game.bOvertime);
        this.setPlaying(!game.bReplay && !game.bHasWinner);
        break;
      }
      case 'ClockUpdatedSeconds':
        if (typeof data.bOvertime === 'boolean') this.setOvertime(data.bOvertime);
        break;
      case 'CountdownBegin':
        this.emit('reaction', { type: 'countdown' });
        break;
      case 'CrossbarHit':
        this.emit('reaction', { type: 'crossbar' });
        break;
      case 'MatchEnded': {
        this.setPlaying(false);
        // Sin saber de qué equipo sos no se puede decir si ganaste.
        if (!this.target || data.WinnerTeamNum === undefined) break;
        this.emit('reaction', { type: data.WinnerTeamNum === this.target.TeamNum ? 'win' : 'lose' });
        break;
      }
      case 'GoalScored': {
        const team = data.Scorer?.TeamNum;
        if (team === undefined) break;
        const mine = this.target ? team === this.target.TeamNum : null;
        // Sin saber de qué equipo sos, se festeja igual (con el color de quien lo hizo).
        this.emit('reaction', { type: mine === false ? 'goalAgainst' : 'goalFor', color: this.teamColor(team), scorer: data.Scorer?.Name || '' });
        break;
      }
      case 'StatfeedEvent': {
        if (data.EventName === 'Save' || data.EventName === 'EpicSave') {
          if (this.isMe(data.MainTarget)) this.emit('reaction', { type: 'save' });
          break;
        }
        if (data.EventName !== 'Demolish') break;
        if (this.isMe(data.SecondaryTarget)) this.emit('reaction', { type: 'demolished' });
        else if (this.isMe(data.MainTarget)) this.emit('reaction', { type: 'demolish' });
        break;
      }
      case 'MatchDestroyed':
        this.reset();
        break;
      default:
        break;
    }
  }
}

class RocketLeague extends EventEmitter {
  constructor(log, { port = DEFAULT_PORT } = {}) {
    super();
    this.log = log;
    this.port = port;
    this.events = new RocketLeagueEvents();
    this.events.on('reaction', (r) => {
      this.log.info(`[rocket league] ${r.type}${r.scorer ? ` (${r.scorer})` : ''}`);
      this.emit('reaction', r);
    });
    this.events.on('playing', () => this.emit('status', this.status()));
    this.socket = null;
    this.timer = null;
    this.running = false;
    this.state = 'off'; // off | waiting (juego cerrado o API apagada) | connected
  }

  setState(state) {
    if (this.state === state) return;
    this.state = state;
    this.emit('status', this.status());
  }

  status() {
    return { state: this.state, playing: this.events.playing };
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.setState('waiting');
    this.connect();
  }

  stop() {
    this.running = false;
    clearTimeout(this.timer);
    this.timer = null;
    this.socket?.destroy();
    this.socket = null;
    this.events.reset();
    this.setState('off');
  }

  connect() {
    if (!this.running) return;
    const stream = new JsonStream();
    const socket = net.connect({ host: '127.0.0.1', port: this.port });
    this.socket = socket;
    socket.setEncoding('utf8');
    socket.on('connect', () => {
      this.log.info('[rocket league] conectado a la Stats API');
      this.setState('connected');
    });
    socket.on('data', (chunk) => {
      for (const msg of stream.push(chunk)) this.events.handle(msg);
    });
    socket.on('error', () => {}); // juego cerrado: se reintenta en silencio
    socket.on('close', () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.events.reset();
      if (this.state === 'connected') this.log.info('[rocket league] desconectado');
      if (!this.running) return;
      this.setState('waiting');
      this.timer = setTimeout(() => this.connect(), RETRY_MS);
    });
  }
}

// ---------- instalación y configuración del juego ----------

function readSafe(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

// Carpetas de bibliotecas de Steam y juegos de Epic: dónde está instalado Rocket League.
function candidateDirs(env = process.env) {
  const dirs = [];
  const steamRoots = [
    path.join(env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam'),
    path.join(env.ProgramFiles || 'C:\\Program Files', 'Steam'),
  ];
  for (const root of steamRoots) {
    const vdf = readSafe(path.join(root, 'steamapps', 'libraryfolders.vdf'));
    const libs = [root];
    if (vdf) for (const m of vdf.matchAll(/"path"\s+"([^"]+)"/g)) libs.push(m[1].replace(/\\\\/g, '\\'));
    for (const lib of libs) dirs.push(path.join(lib, 'steamapps', 'common', 'rocketleague'));
  }
  const manifests = path.join(env.ProgramData || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  try {
    for (const f of fs.readdirSync(manifests)) {
      if (!f.endsWith('.item')) continue;
      try {
        const item = JSON.parse(readSafe(path.join(manifests, f)) || '{}');
        if (/rocket\s*league/i.test(item.DisplayName || '') && item.InstallLocation) dirs.push(item.InstallLocation);
      } catch {
        // manifiesto roto
      }
    }
  } catch {
    // Epic no instalado
  }
  return [...new Set(dirs)];
}

function configFile(dir) {
  return path.join(dir, 'TAGame', 'Config', 'DefaultStatsAPI.ini');
}

function parseConfig(text) {
  const num = (key) => {
    const m = text.match(new RegExp(`^\\s*${key}\\s*=\\s*([0-9.]+)`, 'mi'));
    return m ? Number(m[1]) : null;
  };
  return { packetSendRate: num('PacketSendRate'), port: num('Port') };
}

// { found, dir, file, enabled, port } (found = false si no está instalado en un lugar conocido).
function findInstall(env) {
  for (const dir of candidateDirs(env)) {
    const file = configFile(dir);
    const text = readSafe(file);
    if (text === null) continue;
    const cfg = parseConfig(text);
    return { found: true, dir, file, enabled: (cfg.packetSendRate || 0) > 0, port: cfg.port || DEFAULT_PORT };
  }
  return { found: false };
}

// Prende la Stats API: guarda una copia del archivo original y pone PacketSendRate.
function enableStatsApi(file, rate = ENABLED_RATE) {
  const text = fs.readFileSync(file, 'utf8');
  const backup = `${file}.antes-de-lucero`;
  if (!fs.existsSync(backup)) fs.writeFileSync(backup, text);
  let next;
  if (/^\s*PacketSendRate\s*=.*$/m.test(text)) next = text.replace(/^(\s*PacketSendRate\s*=).*$/m, `$1${rate}`);
  else if (/^\[TAGame\.MatchStatsExporter_TA\]/m.test(text)) next = text.replace(/^(\[TAGame\.MatchStatsExporter_TA\].*)$/m, `$1\r\nPacketSendRate=${rate}`);
  else next = `${text.trimEnd()}\r\n\r\n[TAGame.MatchStatsExporter_TA]\r\nPacketSendRate=${rate}\r\n`;
  fs.writeFileSync(file, next);
  return parseConfig(next);
}

module.exports = { RocketLeague, RocketLeagueEvents, JsonStream, findInstall, enableStatsApi, parseConfig, candidateDirs };
