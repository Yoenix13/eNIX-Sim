import type { Camera } from '@babylonjs/core/Cameras/camera';
import { Constants } from '@babylonjs/core/Engines/constants';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { AirportLight } from '../island/airportLights';
import type { IslandTerrain } from '../island/IslandTerrain';

/**
 * Airport lights as glowing points: every light of every airport in one mesh drawn as GL points,
 * added onto the HDR image (so the brightest cores roll off to white in the tone mapper).
 *
 * All of a light's behaviour runs in the vertex shader, so the CPU does nothing per frame:
 *  - its beam: it fades out when seen from outside the directions it shines to,
 *  - the PAPI: white when the eye is above the unit's angle, red below (over ±2 arc minutes),
 *  - flashing (the approach "rabbit", runway guard lights),
 *  - size: its true size in pixels, but never under 2 px, so distant lights stay visible,
 *  - haze: lights shine through haze better than the ground does (half the fog density).
 * A point takes the depth of its centre, which is pulled a little towards the camera so that
 * lights set in the pavement still win over the asphalt's polygon offset.
 */
const VERTEX = /* glsl */ `
precision highp float;
// lightColor: rgb, intensity. lightBeam: shine direction x and z (scene), cosine of the beam's
// half-width, cosine of its soft edge (below -1.5: all round). lightExtra: size in m, PAPI angle
// in rad (0: none), flash period in s (0: steady), flash phase. lightDuty: part of the period lit.
// pixelsPerMeter: pixels covered by 1 m seen from 1 m away.
attribute vec3 position;
attribute vec4 lightColor;
attribute vec4 lightBeam;
attribute vec4 lightExtra;
attribute float lightDuty;
uniform mat4 viewProjection;
uniform vec3 eye;
uniform float time;
uniform float pixelsPerMeter;
uniform float fogDensity;
varying vec3 vColor;

void main() {
  vec3 toEye = eye - position;
  float dist = max(length(toEye), 0.01);
  vec3 v = toEye / dist;
  float k = lightColor.a;
  if (lightBeam.w > -1.5) {
    vec2 h = v.xz / max(length(v.xz), 1e-4);
    k *= smoothstep(lightBeam.w, lightBeam.z, dot(h, lightBeam.xy));
  }
  vec3 color = lightColor.rgb;
  if (lightExtra.y > 0.0) {
    float elevation = asin(clamp(v.y, -1.0, 1.0));
    float white = smoothstep(lightExtra.y - 0.0006, lightExtra.y + 0.0006, elevation);
    color = mix(vec3(1.0, 0.06, 0.04), vec3(1.0, 0.93, 0.8), white);
  }
  if (lightExtra.z > 0.0) {
    float t = fract(time / lightExtra.z - lightExtra.w);
    k *= step(t, lightDuty);
  }
  float haze = fogDensity * 0.5 * dist;
  k *= exp(-haze * haze);
  float px = lightExtra.x * pixelsPerMeter / dist;
  float size = max(px, 2.0);
  // A light smaller than 2 px is drawn at 2 px, a little dimmer the smaller it really is.
  k *= clamp(sqrt(px / size), 0.35, 1.0);
  gl_PointSize = size;
  vColor = color * k;
  vec3 pulled = position + v * min(0.4 + dist * 0.004, 6.0);
  gl_Position = viewProjection * vec4(pulled, 1.0);
  if (k < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // off or out of its beam: skip it
}
`;

const FRAGMENT = /* glsl */ `
precision highp float;
uniform float brightness;
varying vec3 vColor;

void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(c, c);
  if (r2 > 1.0) discard;
  // A hot core with a soft halo.
  float glow = exp(-r2 * 5.0) + 0.25 * (1.0 - r2);
  gl_FragColor = vec4(vColor * glow * brightness, 1.0);
}
`;

const DEG = Math.PI / 180;
/** Overall brightness in the HDR image (the sunlit ground is about 0.5). */
const BRIGHTNESS = 6;
/** Beams fade out over this many degrees past their edge. */
const BEAM_SOFT_EDGE = 20;

export class VirtualAirportLights {
  /** Null for an unlit airfield. */
  private readonly mesh: Mesh | null = null;
  private readonly material: ShaderMaterial | null = null;
  private readonly start = performance.now();

  constructor(
    private readonly scene: Scene,
    lights: AirportLight[],
    terrain: IslandTerrain,
  ) {
    const n = lights.length;
    if (n === 0) return;
    const positions = new Float32Array(n * 3);
    const color = new Float32Array(n * 4);
    const beam = new Float32Array(n * 4);
    const extra = new Float32Array(n * 4);
    const duty = new Float32Array(n);
    lights.forEach((l, i) => {
      // Scene axes: x east, y up, z south.
      positions.set([l.e, Math.max(terrain.heightAt(l.e, l.n), 0) + l.height, -l.n], i * 3);
      color.set([...l.color, l.intensity], i * 4);
      if (l.dir && l.beamDeg < 180) {
        const outer = Math.min(l.beamDeg + BEAM_SOFT_EDGE, 180);
        beam.set([l.dir[0], -l.dir[1], Math.cos(l.beamDeg * DEG), Math.cos(outer * DEG) - 1e-3], i * 4);
      } else {
        beam.set([0, 0, 1, -2], i * 4);
      }
      extra.set([l.size, (l.papiDeg ?? 0) * DEG, l.flash?.period ?? 0, l.flash?.phase ?? 0], i * 4);
      duty[i] = l.flash?.duty ?? 1;
    });
    this.mesh = new Mesh('airport lights', scene);
    const data = new VertexData();
    data.positions = positions;
    data.indices = Array.from({ length: n }, (_, i) => i);
    data.applyToMesh(this.mesh, false);
    this.mesh.setVerticesData('lightColor', color, false, 4);
    this.mesh.setVerticesData('lightBeam', beam, false, 4);
    this.mesh.setVerticesData('lightExtra', extra, false, 4);
    this.mesh.setVerticesData('lightDuty', duty, false, 1);
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;

    this.material = new ShaderMaterial(
      'airport lights',
      scene,
      { vertexSource: VERTEX, fragmentSource: FRAGMENT },
      {
        attributes: ['position', 'lightColor', 'lightBeam', 'lightExtra', 'lightDuty'],
        uniforms: ['viewProjection', 'eye', 'time', 'pixelsPerMeter', 'fogDensity', 'brightness'],
        needAlphaBlending: true,
      },
    );
    this.material.pointsCloud = true;
    this.material.backFaceCulling = false;
    this.material.disableDepthWrite = true;
    this.material.alphaMode = Constants.ALPHA_ONEONE;
    this.material.setFloat('brightness', BRIGHTNESS);
    this.mesh.material = this.material;
  }

  /** Once per frame, before drawing: the camera, the clock and the haze for the shader. */
  update(camera: Camera): void {
    if (!this.material) return;
    const engine = this.scene.getEngine();
    this.material.setVector3('eye', camera.position as Vector3);
    this.material.setFloat('time', (performance.now() - this.start) / 1000);
    this.material.setFloat('pixelsPerMeter', engine.getRenderHeight() / (2 * Math.tan(camera.fov / 2)));
    this.material.setFloat('fogDensity', this.scene.fogDensity);
  }

  dispose(): void {
    this.mesh?.dispose();
    this.material?.dispose();
  }
}
