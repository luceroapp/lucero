// Horarios y temporizador: prender o apagar luces a una hora, los días elegidos, o "apagar en 30 min".
// Lo hace Lucero (no la luz): funciona mientras Lucero esté abierto, aunque sea en la bandeja.
//
// Un horario (settings.schedules[]):
//   { id, enabled, action: 'on' | 'off', time: 'HH:MM', days: [0..6] (0 = domingo), devices: null | [uuid] }
//   devices null = todas las luces.
const { EventEmitter } = require('events');

const TICK_MS = 15000;
// Si la compu estuvo dormida más que esto, no disparamos lo que se pasó (sería sorpresivo).
const CATCH_UP_MS = 10 * 60 * 1000;
const MINUTE = 60000;

const pad = (n) => String(n).padStart(2, '0');
const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

function validTime(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || ''));
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? `${pad(h)}:${pad(min)}` : null;
}

// Deja un horario prolijo (o null si no sirve).
function cleanSchedule(s) {
  if (!s || typeof s !== 'object') return null;
  const time = validTime(s.time);
  if (!time) return null;
  const days = [...new Set((Array.isArray(s.days) ? s.days : []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
  return {
    id: String(s.id || ''),
    enabled: s.enabled !== false,
    action: s.action === 'off' ? 'off' : 'on',
    time,
    days,
    devices: Array.isArray(s.devices) ? s.devices.map(String) : null,
  };
}

// Horarios que tocan en el minuto "d" (un Date).
function dueAt(schedules, d) {
  const time = hhmm(d);
  const day = d.getDay();
  return (schedules || []).map(cleanSchedule).filter((s) => s && s.enabled && s.time === time && s.days.includes(day));
}

// Próxima vez que toca algún horario a partir de "now" (o null).
function nextRun(schedules, now = new Date()) {
  const list = (schedules || []).map(cleanSchedule).filter((s) => s && s.enabled && s.days.length);
  let best = null;
  for (const s of list) {
    const [h, m] = s.time.split(':').map(Number);
    for (let k = 0; k < 8; k++) {
      const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + k, h, m, 0, 0);
      if (at <= now || !s.days.includes(at.getDay())) continue;
      if (!best || at < best.at) best = { at, schedule: s };
      break;
    }
  }
  return best;
}

class Scheduler extends EventEmitter {
  // schedules(): lista de horarios; power(uuid, on); all(): uuids de todas las luces.
  constructor({ schedules, power, all, log = console, now = () => new Date() }) {
    super();
    this.schedules = schedules;
    this.power = power;
    this.all = all;
    this.log = log;
    this.now = now;
    this.last = null;
    this.timer = null; // { at: ms, action, devices, minutes }
    this.interval = null;
  }

  start() {
    this.last = this.now().getTime();
    this.interval = setInterval(() => this.tick(), TICK_MS);
  }

  stop() {
    clearInterval(this.interval);
    this.interval = null;
  }

  async tick() {
    const now = this.now().getTime();
    const last = this.last ?? now;
    this.last = now;
    if (this.timer && now >= this.timer.at) {
      const t = this.timer;
      this.timer = null;
      this.emit('timer', null);
      await this.run({ action: t.action, devices: t.devices }, `temporizador de ${t.minutes} min`);
    }
    if (now - last > CATCH_UP_MS || now <= last) return;
    // Cada minuto entero que pasó desde el último chequeo (normalmente uno o ninguno).
    for (let m = Math.floor(last / MINUTE) + 1; m <= Math.floor(now / MINUTE); m++) {
      for (const s of dueAt(this.schedules(), new Date(m * MINUTE))) await this.run(s, `horario de las ${s.time}`);
    }
  }

  async run({ action, devices }, why) {
    const uuids = devices && devices.length ? devices : this.all();
    const on = action === 'on';
    this.log.info?.(`[horarios] ${why}: ${on ? 'prender' : 'apagar'} ${uuids.length} luz/luces`);
    for (const uuid of uuids) {
      try {
        await this.power(uuid, on);
      } catch (err) {
        this.log.warn?.(`[horarios] ${uuid}: ${err.message}`);
      }
    }
    this.emit('fired', { action, why, count: uuids.length });
  }

  // "Apagar en N minutos" (o prender). minutes <= 0 lo cancela.
  setTimer(minutes, { action = 'off', devices = null } = {}) {
    const n = Number(minutes);
    this.timer = n > 0 ? { at: this.now().getTime() + n * MINUTE, action: action === 'on' ? 'on' : 'off', devices, minutes: n } : null;
    this.emit('timer', this.timerState());
    return this.timerState();
  }

  timerState() {
    return this.timer ? { at: this.timer.at, action: this.timer.action, minutes: this.timer.minutes } : null;
  }
}

module.exports = { Scheduler, cleanSchedule, dueAt, nextRun, validTime };
