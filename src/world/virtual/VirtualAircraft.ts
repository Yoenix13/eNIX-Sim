import '@babylonjs/loaders/glTF/2.0/glTFLoader';
import '@babylonjs/loaders/glTF/glTFFileLoader';
import { ImportMeshAsync } from '@babylonjs/core/Loading/sceneLoader';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { ANIMATED_NODES, SurfaceAnimator, type AnimatedNode } from '../../aircraft/surfaces';
import type { AircraftState } from '../../physics/types';
import { rotationFromAxes, v3 } from './babylon';
import { bodyAxes, type LocalFrame } from './localFrame';

interface Part {
  node: TransformNode;
  /** The node's own placement from the file; the hinge turn is applied after it. */
  original: Quaternion;
}

/**
 * The aircraft glb in the Babylon.js scene, with its control surfaces, wheels and propeller
 * moving (the same node contract as the Cesium model, see public/models/README.md).
 *
 * The scene is right-handed with Y up, exactly like glTF, so the file loads with no axis flips:
 * the model's +Z is the nose, +Y up and +X the left wing.
 */
export class VirtualAircraft {
  private readonly animator = new SurfaceAnimator();
  private readonly parts: Partial<Record<AnimatedNode, Part>> = {};
  private readonly turn = new Quaternion();

  private constructor(
    private readonly root: TransformNode,
    private readonly frame: LocalFrame,
  ) {}

  static async load(scene: Scene, url: string, frame: LocalFrame): Promise<VirtualAircraft> {
    const root = new TransformNode('aircraft', scene);
    root.rotationQuaternion = new Quaternion();
    const result = await ImportMeshAsync(url, scene);
    for (const mesh of result.meshes) if (!mesh.parent) mesh.parent = root;
    const aircraft = new VirtualAircraft(root, frame);
    const nodes: TransformNode[] = [...result.transformNodes, ...result.meshes];
    for (const name of ANIMATED_NODES) {
      const node = nodes.find((n) => n.name === name);
      if (!node) continue; // missing parts simply do not move
      node.rotationQuaternion ??= Quaternion.FromEulerVector(node.rotation);
      aircraft.parts[name] = { node, original: node.rotationQuaternion.clone() };
    }
    return aircraft;
  }

  /** Every mesh of the aircraft (shadow casters). */
  get meshes(): AbstractMesh[] {
    return this.root.getChildMeshes();
  }

  /** Where the model's origin (on the ground under the main wheels) is in the scene. */
  get position(): Vector3 {
    return this.root.position;
  }

  set visible(v: boolean) {
    this.root.setEnabled(v);
  }

  /** Moves the model to the aircraft's position and attitude, and moves its parts. */
  update(state: AircraftState, dt: number): void {
    v3(this.frame.toScene(state.latitude, state.longitude, state.height), this.root.position);
    const axes = bodyAxes(state.heading, state.pitch, state.roll);
    const left = { x: -axes.right.x, y: -axes.right.y, z: -axes.right.z };
    rotationFromAxes(left, axes.up, axes.forward, this.root.rotationQuaternion ?? undefined);

    const angles = this.animator.update(state, dt);
    for (const name of ANIMATED_NODES) {
      const part = this.parts[name];
      if (!part?.node.rotationQuaternion) continue;
      // Each node sits on its hinge line with its local X along the hinge: turning it about
      // local X, after its own placement, swings the part about the hinge.
      Quaternion.RotationAxisToRef(Vector3.RightReadOnly, angles[name], this.turn);
      part.original.multiplyToRef(this.turn, part.node.rotationQuaternion);
    }
  }

  dispose(): void {
    this.root.dispose(false, true);
  }
}
