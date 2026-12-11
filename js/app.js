/**
 * Stillness Studio — application entry point.
 *
 * This is the module the shell (index.html) loads. It is intentionally a thin
 * bootstrap: later phases wire the state store, the Web Audio engine (binaural
 * via ChannelMergerNode, natural-sound and atmosphere layers, central mixer),
 * the visual systems, breathing/meditation, storage and the PWA. See
 * docs/AUDIT.md for the target architecture and sequence.
 */

export function init(root = document.getElementById('app')) {
  if (!root) return;
  // Minimal, honest placeholder until the feature modules land.
  root.querySelector('p')?.replaceChildren(
    document.createTextNode('Stereo headphones required. Keep the volume low and comfortable.'),
  );
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => init());
  } else {
    init();
  }
}
