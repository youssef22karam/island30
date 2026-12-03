// The island's exploration bridge, as the overlay sees it: the map, quick travel, teleport and going under.
// The interface and the logic are isle23's (src/ui/explore.ts and src/isle/islands/Explore.js); here they
// run over this engine's islands. All positions are world coordinates in metres: x east, z south.
import { islandSpec } from "../engine/island.js";
import type { EngineState, IslandEngine, IslandWorld, KnownIsland } from "../engine/island.js";
import { seaDistance, seakelpSeaFloor } from "../engine/coast-profile.js";

export type WaterKind = "sea" | "lake" | "river" | "swamp";
export type PlaceKind = "beach" | "lake" | "river" | "swamp";
export type GroundKind = WaterKind | "land";
export type Place = { name: string; vx: number; vz: number; r: number; yaw?: number; face?: { vx: number; vz: number } };
export type Places = { island: { name: string; cx: number; cz: number; half: number; key: string } } & Record<PlaceKind, Place[]>;
export type DiveSpot = { vx: number; vz: number; depth: number; kind: WaterKind };
// Where the eye is in the water: under it or not, which water, how far down the eye is and how deep the water is there (metres).
export type Underwater = { under: boolean; kind: WaterKind; name: string; depth: number; bed: number };
export type IslandMark = { key: string; cx: number; cz: number; half: number; known: boolean; name: string };
export type TeleportOpts = { yaw?: number; bank?: boolean; face?: { vx: number; vz: number } };
export type Explore = {
  readonly ready: boolean;
  readonly busy: boolean;
  where(): { vx: number; vz: number; yaw: number; h: number; kind: GroundKind; mode: string; playerMode: string };
  nameAt(vx: number, vz: number, kind: GroundKind): string;
  sampleAt(vx: number, vz: number): { h: number; kind: GroundKind };
  places(): Places | null;
  // Move the traveller anywhere. opts: { yaw } | { face } | { bank: true } (stand on the nearest dry ground and look back at the point).
  // Land and fresh water are reached on foot, the open sea by boat.
  teleport(vx: number, vz: number, opts?: TeleportOpts): Promise<boolean>;
  // Water to go under: where the traveller is, or the nearest worth it.
  findDive(): DiveSpot | null;
  // Go under there. Returns where, or null if there is no water.
  dive(): DiveSpot | null;
  // Come back up to the surface.
  surface(): void;
  // Hold or let go one of the swimmer's keys ("Space" rises, "KeyC" sinks).
  hold(code: string, on: boolean): void;
  underwater(): Underwater;
  islandsIn(cx: number, cz: number, span: number): IslandMark[];
  mapImage(cx: number, cz: number, span: number, px: number, rgba: Uint8ClampedArray): void;
};

// The colours the waters are drawn in on the map and the buttons: as they look from above.
export const KIND_COLOUR: Record<GroundKind | PlaceKind, string> = {
  beach: "#e2d2a4",
  land: "#80a45c",
  sea: "#3f8fc0",
  lake: "#3f9a9c",
  river: "#7a9668",
  swamp: "#8a7a3e",
};
export const KIND_LABEL: Record<GroundKind | PlaceKind, string> = {
  beach: "Beach",
  land: "Land",
  sea: "Sea",
  lake: "Lake",
  river: "River",
  swamp: "Wetland",
};

