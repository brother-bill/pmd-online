# Interior sets and gate thumbnails draw the true solid-middle tile

Follow-up to #4727. T1 (#4728)'s `docs/art/home-surfaces/survey.md` confirms
that index 7 is the solid middle and index 0 is a mass's top-left corner (the
wall's rim runs along its top and left), so this ticket went ahead.

## What changed

- `dungeon-tile-selector.ts` exports `DMA_ALL_NEIGHBORS` (0xff) and
  `solidMiddleTileIndex()`, which returns `getTileIndexFromMask(0xff)`. That
  is 7 today, but it is never typed as a number anywhere.
- `interior-set.ts`'s `skinFor` draws `tileset_<v>_<section>_<solid middle>`
  instead of `_0`, and its comment now says why. The 2D room is still one
  tile per cell. Weaving it like T2 (#4730)'s 3D room is a separate ticket.
- `gate-thumb.ts`'s `thumbFrameFor` takes the same index, and its comment is
  fixed. If an atlas section has no `_7`, the gate gets no tile for that
  section, as it did before when `_0` was missing (secondary still falls
  back to floor).
- `home-3d-surface-frames.ts`'s header no longer lists these two files as
  drawing `_0`. `home-3d-art.ts` still does, and that is T2's to change.
- Specs: `dungeon-tile-selector.spec.ts` (new) pins the mask and the index.
  `interior-set.spec.ts` and `gate-thumb.spec.ts` use `_7` frames, and each
  has a case where an atlas that holds the corner `_0` draws the middle, or
  flat color when it holds only the corner.

## Behavior (decided)

- The room draws flat color when the swatch's variant has no `_7` frame,
  rather than falling back to `_0`. The survey shows variant 0 has `_7` in
  wall and floor for all 104 tilesets, and every swatch uses variant 0
  (`DEFAULT_VARIANT`), so nothing shipped draws flat color because of this.

## For the operator

- `GATE_THUMBS_PUBLISHED` is still false, so nothing shipped changes at the
  gate. Any thumbnails cut before this change show a corner tile in every
  cell. **Re-cut with `pnpm run gate:thumbs` before uploading
  `feature/gate/thumb/*.png`.**

## Visible change, for T5 (#4733)

- The plot interior's atlas-skinned walls and floors no longer show the
  corner's rim and pebbles along the top and left of every cell. They now
  show the plain texture, edge to edge.
- `home-style.config.ts`'s tent, house, dome and hut still-fallback tiles
  were picked by looking at `_0` (its comment says so). With the middle tile
  they will look flatter and lose the rim, so a pick may no longer read as
  intended. I left that file alone because T5 owns it. Its comment
  ("`interior-set.ts` draws its `_0` tile") is now stale, and T5 should fix
  it when it re-picks.

## Verification

- `pnpm run test:dir src/app/features/home/scenes`: 55 files, 2209 passed.
- `pnpm run test:dir src/app/features/dungeon/lib/gate`: 4 passed.
- `gate-thumb.ts` loads under the node script's loader and picks `_7` over `_0`
  (checked by hand).
- `pnpm run typecheck`: exit 0. `pnpm run lint`: exit 0.
- `pnpm run test`: exit 0, 1640 files, 29179 passed and 17 skipped.
- `pnpm run lint:spelling`: run after this note was written.
- No e2e spec was added or touched.
