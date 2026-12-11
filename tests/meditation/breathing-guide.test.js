import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BreathingEngine } from '../../js/meditation/breathing-engine.js';
import { BreathingGuide, PHASE_SCALE } from '../../js/meditation/breathing-guide.js';

function fakeReducedMotion(matches) {
  return { matches };
}

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<div id="g"></div>';
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('BreathingGuide (visual only, never touches audio)', () => {
  it('reflects phase-change events as instruction labels', () => {
    const container = document.getElementById('g');
    const guide = new BreathingGuide({ container, reducedMotionQuery: fakeReducedMotion(false) });
    guide.mount();
    const engine = new BreathingEngine({ phases: { inhale: 4, exhale: 6 } });
    guide.connect(engine);

    engine.start();
    expect(guide.currentLabel).toBe('Breathe in');
    vi.advanceTimersByTime(4000);
    expect(guide.currentLabel).toBe('Breathe out');
    engine.end();
    expect(guide.currentLabel).toBe('Well done');
  });

  it('animates the circle scale when motion is allowed', () => {
    const container = document.getElementById('g');
    const guide = new BreathingGuide({ container, reducedMotionQuery: fakeReducedMotion(false) });
    guide.mount();
    const engine = new BreathingEngine({ phases: { inhale: 4, exhale: 6 } });
    guide.connect(engine);
    engine.start();
    const circle = container.querySelector('.breathing-guide__circle');
    expect(circle.style.transform).toBe(`scale(${PHASE_SCALE.inhale})`);
    expect(circle.style.transition).toMatch(/transform 4s/);
    engine.end();
  });

  it('under reduced motion it snaps (no animated scaling) but still updates text', () => {
    const container = document.getElementById('g');
    const guide = new BreathingGuide({ container, reducedMotionQuery: fakeReducedMotion(true) });
    guide.mount();
    const engine = new BreathingEngine({ phases: { inhale: 4, exhale: 6 } });
    guide.connect(engine);
    engine.start();
    const circle = container.querySelector('.breathing-guide__circle');
    expect(circle.style.transition).toBe('none');
    expect(guide.currentLabel).toBe('Breathe in');
    engine.end();
  });

  it('disconnect stops reacting to further engine events', () => {
    const container = document.getElementById('g');
    const guide = new BreathingGuide({ container, reducedMotionQuery: fakeReducedMotion(false) });
    guide.mount();
    const engine = new BreathingEngine({ phases: { inhale: 4, exhale: 6 } });
    guide.connect(engine);
    engine.start();
    guide.disconnect();
    const before = guide.currentLabel;
    vi.advanceTimersByTime(4000);
    expect(guide.currentLabel).toBe(before);
    engine.end();
  });
});
