# Island — living archipelago

island29's engine (Three.js: islands, rivers, lakes, wetlands, surf, boat, diving) with isle23's coast, interface,
map, teleport and boat cameras, and redesigned plants. React + Vite + Tailwind, single-file build.

```
npm install
npm run build        # -> dist/index.html (everything inlined)
```

Sources over 30 KB are mirrored as byte parts in `<file>.parts/` — run `node tools/split.mjs` after editing a whole
file, `node tools/reassemble.mjs` to rebuild the wholes from the parts.

## Beach elevation and sea slope: isle23's, exactly

`src/engine/coast-profile.js` is isle23's coastal profile (`ArchipelagoData.js`: `shapeCoast`, `worldSample`,
`fillSunkenPockets`; `IslandGen.js`: `seaDistance`; `SeakelpMath.js`: the sea floor), applied to the island grid in
place of the old Dean-profile `shapeBeaches`:

| | |
| --- | --- |
| beach | a monotone remap of height: the dry beach rises quickly to a raised berm (~0.9 m), then eases back to the land by 8.5 m |
| dry floor | land inland of the sea line that still sat below the sea surface is lifted dry |
| sea slope | the shelf is untouched to 3.5 m, then runs into the multi-depth sea floor (reefs and shoals, basins, canyons, trenches to ~210 m) |
| pockets | below-sea texels the open sea cannot reach, and that are not inland water, are lifted |

The terrain worker applies it *before* the plants are scattered, so they stand on the final ground.

Checked against isle23's own sampler on a generated island (same generator, same seed): **0 difference on all
65,152 coast, sea and land texels**. Two things differ on purpose: lake and river beds keep this engine's own relief,
and in the outer 320 m of an island's square shoals ease down to the −40 m open-ocean datum this engine draws beyond it.

## Interface, map and teleport: isle23's

* `src/ui/Hud.tsx`, `src/styles/isle.css` — the round menu button and FPS chip, Look / Walk / Boat, the settings
  column (quality, sun & time, weather presets and sliders, boat camera, world), the speed gauge and prompt chip,
  the stick, the run button and the boat pads.
* `src/App.tsx` — the rail (map, quick travel, full screen), the Dive / Surface pill, the underwater chip and the
  rise / sink buttons, toasts.
* `src/ui/MapPanel.tsx` — the shaded-relief map: drag to pan, pinch or wheel to zoom, tap to drop a pin, Teleport.
* `src/ui/explore.ts` — the bridge they talk through (isle23's `Explore.js`) over this engine: sampling, place
  names, sea beaches, the island's lakes / rivers / wetlands, the relief, teleport and diving. Land and fresh water
  are reached on foot; the open sea (and an island that has not risen yet) by boat.

Keys: `1` Look · `2` Walk · `3` Boat · `H` interface · `V` boat camera · `T` run/pause time · `X` dive / surface ·
`M` map · `F` full screen · `R` right the boat.

## Boat cameras: isle23's

`src/engine/boat-runtime.js` — `V` changes between **Chase** (third person: drag orbits the boat, wheel or pinch
zooms 6–40 m, and under way the camera swings back behind the stern) and **Helm** (first person at the wheel, the
head half steadied against roll and pitch).

## Plants

* **Fronds** are no longer flat strips: leaflets hang from an arching rachis on both sides, more steeply toward the
  tip, with each half lit on its own (palms, tree ferns, ferns).
* **Coconut palm** rebuilt: a grey ringed stem with a swollen foot; 22 fronds from the young ones standing in the
  crown to the old ones hanging and yellowing; bud, dead fronds, nuts. Fronds were 0.95 as wide as long — now 0.36.
* **Textures** redrawn: palm frond (slender leaflets with clear gaps on a pale rachis), fern frond (solid toothed
  pinnae instead of 832 sub-pixel leaflets), leaf spray (fewer, larger leaves).
* **Shader**: bark is fibres, furrows and plates (the diamond checker on every trunk is gone), palms get ring scars;
  every leaf and plant varies in colour; light shows through leaves lit from behind; a waxy sheen toward the sun;
  the near/far fade is an even screen stipple instead of 0.74 m cubes of a plant winking out.
* Full-detail range is shorter for the plants that gained triangles (palm 150 m, tree fern 140 m, fern 60 m).
