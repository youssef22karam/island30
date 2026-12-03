export interface Waterway {
  name: string;
  x: number;
  z: number;
  r: number;
  area: number;
  maxDepth: number;
  length: number;
  pts: number[];
  hw: number[];
  kind: string;
  outlet: string;
  navigable: boolean;
}
export interface IslandWorld {
  name: string;
  seed: number;
  N: number;
  cell: number;
  half: number;
  h: Float32Array;
  wet: Uint8Array;
  inl: Float32Array;
  swamp: Float32Array;
  fresh: Float32Array;
  rivers: Waterway[];
  lakes: Waterway[];
  marshes: Waterway[];
  landArea: number;
  maxHeight: number;
  /** Water body per texel: 0 land, 1 sea, 2 lake, 3 river, 4 tributary channel, 5 swamp, 6 estuary. */
  body?: Uint8Array;
  /** Metres to the nearest sea texel (set when the coast is shaped). */
  seaDist?: Float32Array;
}
/** An island met so far: its square in world metres and, once it has risen, its world. */
export interface KnownIsland {
  key: string;
  ix: number;
  iz: number;
  cx: number;
  cz: number;
  half: number;
  world: IslandWorld | null;
}
export interface IslandSpec {
  ix: number;
  iz: number;
  cx: number;
  cz: number;
  seed: number;
  N: number;
  cell: number;
  span: number;
  half: number;
  isHome: boolean;
}
/** The island of an archipelago cell (whether the cell holds one is the cell hash's business). */
export function islandSpec(ix: number, iz: number, seed: number): IslandSpec;
export interface EngineState {
  loading: boolean;
  progress: number;
  label: string;
  mode: string;
  island: string;
  place: string;
  fps: number;
  hour: number;
  depth: number;
  speed: number;
  heading: number;
  altitude?: number;
  hs: number;
  water: string;
  error: string | null;
  warning?: string | null;
  warningDetail?: string | null;
  seed: number;
  storm?: number;
  waveHeight?: number;
}
export interface IslandEngine {
  regenerate(seed: number): void;
  setMode(mode: string): void;
  teleport(type: string, name?: string): void;
  setKey(key: string, pressed: boolean): void;
  setStorm(value: number): void;
  setWeather(value: number): void;
  setWaveHeight(value: number): void;
  setHour(value: number): void;
  setMist(value: number): void;
  setPlaying(playing: boolean): void;
  setQuality(quality: string): void;
  setVegetation(enabled: boolean): void;
  setAutoOrbit(enabled: boolean): void;
  getCamera(): { x: number; y: number; z: number };
  /** Where the traveller is and which way they face: yaw 0 faces north (-z) and grows to the west. */
  getPose(): { x: number; y: number; z: number; yaw: number; mode: string };
  listIslands(): KnownIsland[];
  readonly worldSeed: number;
  /** Boat camera: "Chase" (third person, orbit and zoom) or "Helm" (first person at the wheel). */
  setCameraMode(mode: string): void;
  setThrottle(value: number): void;
  rightBoat(): void;
  dive(type?: string, name?: string): { x: number; y: number; z: number; bedDepth: number; name: string } | null;
  debugDive(x: number, y: number, z: number, yaw?: number, pitch?: number): void;
  stirWater(strength?: number): void;
  /** Analog movement for touch sticks: x strafes right, y goes forward, both -1..1. */
  setMove(x: number, y: number): void;
  setRun(value: boolean): void;
  setUnderwaterWalk(value: boolean): void;
  /** Start walking where the view is. False when there is no ground or fresh water there. */
  walkHere(): boolean;
  /** Dive where the view is. Null when there is no fresh water deep enough there. */
  diveHere(): { x: number; y: number; z: number; bedDepth: number; name: string } | null;
  readonly kelpStats: { tiles: number; visibleTiles: number; meshes: number; submerged: boolean } | null;
  capture(): string;
  setPaused(value: boolean): void;
  getFreshwaterView(
    type: string,
    name?: string,
  ): { x: number; z: number; lx: number; lz: number; name: string } | null;
  debugView(
    mode: string,
    x: number,
    z: number,
    yaw: number,
    pitch: number,
    height?: number,
  ): void;
  debugBoat(x: number, z: number, heading: number): void;
  getBoatState(): {
    throttle: number;
    speed: number;
    power: number;
    roll: number;
    pitch: number;
    capsized: boolean;
    camera: string;
  };
  world: IslandWorld | null;
  currentCenter: { x: number; z: number } | null;
  renderer: { domElement: HTMLCanvasElement };
  shaderError: string | null;
  dispose(): void;
}
export function createIslandEngine(
  element: HTMLElement,
  onState: (state: Partial<EngineState>) => void,
): IslandEngine;
export class IslandAudio {
  setMuted(muted: boolean): Promise<void>;
  update(state: unknown): void;
  dispose(): void;
}
