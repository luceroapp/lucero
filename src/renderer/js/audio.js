// Análisis del audio que sale de la PC (captura "loopback" de Windows vía Chromium).
// Valores para los efectos (todos 0..1, con ganancia automática):
//   level, bass, mid, treble, spectrum[32], beat (true en el golpe), pulse (1 en el golpe y decae)
// peak es el pico real sin normalizar (lo usa el ritmo del firmware).

const BANDS = 32;

export class AudioAnalyzer {
  constructor(api) {
    this.api = api;
    this.running = false;
    this.error = null;
    this.reset();
  }

  reset() {
    this.level = 0;
    this.peak = 0;
    this.bass = 0;
    this.mid = 0;
    this.treble = 0;
    this.spectrum = new Float32Array(BANDS);
    this.beat = false;
    this.pulse = 0;
    this.gain = { level: 0.05, bass: 0.1, mid: 0.1, treble: 0.1 };
    this.bassHistory = [];
    this.lastBeat = 0;
  }

  async start() {
    if (this.running || this.starting) return;
    this.starting = true;
    try {
      // Chromium no da el audio sin video: se pide mínimo y se corta enseguida.
      await this.api.prepareCapture({ displayId: null, audio: true });
      this.stream = await navigator.mediaDevices.getDisplayMedia({ video: { width: { max: 16 }, height: { max: 16 } }, audio: true });
      this.stream.getVideoTracks().forEach((t) => t.stop());
      if (!this.stream.getAudioTracks().length) throw new Error('Windows no entregó el audio del sistema');
      this.ctx = new AudioContext();
      const src = this.ctx.createMediaStreamSource(this.stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.55;
      this.analyser.minDecibels = -90;
      this.analyser.maxDecibels = -20;
      src.connect(this.analyser);
      this.freq = new Uint8Array(this.analyser.frequencyBinCount);
      this.wave = new Float32Array(this.analyser.fftSize);
      // Bandas logarítmicas de 40 Hz a 16 kHz.
      const hzPerBin = this.ctx.sampleRate / this.analyser.fftSize;
      this.edges = Array.from({ length: BANDS + 1 }, (_, i) => Math.max(1, Math.round((40 * Math.pow(400, i / BANDS)) / hzPerBin)));
      this.hzPerBin = hzPerBin;
      this.running = true;
      this.error = null;
    } catch (err) {
      this.error = String(err.message || err);
      console.error('[audio]', err);
      this.stop();
    } finally {
      this.starting = false;
    }
  }

  stop() {
    this.running = false;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.reset();
  }

  // Llamar una vez por cuadro.
  update(now = performance.now()) {
    if (!this.running) return this;
    const a = this.analyser;
    a.getFloatTimeDomainData(this.wave);
    let sum = 0;
    let peak = 0;
    for (const s of this.wave) {
      sum += s * s;
      if (Math.abs(s) > peak) peak = Math.abs(s);
    }
    const rms = Math.sqrt(sum / this.wave.length);
    this.peak = peak <= 0.01 ? 0 : Math.min(1, peak);

    a.getByteFrequencyData(this.freq);
    const band = (fromHz, toHz) => {
      const i0 = Math.max(1, Math.floor(fromHz / this.hzPerBin));
      const i1 = Math.max(i0 + 1, Math.ceil(toHz / this.hzPerBin));
      let s = 0;
      for (let i = i0; i < i1; i++) s += this.freq[i];
      return s / (i1 - i0) / 255;
    };
    for (let b = 0; b < BANDS; b++) {
      const i0 = this.edges[b];
      const i1 = Math.max(i0 + 1, this.edges[b + 1]);
      let s = 0;
      for (let i = i0; i < i1; i++) s += this.freq[i];
      const v = s / (i1 - i0) / 255;
      this.spectrum[b] = Math.max(v, this.spectrum[b] * 0.85);
    }
    const norm = (key, value) => {
      this.gain[key] = Math.max(value, this.gain[key] * 0.997, key === 'level' ? 0.02 : 0.05);
      return Math.min(1, value / this.gain[key]);
    };
    const bassRaw = band(30, 180);
    this.level = norm('level', rms);
    this.bass = norm('bass', bassRaw);
    this.mid = norm('mid', band(180, 2000));
    this.treble = norm('treble', band(2000, 12000));

    // Golpe: el bajo supera bastante su promedio del último segundo.
    const hist = this.bassHistory;
    hist.push(bassRaw);
    if (hist.length > 40) hist.shift();
    const avg = hist.reduce((x, y) => x + y, 0) / hist.length;
    this.beat = bassRaw > avg * 1.3 && bassRaw > 0.18 && now - this.lastBeat > 180;
    if (this.beat) {
      this.lastBeat = now;
      this.pulse = 1;
    } else {
      this.pulse *= 0.88;
    }
    return this;
  }
}
