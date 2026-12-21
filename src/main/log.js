// Log simple: consola + archivo (%APPDATA%\Lucero\logs\lucero.log, se recorta a 1 MB).
const fs = require('fs');
const path = require('path');

function createLog(dir) {
  const file = path.join(dir, 'lucero.log');
  try {
    fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(file) && fs.statSync(file).size > 1024 * 1024) fs.renameSync(file, `${file}.old`);
  } catch {
    // sin log en archivo, no es grave
  }
  const write = (level, args) => {
    const text = args.map((a) => (a instanceof Error ? a.stack : typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
    const line = `[${new Date().toISOString()}] [${level}] ${text}\n`;
    try {
      fs.appendFileSync(file, line);
    } catch {
      // ignorar
    }
    (level === 'error' ? console.error : console.log)(line.trimEnd());
  };
  return {
    file,
    info: (...a) => write('info', a),
    warn: (...a) => write('warn', a),
    error: (...a) => write('error', a),
  };
}

module.exports = { createLog };
