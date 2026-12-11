/**
 * AtmosphereVisual - the calm default visualization.
 *
 * Slow, flowing aurora-like gradients with a few drifting organic blobs. It is
 * deliberately unobtrusive: no flashing, no beat-synced pulsing, no intense
 * brightness. Motion is driven only by elapsed time (never by the audio signal
 * or the beat rate), so it can never pulse at the beat and is safe for people
 * sensitive to flicker.
 *
 * Canvas 2D only; no external assets. It reads nothing from the audio engine.
 */

const TWO_PI = Math.PI * 2;

/** A small fixed set of drifting blobs. Positions are time-parametric. */
const BLOBS = [
  { hue: 210, fx: 0.00007, fy: 0.00005, phase: 0.0, rAmp: 0.35 },
  { hue: 265, fx: 0.00005, fy: 0.00009, phase: 2.1, rAmp: 0.4 },
  { hue: 180, fx: 0.00009, fy: 0.00006, phase: 4.0, rAmp: 0.3 },
];

export class AtmosphereVisual {
  /** @param {object} renderCtx shared context from the VisualManager. */
  constructor(renderCtx) {
    this._rc = renderCtx;
    this._w = 0;
    this._h = 0;
    this.resize(renderCtx.size ? renderCtx.size() : { width: 0, height: 0 });
  }

  resize({ width, height } = {}) {
    this._w = width || 0;
    this._h = height || 0;
  }

  /**
   * @param {number} t   timestamp in ms
   * @param {object} [frame] { static, lowPower }
   */
  render(t, frame = {}) {
    const ctx = this._rc.ctx;
    if (!ctx) return;
    const w = this._w;
    const h = this._h;
    if (!w || !h) return;

    // Calm dark base wash (low brightness by design).
    ctx.clearRect(0, 0, w, h);
    const base = ctx.createLinearGradient(0, 0, 0, h);
    base.addColorStop(0, 'hsl(230, 30%, 10%)');
    base.addColorStop(1, 'hsl(260, 35%, 7%)');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);

    // A static frame (reduced-motion) just freezes time at a pleasant offset.
    const time = frame.static ? 12000 : t;

    // Fewer, cheaper blobs on the low-power path.
    const blobs = frame.lowPower ? BLOBS.slice(0, 2) : BLOBS;
    const prevOp = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = 'lighter';
    for (const b of blobs) {
      const cx = w * (0.5 + 0.35 * Math.sin(time * b.fx + b.phase));
      const cy = h * (0.5 + 0.3 * Math.cos(time * b.fy + b.phase));
      const radius = Math.min(w, h) * (b.rAmp + 0.05 * Math.sin(time * 0.00004 + b.phase));
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(1, radius));
      // Low alpha + mid lightness => soft glow, never a harsh flash.
      g.addColorStop(0, `hsla(${b.hue}, 60%, 55%, 0.16)`);
      g.addColorStop(1, `hsla(${b.hue}, 60%, 40%, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(1, radius), 0, TWO_PI);
      ctx.fill();
    }
    ctx.globalCompositeOperation = prevOp;
  }

  dispose() {
    this._rc = null;
  }
}
