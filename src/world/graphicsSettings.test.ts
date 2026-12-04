import { describe, expect, it } from 'vitest';
import { DEFAULT_GRAPHICS, loadGraphicsSettings, parseGraphicsSettings, renderSettings, saveGraphicsSettings } from './graphicsSettings';

describe('graphics settings', () => {
  it('defaults to the autogen 3D city at high quality', () => {
    expect(parseGraphicsSettings(null)).toEqual({ scenery: 'terrain', quality: 'high' });
  });

  it('keeps valid saved values and drops broken ones', () => {
    expect(parseGraphicsSettings('{"scenery":"terrain","quality":"ultra"}')).toEqual({ scenery: 'terrain', quality: 'ultra' });
    expect(parseGraphicsSettings('{"scenery":"moon","quality":"ultra"}')).toEqual({ scenery: 'terrain', quality: 'ultra' });
    expect(parseGraphicsSettings('not json')).toEqual(DEFAULT_GRAPHICS);
    expect(parseGraphicsSettings('42')).toEqual(DEFAULT_GRAPHICS);
  });

  it('round-trips through storage, and survives blocked storage', () => {
    const map = new Map<string, string>();
    const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
    saveGraphicsSettings({ scenery: 'terrain', quality: 'low' }, storage);
    expect(loadGraphicsSettings(storage)).toEqual({ scenery: 'terrain', quality: 'low' });
    const blocked = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    expect(loadGraphicsSettings(blocked)).toEqual(DEFAULT_GRAPHICS);
    expect(() => saveGraphicsSettings(DEFAULT_GRAPHICS, blocked)).not.toThrow();
  });

  it('gets sharper and heavier from low to ultra', () => {
    const low = renderSettings('low', 2);
    const high = renderSettings('high', 2);
    const ultra = renderSettings('ultra', 2);
    expect(low.shadows).toBe(false);
    expect(low.autogen).toBe(false);
    expect(high.autogen).toBe(true);
    expect(high.tilesError).toBeLessThan(low.tilesError);
    expect(ultra.tilesError).toBeLessThan(high.tilesError);
    expect(ultra.resolutionScale).toBe(2);
    expect(renderSettings('ultra', 3).resolutionScale).toBe(2); // capped
    expect(renderSettings('ultra', NaN).resolutionScale).toBe(1);
  });
});
