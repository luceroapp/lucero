// Diagnóstico de sólo lectura: lista los controladores conectados y lee su
// información. No cambia las luces. Uso: npm run probe
const { HidTransport } = require('../src/main/devices/transport/hid');
const { Link } = require('../src/main/devices/transport/link');
const wired = require('../src/main/devices/protocol/wired');
const C = require('../src/main/devices/constants');
const catalog = require('../src/main/devices/catalog');

const hex4 = (n) => n.toString(16).padStart(4, '0');

(async () => {
  const all = await HidTransport.list();
  const known = [C.LIGHT, C.KEYBOARD, C.MOUSE, C.BLE, C.DONGLE];
  const ours = all.filter((d) => known.some((k) => k.vid === d.vendorId && k.pid === d.productId));
  if (!ours.length) {
    console.log('No se encontró ningún controlador compatible.');
    return;
  }
  for (const d of ours) {
    console.log(`${hex4(d.vendorId)}:${hex4(d.productId)} interfaz ${d.interface} "${d.manufacturer} ${d.product}"`);
  }

  const lights = ours.filter((d) => d.vendorId === C.LIGHT.vid && d.productId === C.LIGHT.pid && d.interface === 0);
  for (const d of lights) {
    const t = new HidTransport(d.path);
    try {
      await t.open();
      const link = new Link(t);
      const started = Date.now();
      const res = await link.request(
        (seq) => wired.readInfo(seq),
        (buf, seq) => buf[3] === seq && buf[4] !== wired.ACTION.SYNC_REPORT,
        { timeout: 800 },
      );
      if (!res) {
        console.log('  sin respuesta');
        continue;
      }
      const info = wired.parseInfo(res);
      const product = catalog.product(info.id);
      console.log(`  respuesta en ${Date.now() - started} ms: ${res.subarray(0, 32).toString('hex')}`);
      console.log(`  modelo ${info.id} (${product ? product.name : 'desconocido'})`);
      console.log(`  uuid ${info.uuid}, firmware ${info.version}, ${info.lampsAmount} LEDs, monitor ${info.displaySize}"`);
    } catch (err) {
      console.log('  error:', err.message);
    } finally {
      await t.close();
    }
  }
})();
