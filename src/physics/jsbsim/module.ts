/**
 * Types and loader for the JSBSim WebAssembly module (public/jsbsim/, built by
 * scripts/build-jsbsim.sh from native/jsbsim/bridge.cpp).
 */

/** The C++ `JSBSimBridge` class, as seen from JavaScript. */
export interface JSBSimBridge {
  loadModel(model: string): boolean;
  setDt(dt: number): void;
  /** Handle for a property name, used with get/set. -1 if the name is invalid. */
  bind(name: string): number;
  get(handle: number): number;
  set(handle: number, value: number): void;
  runIC(): boolean;
  run(steps: number): boolean;
  /** 1 = full trim in flight, 2 = settle on the ground. */
  trim(mode: number): boolean;
  gearCount(): number;
  /** Contact point position from the center of gravity, feet, body axes (0 fwd, 1 right, 2 down). */
  gearBodyLocation(unit: number, axis: number): number;
  gearIsWheel(unit: number): boolean;
  gearWow(unit: number): boolean;
  /**
   * The ground as a plane: the terrain elevation applies at (latitude, longitude), radians, and
   * rises by slopeNorth / slopeEast per unit distance north / east (0, 0 = level).
   */
  setGroundPlane(latitude: number, longitude: number, slopeNorth: number, slopeEast: number): void;
  delete(): void;
}

interface JSBSimModule {
  JSBSimBridge: new (root: string) => JSBSimBridge;
}

type ModuleFactory = (options: {
  locateFile: (file: string) => string;
  print: (text: string) => void;
  printErr: (text: string) => void;
}) => Promise<JSBSimModule>;

export interface JSBSimLocation {
  /** URL of jsbsim.mjs, for `import()`. */
  moduleUrl: string;
  /** Folder holding jsbsim.wasm and jsbsim.data: a URL in the browser, a file path in Node. */
  assetDir: string;
}

/**
 * Where the files are served in the app (public/jsbsim). Full URLs on purpose: Vite's dev
 * server rewrites root-relative `import()` paths and refuses to serve /public files that way.
 */
export function browserLocation(pageUrl: string, basePath = '/'): JSBSimLocation {
  const dir = new URL(`${basePath}jsbsim/`, pageUrl).href;
  return { moduleUrl: `${dir}jsbsim.mjs`, assetDir: dir };
}

/** Root of JSBSim's virtual file system inside the module (see --preload-file in the build script). */
const VFS_ROOT = '/jsbsim';

/** Downloads and starts the WebAssembly module, and returns a fresh JSBSim instance. */
export async function loadJSBSim(location: JSBSimLocation): Promise<JSBSimBridge> {
  // Loaded at runtime from /public, not bundled: the module is built separately from the app.
  const imported = (await import(/* @vite-ignore */ location.moduleUrl)) as { default: ModuleFactory };
  const module = await imported.default({
    locateFile: (file) => location.assetDir + file,
    print: () => {},
    printErr: (text) => console.warn('[JSBSim]', text),
  });
  return new module.JSBSimBridge(VFS_ROOT);
}