// body code -> kind: 0 land, 1 sea, 2 lake, 3 river, 4 tributary channel, 5 swamp, 6 estuary
const KIND: GroundKind[] = ["land", "sea", "lake", "river", "river", "swamp", "river"];
const CELL_SIZE = 8000; // the archipelago's cell
const OPEN_SEA = -40; // the sea floor beyond every island's square
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const mixc = (a: number[], b: number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const DEG = 180 / Math.PI;

// The archipelago's cell hash: which cells hold an island (the home cell always does).
function cellHash(cx: number, cz: number, salt: number, seed: number) {
  let s = (Math.imul(cx | 0, 374761393) + Math.imul(cz | 0, 668265263) + Math.imul(salt | 0, 2246822519) + Math.imul(seed | 0, 1597334677)) | 0;
  s = Math.imul(s ^ (s >>> 13), 1274126177);
  s ^= s >>> 16;
  return (s >>> 0) / 4294967296;
}
const cellHasIsland = (cx: number, cz: number, seed: number) => (cx === 0 && cz === 0) || cellHash(cx, cz, 1, seed) < 0.72;

type Field = ArrayLike<number>;
type Sample = { h: number; wet: number; swamp: number; fresh: number; body: number; seaDist: number };

// Bilinear sample of a per-texel field at island-local metres (texel centres at (i + 0.5) * cell - half).
function bilinear(w: IslandWorld, field: Field, lx: number, lz: number, outside: number) {
  const { N, cell, half } = w;
  const fx = (lx + half) / cell - 0.5;
  const fz = (lz + half) / cell - 0.5;
  if (fx < 0 || fz < 0 || fx > N - 1 || fz > N - 1) return outside;
  const ix = Math.min(Math.floor(fx), N - 2);
  const iz = Math.min(Math.floor(fz), N - 2);
  const u = fx - ix;
  const v = fz - iz;
  const k = iz * N + ix;
  const top = field[k] * (1 - u) + field[k + 1] * u;
  const bottom = field[k + N] * (1 - u) + field[k + N + 1] * u;
  return top * (1 - v) + bottom * v;
}
// Nearest texel of a code field (body, wet).
function nearest(w: IslandWorld, field: Field, lx: number, lz: number, outside: number) {
  const { N, cell, half } = w;
  const ix = Math.round((lx + half) / cell - 0.5);
  const iz = Math.round((lz + half) / cell - 0.5);
  if (ix < 0 || iz < 0 || ix >= N || iz >= N) return outside;
  return field[iz * N + ix];
}
// The water body of a texel; a world without the generator's record is read from what it has.
function bodyAt(w: IslandWorld, lx: number, lz: number) {
  if (w.body) return nearest(w, w.body, lx, lz, 1);
  if (bilinear(w, w.h, lx, lz, OPEN_SEA) >= 0) return 0;
  if (nearest(w, w.wet, lx, lz, 0)) return bilinear(w, w.swamp, lx, lz, 0) > 0.3 ? 5 : 2;
  return 1;
}

export function createExplore(opts: {
  engine: () => IslandEngine | null;
  state: () => EngineState;
  // shown while a far journey is prepared (an island may have to rise first)
  travelling?: (on: boolean) => void;
}): Explore {
  const placeCache = new Map<string, Places>();
  let busy = false;
  const _s: Sample = { h: 0, wet: 0, swamp: 0, fresh: 0, body: 1, seaDist: 0 };

  const isles = (): KnownIsland[] => opts.engine()?.listIslands() ?? [];
  const isleAt = (list: KnownIsland[], vx: number, vz: number) => {
    for (const i of list) if (Math.abs(vx - i.cx) <= i.half && Math.abs(vz - i.cz) <= i.half) return i;
    return null;
  };
  const seaDistOf = (w: IslandWorld): Float32Array => w.seaDist ?? seaDistance(w);

  // height + the island's water fields at a world position; open sea reports body 1 and zeroes elsewhere
  function worldSample(list: KnownIsland[], vx: number, vz: number, out: Sample) {
    const isle = isleAt(list, vx, vz);
    const w = isle?.world;
    if (isle && w) {
      const lx = vx - isle.cx, lz = vz - isle.cz;
      out.h = bilinear(w, w.h, lx, lz, OPEN_SEA);
      out.wet = nearest(w, w.wet, lx, lz, 0);
      out.swamp = bilinear(w, w.swamp, lx, lz, 0);
      out.fresh = bilinear(w, w.fresh, lx, lz, 0);
      out.body = bodyAt(w, lx, lz);
      out.seaDist = bilinear(w, seaDistOf(w), lx, lz, 0);
      return out;
    }
    // beyond every island: the sea floor the shelves run into, never shallower than the open-sea datum
    out.h = Math.min(OPEN_SEA, seakelpSeaFloor(vx, vz));
    out.wet = 0;
    out.swamp = 0;
    out.fresh = 0;
    out.body = 1;
    out.seaDist = 0;
    return out;
  }
  const kindOf = (s: Sample): GroundKind => (s.h >= 0 ? "land" : KIND[s.body] === "land" ? "sea" : KIND[s.body] || "sea");

  // the named body of water at a world position
  function nameAt(vx: number, vz: number, kind: GroundKind) {
    const isle = isleAt(isles(), vx, vz);
    const w = isle?.world;
    if (!isle || !w) return kind === "sea" ? "Open sea" : "";
    const lx = vx - isle.cx, lz = vz - isle.cz;
    if (kind === "sea") return w.name ? "The sea off " + w.name : "Open sea";
    if (kind === "land") return w.name || "";
    const near = (list: { name: string; x: number; z: number; r: number }[]) => {
      let best: { name: string } | null = null, bd = Infinity;
      for (const o of list || []) {
        const d = Math.hypot(o.x - lx, o.z - lz) - (o.r || 0);
        if (d < bd) { bd = d; best = o; }
      }
      return best && bd < 260 ? best.name : "";
    };
    if (kind === "lake") return near(w.lakes) || "Lake";
    if (kind === "swamp") return near(w.marshes) || "Wetland";
    let best = "", bd = Infinity;
    for (const r of w.rivers || [])
      for (let i = 0; i + 1 < r.pts.length; i += 8) {
        const d = Math.hypot(r.pts[i] - lx, r.pts[i + 1] - lz);
        if (d < bd) { bd = d; best = r.name; }
      }
    return best || "River";
  }

  function sampleAt(vx: number, vz: number) {
    worldSample(isles(), vx, vz, _s);
    return { h: _s.h, kind: kindOf(_s) };
  }

  // dry, gentle ground nearest a point (to stand on a bank looking at the water)
  function shoreNear(vx: number, vz: number, reach = 420) {
    const list = isles();
    for (let r = 0; r <= reach; r += 5) {
      const steps = r === 0 ? 1 : Math.max(8, Math.round(r / 4));
      for (let a = 0; a < steps; a++) {
        const ang = (a / steps) * Math.PI * 2;
        const x = vx + Math.cos(ang) * r, z = vz + Math.sin(ang) * r;
        worldSample(list, x, z, _s);
        if (_s.h > 0.45 && _s.h < 9) {
          // a step further from the water, so the view opens over it
          const k = r > 0 ? 3 / r : 0;
          return { vx: x + (x - vx) * k, vz: z + (z - vz) * k };
        }
      }
    }
    return null;
  }

  // Beaches on the open sea: low, gentle ground within a few metres of salt water with a broad flat apron
  // behind it. The best few, well apart, each with the way to face to look out to sea.
  function seaBeaches(d: KnownIsland, w: IslandWorld): Place[] {
    const { N, cell, half, h } = w;
    const sd = seaDistOf(w);
    const body = (k: number) => (w.body ? w.body[k] : h[k] >= 0 ? 0 : w.wet[k] ? 2 : 1);
    const cands: { i: number; j: number; score: number }[] = [];
    for (let j = 6; j < N - 6; j += 2)
      for (let i = 6; i < N - 6; i += 2) {
        const k = j * N + i, hk = h[k];
        // (the berm stands higher here than the raw beach the search was written for)
        if (body(k) !== 0 || hk < 0.5 || hk > 3.4 || sd[k] > 26) continue;
        let flat = 0, sea = 0, fresh = 0;
        for (let dj = -4; dj <= 4; dj++)
          for (let di = -4; di <= 4; di++) {
            const kk = k + dj * N + di, hh = h[kk], b = body(kk);
            if (b === 1) sea++;
            else if (b >= 2) fresh++;
            else if (hh < 4.2) flat++;
            else if (hh > 8) flat--;
          }
        if (sea < 12 || fresh > 0) continue;
        cands.push({ i, j, score: flat + Math.min(sea, 30) * 0.4 });
      }
    cands.sort((a, b) => b.score - a.score);
    const out: (Place & { lx: number; lz: number })[] = [];
    for (const c of cands) {
      if (out.length >= 5) break;
      const lx = (c.i + 0.5) * cell - half, lz = (c.j + 0.5) * cell - half;
      if (out.some((o) => Math.hypot(o.lx - lx, o.lz - lz) < 700)) continue;
      // the way out to sea: toward the deepest salt water 60 m off
      let best = 0, ang = 0;
      for (let a = 0; a < 24; a++) {
        const t = (a / 24) * Math.PI * 2, x = lx + Math.cos(t) * 60, z = lz + Math.sin(t) * 60;
        const depth = bodyAt(w, x, z) === 1 ? -bilinear(w, h, x, z, OPEN_SEA) : -1;
        if (depth > best) { best = depth; ang = t; }
      }
      out.push({ lx, lz, name: "Sea beach", vx: d.cx + lx, vz: d.cz + lz, r: 0, face: { vx: d.cx + lx + Math.cos(ang) * 60, vz: d.cz + lz + Math.sin(ang) * 60 } });
    }
    const points = ["north", "east", "south", "west"];
    return out.map((o) => {
      const t = Math.atan2(o.lx, -o.lz); // 0 north, clockwise
      return { name: "Beach on the " + points[((Math.round(t / (Math.PI / 2)) % 4) + 4) % 4] + " shore", vx: o.vx, vz: o.vz, r: 0, face: o.face };
    });
  }

  // isle23 faces north at yaw 0 and turns west as yaw grows; the engine here takes compass-free degrees from +x toward +z.
  const yawToDeg = (yaw: number) => Math.atan2(-Math.cos(yaw), -Math.sin(yaw)) * DEG;
  const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

  const api: Explore = {
    get ready() {
      const eng = opts.engine();
      return !!eng && !!eng.world && !opts.state().loading;
    },
    get busy() {
      return busy;
    },

    where() {
      const eng = opts.engine();
      const mode = opts.state().mode;
      if (!eng) return { vx: 0, vz: 0, yaw: 0, h: 0, kind: "sea", mode, playerMode: mode };
      const p = eng.getPose();
      const s = sampleAt(p.x, p.z);
      return { vx: p.x, vz: p.z, yaw: p.yaw, h: s.h, kind: s.kind, mode: mode === "survey" ? "look" : mode, playerMode: mode };
    },

    nameAt,
    sampleAt,

    // the island under the traveller (or the nearest one risen, out at sea) and its places
    places() {
      const eng = opts.engine();
      if (!eng) return null;
      const list = isles();
      const p = eng.getPose();
      let d = isleAt(list, p.x, p.z);
      if (!d || !d.world) {
        d = null;
        let bd = Infinity;
        for (const i of list) {
          if (!i.world) continue;
          const dist = Math.hypot(i.cx - p.x, i.cz - p.z);
          if (dist < bd) { bd = dist; d = i; }
        }
      }
      const w = d?.world;
      if (!d || !w) return null;
      const key = d.key + ":" + w.seed;
      const cached = placeCache.get(key);
      if (cached) return cached;
      const isle = d;
      const V = (o: { name: string; x: number; z: number; r: number }): Place => ({ name: o.name, vx: isle.cx + o.x, vz: isle.cz + o.z, r: o.r || 0 });
      const rivers = (w.rivers || [])
        .slice()
        .filter((r) => r.pts.length >= 8)
        .sort((a, b) => Math.max(...b.hw) - Math.max(...a.hw))
        .slice(0, 8)
        .map((r): Place | null => {
          // the widest reach that is river proper (not where it runs through a lake or a marsh)
          const n = r.pts.length / 2;
          let i = -1, wide = 0;
          for (let j = Math.floor(n * 0.12); j < Math.floor(n * 0.9); j++) {
            if (bodyAt(w, r.pts[j * 2], r.pts[j * 2 + 1]) !== 3) continue;
            const dj = Math.min(j, n - 1 - j);
            let clear = true;
            for (const o of [-6, 6]) {
              const q = Math.min(n - 1, Math.max(0, j + o));
              if (bodyAt(w, r.pts[q * 2], r.pts[q * 2 + 1]) !== 3) clear = false;
            }
            const width = r.hw[j] * (clear ? 1 : 0.5) + Math.min(dj, 20) * 0.05;
            if (width > wide) { wide = width; i = j; }
          }
          if (i < 0) return null;
          return { name: r.name, vx: isle.cx + r.pts[i * 2], vz: isle.cz + r.pts[i * 2 + 1], r: r.hw[i] };
        })
        .filter((r): r is Place => !!r);
      const out: Places = {
        island: { name: w.name, cx: isle.cx, cz: isle.cz, half: isle.half, key },
        beach: seaBeaches(isle, w),
        lake: (w.lakes || []).slice().sort((a, b) => b.area - a.area).map(V),
        river: rivers,
        swamp: (w.marshes || []).slice().sort((a, b) => b.area - a.area).map(V),
      };
      placeCache.set(key, out);
      return out;
    },

    async teleport(vx, vz, o = {}) {
      const eng = opts.engine();
      if (!eng || busy || !api.ready) return false;
      busy = true;
      let shown = false;
      try {
        const list = isles();
        const here = eng.getPose();
        const target = isleAt(list, vx, vz);
        let tx = vx, tz = vz, face = o.face ?? null;
        let byBoat = false;
        if (target?.world) {
          if (o.bank) {
            const s = shoreNear(vx, vz);
            if (s) { tx = s.vx; tz = s.vz; face = { vx, vz }; }
          }
          worldSample(list, tx, tz, _s);
          // out of your depth in salt water: arrive at the helm
          byBoat = kindOf(_s) === "sea" && _s.h < -1.2;
        } else {
          byBoat = true;
          // an island that has not risen yet: arrive off its coast and let it rise as you sail in
          const seed = eng.worldSeed;
          const ix = Math.floor((vx + CELL_SIZE / 2) / CELL_SIZE), iz = Math.floor((vz + CELL_SIZE / 2) / CELL_SIZE);
          if (cellHasIsland(ix, iz, seed)) {
            const d = islandSpec(ix, iz, seed);
            const dx = vx - d.cx, dz = vz - d.cz;
            if (Math.abs(dx) <= d.half && Math.abs(dz) <= d.half) {
              const k = (d.half + 90) / Math.max(Math.abs(dx), Math.abs(dz), 1);
              tx = d.cx + dx * k;
              tz = d.cz + dz * k;
              face = { vx: d.cx, vz: d.cz };
            }
          }
        }
        const far = !target || target !== isleAt(list, here.x, here.z) || Math.hypot(tx - here.x, tz - here.z) > 800;
        if (far && opts.travelling) {
          shown = true;
          opts.travelling(true);
          await nextFrame();
          await nextFrame();
        }
        const deg = face && Math.hypot(face.vx - tx, face.vz - tz) > 0.5 ? Math.atan2(face.vz - tz, face.vx - tx) * DEG : yawToDeg(o.yaw ?? here.yaw);
        eng.setMove(0, 0);
        if (byBoat) eng.debugBoat(tx, tz, deg);
        else eng.debugView("walk", tx, tz, deg, -3.5);
        return true;
      } finally {
        if (shown) opts.travelling?.(false);
        busy = false;
      }
    },

    // Where a dive from here would go: fresh water deep enough under the traveller, or the nearest worth diving into.
    findDive() {
      const eng = opts.engine();
      if (!eng || !api.ready) return null;
      const list = isles();
      const p = eng.getPose();
      const probe = (x: number, z: number): DiveSpot | null => {
        worldSample(list, x, z, _s);
        const kind = kindOf(_s);
        if (kind === "land" || kind === "sea") return null;
        return { vx: x, vz: z, depth: -_s.h, kind };
      };
      const here = probe(p.x, p.z);
      if (here && here.depth >= 1.9) return here;
      for (let r = 5; r <= 60; r += 5) {
        let best: DiveSpot | null = null;
        for (let a = 0; a < 16; a++) {
          const s = probe(p.x + Math.cos((a * Math.PI) / 8) * r, p.z + Math.sin((a * Math.PI) / 8) * r);
          if (s && s.depth >= 2.1 && (!best || s.depth > best.depth)) best = s;
        }
        if (best) return best;
      }
      return null;
    },

    dive() {
      const eng = opts.engine();
      if (!eng || !api.ready || busy) return null;
      const spot = api.findDive();
      if (!spot) return null;
      const p = eng.getPose();
      eng.setMove(0, 0);
      let hit = Math.hypot(spot.vx - p.x, spot.vz - p.z) < 1 ? eng.diveHere() : null;
      if (!hit) {
        // step to the water first, then slip under it
        eng.debugView("walk", spot.vx, spot.vz, Math.atan2(spot.vz - p.z, spot.vx - p.x) * DEG, -7);
        hit = eng.diveHere();
      }
      if (!hit) {
        eng.debugDive(spot.vx, clamp(-spot.depth * 0.55, -spot.depth + 0.9, -0.6), spot.vz, yawToDeg(p.yaw), -7);
      }
      return spot;
    },

    // come up for air: on your feet again where the water lets you, afloat where it does not
    surface() {
      const eng = opts.engine();
      if (!eng || opts.state().mode !== "dive") return;
      eng.setKey("KeyE", false);
      eng.setKey("KeyQ", false);
      if (!eng.walkHere()) eng.setMode("walk");
    },

    hold(code, on) {
      const eng = opts.engine();
      if (!eng) return;
      eng.setKey(code === "Space" ? "KeyE" : code === "KeyC" ? "KeyQ" : code, !!on);
    },

    underwater() {
      const eng = opts.engine();
      if (!eng || opts.state().mode !== "dive") return { under: false, kind: "sea", name: "", depth: 0, bed: 0 };
      const p = eng.getPose();
      worldSample(isles(), p.x, p.z, _s);
      const k = kindOf(_s);
      const kind: WaterKind = k === "land" || k === "sea" ? "lake" : k;
      return { under: true, kind, name: nameAt(p.x, p.z, kind), depth: Math.max(0, -p.y), bed: Math.max(0, -_s.h) };
    },

    // islands (risen or not) whose squares touch a map view
    islandsIn(cx, cz, span) {
      const eng = opts.engine();
      if (!eng) return [];
      const seed = eng.worldSeed;
      const known = new Map(isles().map((i) => [i.key, i]));
      const out: IslandMark[] = [];
      const x0 = Math.floor((cx - span / 2 + CELL_SIZE / 2) / CELL_SIZE), x1 = Math.floor((cx + span / 2 + CELL_SIZE / 2) / CELL_SIZE);
      const z0 = Math.floor((cz - span / 2 + CELL_SIZE / 2) / CELL_SIZE), z1 = Math.floor((cz + span / 2 + CELL_SIZE / 2) / CELL_SIZE);
      for (let iz = z0; iz <= z1; iz++)
        for (let ix = x0; ix <= x1; ix++) {
          if (!cellHasIsland(ix, iz, seed)) continue;
          const key = ix + "," + iz;
          const k = known.get(key);
          const d = k ?? islandSpec(ix, iz, seed);
          out.push({ key, cx: d.cx, cz: d.cz, half: d.half, known: !!k?.world, name: k?.world?.name ?? "" });
        }
      return out;
    },

    // A shaded relief map: fills `rgba` (px*px*4) for the square view centred (cx, cz), `span` metres wide.
    mapImage(cx, cz, span, px, rgba) {
      const list = isles();
      const hs = new Float32Array(px * px), bs = new Uint8Array(px * px), coast = new Float32Array(px * px);
      const step = span / px, x0 = cx - span / 2 + step / 2, z0 = cz - span / 2 + step / 2;
      for (let j = 0; j < px; j++)
        for (let i = 0; i < px; i++) {
          const k = j * px + i;
          worldSample(list, x0 + i * step, z0 + j * step, _s);
          hs[k] = _s.h;
          bs[k] = _s.body;
          coast[k] = clamp(1 - (_s.seaDist - 48) / 85, 0, 1) * clamp(1 - Math.max(_s.fresh, _s.swamp) * 1.4, 0, 1);
        }
      const SEA0 = [96, 190, 196], SEA1 = [30, 92, 140], SEA2 = [14, 44, 84];
      const LAKE0 = [86, 168, 170], LAKE1 = [24, 92, 112];
      const RIV0 = [122, 150, 104], RIV1 = [70, 104, 78];
      const SWP0 = [84, 108, 62], SWP1 = [36, 58, 38];
      const SAND = [226, 210, 164], SOIL = [104, 98, 68], LOW = [118, 162, 84], MID = [76, 126, 68], HIGH = [122, 112, 92], PEAK = [196, 190, 180];
      for (let j = 0; j < px; j++)
        for (let i = 0; i < px; i++) {
          const k = j * px + i, h = hs[k], b = bs[k];
          let c: number[];
          if (h < 0) {
            const d = -h;
            if (b === 2) c = mixc(LAKE0, LAKE1, clamp(d / 9, 0, 1));
            else if (b === 3 || b === 4 || b === 6) c = mixc(RIV0, RIV1, clamp(d / 4, 0, 1));
            else if (b === 5) c = mixc(SWP0, SWP1, clamp(d / 2.2, 0, 1));
            else c = d < 12 ? mixc(SEA0, SEA1, d / 12) : mixc(SEA1, SEA2, clamp((d - 12) / 145, 0, 1));
          } else {
            const shoreCol = mixc(mixc(SOIL, LOW, clamp(h / 1.1, 0, 1)), SAND, coast[k]);
            c = h < 2.2 ? mixc(shoreCol, LOW, clamp((h - 0.8) / 1.4, 0, 1)) : h < 60 ? mixc(LOW, MID, (h - 2.2) / 57.8) : h < 200 ? mixc(MID, HIGH, (h - 60) / 140) : mixc(HIGH, PEAK, clamp((h - 200) / 220, 0, 1));
            // hillshade, lit from the north-west
            const hx = hs[j * px + Math.min(px - 1, i + 1)] - hs[j * px + Math.max(0, i - 1)];
            const hz = hs[Math.min(px - 1, j + 1) * px + i] - hs[Math.max(0, j - 1) * px + i];
            const sh = clamp(1 - ((hx + hz) / (step * 2)) * 0.9, 0.55, 1.35);
            c = [c[0] * sh, c[1] * sh, c[2] * sh];
          }
          const o = k * 4;
          rgba[o] = c[0];
          rgba[o + 1] = c[1];
          rgba[o + 2] = c[2];
          rgba[o + 3] = 255;
        }
    },
  };
  return api;
}
