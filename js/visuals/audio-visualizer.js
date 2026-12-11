/**
 * AudioVisualizer - the optional analyser-driven visualization.
 *
 * Reads a READ-ONLY AnalyserNode tapped off the mixer master bus (handed in via
 * renderCtx.getAnalyser). It renders a gentle spectrum band plus a time-domain
 * waveform of the output mix. It NEVER calls an audio control method, never
 * holds a reference to the session/mixer controls, and never forces motion at
 * the beat rate; it simply reflects whatever signal is already playing.
 *
 * CORRECTED FRAMING (fixing the prototype's misleading "combined waveform =
 * what each ear gets"): the analyser taps the summed master bus, which is the
 * MONAURAL (in-air) sum, not what either ear physically receives. With
 * headphones the ears never mix, so this trace is explicitly the combined
 * monaural illustration. The UI label states this; this module adds no claim
 * about per-ear perception. When there is no analyser (audio not started), it
 * draws a calm idle baseline instead of pretending there is signal.
 */

const IDLE_BYTE = 128; // mid-rail for a flat time-domain trace

export class AudioVisualizer {
  constructor(renderCtx) {
    this._rc = renderCtx;
    this._w = 0;
    this._h = 0;
    this._freq = null;
    this._time = null;
    this.resize(renderCtx.size ? renderCtx.size() : { width: 0, height: 0 });
  }

  resize({ width, height } = {}) {
    this._w = width || 0;
    this._h = height || 0;
  }

  render(t, frame = {}) {
    const ctx = this._rc.ctx;
    if (!ctx) return;
    const w = this._w;
    const h = this._h;
    if (!w || !h) return;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'hsl(245, 35%, 9%)';
    ctx.fillRect(0, 0, w, h);

    const analyser = this._rc.getAnalyser ? this._rc.getAnalyser() : null;
    if (!analyser || typeof analyser.getByteFrequencyData !== 'function') {
      this._drawIdle(ctx, w, h);
      return;
    }

    const bins = analyser.frequencyBinCount || 1024;
    if (!this._freq || this._freq.length !== bins) this._freq = new Uint8Array(bins);
    if (!this._time || this._time.length !== bins) this._time = new Uint8Array(bins);

    // READ-ONLY measurement. These are the only analyser calls we ever make.
    analyser.getByteFrequencyData(this._freq);
    analyser.getByteTimeDomainData(this._time);

    this._drawSpectrum(ctx, w, h, this._freq, frame);
    this._drawWaveform(ctx, w, h, this._time);
  }

  _drawIdle(ctx, w, h) {
    ctx.strokeStyle = 'rgba(139, 92, 246, 0.4)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();
  }

  _drawSpectrum(ctx, w, h, freq, frame) {
    const n = freq.length;
    // Sample a reduced set of bars so the display stays gentle and cheap.
    const bars = frame.lowPower ? 24 : 48;
    const step = Math.max(1, Math.floor(n / bars));
    const barW = w / bars;
    for (let b = 0; b < bars; b++) {
      let sum = 0;
      let c = 0;
      for (let k = b * step; k < (b + 1) * step && k < n; k++) {
        sum += freq[k];
        c++;
      }
      const v = c ? sum / c / 255 : 0;
      const bh = v * h * 0.55;
      ctx.fillStyle = `hsla(${210 + v * 60}, 55%, 55%, 0.5)`;
      ctx.fillRect(b * barW, h - bh, Math.max(1, barW - 1), bh);
    }
  }

  _drawWaveform(ctx, w, h, time) {
    const n = time.length;
    ctx.strokeStyle = 'rgba(236, 233, 255, 0.7)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * w;
      const norm = (time[i] - IDLE_BYTE) / IDLE_BYTE; // -1..1
      const y = h / 2 - norm * (h * 0.3);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.stroke();
  }

  dispose() {
    this._rc = null;
    this._freq = null;
    this._time = null;
  }
}
