// Apagado de emergencia cuando Windows se apaga o cierra la sesión.
// Windows no espera a las escrituras asincrónicas (van por un hilo aparte), así que acá
// se abre otro manejador HID y se escribe de forma SINCRÓNICA, bloqueando hasta terminar.
const HID = require('node-hid');
const { REPORT_SIZE } = require('./transport/hid');

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function writeSync(handle, buf) {
  for (let off = 0; off < buf.length; off += REPORT_SIZE) {
    const chunk = buf.subarray(off, off + REPORT_SIZE);
    handle.write([0, ...chunk]);
  }
}

// devices: drivers con shutdownPackets() -> { path, packets } (los que no lo tienen se saltean).
// Devuelve cuántos dispositivos se apagaron.
function turnOffAllSync(devices, log = console) {
  const byPath = new Map();
  for (const dev of devices) {
    const plan = dev.shutdownPackets?.();
    if (!plan) continue;
    dev.pendingFrame = null;
    if (!byPath.has(plan.path)) byPath.set(plan.path, []);
    byPath.get(plan.path).push(...plan.packets);
  }
  // Deja terminar un cuadro que justo se estuviera mandando, para no mezclar reportes.
  if (byPath.size) pause(40);
  let done = 0;
  for (const [path, packets] of byPath) {
    let handle = null;
    try {
      handle = new HID.HID(path);
      // Dos vueltas por las dudas (SyncLight manda el apagado hasta 4 veces).
      for (let round = 0; round < 2; round++) {
        for (const p of packets) {
          writeSync(handle, p);
          pause(15);
        }
      }
      done += 1;
    } catch (err) {
      log.error(`[apagado] no se pudo apagar ${path}: ${err.message}`);
    } finally {
      try {
        handle?.close();
      } catch {
        // ignorar
      }
    }
  }
  return done;
}

module.exports = { turnOffAllSync };
