import { defineConfig } from 'vitest/config';

// jsdom gives the DOM/canvas surface the app touches; the Web Audio API is not
// provided by jsdom, so suites use the hand-written mock in
// tests/setup/web-audio-mock.js. These tests are jsdom-based and are NOT a
// substitute for real-device verification.
export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['tests/**/*.test.js'],
  },
});
