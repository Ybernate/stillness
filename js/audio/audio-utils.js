/**
 * Shared audio helpers for the Stillness Studio engine.
 *
 * These are small, dependency-free utilities used across the audio layers:
 * value clamping, decibel/gain conversion, and smooth parameter automation.
 *
 * Automation principle: AudioParam values are NEVER written abruptly while the
 * graph is live. Every gain/frequency change is scheduled (setTargetAtTime or a
 * linear ramp) so there are no clicks or zipper noise. The helpers here are the
 * single place that enforces that.
 */

/** Clamp `value` into the inclusive [min, max] range. */
export function clamp(value, min, max) {
  if (Number.isNaN(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Convert a decibel figure to a linear gain multiplier.
 * dbToGain(0) === 1; dbToGain(-6) ~= 0.501.
 */
export function dbToGain(db) {
  return Math.pow(10, db / 20);
}

/** Convert a linear gain multiplier back to decibels. gainToDb(1) === 0. */
export function gainToDb(gain) {
  if (gain <= 0) return -Infinity;
  return 20 * Math.log10(gain);
}

/**
 * Smoothly move an AudioParam toward `target` using an exponential approach
 * (setTargetAtTime). `timeConstant` is the time (seconds) to cover ~63% of the
 * distance; the audible transition is roughly 3-5x that. Anchoring the current
 * value with setValueAtTime first avoids jumps when earlier events are pending.
 */
export function smoothSet(param, target, context, timeConstant = 0.1) {
  const now = context.currentTime;
  if (typeof param.setValueAtTime === 'function') {
    param.setValueAtTime(param.value, now);
  }
  param.setTargetAtTime(target, now, timeConstant);
  return param;
}

/**
 * Linear fade of an AudioParam from its current value to `target` over
 * `duration` seconds using a scheduled ramp (never an abrupt value write).
 * Used for layer/master fade-in and fade-out.
 */
export function fadeParam(param, target, context, duration = 1.5) {
  const now = context.currentTime;
  const start = typeof param.value === 'number' ? param.value : 0;
  if (typeof param.cancelScheduledValues === 'function') {
    param.cancelScheduledValues(now);
  }
  param.setValueAtTime(start, now);
  param.linearRampToValueAtTime(target, now + Math.max(0.001, duration));
  return param;
}

/**
 * Equal-power crossfade between two gain params over `duration` seconds.
 * Equal-power (cos/sin) keeps perceived loudness roughly constant through the
 * transition, which a linear crossfade does not. Used for seamless track loops
 * and track swaps in the nature engine.
 */
export function equalPowerCrossfade(fromParam, toParam, context, duration = 2) {
  const now = context.currentTime;
  const steps = 24;
  const dt = Math.max(0.001, duration) / steps;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const outGain = Math.cos((t * Math.PI) / 2);
    const inGain = Math.cos(((1 - t) * Math.PI) / 2);
    fromParam.setValueAtTime(outGain, now + i * dt);
    toParam.setValueAtTime(inGain, now + i * dt);
  }
  return { fromParam, toParam };
}

/** Map a 0-100 UI volume to a linear gain (0..1), matching the prototype. */
export function volumeToGain(volume) {
  return clamp(volume, 0, 100) / 100;
}
