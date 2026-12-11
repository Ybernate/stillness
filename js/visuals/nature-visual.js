/**
 * NatureVisual - lightweight, procedurally drawn environment scenes.
 *
 * Draws calm scenes (night, forest, ocean, rain) entirely with Canvas 2D. No
 * photos or video are loaded: the same honesty rule as the audio layer applies,
 * so rather than bundle unverified imagery we draw everything procedurally and
 * present it as an illustration, not a real place. No external/network assets.
 *
 * The scene is picked from app-state (state.natureScene) or inferred from the
 * active nature track id; it falls back to a generic calm night. Motion is slow
 * and time-driven only, never tied to the audio signal or the beat.
 */

const SCENES = Object.freeze(['night', 'forest', 'ocean', 'rain']);

export class NatureVisual {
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

  render(t, frame = {}) {
    const ctx = this._rc.ctx;
    if (!ctx) return;
    const w = this._w;
    const h = this._h;
    if (!w || !h) return;

    const scene = this._resolveScene();
    const time = frame.static ? 8000 : t;

    switch (scene) {
      case 'ocean':
        this._ocean(ctx, w, h, time, frame);
        break;
      case 'forest':
        this._forest(ctx, w, h, time, frame);
        break;
      case 'rain':
        this._rain(ctx, w, h, time, frame);
        break;
      case 'night':
      default:
        this._night(ctx, w, h, time, frame);
        break;
    }
  }

  _resolveScene() {
    const state = (this._rc.getState && this._rc.getState()) || {};
    if (SCENES.includes(state.natureScene)) return state.natureScene;
    const track = state.layers && state.layers.nature && state.layers.nature.trackId;
    if (typeof track === 'string') {
      const t = track.toLowerCase();
      if (t.includes('ocean') || t.includes('wave') || t.includes('sea')) return 'ocean';
      if (t.includes('forest') || t.includes('wind') || t.includes('bird')) return 'forest';
      if (t.includes('rain') || t.includes('storm')) return 'rain';
    }
    return 'night';
  }

  _skyGradient(ctx, w, h, top, bottom) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  _night(ctx, w, h, time) {
    ctx.clearRect(0, 0, w, h);
    this._skyGradient(ctx, w, h, 'hsl(235, 45%, 12%)', 'hsl(250, 40%, 6%)');
    // A few slow-twinkling stars (deterministic positions from an index hash).
    ctx.fillStyle = 'rgba(220, 225, 255, 0.8)';
    const count = 40;
    for (let i = 0; i < count; i++) {
      const x = ((i * 73) % 100) / 100 * w;
      const y = ((i * starJitter(i)) % 55) / 100 * h;
      const tw = 0.4 + 0.3 * Math.sin(time * 0.0005 + i);
      ctx.globalAlpha = Math.max(0.1, tw);
      ctx.fillRect(x, y, 1.5, 1.5);
    }
    ctx.globalAlpha = 1;
    // Soft moon glow.
    const mx = w * 0.75;
    const my = h * 0.25;
    const glow = ctx.createRadialGradient(mx, my, 0, mx, my, Math.min(w, h) * 0.25);
    glow.addColorStop(0, 'rgba(240, 240, 220, 0.5)');
    glow.addColorStop(1, 'rgba(240, 240, 220, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
  }

  _forest(ctx, w, h, time) {
    ctx.clearRect(0, 0, w, h);
    this._skyGradient(ctx, w, h, 'hsl(150, 30%, 14%)', 'hsl(160, 35%, 7%)');
    // Layered silhouette tree bands that sway very slowly.
    const bands = 3;
    for (let b = 0; b < bands; b++) {
      const depth = (b + 1) / bands;
      ctx.fillStyle = `hsla(150, 40%, ${6 + b * 3}%, ${0.5 + 0.15 * b})`;
      const baseY = h * (0.5 + 0.17 * b);
      const sway = Math.sin(time * 0.0002 + b) * (4 * depth);
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += Math.max(8, w / 40)) {
        const treeTop = baseY - Math.abs(Math.sin(x * 0.03 + b)) * (h * 0.12 * depth) + sway;
        ctx.lineTo(x, treeTop);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    }
  }

  _ocean(ctx, w, h, time) {
    ctx.clearRect(0, 0, w, h);
    this._skyGradient(ctx, w, h, 'hsl(205, 45%, 16%)', 'hsl(210, 55%, 8%)');
    const horizon = h * 0.45;
    // Slow rolling wave lines below the horizon.
    ctx.strokeStyle = 'rgba(150, 200, 230, 0.25)';
    ctx.lineWidth = 1.2;
    const lines = 8;
    for (let l = 0; l < lines; l++) {
      const y = horizon + ((h - horizon) * (l + 1)) / (lines + 1);
      const amp = 3 + l;
      ctx.beginPath();
      for (let x = 0; x <= w; x += 6) {
        const yy = y + Math.sin(x * 0.02 + time * 0.0006 + l) * amp;
        x ? ctx.lineTo(x, yy) : ctx.moveTo(x, yy);
      }
      ctx.stroke();
    }
  }

  _rain(ctx, w, h, time, frame) {
    ctx.clearRect(0, 0, w, h);
    this._skyGradient(ctx, w, h, 'hsl(215, 20%, 18%)', 'hsl(220, 25%, 9%)');
    ctx.strokeStyle = 'rgba(180, 200, 220, 0.3)';
    ctx.lineWidth = 1;
    const drops = frame.lowPower ? 50 : 120;
    for (let i = 0; i < drops; i++) {
      const speed = 0.4 + (i % 5) * 0.08;
      const x = (((i * 97) % 100) / 100) * w;
      const y = ((time * speed + i * 37) % (h + 40)) - 20;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - 1.5, y + 10);
      ctx.stroke();
    }
  }

  dispose() {
    this._rc = null;
  }
}

/** Tiny deterministic jitter so stars are not on a perfect lattice. */
function starJitter(i) {
  return 31 + ((i * 17 + 7) % 29);
}

export { SCENES };
