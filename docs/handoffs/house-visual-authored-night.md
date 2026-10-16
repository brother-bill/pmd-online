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
  registers the pair. The frame is picked by the house controller (see
  "Integration" below), on `update`, before the lighting's `postupdate`.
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
- A V2 house never gets the legacy painting's generated window openings:
  those seeds address the 112² legacy pixels. The door pool is suppressed
  only by a loaded night pair (see "Integration").
- Reduced motion snaps the door and holds flicker phase 0.

## Integration (2026-10-16)

The plot and the yard pane now draw the animated house.

- `core/scenes/plot/house-visual-controller.ts`: one `HouseVisualController`
  per staging, made in `resetVisitState`. It holds the door pose and drives
  every attached sprite's frame (door row, flicker column) on the scene's
  `update`, which it joins from `onDistrictReady` via `listen`. Its two
  mounts are the camp structure (`createStructure`) and the room scene's
  yard-pane facade (`interior-set.ts`, `InteriorSetOptions.houseVisuals`).
  Each mount is attached BEFORE `plotStructureTarget` registers it, so the
  lighting pairs the night twin of the staged frame.
- `play(pose)` never rejects. It resolves `played`, `snapped` (reduced
  motion), `skipped` (no visible authored mount, or a door cell missing from
  the loaded sheet; the door is then put at its target wherever the sheet
  has that frame) or `cancelled`. A swing is cancelled when another swing or
  a `stage` replaces it, on `dispose`, and on the scene's `shutdown` or
  `destroy`. So no await is left waiting on a scene that has stopped. It
  never adds or removes a texture.
- Walking in: `enterInterior` locks input once, awaits `play('open')`, then
  runs the unchanged `handoffInterior` (fade, suspend once black, transition,
  recovery). A swing that was cancelled, or that ended after a restart, a
  replacement or a visit change, walks nowhere. If the scene still stands
  (a visit changed on the same ground), the walker and the closed door come
  back. A rejected handoff restores the closed door.
- Coming out (`{ from: 'room' }`): `onDistrictCreate` stages the door open
  before `createStructure`, so the reveal shows it open under the current
  lighting. `shutDoorAfterReveal` plays `closed` once the camera fade-in is
  complete, guarded by `stageOwns`. Every other arrival stays closed.
- The yard pane: `loadYardArt` loads the night sheet beside the day sheet,
  through `loadHouseVisual`. It asks for a redraw when the pane's house art
  steps up (none, then held/day-only, then night pair). `yardGroundArt`
  passes the confirmed `visual` and the night texture key. `home3dYardFacts`
  reads the same `loadedHouseVisual`.

### Behaviour (decided)

- **The no-pool rule is conditional on the night pair.** A confirmed night
  pair gets no window seeds and no door pool, because its art carries its own
  lit openings. A V2 house drawn by day only (night entry missing or
  malformed, night load failed, night atlas missing a cell) gets the
  ordinary generated dusk grade, no window seeds, and KEEPS the door pool.
  The pool follows the structure's door anchor, not any painting's pixels,
  so it is not a legacy coordinate. A missing or off-grid day sheet resolves
  to the complete legacy definition, with its seeds and pool. (#978 had
  dropped the pool for every V2 house. The brief's "no-pool policy is
  conditional" reverses that for the day-only case.)
- The door swings BEFORE the fade (80ms a pose, `doorTransitionMs: 240`), so
  walking in costs 240ms more than it did. It is skipped with no authored
  door, and snaps under reduced motion.
- The closing swing on return does not hold the walker. Pressing the door
  mid-swing reopens it from the pose on screen.
- A restart that keeps `from: 'room'` (a visit begun or ended on another
  camp right after coming out) stages and closes the door again. That
  matches where it puts the walker, on the porch.
- Friend-plot slots (#979, merged under this work): entering a slot's view
  from its sign is `enterInterior({ door: false })`. The house's own door
  does not swing, because the player went in by the sign. Coming back out
  of a slot puts the walker at that sign and leaves the house closed (it is
  never staged open). A slot's show home in the yard pane goes through the
  same contract as the base's own house (`drawableOnCdn`, `yardHouseArt`,
  `loadYardHouse`). So a V2 show home flickers and gets its night pair, and
  a CDN without the V2 art draws the legacy painting.

## 3D yard (2026-10-16)

The 3D editor's yard draws the same pair (`features/home-3d/home-3d-house.ts`).

- `home3dHouseArt` (`home-3d-art.ts`) turns `Home3dYardFacts.house.visual`
  into the two WHOLE sheets (`objects/<manifest image>`, region null). It
  holds this manifest to the resolved grid. If the day sheet does not match,
  the view falls back to the old first-cell crop (`home3dFurnitureArt`). If
  the night sheet does not match, the house is day-only.
  `home3dHouseRegion` cuts the cells from the manifest's frame geometry, and
  `home3dSheetUv` maps a cell to a UV window.
- `Home3dHouseFacade` is ONE unlit `ShaderMaterial` plane. The plane is the
  same size, door anchor and orientation as the Lambert facade it replaces,
  and only the authored house gets it. Its colour is
  `day.rgb * tint * (1 - duskMix) + night.rgb * duskMix`, with the day's
  alpha as the only cut. That is the 2D crossfade in one draw, so there is
  no second silhouette and nothing to z-fight, and the night palette is never
  lit a second time. The rest of the yard keeps its Lambert lighting and
  tints.
- The two sheets load once from the scene's `PmdAssetTextures` (unchanged).
  A flicker tick moves a UV window. It never cuts or loads a texture.
- `outdoorLight` now carries `duskMix` from the same `lightingAtTime` frame.
  `Home3dRoom.setDuskMix` feeds it, and `Home3dScene.draw` calls
  `stepHouse(now, reducedMotion)` each frame. `houseFlickerColumn` gives the
  column at `BALANCE.houseVisual.flickerFps`. Reduced motion holds column 0.
  The row is always `closed`. The editor never animates the door: walking in
  is the plot's.
- Fallbacks: a night sheet that fails, never arrives or is the wrong size
  leaves the day facade graded by the town tint, the same as the cards. A day
  sheet that fails or is the wrong size draws no structure, which is what the
  old facade did. Loads that land after `dispose` are dropped. The sheets
  belong to the texture source, so `disposeObject` frees only the facade's
  geometry and material. Support/ground readiness and context loss are
  untouched.
- Evidence: `home-3d-house.spec.ts`. Also a throwaway headless-Chromium
  probe (swiftshader WebGL2) with synthetic sheets. It compiled one program
  with no diagnostics and read back the exact day cell at noon, a blend at
  dusk 0.5, and the exact night cell at 23:00. Transparent texels showed the
  background, cell edges did not bleed, and reduced motion held column 0.
- Box note: on the fleet box, a bare `pnpm run typecheck` runs out of
  memory in `tsconfig.spec.json`, on clean `main` as well.
  `NODE_OPTIONS=--max-old-space-size=6144 pnpm run typecheck` passes.

## Pending

- Full combined validation (unit suite plus e2e) once publication lands. The
  e2e specs still `skipWithoutAssets('objects/House_Normal.None.png')`, which
  stays correct for the legacy fallback.
- In-game review of the V2 house at noon and at night (2D plot, yard pane,
  3D Stage/Plan) after publication. Browser evidence for the 3D yard on the
  real CDN sheets is still pending.
