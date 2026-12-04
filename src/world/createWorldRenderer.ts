import type { WorldKind } from './graphicsSettings';
import type { WorldOptions, WorldRenderer } from './WorldRenderer';

/**
 * Creates the renderer for the chosen world. Each one is a dynamic import, so the browser only
 * downloads the library it needs: Babylon.js for Virtual, CesiumJS (several MB) for Real world.
 */
export async function createWorldRenderer(kind: WorldKind, container: HTMLElement, options: WorldOptions): Promise<WorldRenderer> {
  if (kind === 'real') {
    const { RealWorldRenderer } = await import('./real/RealWorldRenderer');
    return RealWorldRenderer.create(container, options);
  }
  const { VirtualWorldRenderer } = await import('./virtual/VirtualWorldRenderer');
  return VirtualWorldRenderer.create(container, options);
}
