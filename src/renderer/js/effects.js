// Carga los efectos de src/renderer/effects/ y los ejecuta.
// Cada archivo .js de esa carpeta (que no empiece con "_") es un efecto.
// Ver effects/_plantilla.js para escribir uno nuevo.
import { hsv, hexToRgb, mix, noise } from './color.js';

export async function loadEffects(api) {
  const files = await api.listEffects();
  const list = [];
  for (const file of files) {
    try {
      const mod = await import(`../effects/${file}`);
      const fx = mod.default;
      if (!fx || typeof fx.render !== 'function') throw new Error('no exporta { render() }');
      list.push({
        id: fx.id || file.replace(/\.js$/, ''),
        name: fx.name || file,
        description: fx.description || '',
        type: fx.type === 'music' ? 'music' : 'ambient',
        params: fx.params || [],
        setup: fx.setup,
        render: fx.render,
        file,
      });
    } catch (err) {
      console.error(`[efectos] ${file}:`, err);
      list.push({ id: file, name: file, error: String(err.message || err), type: 'ambient', params: [], file });
    }
  }
  return list;
}

// Valores de los parámetros: los guardados o, si faltan, los "default" del efecto.
export function resolveParams(fx, saved) {
  const out = {};
  for (const p of fx.params) out[p.key] = saved?.[p.key] ?? p.default;
  return out;
}

const SILENCE = { level: 0, peak: 0, bass: 0, mid: 0, treble: 0, spectrum: new Float32Array(32), beat: false, pulse: 0 };

// Ejecuta un cuadro del efecto. "run" guarda el estado entre cuadros para este dispositivo.
export function renderEffect(fx, run, { layout, params, time, dt, audio }) {
  const n = layout.leds.length;
  if (!run.out || run.out.length !== n * 3 || run.fxId !== fx.id) {
    run.out = new Float32Array(n * 3);
    run.fxId = fx.id;
    run.state = {};
    run.needsSetup = true;
  }
  const out = run.out;
  const ctx = {
    time,
    dt,
    leds: layout.leds,
    count: n,
    params,
    audio: audio || SILENCE,
    state: run.state,
    // Pintar
    set(i, r, g, b) {
      if (i < 0 || i >= n) return;
      out[i * 3] = r; out[i * 3 + 1] = g; out[i * 3 + 2] = b;
    },
    add(i, r, g, b) {
      if (i < 0 || i >= n) return;
      out[i * 3] += r; out[i * 3 + 1] += g; out[i * 3 + 2] += b;
    },
    get: (i) => [out[i * 3], out[i * 3 + 1], out[i * 3 + 2]],
    fill(r, g, b) {
      for (let i = 0; i < n; i++) { out[i * 3] = r; out[i * 3 + 1] = g; out[i * 3 + 2] = b; }
    },
    // Oscurece todo (k = 0.9 deja una estela).
    fade(k) {
      for (let i = 0; i < out.length; i++) out[i] *= k;
    },
    // Ayudas de color
    hsv,
    hex: hexToRgb,
    mix,
    noise,
  };
  if (run.needsSetup) {
    run.needsSetup = false;
    fx.setup?.(ctx);
  }
  fx.render(ctx);
  return out;
}
