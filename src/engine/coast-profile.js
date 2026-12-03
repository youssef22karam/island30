/* =============================================================================
   coast-profile.js — the beach elevation and the slope of the sea bed, taken
   exactly from isle23 (src/isle/islands/ArchipelagoData.js: shapeCoast +
   worldSample + fillSunkenPockets, IslandGen.js: seaDistance and
   marine/SeakelpMath.js: seakelpFloorRaw / seakelpSeaFloor).

   isle23 runs island29's own generator untouched and then gives every coast
   the same profile; this module applies that profile to the island grid here,
   in the same order and with the same constants:

     beach     a MONOTONE remap of height (the shoreline stays where it was,
               nothing folds): the dry beach rises quickly to a raised berm
               (~0.9 m), the foreshore drops away with a gentle but definite
               steepness, and both fade back to identity a few metres up / down
               so hills and sea beds are untouched. Swamps keep their flatness.
     dry floor land well inland of the sea line that still sits below the sea
               surface (and is not a lake, river, marsh or swamp) is lifted dry.
     sea slope under the open sea the island shelf (untouched down to 3.5 m)
               runs smoothly into the multi-depth sea floor: reefs and shoals,
               kelp basins, canyons and trenches.
     pockets   every below-sea texel must be reachable from the open sea or
               belong to inland water; anything else is lifted to a dry floor.

   Shared by the terrain worker (so plants are scattered on the final ground)
   and the main thread (the fallback generator).
============================================================================= */

const { sin, cos, abs, max, exp } = Math;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// isle23's sstep: also used with a > b (a falling edge), so no ordering is assumed.
const sstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export const SEA_FLOOR = -40; // the generator's deep-sea datum: its island grids fall off to exactly this

// Open ocean beyond an island's square is drawn at the deep datum, so shoals of the
// sea floor fade out over this many metres before the rim (deeper floor is kept).
const RIM = 320;

// --------------------------------------------------------------------- sea floor
// Continuous multi-depth sea floor across the whole sea: sunlit shallow reefs and
// shoals (~ -6 to -24 m), mid-depth kelp basins (~ -35 to -70 m), deep canyons
// (~ -90 to -135 m) down to trenches (~ -165 to -210 m), C1-smoothly capped below
// sea level so open-ocean seamounts stay submerged.
export const seakelpFloorRaw = (x, z) => {
  const u = sin(x * 0.0045 + cos(z * 0.0038) * 1.5) * 0.5 + cos(z * 0.0041 - sin(x * 0.0033) * 1.5) * 0.5;
  const v = sin(x * 0.013 - z * 0.011 + 1.7) * 0.5 + cos(x * 0.009 + z * 0.015 - 0.8) * 0.5;
  const w = sin(x * 0.029 + sin(z * 0.025)) * 0.5 + cos(z * 0.027 - cos(x * 0.021)) * 0.5;
  const tr = max(0, 1 - abs(sin(x * 0.0027 + z * 0.0021 + sin(x * 0.0045) * 0.8)) * 4.2);
  const trench = tr * tr * -68;
  const pk = max(0, u * 0.6 + v * 0.4 - 0.15);
  const peak = pk * pk * 48;
  return -62 + u * 64 + v * 28 + w * 11 + trench + peak;
};

export const seakelpSeaFloor = (x, z) => {
  const raw = seakelpFloorRaw(x, z);
  if (raw <= -18) return raw;
  return -6.0 - 12.0 * exp(-(raw + 18.0) / 12.0);
};

