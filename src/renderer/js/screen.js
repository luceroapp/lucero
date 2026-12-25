// Captura de pantalla (vía Chromium, sin módulos nativos) y cálculo de colores para la sincronización.
import { saturate } from './color.js';
import { FRAME_WIDTH } from './hits.js';
import { METER_WIDTH, meterRect } from './nitro.js';

// Ancho al que se leen los píxeles: el mínimo con el que cada cosa funciona, para que no se
// pueda leer lo que hay en pantalla (los golpes usan FRAME_WIDTH).
export const SCREEN_WIDTH = 64; // colores de la tira
// Ancho al que Chromium entrega la imagen; la original no llega acá. No puede ser el de lectura:
// el video lleva el color a la mitad de definición, y muy chico se pierde lo rojo y aparece una
// franja verde al costado.
export const CAPTURE_WIDTH = 192;
// Sólo en Rocket League y sólo con el brillo por nitro prendido: el medidor es muy finito para
// 192. De esta imagen se lee nada más que el recorte del medidor.
export const NITRO_CAPTURE_WIDTH = 288;

// Cuadros por segundo que se le piden al juego. Copiar la ventana es lo que más cuesta mientras
// se juega, y con 20 se detecta lo mismo que con 30 (con 10 se pierden golpes).
export const GAME_FPS = 20;

class DisplayCapture {
  // request: { displayId } o { game: true } (sólo la ventana del juego).
  // width: ancho de lectura. capture y fps: lo que se le pide a Chromium.
  // rect: (ancho, alto) => recorte cuadrado { x, y, side }; sólo se lee eso, a width x width.
  constructor(api, request, { width, capture = CAPTURE_WIDTH, fps = 60, rect = null }) {
    this.api = api;
    this.request = request;
    this.width = width;
    this.capture = capture;
    this.fps = fps;
    this.rect = rect;
    this.stream = null;
    this.video = null;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.content = [0, 0, 1, 1];
    this.pendingContent = null;
    this.pendingCount = 0;
  }

  async start() {
    await this.api.prepareCapture({ ...this.request, audio: false });
    this.stream = await navigator.mediaDevices.getDisplayMedia({
      video: { width: { max: this.capture }, height: { max: this.capture }, frameRate: { max: this.fps } },
      audio: false,
    });
    this.video = document.createElement('video');
    this.video.muted = true;
    this.video.srcObject = this.stream;
    await this.video.play();
  }

  stop() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.video) this.video.srcObject = null;
    this.video = null;
  }

  // Devuelve { width, height, data } con la imagen actual reducida.
  grab() {
    const v = this.video;
    if (!v || v.readyState < 2 || !v.videoWidth) return null;
    const w = this.rect ? this.width : Math.min(this.width, v.videoWidth);
    const h = this.rect ? w : Math.max(1, Math.round((w * v.videoHeight) / v.videoWidth));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.ctx.imageSmoothingQuality = 'high'; // cambiar el tamaño lo borra
    }
    if (this.rect) {
      const { x, y, side } = this.rect(v.videoWidth, v.videoHeight);
      this.ctx.drawImage(v, x, y, side, side, 0, 0, w, h);
    } else {
      this.ctx.drawImage(v, 0, 0, w, h);
    }
    const img = this.ctx.getImageData(0, 0, w, h);
    if (this.request.game) return { width: w, height: h, data: img.data };
    this.updateContentBox(img);
    return { width: w, height: h, data: img.data, content: this.content };
  }

  // Detecta barras negras (películas 21:9, videos 4:3). Cambia el recorte sólo
  // si la detección se mantiene unos cuadros, para que no "parpadee".
  updateContentBox({ width: w, height: h, data }) {
    const dark = (i) => data[i] < 14 && data[i + 1] < 14 && data[i + 2] < 14;
    const rowDark = (y) => {
      for (let x = 0; x < w; x += 2) if (!dark((y * w + x) * 4)) return false;
      return true;
    };
    const colDark = (x, y0, y1) => {
      for (let y = y0; y < y1; y += 2) if (!dark((y * w + x) * 4)) return false;
      return true;
    };
    let top = 0, bottom = 0, left = 0, right = 0;
    while (top < h / 2 && rowDark(top)) top++;
    if (top >= h / 2) return; // pantalla negra: no tocar el recorte
    while (bottom < h / 2 && rowDark(h - 1 - bottom)) bottom++;
    while (left < w / 2 && colDark(left, top, h - bottom)) left++;
    while (right < w / 2 && colDark(w - 1 - right, top, h - bottom)) right++;
    // Sólo barras "de verdad": parecidas de ambos lados y de más del 4 %.
    const bars = (a, b, size) => (Math.min(a, b) > size * 0.04 && Math.abs(a - b) <= size * 0.03 ? Math.min(a, b) : 0);
    const v = bars(top, bottom, h);
    const s = bars(left, right, w);
    const box = [s / w, v / h, 1 - s / w, 1 - v / h];
    const same = (a, b) => a && a.every((x, i) => Math.abs(x - b[i]) < 0.02);
    if (same(this.content, box)) {
      this.pendingContent = null;
      return;
    }
    if (same(this.pendingContent, box)) {
      if (++this.pendingCount >= 20) {
        this.content = box;
        this.pendingContent = null;
      }
    } else {
      this.pendingContent = box;
      this.pendingCount = 1;
    }
  }
}

