// Juegos en los que Lucero puede mirar la pantalla (golpes, o el nitro en Rocket League).
//
// Se busca la ventana del juego por su título y se captura sólo esa ventana: el escritorio, el
// navegador y las demás ventanas quedan afuera. Si el juego no está abierto, no se captura nada.
// Los títulos se comparan en el momento y no se guardan ni se escriben en el registro.
const { EventEmitter } = require('events');

const POLL_MS = 4000;

// Títulos completos, para no confundir el juego con una página que lo nombra.
// "id" es la clave del juego en settings.reactions.
const GAMES = [
  { id: 'lol', label: 'League of Legends', title: /^League of Legends \(TM\) Client$/ },
  { id: 'rocketLeague', label: 'Rocket League', title: /^Rocket League( \(\d+-bit, [^()]*\))?$/ },
  { id: 'cs', label: 'Counter-Strike', title: /^Counter-Strike( 2|: Global Offensive( - Direct3D \d+)?)$/ },
];

// ¿Hay algo prendido que necesite mirar ese juego? r: settings.reactions.
function needsScreen(r, id) {
  if (id === 'rocketLeague') return Boolean(r?.rocketLeague?.enabled && r.rocketLeague.nitro);
  return Boolean(r?.[id] && (r[id].hit || r[id].down || r[id].blast));
}

// sources: lista de desktopCapturer ({ id, name }). r: settings.reactions; los juegos sin nada
// prendido no se buscan. Devuelve { id, label, sourceId } o null.
function findGame(sources, r) {
  for (const game of GAMES) {
    if (!needsScreen(r, game.id)) continue;
    const source = sources.find((s) => game.title.test(s.name.trim()));
    if (source) return { id: game.id, label: game.label, sourceId: source.id };
  }
  return null;
}

// Avisa con 'game' cuando se abre o se cierra un juego conocido.
class GameWatcher extends EventEmitter {
  // listWindows: () => Promise<sources>. config: () => settings.reactions, o null si no hay que
  // buscar nada: ahí no mira ni los títulos de las ventanas.
  constructor({ listWindows, config, log }) {
    super();
    this.listWindows = listWindows;
    this.config = config;
    this.log = log;
    this.current = null;
    this.timer = null;
  }

  start() {
    clearInterval(this.timer);
    this.timer = setInterval(() => this.check(), POLL_MS);
    return this.check();
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
  }

  async check() {
    let found = null;
    if (this.config()) {
      try {
        const windows = await this.listWindows();
        // Pudo pausarse o cambiar mientras se esperaba la lista.
        found = findGame(windows, this.config());
      } catch (err) {
        this.log.error('[juegos]', err);
      }
    }
    if (found?.sourceId === this.current?.sourceId) return;
    this.current = found;
    this.log.info(found ? `[juegos] abierto: ${found.label}` : '[juegos] ninguno abierto');
    this.emit('game', found);
  }
}

module.exports = { GAMES, GameWatcher, findGame, needsScreen };