// ---------------------------------------------------------------- coastal profile
export function shapeCoast(h, seaDist, swamp, fresh, wet) {
  const k = 1 - clamp(swamp * 1.5, 0, 1) * 0.85;
  if (h >= 0) {
    const lift = (0.62 * (1 - Math.exp(-h / 0.16)) + 0.3 * sstep(0.2, 1.6, h)) * (1 - sstep(3.5, 8.5, h));
    h += lift * k;
  } else {
    const drop = 0.85 * (1 - Math.exp(h / 0.45)) * (1 - sstep(-9, -3.5, h));
    h -= drop * k;
  }
  if (!wet) {
    const dry = sstep(3, 12, seaDist) * (1 - clamp(fresh * 2.2 + swamp * 2.2, 0, 1));
    if (dry > 0) {
      const floor = 0.45 + 0.3 * sstep(12, 40, seaDist);
      if (h < floor) h += (floor - h) * dry * sstep(-4, 0.6, h);
    }
  }
  return h;
}

// Water body of a texel: 0 land, 1 sea, 2 lake, 3 river, 4 tributary channel, 5 swamp, 6 estuary.
// The generator records it; a world without the record falls back to what it can tell.
function bodyOf(w) {
  if (w.body) return w.body;
  const NN = w.N * w.N, b = new Uint8Array(NN);
  for (let k = 0; k < NN; k++) {
    if (w.h[k] >= 0) continue;
    b[k] = (w.wet && w.wet[k]) || (w.inl && w.inl[k] > 0.6) ? (w.swamp && w.swamp[k] > 0.3 ? 5 : 2) : 1;
  }
  return b;
}

// Per-texel distance (metres) to the nearest SEA cell (body === 1): the same two-pass
// chamfer the generator uses, cached on the world.
export function seaDistance(w) {
  if (w.seaDist) return w.seaDist;
  const { N, cell } = w;
  const body = bodyOf(w);
  const total = N * N;
  const dist = new Float32Array(total);
  for (let i = 0; i < total; i++) dist[i] = body[i] === 1 ? 0 : 1e9;
  const stepA = cell;
  const stepD = cell * Math.SQRT2;
  for (let row = 0; row < N; row++)
    for (let col = 0; col < N; col++) {
      const idx = row * N + col;
      let best = dist[idx];
      if (col > 0) best = Math.min(best, dist[idx - 1] + stepA);
      if (row > 0) best = Math.min(best, dist[idx - N] + stepA);
      if (col > 0 && row > 0) best = Math.min(best, dist[idx - N - 1] + stepD);
      if (col < N - 1 && row > 0) best = Math.min(best, dist[idx - N + 1] + stepD);
      dist[idx] = best;
    }
  for (let row = N - 1; row >= 0; row--)
    for (let col = N - 1; col >= 0; col--) {
      const idx = row * N + col;
      let best = dist[idx];
      if (col < N - 1) best = Math.min(best, dist[idx + 1] + stepA);
      if (row < N - 1) best = Math.min(best, dist[idx + N] + stepA);
      if (col < N - 1 && row < N - 1) best = Math.min(best, dist[idx + N + 1] + stepD);
      if (col > 0 && row < N - 1) best = Math.min(best, dist[idx + N - 1] + stepD);
      dist[idx] = best;
    }
  w.seaDist = dist;
  return dist;
}

// The sea floor the shelf runs into, at world coordinates; `edge` is the distance in from the island square's rim.
export function seaFloorAt(vx, vz, edge = Infinity) {
  const floor = seakelpSeaFloor(vx, vz);
  if (edge >= RIM || floor <= SEA_FLOOR) return floor;
  return SEA_FLOOR + (floor - SEA_FLOOR) * sstep(0, RIM, edge);
}

