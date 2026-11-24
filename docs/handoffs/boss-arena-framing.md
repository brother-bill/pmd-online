# Boss arena framing (owner 2026-11-23)

Boss arenas no longer fill the space round their painting with dungeon
tiles. Before/after sheets for all eight arenas at 16:9, 4:3, 21:9 and a
portrait phone are in `docs/review/boss-arena-framing/`.

## What changed

- `boss-arena-backdrop.ts` draws the WHOLE painting (`wholePaintingPresentation`
  in the new `boss-arena-framing.ts`) instead of the room-sized cover crop.
  The room's top-left still shows the same painting pixel, so nothing a
  fight stands on moved, and the ambience's sidecar effects outside the room
  now show too. Every tile of the arena floor is hidden, walls included.
  `paintedRect()` exposes the painting's world rect; the observation gained
  `painted`, `padded` and `visibleTiles`.
- `dungeon.scene.ts`: `frameDetourRoom` is now `frameBoundedRoom`. On a
  painted arena it bounds the camera to the painting (`roomCameraBounds`)
  and holds a zoom-locked camera at `dungeonRestZoom()`, the arena's fill
  zoom (`arenaFillZoom`: base 5, raised in 0.5 steps until the view fits in
  the painting, capped at `BALANCE.bossArenaFrame.maxFillZoom` 6.5). The
  pinch pin uses the same rest zoom. Both let go while a boss scene holds
  the camera.
- `BossSceneCamera` takes an optional `stage()` (the painted rect). Every
  framing is slid toward showing only the painting as far as that keeps
  everyone who was in the clear view in it (`nudgeIntoStage`, zoom never
  changed), and `release()` eases onto where the bounds will hold the camera
  (`clampCenterToRoom`), so there is no jump when they come back.
- New `boss-arena-padding.ts`: the soft padding. The painting's pixels (a
  second CORS read through `readAmbiencePixels`, released after) are
  averaged into 8 px cells, edge cells repeated outward, box-blurred three
  times and faded to black over 160 world px, mounted as a LINEAR canvas
  texture under the painting (depth -2), faded in over 250 ms (cut under
  Reduce motion). Black is the camera's background, so the padding has no
  outer edge either.

## Behavior (decided)

- Showing the whole painting, not only the room: the paintings are whole
  scenes (clouds, cliffs, sea, lava round a central floor), so the art past
  the walkable room reads as scenery the way the walls used to, and it is
  what lets the camera fill a 16:9 view at the normal zoom.
- The fill zoom cap is 6.5 (view about 7 tiles tall on the widest 22:9
  game). Every shipped arena fits under it at every game width, so no fight
  view shows padding; a narrower future painting would get the cap plus
  centered padding rather than a deeper zoom.
- The Specs' free zoom is left alone: a player who zooms out past the art
  sees the soft padding.
- Boss scenes keep their framing rules (whole cast, else speaker); the
  padding shows where they must pull back past the art.

## Checks

- Unit: `boss-arena-framing.spec.ts` (every arena, every game width
  including 16:9, 4:3, 21:9, phone portrait and the widest: the resting view
  never leaves the painting from any floor tile, the leader stays in view),
  `boss-arena-padding.spec.ts`, `boss-arena-camera-wiring.spec.ts` (Phaser's
  own camera), plus updated backdrop, ambience, cutscene and bounds specs.
  The "no fill tiles at 16:9" check is the framing spec's 16:9 case together
  with the backdrop spec hiding every tile.
- `pnpm run lint` and `pnpm run typecheck` pass. No e2e spec changed; the
  captures came from `scripts/capture-boss-arenas.cjs` against e2e builds of
  `main` and this branch.
