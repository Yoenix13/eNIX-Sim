import {
  Cartesian3,
  CustomShader,
  CustomShaderMode,
  Ellipsoid,
  LightingModel,
  Matrix4,
  UniformType,
  type Camera,
} from 'cesium';

/**
 * "Autogen" facades for the OpenStreetMap buildings, the way Microsoft Flight Simulator dresses
 * cities that have no photo-scanned 3D model: every building keeps its real footprint and
 * height from OpenStreetMap, and a shader paints walls, floors and windows on it.
 *
 * Casablanca's look: white and cream plastered walls (Casa Blanca, "white house"), a few warm
 * ochre ones, flat light concrete roofs, and rows of dark windows about 3 m apart.
 *
 * Precision: GPU shaders use 32-bit floats, which cannot hold positions on the Earth (millions
 * of meters) to the centimeter. So the pattern is computed relative to a local origin near the
 * camera (`ORIGIN_REBASE`), passed in eye coordinates every frame.
 */

/** Move the local origin when the camera gets this far from it (m). The pattern jumps once. */
const ORIGIN_REBASE = 50_000;

const FRAGMENT_SHADER = /* glsl */ `
float autogenHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

// Smooth value noise: colors drift gradually from building to building, with no seams on walls.
float autogenNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = autogenHash(i);
  float b = autogenHash(i + vec2(1.0, 0.0));
  float c = autogenHash(i + vec2(0.0, 1.0));
  float d = autogenHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// 1 inside [lo, hi] of each repeat of x, 0 outside, blurred by the pixel footprint w so the
// windows do not shimmer; far away it fades to the average (hi - lo).
float autogenPulse(float x, float lo, float hi, float w) {
  float cov = hi - lo;
  if (w > 0.5) return cov;
  float f = fract(x);
  float m = smoothstep(lo - w, lo + w, f) - smoothstep(hi - w, hi + w, f);
  return mix(m, cov, smoothstep(0.2, 0.5, w));
}

void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
  vec3 posEC = fsInput.attributes.positionEC;
  // Flat face normal from the screen-space slope of the surface (buildings are flat faces).
  vec3 n = normalize(cross(dFdx(posEC), dFdy(posEC)));
  if (dot(n, posEC) > 0.0) n = -n; // face the camera

  vec3 up = normalize(u_upEC);
  vec3 east = normalize(u_eastEC);
  vec3 north = cross(up, east);
  vec3 p = posEC + u_cameraOffsetEC; // meters from the local origin, eye-space axes
  float h = dot(p, up);
  vec2 ground = vec2(dot(p, east), dot(p, north));
  float upness = dot(n, up);

  // Walls: whites and creams, with now and then a warm ochre building.
  float tone = autogenNoise(ground / 35.0);
  float warm = smoothstep(0.78, 0.92, autogenNoise(ground / 60.0 + 17.0));
  vec3 wall = mix(vec3(0.93, 0.92, 0.88), vec3(0.86, 0.81, 0.71), tone);
  wall = mix(wall, vec3(0.80, 0.62, 0.42), warm * 0.8);
  // Weathering: some walls a little greyer than others.
  float grime = 0.92 + 0.08 * autogenNoise(ground / 20.0 + 5.0);

  // Roofs: flat light concrete, a few darker patches (tanks, terraces).
  vec3 roof = mix(vec3(0.72, 0.71, 0.68), vec3(0.58, 0.57, 0.55), autogenNoise(ground / 9.0));

  vec3 color;
  float roughness;
  if (upness > 0.6) {
    color = roof;
    roughness = 0.95;
  } else {
    // Facade coordinates: across the wall (bays of 3.2 m) and up (floors of 3.1 m).
    vec3 along = normalize(cross(up, n));
    float s = dot(p, along) / 3.2;
    float v = h / 3.1;
    float window = autogenPulse(s, 0.22, 0.78, fwidth(s)) * autogenPulse(v, 0.30, 0.82, fwidth(v));
    // Some shutters closed, some blinds down: not every window the same.
    float bay = autogenHash(vec2(floor(s), floor(v)) + floor(ground / 50.0));
    window *= bay > 0.12 ? 1.0 : 0.35;
    // Glass: dark, reflecting more sky at grazing angles.
    float grazing = pow(1.0 - abs(dot(n, normalize(-posEC))), 3.0);
    vec3 glass = mix(vec3(0.07, 0.09, 0.12), vec3(0.42, 0.50, 0.60), grazing);
    glass *= 0.85 + 0.3 * bay;
    color = mix(wall * grime, glass, window);
    roughness = mix(0.9, 0.15, window);
  }

  material.diffuse = color;
  material.roughness = roughness;
  material.normalEC = n;
}
`;

export class AutogenFacades {
  readonly shader = new CustomShader({
    mode: CustomShaderMode.MODIFY_MATERIAL,
    lightingModel: LightingModel.PBR,
    uniforms: {
      u_upEC: { type: UniformType.VEC3, value: new Cartesian3(0, 0, 1) },
      u_eastEC: { type: UniformType.VEC3, value: new Cartesian3(1, 0, 0) },
      u_cameraOffsetEC: { type: UniformType.VEC3, value: new Cartesian3() },
    },
    fragmentShaderText: FRAGMENT_SHADER,
  });

  private origin: Cartesian3 | null = null;
  private readonly up = new Cartesian3();
  private readonly east = new Cartesian3();
  private readonly scratch = new Cartesian3();

  /** Call once per frame, after the camera has moved. */
  update(camera: Camera): void {
    const cam = camera.positionWC;
    if (!this.origin || Cartesian3.distance(cam, this.origin) > ORIGIN_REBASE) {
      // New local origin on the ground below the camera.
      this.origin = Ellipsoid.WGS84.scaleToGeodeticSurface(cam, new Cartesian3()) ?? Cartesian3.clone(cam);
      Ellipsoid.WGS84.geodeticSurfaceNormal(this.origin, this.up);
      // East is horizontal and at right angles to the Earth's axis (z).
      Cartesian3.normalize(new Cartesian3(-this.up.y, this.up.x, 0), this.east);
    }
    const view = camera.viewMatrix;
    const offset = Cartesian3.subtract(cam, this.origin, this.scratch); // doubles, before the float cut
    this.shader.setUniform('u_cameraOffsetEC', Matrix4.multiplyByPointAsVector(view, offset, new Cartesian3()));
    this.shader.setUniform('u_upEC', Matrix4.multiplyByPointAsVector(view, this.up, new Cartesian3()));
    this.shader.setUniform('u_eastEC', Matrix4.multiplyByPointAsVector(view, this.east, new Cartesian3()));
  }
}
