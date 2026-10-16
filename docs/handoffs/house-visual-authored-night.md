# House visual contract and authored night (2026-10-16)

Code for the owner-accepted `House_Normal_V2` sheets
(`docs/art/house-redraw-2015/accepted/`, accepted 2026-10-15). Publication to
the CDN (`objects/House_Normal_V2.None` / `.Night` plus their two manifest
entries) is an operator step running in parallel. Until it lands, every
player keeps the legacy `House_Normal.None` painting. Nothing here asks the
CDN in a unit test.

## Accepted geometry, rechecked

Both sheets are 448×336 RGBA. Each has 12 untrimmed, unrotated 112×112 cells
named `<key>_<row:03d>_<col:03d>.png`. The rows are `closed / ajar / open`
(`row_directions`) and the columns are four night-flicker phases. The cell
proof gives every frame the day-closed alpha. `house-visual.spec.ts` reads
the committed entries and atlases and pins all of this.

## What changed

- `HouseDef.visual` (`house-registry.ts`): the day and night keys, the native
  geometry, the door rows, the flicker columns and `legacy`, a complete
  `House_Normal.None` definition with no `visual` of its own. The `house` row
  now points at `House_Normal_V2.None`. Id, tiers, style and footprint are
  unchanged.
- `drawableHouse`: a replacement whose sheet is not usable resolves to its
  `legacy` in one step. The tent rules and the missing dome/hut rules are as
  before. The plot passes `houseSheetUsable`, which means in the manifest
  AND on the accepted grid.
- `shared/lib/home/house-visual.ts` (pure): geometry validation for the
  manifest (`resolveHouseVisual`) and for the loaded atlases
  (`confirmHouseVisual`), door-row and flicker-column selection, and the
  day→night frame mapping (`houseNightFrame`, parsed by row and column).
- `LightingTarget.authoredNight` (texture key plus `frameFor`). TownLighting
  owns the paired night draw through the registration lifecycle
  (suspend/resume, semantic tint, transform/depth/visibility sync, destroyed
  with its owner). It never frees the loader's texture. An active pair
  allocates no dusk bake, window mask, bloom or readback.
- `authoredNightBlend` is the transition policy. With the crossfade mode it
  is the same alpha-preserving RGB mix as the generated bake. Without it, the
  day holds until `duskMix` reaches 1, then the mapped night frame is drawn
  NORMAL over it at the day's alpha. That gives no additive halo and never a
  blank house.
- Plot: `createStructure` loads the night sheet only after the manifest test.
  It confirms both atlases, stands the sprite on the closed/phase-0 cell and
  registers the pair. `drawHouseFrame` (on `update`, before the lighting's
  `postupdate`) picks the frame from `this.time.now`. `enterInterior` opens
  the door during the existing 300ms fade, and a failed handoff shuts it.
- `BALANCE.houseVisual`: `flickerFps: 2`, `doorTransitionMs: 240`.
- `Home3dYardFacts.house.visual`: the resolved static metadata only (no pose,
  phase or clock), so the view's `surfaceKey` stays stable.

## Behaviour (decided)

- The night draw carries the semantic tint only. It gets no dusk grade and no
  ambient `frame.tint`, because its palette is already authored for night.
- Without the crossfade mode, the swap happens exactly at the night endpoint
  (`duskMix >= 1`), with the day still drawn underneath.
- A day atlas missing a cell is treated as no authored house: the scene
  holds the still frame. A night atlas missing a cell, a failed night load,
  or a malformed night manifest entry all give a day-only house on the
  generated dusk bake.
- A V2 house never gets the legacy painting's generated window openings or
  door pool: those seeds address the 112² legacy pixels.
- The door opens on walking in, during the fade. Reduced motion snaps it and
  holds flicker phase 0.

## Pending

- Full combined validation (unit suite plus e2e) once publication lands. The
  e2e specs still `skipWithoutAssets('objects/House_Normal.None.png')`, which
  stays correct for the legacy fallback.
- In-game review of the V2 house at noon and at night (2D plot, yard pane,
  3D Stage/Plan) after publication.
