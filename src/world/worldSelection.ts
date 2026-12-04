import { WORLD_KINDS, type GraphicsSettings, type WorldKind } from './graphicsSettings';

/**
 * Which world to start: `?world=virtual` or `?world=real` in the address wins (handy for links
 * and tests), otherwise the choice saved from the Graphics panel. Pure, so it can be tested.
 */
export function worldFromUrl(search: string): WorldKind | null {
  const value = new URLSearchParams(search).get('world')?.trim().toLowerCase();
  return WORLD_KINDS.includes(value as WorldKind) ? (value as WorldKind) : null;
}

/** The saved settings with the world the address asks for, if it asks for a valid one. */
export function resolveGraphics(saved: GraphicsSettings, search: string): GraphicsSettings {
  const fromUrl = worldFromUrl(search);
  return fromUrl ? { ...saved, world: fromUrl } : saved;
}

/**
 * The address to reload after picking a world in the Graphics panel: the same page without a
 * `world` parameter, so the newly saved choice applies (other parameters such as ?fm= stay).
 */
export function urlForSavedWorld(href: string): string {
  const url = new URL(href);
  url.searchParams.delete('world');
  return url.toString();
}
