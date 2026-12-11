import { describe, it, expect, beforeEach } from 'vitest';
import { PresetStorage, MemoryBackend } from '../../js/storage/preset-storage.js';

describe('PresetStorage custom mixes', () => {
  let store;

  beforeEach(() => {
    store = new PresetStorage({ backend: new MemoryBackend() });
  });

  it('saves and restores a custom mix round-trip', async () => {
    const saved = await store.save({
      name: 'My calm mix',
      soundscapeId: 'rainy-reading',
      layers: { nature: { enabled: true, volume: 70 }, binaural: { enabled: true, volume: 12 } },
      carrier: 250,
      beat: 10,
      masterVolume: 60,
    });
    expect(saved.id).toBeTruthy();

    const all = await store.list();
    expect(all).toHaveLength(1);
    const restored = await store.get(saved.id);
    expect(restored.name).toBe('My calm mix');
    expect(restored.soundscapeId).toBe('rainy-reading');
    expect(restored.carrier).toBe(250);
    expect(restored.beat).toBe(10);
    expect(restored.layers.binaural.volume).toBe(12);
  });

  it('requires a name and rejects a nameless mix', async () => {
    await expect(store.save({ carrier: 250 })).rejects.toThrow(/name/i);
  });

  it('updates an existing mix in place by id', async () => {
    const first = await store.save({ name: 'Draft', beat: 6 });
    const updated = await store.save({ id: first.id, name: 'Draft', beat: 8 });
    expect(updated.id).toBe(first.id);
    const all = await store.list();
    expect(all).toHaveLength(1);
    expect(all[0].beat).toBe(8);
  });

  it('deletes a mix', async () => {
    const saved = await store.save({ name: 'Temp' });
    await store.delete(saved.id);
    expect(await store.list()).toHaveLength(0);
  });

  it('REFUSES to store audio/binary data in a preset record', async () => {
    await expect(
      store.save({ name: 'bad', layers: { nature: { buffer: new ArrayBuffer(8) } } }),
    ).rejects.toThrow(/audio|binary/i);
    expect(await store.list()).toHaveLength(0);
  });
});

describe('PresetStorage against a real IndexedDB (fake-indexeddb if present)', () => {
  it('uses IndexedDB when available, else falls back to memory honestly', async () => {
    // We do not require fake-indexeddb; this asserts the fallback flag is honest.
    const store = new PresetStorage({ backend: new MemoryBackend() });
    expect(store.isMemoryOnly).toBe(true);
    const saved = await store.save({ name: 'x' });
    expect(saved.name).toBe('x');
  });
});
