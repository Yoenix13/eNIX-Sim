import { Matrix3, Matrix4, Model, ShadowMode, type Scene } from 'cesium';
import type { AircraftState } from '../physics/types';
import { aircraftModelMatrix } from './placement';

/**
 * The aircraft as a 3D model in the Cesium scene.
 *
 * Any glTF/GLB file works. The placeholder in public/models has its origin on the ground
 * under the main wheels and a node called "propeller"; a real model should do the same
 * (or the propeller simply will not spin).
 */
export class AircraftModel {
  private model: Model | null = null;
  private propellerAngle = 0;
  private readonly matrix = new Matrix4();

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

  /** Moves the model to the aircraft's position and attitude, and turns the propeller. */
  update(state: AircraftState, dt: number): void {
    if (!this.model) return;
    aircraftModelMatrix(state, this.matrix);
    Matrix4.clone(this.matrix, this.model.modelMatrix);

    if (!this.model.ready) return;
    const propeller = this.model.getNode('propeller');
    if (!propeller) return;
    // RPM → radians per frame. Above ~10 rev/s the blades blur anyway, so cap the visual speed.
    const revPerSec = Math.min(state.engineRpm / 60, 8.5);
    this.propellerAngle = (this.propellerAngle + revPerSec * 2 * Math.PI * dt) % (2 * Math.PI);
    const base = propeller.originalMatrix;
    const spin = Matrix4.fromRotationTranslation(Matrix3.fromRotationZ(this.propellerAngle));
    propeller.matrix = Matrix4.multiply(base, spin, propeller.matrix ?? new Matrix4());
  }

  destroy(): void {
    if (this.model && !this.scene.isDestroyed()) this.scene.primitives.remove(this.model);
    this.model = null;
  }
}
