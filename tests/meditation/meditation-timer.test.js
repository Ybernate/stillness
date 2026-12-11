import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { MeditationTimer } from '../../js/meditation/meditation-timer.js';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('MeditationTimer foreground countdown', () => {
  it('counts down from the configured duration and completes once at zero', () => {
    const ticks = [];
    let completed = 0;
    const timer = new MeditationTimer({
      durationSeconds: 5,
      onTick: (r) => ticks.push(r),
      onComplete: () => (completed += 1),
    });
    timer.start();
    expect(timer.remainingSeconds).toBe(5);

    vi.advanceTimersByTime(2000);
    expect(timer.remainingSeconds).toBe(3);

    vi.advanceTimersByTime(3000);
    expect(timer.remainingSeconds).toBe(0);
    expect(timer.state).toBe('complete');
    expect(completed).toBe(1);

    // No double-complete if the interval somehow fires again.
    vi.advanceTimersByTime(2000);
    expect(completed).toBe(1);
  });

  it('a null/0 duration is an open-ended sit (no countdown, remaining null)', () => {
    const timer = new MeditationTimer({ durationSeconds: null });
    timer.start();
    expect(timer.running).toBe(false);
    expect(timer.remainingSeconds).toBeNull();
    vi.advanceTimersByTime(60000);
    expect(timer.remainingSeconds).toBeNull();
  });

  it('pause freezes the remaining time and resume continues from it', () => {
    const timer = new MeditationTimer({ durationSeconds: 10 });
    timer.start();
    vi.advanceTimersByTime(3000);
    expect(timer.remainingSeconds).toBe(7);

    timer.pause();
    expect(timer.state).toBe('paused');
    vi.advanceTimersByTime(10000); // time passes while paused
    expect(timer.remainingSeconds).toBe(7); // unchanged

    timer.resume();
    vi.advanceTimersByTime(7000);
    expect(timer.remainingSeconds).toBe(0);
    expect(timer.state).toBe('complete');
  });

  it('stop() cancels without firing onComplete (a cancellation)', () => {
    let completed = 0;
    const timer = new MeditationTimer({ durationSeconds: 5, onComplete: () => (completed += 1) });
    timer.start();
    vi.advanceTimersByTime(2000);
    timer.stop();
    vi.advanceTimersByTime(10000);
    expect(completed).toBe(0);
    expect(timer.state).toBe('idle');
  });

  it('recomputes remaining from the clock (self-correcting, not decrement-based)', () => {
    // A single large jump should land on the correct remaining value even if
    // intermediate ticks were skipped (mimicking a throttled background tab).
    const timer = new MeditationTimer({ durationSeconds: 30, intervalMs: 500 });
    timer.start();
    vi.advanceTimersByTime(12000);
    expect(timer.remainingSeconds).toBe(18);
  });
});
