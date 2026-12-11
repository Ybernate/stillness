/**
 * CymaticVisual - a Chladni/cymatic-inspired symmetrical nodal pattern.
 *
 * Carries forward the original prototype's `chl()` idea:
 *   v(X,Y) = cos(nπX)cos(mπY) − cos(mπX)cos(nπY)
 * drawn to an ImageData, with complexity (n, m) growing from the binaural beat
 * value read off app-state. A slow time term morphs the pattern gently so it
 * breathes without flashing and never pulses at the beat rate.
 *
 * HONESTY: this is ILLUSTRATIVE ONLY. It is not a picture of brain activity and
 * not the literal physics of a binaural beat (a binaural beat is not a physical
 * vibration, so real cymatics would not look like this). The UI labels it as
 * such; this module carries no scientific claim.
 *
 * It reads only app-state (the beat number and a user complexity param). It
 * never reads the audio signal and never touches the audio engine.
 */

const PI = Math.PI;

export class CymaticVisual {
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
    if (!ctx || typeof ctx.createImageData !== 'function') return;
    const w = this._w;
    const h = this._h;
    if (!w || !h) return;

    const state = (this._rc.getState && this._rc.getState()) || {};
    const beat = Number.isFinite(state.beat) ? state.beat : 10;
    // Optional user complexity override; default derived from the beat (same
    // spirit as the prototype's n = round(beat/3) + 1).
    const complexity =
      Number.isFinite(state.vizComplexity) && state.vizComplexity > 0
        ? state.vizComplexity
        : Math.max(1, Math.round(beat / 3)) + 1;
    const n = complexity;
    const m = complexity + 1;

    // Low-power / static path: coarser grid, cheaper to compute.
    const grid = frame.lowPower ? Math.min(w, h, 96) : Math.min(w, h, 160);
    const time = frame.static ? 0 : t;
    // Very slow morph; well below any beat rate so it cannot look beat-synced.
    const drift = Math.sin(time * 0.00008) * 0.25;

    const image = ctx.createImageData(grid, grid);
    const data = image.data;
    for (let j = 0; j < grid; j++) {
      const Y = j / grid;
      for (let i = 0; i < grid; i++) {
        const X = i / grid;
        const v =
          Math.cos((n + drift) * PI * X) * Math.cos(m * PI * Y) -
          Math.cos(m * PI * X) * Math.cos((n + drift) * PI * Y);
        const alpha = Math.exp(-Math.abs(v) * 7) * 255;
        const o = 4 * (j * grid + i);
        data[o] = 139; // calm violet, matching the app palette
        data[o + 1] = 92;
        data[o + 2] = 246;
        data[o + 3] = alpha;
      }
    }

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'hsl(250, 30%, 8%)';
    ctx.fillRect(0, 0, w, h);
    // Scale the small grid up to fill the canvas if supported; otherwise just
    // paint it at the origin (jsdom's 2D stub tolerates either path).
    if (typeof ctx.putImageData === 'function') {
      ctx.putImageData(image, 0, 0);
    }
    this._drawScaled(ctx, image, grid, w, h);
  }

  /**
   * Blow the coarse nodal grid up to the full canvas using a temporary bitmap
   * when drawImage is available; a no-op where the 2D stub lacks it.
   */
  _drawScaled(ctx, image, grid, w, h) {
    if (typeof ctx.drawImage !== 'function') return;
    const doc = this._rc.canvas && this._rc.canvas.ownerDocument;
    if (!doc || typeof doc.createElement !== 'function') return;
    const tmp = doc.createElement('canvas');
    if (typeof tmp.getContext !== 'function') return;
    tmp.width = grid;
    tmp.height = grid;
    const tctx = tmp.getContext('2d');
    if (!tctx || typeof tctx.putImageData !== 'function') return;
    tctx.putImageData(image, 0, 0);
    const prev = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(tmp, 0, 0, grid, grid, 0, 0, w, h);
    ctx.imageSmoothingEnabled = prev;
  }

  dispose() {
    this._rc = null;
  }
}