// Una captura por id: el de una pantalla, "game:<ventana>" (golpes) o "nitro:<ventana>".
function captureFor(api, id) {
  if (id.startsWith('game:')) return new DisplayCapture(api, { game: true }, { width: FRAME_WIDTH, fps: GAME_FPS });
  if (id.startsWith('nitro:')) return new DisplayCapture(api, { game: true }, { width: METER_WIDTH, capture: NITRO_CAPTURE_WIDTH, fps: GAME_FPS, rect: meterRect });
  return new DisplayCapture(api, { displayId: id === 'null' ? null : id }, { width: SCREEN_WIDTH });
}

export class CaptureManager {
  constructor(api) {
    this.api = api;
    this.captures = new Map();
    this.queue = Promise.resolve();
    this.errors = new Map();
  }

  // Abre/cierra capturas para que haya exactamente una por pantalla usada.
  sync(displayIds) {
    const wanted = new Set(displayIds.map(String));
    this.queue = this.queue.then(async () => {
      for (const [id, cap] of this.captures) {
        if (!wanted.has(id)) {
          cap.stop();
          this.captures.delete(id);
        }
      }
      for (const id of wanted) {
        if (this.captures.has(id)) continue;
        const cap = captureFor(this.api, id);
        try {
          await cap.start();
          this.captures.set(id, cap);
          this.errors.delete(id);
        } catch (err) {
          console.error('[captura] no se pudo capturar la pantalla', id, err);
          this.errors.set(id, String(err.message || err));
        }
      }
    });
    return this.queue;
  }

  grab(displayId) {
    return this.captures.get(String(displayId))?.grab() || null;
  }

  stopAll() {
    return this.sync([]);
  }
}

// Calcula los colores de cada LED a partir de la imagen de pantalla.
// prev: colores del cuadro anterior (para el suavizado). Devuelve Float32Array n*3.
export function screenColors(frame, layout, opts, prev) {
  const { width: w, height: h, data } = frame;
  const leds = layout.leds;
  const out = new Float32Array(leds.length * 3);
  let [cx0, cy0, cx1, cy1] = opts.letterbox ? frame.content : [0, 0, 1, 1];
  if (opts.area === 'center') {
    // Zona central (20 % a 80 %), como "centro de pantalla" en SyncLight.
    const cw = cx1 - cx0, ch = cy1 - cy0;
    [cx0, cy0, cx1, cy1] = [cx0 + cw * 0.2, cy0 + ch * 0.2, cx0 + cw * 0.8, cy0 + ch * 0.8];
  }
  const cw = cx1 - cx0, ch = cy1 - cy0;
  const smoothing = Math.max(0, Math.min(0.95, opts.smoothing ?? 0));
  const threshold = opts.blackThreshold ?? 18;
  const sat = opts.saturation ?? 1;

  for (let i = 0; i < leds.length; i++) {
    const [rx0, ry0, rx1, ry1] = leds[i].rect;
    let x0 = Math.floor((cx0 + rx0 * cw) * w);
    let x1 = Math.ceil((cx0 + rx1 * cw) * w);
    let y0 = Math.floor((cy0 + ry0 * ch) * h);
    let y1 = Math.ceil((cy0 + ry1 * ch) * h);
    x0 = Math.max(0, Math.min(w - 1, x0)); x1 = Math.max(x0 + 1, Math.min(w, x1));
    y0 = Math.max(0, Math.min(h - 1, y0)); y1 = Math.max(y0 + 1, Math.min(h, y1));
    // Para zonas grandes no hace falta leer cada pixel.
    const step = (x1 - x0) * (y1 - y0) > 4000 ? 3 : 1;
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = y0; y < y1; y += step) {
      let p = (y * w + x0) * 4;
      for (let x = x0; x < x1; x += step, p += 4 * step) {
        r += data[p]; g += data[p + 1]; b += data[p + 2]; n++;
      }
    }
    r /= n; g /= n; b /= n;
    if (Math.max(r, g, b) <= threshold) r = g = b = 0;
    else if (sat !== 1) [r, g, b] = saturate(r, g, b, sat);
    if (prev && smoothing > 0) {
      r = prev[i * 3] * smoothing + r * (1 - smoothing);
      g = prev[i * 3 + 1] * smoothing + g * (1 - smoothing);
      b = prev[i * 3 + 2] * smoothing + b * (1 - smoothing);
    }
    out[i * 3] = r; out[i * 3 + 1] = g; out[i * 3 + 2] = b;
  }
  return out;
}
