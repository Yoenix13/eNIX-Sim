import { describe, expect, it } from 'vitest';
import { DEFAULT_GRAPHICS } from './graphicsSettings';
import { resolveGraphics, urlForSavedWorld, worldFromUrl } from './worldSelection';

describe('world selection', () => {
  it('reads ?world= from the address, ignoring anything else', () => {
    expect(worldFromUrl('?world=real')).toBe('real');
    expect(worldFromUrl('?fm=simple&world=Virtual')).toBe('virtual');
    expect(worldFromUrl('?world=moon')).toBeNull();
    expect(worldFromUrl('')).toBeNull();
  });

  it('defaults to the virtual world', () => {
    expect(resolveGraphics(DEFAULT_GRAPHICS, '').world).toBe('virtual');
  });

  it('lets the address override the saved choice, and keeps the rest', () => {
    const saved = { world: 'virtual', scenery: 'photoreal', quality: 'ultra' } as const;
    expect(resolveGraphics(saved, '?world=real')).toEqual({ ...saved, world: 'real' });
    expect(resolveGraphics({ ...saved, world: 'real' }, '?world=bogus').world).toBe('real');
  });

  it('drops only the world parameter when reloading after a switch', () => {
    expect(urlForSavedWorld('http://localhost:5173/?world=real&fm=simple')).toBe('http://localhost:5173/?fm=simple');
    expect(urlForSavedWorld('http://localhost:5173/')).toBe('http://localhost:5173/');
  });
});
