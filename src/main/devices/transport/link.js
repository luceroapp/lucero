// Enlace con un dispositivo: numera los paquetes, serializa las escrituras
// (un cuadro de varios reportes nunca se mezcla con un comando) y espera respuestas.
const { EventEmitter } = require('events');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isHeader = (buf) => {
  const h = buf.toString('latin1', 0, 2);
  return h === 'RB' || h === 'SC';
};

class Link extends EventEmitter {
  // assemble: los datos que no empiezan con 'RB'/'SC' se pegan al paquete anterior
  // (las respuestas largas del dongle llegan partidas en varios reportes).
  constructor(transport, { assemble = false } = {}) {
    super();
    this.transport = transport;
    this.assemble = assemble;
    this.seq = 1;
    this.queue = Promise.resolve();
    this.waiters = new Set();
    this.lastPacket = null;
    transport.on('data', (buf) => this._onData(buf));
  }

  // Igual que SyncLight: 2, 3, ... 254, 1, 2, ...
  nextSeq() {
    this.seq += 1;
    if (this.seq >= 255) this.seq = 1;
    return this.seq;
  }

  _enqueue(task) {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => {});
    return run;
  }

  // build(seq) -> Buffer. gap = pausa después de escribir (ritmo entre comandos).
  send(build, gap = 0) {
    return this._enqueue(async () => {
      await this.transport.write(build(this.nextSeq()));
      if (gap) await sleep(gap);
    });
  }

  // Escribe y espera el primer paquete que cumpla match(paquete, seq). Devuelve null si vence.
  request(build, match, { timeout = 400, settle = 0 } = {}) {
    return this._enqueue(async () => {
      const seq = this.nextSeq();
      const waiter = this._wait((buf) => match(buf, seq), timeout, settle);
      await this.transport.write(build(seq));
      return waiter;
    });
  }

  _wait(match, timeout, settle) {
    return new Promise((resolve) => {
      const w = { match, packet: null, settle, done: null };
      w.done = (value) => {
        clearTimeout(w.timer);
        this.waiters.delete(w);
        resolve(value);
      };
      w.timer = setTimeout(() => w.done(w.packet), timeout);
      this.waiters.add(w);
    });
  }

  _onData(buf) {
    if (isHeader(buf)) {
      this.lastPacket = buf;
    } else if (this.assemble && this.lastPacket) {
      this.lastPacket = Buffer.concat([this.lastPacket, buf]);
      for (const w of this.waiters) if (w.packet) w.packet = this.lastPacket;
      return;
    } else {
      return;
    }
    for (const w of this.waiters) {
      if (w.packet || !w.match(buf)) continue;
      w.packet = buf;
      if (!w.settle) return w.done(buf);
      clearTimeout(w.timer);
      w.timer = setTimeout(() => w.done(w.packet), w.settle);
      return;
    }
    this.emit('packet', buf);
  }
}

module.exports = { Link, sleep };
