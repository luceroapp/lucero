// Vista "Mi setup": la pared con el monitor, su tira y las luces de piezas (paneles, barras),
// con los colores en vivo. Las piezas se arrastran con el mouse y encastran solas.
//
// Coordenadas de pared en mm (origen en el centro del monitor), como en products.js.
import { productById, piecePolygon, barEnds, nodePolygon, yTips, hitPiece, snapPiece, rotateGroup, groupPivot, groupBounds, pieceBounds } from './products.js';

const OUT = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1], center: [0, 0] };

export class SetupView {
  // opts:
  //   lights()      [{ uuid, name, product, pieces, color: [r,g,b] }] luces de piezas
  //   strips()      [{ uuid, leds: [{ x, y, edge }], bytes }] tiras alrededor del monitor
  //   monitor()     { width, height } en mm
  //   onChange(uuid, pieces, { final })  piezas movidas (final: se soltó el mouse)
  //   onSelect(selection)                { uuid, index } o null
  //   piecesOnly    sólo dibuja las piezas, grandes y en el centro: sin monitor, nombre ni mouse
  constructor(canvas, opts) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.opts = opts;
    this.view = null; // { scale, ox, oy } en píxeles de canvas
    this.selection = null;
    this.drag = null;
    this.hover = null;
    this.spinMode = false; // "Girar todo": arrastrar gira la luz entera, a cualquier ángulo
    if (!opts.piecesOnly) this.listen();
  }

  listen() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => this.down(e));
    c.addEventListener('pointermove', (e) => this.move(e));
    c.addEventListener('pointerup', (e) => this.up(e));
    c.addEventListener('pointercancel', (e) => this.up(e));
    c.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    c.addEventListener('dblclick', () => this.fit());
  }

  // ---------- coordenadas ----------

  dpr() {
    return window.devicePixelRatio || 1;
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = this.dpr();
    const w = Math.max(1, Math.round(r.width * dpr));
    const h = Math.max(1, Math.round(r.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      if (this.view) this.fit();
    }
  }

  toScreen([x, y]) {
    const { scale, ox, oy } = this.view;
    return [x * scale + ox, y * scale + oy];
  }

  toWall(e) {
    const r = this.canvas.getBoundingClientRect();
    const dpr = this.dpr();
    const { scale, ox, oy } = this.view;
    return [((e.clientX - r.left) * dpr - ox) / scale, ((e.clientY - r.top) * dpr - oy) / scale];
  }

  // Encuadra el monitor y todas las piezas.
  fit() {
    const W = this.canvas.width;
    const H = this.canvas.height;
    const mon = this.opts.monitor();
    let [x0, y0, x1, y1] = [-mon.width / 2, -mon.height / 2, mon.width / 2, mon.height / 2 + mon.height * 0.25];
    const items = this.opts.lights().flatMap((l) => (l.product ? l.pieces.map((piece) => ({ product: l.product, piece })) : []));
    if (items.length) {
      const [a, b, c, d] = groupBounds(items);
      x0 = Math.min(x0, a); y0 = Math.min(y0, b); x1 = Math.max(x1, c); y1 = Math.max(y1, d);
    }
    if (this.opts.piecesOnly && items.length) [x0, y0, x1, y1] = groupBounds(items);
    const pad = this.opts.piecesOnly ? 0.3 : 0.1;
    const scale = Math.min(W / ((x1 - x0) * (1 + 2 * pad)), H / ((y1 - y0) * (1 + 2 * pad)));
    this.view = { scale, ox: W / 2 - ((x0 + x1) / 2) * scale, oy: H / 2 - ((y0 + y1) / 2) * scale };
  }

  // ---------- mouse ----------

  pick(point) {
    const lights = this.opts.lights();
    const slack = 6 / this.view.scale;
    for (let l = lights.length - 1; l >= 0; l--) {
      const light = lights[l];
      if (!light.product) continue;
      for (let i = light.pieces.length - 1; i >= 0; i--) {
        if (hitPiece(light.product, light.pieces[i], point, slack)) return { uuid: light.uuid, index: i, light };
      }
    }
    return null;
  }

  down(e) {
    if (!this.view) return;
    this.canvas.setPointerCapture(e.pointerId);
    const point = this.toWall(e);
    const hit = this.pick(point);
    if (hit) {
      this.select({ uuid: hit.uuid, index: hit.index });
      if (this.spinMode) {
        // Girar todo: el ángulo sigue al mouse alrededor del centro de la luz.
        const pieces = hit.light.pieces.map((p) => ({ ...p }));
        const pivot = groupPivot(pieces);
        this.drag = {
          kind: 'spin', uuid: hit.uuid, pieces, product: hit.light.product, pivot,
          from: Math.atan2(point[1] - pivot[1], point[0] - pivot[0]), angle: 0, moved: false,
        };
        return;
      }
      // Con Shift se mueve la luz entera (todas sus piezas).
      this.drag = {
        kind: e.shiftKey ? 'group' : 'piece',
        uuid: hit.uuid,
        index: hit.index,
        start: point,
        pieces: hit.light.pieces.map((p) => ({ ...p })),
        product: hit.light.product,
        moved: false,
      };
    } else {
      this.select(null);
      this.drag = { kind: 'pan', start: [e.clientX, e.clientY], view: { ...this.view } };
    }
  }

  move(e) {
    if (!this.view) return;
    const d = this.drag;
    if (!d) {
      const hit = this.pick(this.toWall(e));
      this.canvas.style.cursor = hit ? (this.spinMode ? 'alias' : 'grab') : 'default';
      return;
    }
    if (d.kind === 'spin') {
      const point = this.toWall(e);
      // Lejos del centro para que el ángulo no salte.
      if (Math.hypot(point[0] - d.pivot[0], point[1] - d.pivot[1]) * this.view.scale < 6) return;
      let angle = ((Math.atan2(point[1] - d.pivot[1], point[0] - d.pivot[0]) - d.from) * 180) / Math.PI;
      angle = ((angle + 540) % 360) - 180;
      // Con Shift va de a 15°; si no, libre (a décimas de grado).
      angle = e.shiftKey ? Math.round(angle / 15) * 15 : Math.round(angle * 10) / 10;
      if (!d.moved && Math.abs(angle) < 0.5) return;
      d.moved = true;
      d.angle = angle;
      this.opts.onSpin?.(angle);
      this.opts.onChange(d.uuid, rotateGroup(d.product, d.pieces, angle, d.pivot), { final: false });
      return;
    }
    if (d.kind === 'pan') {
      const dpr = this.dpr();
      this.view.ox = d.view.ox + (e.clientX - d.start[0]) * dpr;
      this.view.oy = d.view.oy + (e.clientY - d.start[1]) * dpr;
      return;
    }
    this.canvas.style.cursor = 'grabbing';
    const point = this.toWall(e);
    const dx = point[0] - d.start[0];
    const dy = point[1] - d.start[1];
    if (Math.hypot(dx, dy) * this.view.scale < 2 && !d.moved) return;
    d.moved = true;
    let pieces;
    if (d.kind === 'group') {
      pieces = d.pieces.map((p) => ({ ...p, x: round(p.x + dx), y: round(p.y + dy) }));
    } else {
      const raw = { ...d.pieces[d.index], x: d.pieces[d.index].x + dx, y: d.pieces[d.index].y + dy };
      const others = this.others(d.uuid, d.index);
      const snapped = snapPiece(d.product, raw, others, Math.max(12, 22 / this.view.scale));
      const piece = snapped || { ...raw, x: round(raw.x), y: round(raw.y) };
      pieces = d.pieces.map((p, i) => (i === d.index ? piece : p));
    }
    this.opts.onChange(d.uuid, pieces, { final: false });
  }

  up(e) {
    const d = this.drag;
    this.drag = null;
    try {
      this.canvas.releasePointerCapture(e.pointerId);
    } catch {
      // ya estaba suelto
    }
    if (!d || d.kind === 'pan' || !d.moved) return;
    const light = this.opts.lights().find((l) => l.uuid === d.uuid);
    if (light) this.opts.onChange(d.uuid, light.pieces, { final: true });
  }

  wheel(e) {
    if (!this.view) return;
    e.preventDefault();
    const r = this.canvas.getBoundingClientRect();
    const dpr = this.dpr();
    const mx = (e.clientX - r.left) * dpr;
    const my = (e.clientY - r.top) * dpr;
    const k = Math.exp(-e.deltaY * 0.0015);
    const scale = Math.max(0.05, Math.min(20, this.view.scale * k));
    const f = scale / this.view.scale;
    this.view = { scale, ox: mx - (mx - this.view.ox) * f, oy: my - (my - this.view.oy) * f };
  }

  // Todas las piezas menos la que se está moviendo.
  others(uuid, index) {
    const out = [];
    for (const l of this.opts.lights()) {
      if (!l.product) continue;
      l.pieces.forEach((piece, i) => {
        if (l.uuid === uuid && i === index) return;
        out.push({ product: l.product, piece });
      });
    }
    return out;
  }

  select(selection) {
    this.selection = selection;
    this.opts.onSelect?.(selection);
  }

  // ---------- acciones sobre la pieza elegida ----------

  selectedLight() {
    if (!this.selection) return null;
    return this.opts.lights().find((l) => l.uuid === this.selection.uuid) || null;
  }

  rotateSelected(dir = 1) {
    const light = this.selectedLight();
    const piece = light?.pieces[this.selection.index];
    if (!piece) return;
    const rot = (((piece.rot || 0) + dir * light.product.rotStep) % 360 + 360) % 360;
    let next = { ...piece, rot };
    // Al girar, que vuelva a encastrar si hay algo al lado.
    next = snapPiece(light.product, next, this.others(light.uuid, this.selection.index), 40) || next;
    this.opts.onChange(light.uuid, light.pieces.map((p, i) => (i === this.selection.index ? next : p)), { final: true });
  }

  // Prende o apaga el modo "Girar todo".
  setSpinMode(on) {
    this.spinMode = !!on;
    this.canvas.style.cursor = 'default';
  }

  deleteSelected() {
    const light = this.selectedLight();
    if (!light || !light.pieces[this.selection.index]) return;
    const pieces = light.pieces.filter((_, i) => i !== this.selection.index);
    this.select(null);
    this.opts.onChange(light.uuid, pieces, { final: true });
  }

  // ---------- dibujo ----------

  draw() {
    this.resize();
    if (!this.view) this.fit();
    const { ctx } = this;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const dpr = this.dpr();
    ctx.clearRect(0, 0, W, H);
    if (!this.opts.piecesOnly) this.drawGrid();
    const mon = this.opts.monitor();
    const lights = this.opts.lights();
    const strips = this.opts.strips();

    // Resplandor en la pared (primero, por debajo de todo).
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const s of strips) {
      s.leds.forEach((led, i) => {
        const color = [s.bytes[i * 3], s.bytes[i * 3 + 1], s.bytes[i * 3 + 2]];
        const [ox, oy] = OUT[led.edge] || OUT.center;
        const p = this.toScreen([(led.x - 0.5) * mon.width + ox * 40, (led.y - 0.5) * mon.height + oy * 40]);
        this.glow(p, 140 * this.view.scale, color, 0.22);
      });
    }
    for (const l of lights) {
      if (!l.product) continue;
      for (const piece of l.pieces) {
        const b = pieceBounds(l.product, piece);
        const size = Math.max(b[2] - b[0], b[3] - b[1]);
        this.glow(this.toScreen([piece.x, piece.y]), size * 1.1 * this.view.scale, l.color, 0.3);
      }
    }
    ctx.restore();

    if (!this.opts.piecesOnly) this.drawMonitor(mon, dpr);

    // LEDs de las tiras
    for (const s of strips) {
      const dot = Math.max(1.5 * dpr, Math.min(4 * dpr, 6 * this.view.scale));
      s.leds.forEach((led, i) => {
        const [ox, oy] = OUT[led.edge] || OUT.center;
        const [x, y] = this.toScreen([(led.x - 0.5) * mon.width + ox * 12, (led.y - 0.5) * mon.height + oy * 12]);
        const r = s.bytes[i * 3], g = s.bytes[i * 3 + 1], b = s.bytes[i * 3 + 2];
        ctx.beginPath();
        ctx.arc(x, y, dot, 0, Math.PI * 2);
        ctx.fillStyle = r + g + b < 6 ? 'rgba(255,255,255,0.08)' : `rgb(${r},${g},${b})`;
        ctx.fill();
      });
    }

    // Piezas
    for (const l of lights) {
      if (!l.product) continue;
      const selectedLight = this.selection?.uuid === l.uuid;
      l.pieces.forEach((piece, i) => {
        const selected = selectedLight && this.selection.index === i;
        if (l.product.kind === 'bar') this.drawBar(l, piece, selected, selectedLight, dpr);
        else if (l.product.kind === 'y') this.drawY(l, piece, selected, selectedLight, dpr);
        else this.drawTile(l, piece, selected, selectedLight, dpr);
      });
      // Nombre arriba del grupo
      if (l.pieces.length && !this.opts.piecesOnly) {
        const [x0, y0, x1] = groupBounds(l.pieces.map((piece) => ({ product: l.product, piece })));
        const [tx, ty] = this.toScreen([(x0 + x1) / 2, y0]);
        ctx.font = `${600} ${11 * dpr}px "Segoe UI Variable Text", "Segoe UI", sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = selectedLight ? 'rgba(255,181,71,0.95)' : 'rgba(255,255,255,0.55)';
        ctx.fillText(l.name, tx, ty - 8 * dpr);
      }
      // Girar todo: marca el centro de giro y, mientras se gira, cuántos grados va.
      if (this.spinMode && selectedLight && l.pieces.length) {
        const [px, py] = this.toScreen(groupPivot(l.pieces));
        ctx.strokeStyle = '#ffb547';
        ctx.lineWidth = 2 * dpr;
        ctx.beginPath();
        ctx.arc(px, py, 7 * dpr, 0, Math.PI * 2);
        ctx.moveTo(px - 12 * dpr, py); ctx.lineTo(px + 12 * dpr, py);
        ctx.moveTo(px, py - 12 * dpr); ctx.lineTo(px, py + 12 * dpr);
        ctx.stroke();
        if (this.drag?.kind === 'spin' && this.drag.uuid === l.uuid && this.drag.moved) {
          const a = this.drag.angle;
          ctx.font = `${700} ${13 * dpr}px "Segoe UI Variable Text", "Segoe UI", sans-serif`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          const text = `${a > 0 ? '+' : ''}${a.toLocaleString('es-AR', { maximumFractionDigits: 1 })}°`;
          const tw = ctx.measureText(text).width;
          const [bx, by] = [px + 16 * dpr, py - 22 * dpr];
          ctx.fillStyle = 'rgba(11,12,17,0.85)';
          roundRect(ctx, bx - 6 * dpr, by - 11 * dpr, tw + 12 * dpr, 22 * dpr, 6 * dpr);
          ctx.fill();
          ctx.fillStyle = '#ffb547';
          ctx.fillText(text, bx, by);
          ctx.textBaseline = 'alphabetic';
        }
      }
    }
  }

  drawGrid() {
    const { ctx } = this;
    const step = 100 * this.view.scale; // un punto cada 10 cm
    if (step < 8) return;
    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    const x0 = this.view.ox % step;
    const y0 = this.view.oy % step;
    for (let x = x0; x < W; x += step) {
      for (let y = y0; y < H; y += step) ctx.fillRect(x - 1, y - 1, 2, 2);
    }
  }

  glow([x, y], radius, [r, g, b], alpha) {
    if (r + g + b < 6 || radius < 1) return;
    const { ctx } = this;
    const grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
    grad.addColorStop(0, `rgba(${r | 0},${g | 0},${b | 0},${alpha})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  drawMonitor(mon, dpr) {
    const { ctx } = this;
    const bezel = 10;
    const [x0, y0] = this.toScreen([-mon.width / 2 - bezel, -mon.height / 2 - bezel]);
    const [x1, y1] = this.toScreen([mon.width / 2 + bezel, mon.height / 2 + bezel]);
    ctx.fillStyle = '#07080c';
    roundRect(ctx, x0, y0, x1 - x0, y1 - y0, 8 * dpr);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 1.5 * dpr;
    ctx.stroke();
    const [sx0, sy0] = this.toScreen([-mon.width / 2, -mon.height / 2]);
    const [sx1, sy1] = this.toScreen([mon.width / 2, mon.height / 2]);
    const screen = ctx.createLinearGradient(sx0, sy0, sx1, sy1);
    screen.addColorStop(0, '#141826');
    screen.addColorStop(1, '#0b0d14');
    ctx.fillStyle = screen;
    ctx.fillRect(sx0, sy0, sx1 - sx0, sy1 - sy0);
    // Pie
    const [px, py] = this.toScreen([0, mon.height / 2 + bezel]);
    const s = this.view.scale;
    ctx.fillStyle = '#10121a';
    ctx.fillRect(px - 20 * s, py, 40 * s, mon.height * 0.22 * s);
    roundRect(ctx, px - mon.width * 0.14 * s, py + mon.height * 0.22 * s, mon.width * 0.28 * s, 12 * s, 4 * s);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.font = `${11 * dpr}px "Segoe UI Variable Text", "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('Monitor', (sx0 + sx1) / 2, (sy0 + sy1) / 2 + 4 * dpr);
  }

  path(points) {
    const { ctx } = this;
    ctx.beginPath();
    points.forEach((p, i) => {
      const [x, y] = this.toScreen(p);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.closePath();
  }

  drawTile(light, piece, selected, selectedLight, dpr) {
    const { ctx } = this;
    const [r, g, b] = light.color;
    const lit = r + g + b >= 6;
    this.path(piecePolygon(light.product, piece));
    ctx.fillStyle = lit ? `rgb(${r | 0},${g | 0},${b | 0})` : '#1a1d27';
    ctx.fill();
    if (lit) {
      // Un poco de volumen: el centro más claro, los bordes más apagados.
      const [cx, cy] = this.toScreen([piece.x, piece.y]);
      const size = 60 * this.view.scale;
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, size);
      grad.addColorStop(0, 'rgba(255,255,255,0.18)');
      grad.addColorStop(1, 'rgba(0,0,0,0.22)');
      ctx.fillStyle = grad;
      ctx.fill();
    }
    ctx.lineWidth = (selected ? 2.5 : 1.2) * dpr;
    ctx.strokeStyle = selected ? '#ffb547' : selectedLight ? 'rgba(255,181,71,0.45)' : 'rgba(255,255,255,0.22)';
    ctx.stroke();
  }

  drawBar(light, piece, selected, selectedLight, dpr) {
    const { ctx } = this;
    const p = light.product;
    const [a, b] = barEnds(p, piece);
    const [r, g, bl] = light.color;
    const lit = r + g + bl >= 6;
    const s = this.view.scale;
    const [ax, ay] = this.toScreen(a);
    const [bx, by] = this.toScreen(b);
    // Cuerpo negro de la barra
    ctx.lineCap = 'butt';
    ctx.strokeStyle = selected ? '#ffb547' : selectedLight ? 'rgba(255,181,71,0.5)' : '#1b1d24';
    ctx.lineWidth = (p.barWidth + (selected ? 6 : 0)) * s;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
    if (selected) {
      ctx.strokeStyle = '#1b1d24';
      ctx.lineWidth = p.barWidth * s;
      ctx.stroke();
    }
    // Línea de luz
    ctx.strokeStyle = lit ? `rgb(${r | 0},${g | 0},${bl | 0})` : 'rgba(255,255,255,0.08)';
    ctx.lineWidth = Math.max(1 * dpr, p.barWidth * 0.35 * s);
    ctx.stroke();
    // Nodos
    for (const end of [a, b]) {
      this.path(nodePolygon(p, end, piece.rot || 0));
      ctx.fillStyle = '#121318';
      ctx.fill();
      ctx.lineWidth = 1 * dpr;
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.stroke();
      const [nx, ny] = this.toScreen(end);
      ctx.beginPath();
      ctx.arc(nx, ny, Math.max(1.5 * dpr, p.nodeSize * 0.18 * s), 0, Math.PI * 2);
      ctx.fillStyle = lit ? `rgb(${r | 0},${g | 0},${bl | 0})` : 'rgba(255,255,255,0.12)';
      ctx.fill();
    }
  }

  // Pieza en Y: tres brazos negros con la línea de luz en el medio, unidos en el centro.
  drawY(light, piece, selected, selectedLight, dpr) {
    const { ctx } = this;
    const p = light.product;
    const [r, g, bl] = light.color;
    const lit = r + g + bl >= 6;
    const s = this.view.scale;
    const [cx, cy] = this.toScreen([piece.x, piece.y]);
    const tips = yTips(p, piece).map((t) => this.toScreen(t.point));
    const arms = () => {
      ctx.beginPath();
      for (const [tx, ty] of tips) {
        ctx.moveTo(cx, cy);
        ctx.lineTo(tx, ty);
      }
    };
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    arms();
    ctx.strokeStyle = selected ? '#ffb547' : selectedLight ? 'rgba(255,181,71,0.5)' : '#1b1d24';
    ctx.lineWidth = (p.barWidth + (selected ? 6 : 0)) * s;
    ctx.stroke();
    if (selected) {
      ctx.strokeStyle = '#1b1d24';
      ctx.lineWidth = p.barWidth * s;
      ctx.stroke();
    }
    ctx.strokeStyle = lit ? `rgb(${r | 0},${g | 0},${bl | 0})` : 'rgba(255,255,255,0.08)';
    ctx.lineWidth = Math.max(1 * dpr, p.barWidth * 0.35 * s);
    ctx.stroke();
    ctx.lineCap = 'butt';
  }
}

const round = (v) => Math.round(v * 10) / 10;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export { productById };