// Height of one texel after the coastal profile (isle23's worldSample, at a texel centre).
// s: the generator's height there; the fields are that texel's own.
export function coastHeight(s, vx, vz, edge, seaDist, swampV, freshV, wetV, bodyV) {
  // the grid's own rim already falls to SEA_FLOOR; this fade is seam insurance
  const f = sstep(0, 80, edge);
  const wet = f >= 0.5 ? wetV : 0;
  const swamp = swampV * f;
  const fresh = freshV * f;
  const body = f >= 0.5 ? bodyV : 1;
  let h = SEA_FLOOR + (s - SEA_FLOOR) * f;
  // raised beach berm + steeper foreshore, sunken dry pockets filled
  if (h > -12 && h < 12) h = shapeCoast(h, seaDist, swamp, fresh, wet > 0);
  // lake, river and wetland beds keep the relief they were given
  if (body >= 2 && h < -0.3) return h;
  // Under the open sea (shoreline and surf zone s >= -3.5 untouched) the island shelf runs into the sea floor.
  if (s < -3.5 && body <= 1 && !wet) {
    const inlandGuard = 1 - clamp(fresh * 3 + swamp * 3, 0, 1);
    const seaBlend = Math.max(1 - f, sstep(-3.5, -34.0, s) * inlandGuard);
    h = h + (seaFloorAt(vx, vz, edge) - h) * seaBlend;
  } else if (f < 1) {
    h = seaFloorAt(vx, vz, edge) * (1 - f) + h * f;
  }
  return h;
}

// Safety net: every below-sea texel must be reachable from the open sea through below-sea
// texels (a flood fill seeded in deep water), or belong to inland water. Anything else is a
// sunken pocket of dry beach / land that would show the sea plane as a puddle: lift it.
export function fillSunkenPockets(w) {
  const { N, h, wet, swamp } = w;
  const body = bodyOf(w);
  const n = N * N;
  const seen = new Uint8Array(n);
  const queue = new Int32Array(n);
  let qh = 0, qt = 0;
  for (let k = 0; k < n; k++) {
    if (h[k] < -2.5) {
      seen[k] = 1;
      queue[qt++] = k;
    }
  }
  while (qh < qt) {
    const k = queue[qh++];
    const i = k % N, j = (k - i) / N;
    if (i > 0) { const m = k - 1; if (!seen[m] && h[m] < 0.02) { seen[m] = 1; queue[qt++] = m; } }
    if (i < N - 1) { const m = k + 1; if (!seen[m] && h[m] < 0.02) { seen[m] = 1; queue[qt++] = m; } }
    if (j > 0) { const m = k - N; if (!seen[m] && h[m] < 0.02) { seen[m] = 1; queue[qt++] = m; } }
    if (j < N - 1) { const m = k + N; if (!seen[m] && h[m] < 0.02) { seen[m] = 1; queue[qt++] = m; } }
  }
  let lifted = 0;
  for (let k = 0; k < n; k++) {
    const v = h[k];
    if (v >= 0.02 || seen[k]) continue;
    if (body[k] >= 2 || (wet && wet[k] > 0) || (swamp && swamp[k] > 0.2)) continue;
    h[k] = 0.18 + Math.max(v, -1) * -0.12;
    lifted++;
  }
  return lifted;
}

// Apply the whole profile to a generated island, in place. `spec` carries the island's
// centre in world metres (cx, cz) — the sea floor is one field across the whole sea.
export function applyCoastProfile(w, spec, pockets = true) {
  const { N, cell, h } = w;
  const half = w.half ?? (N * cell) / 2;
  const cx = spec?.cx ?? 0, cz = spec?.cz ?? 0;
  const body = bodyOf(w), wet = w.wet, swamp = w.swamp, fresh = w.fresh;
  const sd = seaDistance(w);
  let top = -Infinity;
  for (let j = 0; j < N; j++) {
    const lz = (j + 0.5) * cell - half;
    for (let i = 0; i < N; i++) {
      const k = j * N + i;
      const lx = (i + 0.5) * cell - half;
      const edge = half - Math.max(Math.abs(lx), Math.abs(lz));
      const v = coastHeight(h[k], cx + lx, cz + lz, edge, sd[k], swamp ? swamp[k] : 0, fresh ? fresh[k] : 0, wet ? wet[k] : 0, body[k]);
      h[k] = v;
      if (v > top) top = v;
    }
  }
  if (pockets) fillSunkenPockets(w);
  if (Number.isFinite(top) && typeof w.maxHeight === "number") w.maxHeight = Math.max(w.maxHeight, top);
  return w;
}
