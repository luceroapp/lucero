// Juegos en los que Lucero puede mirar la pantalla para detectar golpes.
//
// Se busca la ventana del juego por su título y se captura sólo esa ventana: el escritorio, el
// navegador y las demás ventanas quedan afuera. Si el juego no está abierto, no se captura nada.
// Los títulos se comparan en el momento y no se guardan ni se escriben en el registro.
const { EventEmitter } = require('events');

const POLL_MS = 4000;

// Títulos completos, para no confundir el juego con una página que lo nombra.
// "id" es el perfil de src/renderer/js/hits.js.
const GAMES = [
  { id: 'lol', label: 'League of Legends', title: /^League of Legends \(TM\) Client$/ },
  { id: 'cs', label: 'Counter-Strike', title: /^Counter-Strike( 2|: Global Offensive( - Direct3D \d+)?)$/ },
];

// sources: lista de desktopCapturer ({ id, name }). Devuelve { id, label, sourceId } o null.
function findGame(sources) {
  for (const game of GAMES) {
    const source = sources.find((s) => game.title.test(s.name.trim()));
    if (source) return { id: game.id, label: game.label, sourceId: source.id };
  }
  return null;
}

// Avisa con 'game' cuando se abre o se cierra un juego conocido.
class GameWatcher extends EventEmitter {
  // listWindows: () => Promise<sources>. enabled: () => boolean; apagado no mira ni las ventanas.
  constructor({ listWindows, enabled, log }) {
    super();
    this.listWindows = listWindows;
    this.enabled = enabled;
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
    if (this.enabled()) {
      try {
        found = findGame(await this.listWindows());
      } catch (err) {
        this.log.error('[juegos]', err);
      }
      // Pudo pausarse mientras se esperaba la lista.
      if (!this.enabled()) found = null;
    }
    if (found?.sourceId === this.current?.sourceId) return;
    this.current = found;
    this.log.info(found ? `[juegos] abierto: ${found.label}` : '[juegos] ninguno abierto');
    this.emit('game', found);
  }
}

module.exports = { GAMES, GameWatcher, findGame };
