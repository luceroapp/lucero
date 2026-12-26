// Vista previa de una luz: cada una se dibuja como es. El monitor aparece sólo con las luces que
// van en él; un teclado se ve como teclado y un mouse como mouse. Las luces de piezas ubicadas en
// Mi setup las dibuja SetupView (piecesOnly).

const OUT = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1], center: [0, 0] };

export class Preview {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(r.width * dpr));
    const h = Math.max(1, Math.round(r.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    return dpr;
  }

  // bytes: colores por LED; brightness: 0..1 (el firmware lo aplica en la tira real)
  // mouse: la luz de un solo color es un mouse
  draw({ layout, bytes, aspect = 16 / 9, brightness = 1, label = '', mouse = false }) {
    const dpr = this.resize();
    const { ctx } = this;
    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.clearRect(0, 0, W, H);
    if (!layout) return;
    if (layout.kind === 'keyboard') return this.drawKeyboard(layout.leds, bytes, brightness, dpr);
    if (layout.kind === 'single') return this.drawSingle(bytes, brightness, mouse, dpr);

    const mw = Math.min(W * 0.56, H * 0.6 * aspect);
    const mh = mw / aspect;
    const mx = (W - mw) / 2;
    const my = (H - mh) / 2 - H * 0.02;
    const k = Math.max(0, Math.min(1, brightness));
    const leds = layout.leds;
    const isStrip = layout.kind === 'strip';
    const pos = (led) => {
      const [ox, oy] = OUT[led.edge] || OUT.center;
      const gap = isStrip ? 7 * dpr : 0;
      return [mx + led.x * mw + ox * gap, my + led.y * mh + oy * gap, ox, oy];
    };

    // Resplandor en la pared
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const glow = Math.max(mw, mh) * (isStrip ? 0.16 : 0.1);
    for (let i = 0; i < leds.length; i++) {
      const r = bytes[i * 3] * k, g = bytes[i * 3 + 1] * k, b = bytes[i * 3 + 2] * k;
      if (r + g + b < 6) continue;
      const [x, y, ox, oy] = pos(leds[i]);
      const cx = x + ox * glow * 0.55;
      const cy = y + oy * glow * 0.55;
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, glow);
      grad.addColorStop(0, `rgba(${r | 0},${g | 0},${b | 0},0.32)`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(cx - glow, cy - glow, glow * 2, glow * 2);
    }
    ctx.restore();

    // Monitor
    const radius = 10 * dpr;
    ctx.fillStyle = '#07080c';
    roundRect(ctx, mx, my, mw, mh, radius);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 1.5 * dpr;
    ctx.stroke();
    const screen = ctx.createLinearGradient(mx, my, mx + mw, my + mh);
    screen.addColorStop(0, '#141826');
    screen.addColorStop(1, '#0b0d14');
    ctx.fillStyle = screen;
    roundRect(ctx, mx + 6 * dpr, my + 6 * dpr, mw - 12 * dpr, mh - 12 * dpr, radius * 0.6);
    ctx.fill();
    // Pie
    ctx.fillStyle = '#10121a';
    ctx.fillRect(mx + mw / 2 - 6 * dpr, my + mh, 12 * dpr, H * 0.06);
    roundRect(ctx, mx + mw / 2 - mw * 0.14, my + mh + H * 0.06, mw * 0.28, 6 * dpr, 3 * dpr);
    ctx.fill();

    if (label) {
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.font = `${12 * dpr}px "Segoe UI Variable Text", "Segoe UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(label, mx + mw / 2, my + mh / 2 + 4 * dpr);
    }

    // LEDs
    const dot = Math.max(2.2 * dpr, Math.min(5 * dpr, (2 * (mw + mh)) / Math.max(1, leds.length) / 3));
    for (let i = 0; i < leds.length; i++) {
      const [x, y] = pos(leds[i]);
      const r = bytes[i * 3] * k, g = bytes[i * 3 + 1] * k, b = bytes[i * 3 + 2] * k;
      ctx.beginPath();
      ctx.arc(x, y, dot, 0, Math.PI * 2);
      ctx.fillStyle = r + g + b < 6 ? 'rgba(255,255,255,0.08)' : `rgb(${r | 0},${g | 0},${b | 0})`;
      ctx.fill();
    }
    // Marca del primer LED (de dónde sale el cable)
    if (isStrip && leds.length) {
      const [x, y, ox, oy] = pos(leds[0]);
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.font = `${10 * dpr}px "Segoe UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText('1', x + (ox || 0) * 12 * dpr, y + (oy || 1) * 14 * dpr + 3 * dpr);
    }
  }

  glow(x, y, radius, [r, g, b], alpha) {
    const { ctx } = this;
    const grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
    grad.addColorStop(0, `rgba(${r | 0},${g | 0},${b | 0},${alpha})`);
    grad.addColorStop(1, `rgba(${r | 0},${g | 0},${b | 0},0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  drawKeyboard(leds, bytes, brightness, dpr) {
    const { ctx } = this;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const kw = Math.min(W * 0.8, H * 0.6 * 3.2);
    const kh = kw / 3.2;
    const kx = (W - kw) / 2;
    const ky = (H - kh) / 2;
    const pad = 8 * dpr;
    ctx.fillStyle = '#10121a';
    roundRect(ctx, kx - pad, ky - pad, kw + 2 * pad, kh + 2 * pad, 10 * dpr);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 1.5 * dpr;
    ctx.stroke();
    // Las teclas llegan con su centro en 0..1 (ver keyboardLayout).
    const w = (kw / 21) * 0.84;
    const h = (kh / 6) * 0.84;
    leds.forEach((led, i) => {
      const [r, g, b] = [0, 1, 2].map((c) => bytes[i * 3 + c] * brightness);
      ctx.fillStyle = r + g + b < 6 ? 'rgba(255,255,255,0.08)' : `rgb(${r | 0},${g | 0},${b | 0})`;
      roundRect(ctx, kx + led.x * kw - w / 2, ky + led.y * kh - h / 2, w, h, 3 * dpr);
      ctx.fill();
    });
  }

  // Luz de un solo color: un mouse, o un foco si todavía no se sabe qué forma tiene.
  drawSingle(bytes, brightness, mouse, dpr) {
    const { ctx } = this;
    const x = this.canvas.width / 2;
    const y = this.canvas.height / 2;
    const size = this.canvas.height * 0.22;
    const color = [0, 1, 2].map((c) => bytes[c] * brightness);
    const lit = color[0] + color[1] + color[2] >= 6;
    const fill = lit ? `rgb(${color.map((v) => v | 0).join(',')})` : '#1a1d27';
    if (lit) this.glow(x, y, size * 2.2, color, 0.35);
    ctx.lineWidth = 1.5 * dpr;
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    if (!mouse) {
      ctx.beginPath();
      ctx.arc(x, y, size, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.stroke();
      return;
    }
    ctx.fillStyle = '#10121a';
    roundRect(ctx, x - size * 0.72, y - size * 1.2, size * 1.44, size * 2.4, size * 0.7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = fill;
    roundRect(ctx, x - size * 0.09, y - size * 0.85, size * 0.18, size * 0.5, size * 0.09);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y + size * 0.5, size * 0.26, 0, Math.PI * 2);
    ctx.fill();
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
