import { Matrix3, Matrix4, Model, ShadowMode, type ModelNode, type Scene } from 'cesium';
import type { AircraftState } from '../../physics/types';
import { aircraftModelMatrix } from './placement';
import { ANIMATED_NODES, SurfaceAnimator, type AnimatedNode } from '../../aircraft/surfaces';

/**
 * The aircraft as a 3D model in the Cesium scene, with its control surfaces, wheels and
 * propeller moving.
 *
 * Any glTF/GLB file works if it follows the contract in public/models/README.md: origin on the
 * ground under the main wheels, and the moving parts as nodes named as in `ANIMATED_NODES`,
 * each turning about its local X axis (see surfaces.ts). Missing nodes simply do not move.
 */
export class AircraftModel {
  private model: Model | null = null;
  private readonly animator = new SurfaceAnimator();
  private nodes: Partial<Record<AnimatedNode, ModelNode>> | null = null;
  private readonly matrix = new Matrix4();
  private readonly rotation = new Matrix3();
  private readonly turn = new Matrix4();

  private constructor(private readonly scene: Scene) {}

  static async load(scene: Scene, url: string): Promise<AircraftModel> {
    const aircraft = new AircraftModel(scene);
    const model = await Model.fromGltfAsync({
      url,
      // Keep the aircraft visible as a few pixels even when the tower camera is far away.
      minimumPixelSize: 24,
      // Casts a shadow when scene shadows are on.
      shadows: ShadowMode.ENABLED,
    });
    if (scene.isDestroyed()) {
      model.destroy();
      return aircraft;
    }
    scene.primitives.add(model);
    aircraft.model = model;
    return aircraft;
  }

  set visible(v: boolean) {
    if (this.model) this.model.show = v;
  }

  /** Moves the model to the aircraft's position and attitude, and moves its parts. */
  update(state: AircraftState, dt: number): void {
    if (!this.model) return;
    aircraftModelMatrix(state, this.matrix);
    Matrix4.clone(this.matrix, this.model.modelMatrix);

    const angles = this.animator.update(state, dt);
    if (!this.model.ready) return;
    this.nodes ??= this.findNodes(this.model);
    for (const name of ANIMATED_NODES) {
      const node = this.nodes[name];
      if (!node) continue;
      // Each node sits on its hinge line with its local X along the hinge: turning it about
      // local X, after its own placement, swings the part about the hinge.
      Matrix3.fromRotationX(angles[name], this.rotation);
      Matrix4.fromRotation(this.rotation, this.turn);
      node.matrix = Matrix4.multiply(node.originalMatrix, this.turn, node.matrix ?? new Matrix4());
    }
  }

  private findNodes(model: Model): Partial<Record<AnimatedNode, ModelNode>> {
    const found: Partial<Record<AnimatedNode, ModelNode>> = {};
    for (const name of ANIMATED_NODES) {
      const node = model.getNode(name);
      if (node) found[name] = node;
    }
    return found;
  }

  destroy(): void {
    if (this.model && !this.scene.isDestroyed()) this.scene.primitives.remove(this.model);
    this.model = null;
  }
}
