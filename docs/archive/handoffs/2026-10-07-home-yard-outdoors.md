# The yard is outdoors, in 2D and 3D

Owner playtest 2026-10-07: "is the yard supposed to have the same tiling as
the room? Shouldn't it have greenery or dirt or look like it's outside?"

## Why the yard looked like the room

The yard is a `RoomLayout` with id `yard` (`EXTERIOR_ID`). Inside the house,
the editor's room buttons (and `nextRoom`) switch the room scene to it. Both
views then drew it as a room:

- **2D.** `stageRoom` built it with `buildInteriorSet`, and `draw()` asked
  `roomSurfaces(room, style)` for its surfaces. The yard has no swatch, so it
  got the style default from #685/#692: the structure's floor, the two-cell
  wall face, the side trim, the front lip, the lit threshold, and the
  style's warm ambient overlay from `applyRoomLight`.
- **3D.** `Home3dViewComponent.artFor` asked the same `roomSurfaces`, and
  `Home3dRoom` always built one floor plane in that picture, a back wall and
  two side walls. The scene lit everything with the room's warm lights.

The outdoor plot never had this problem, because `yard-set.ts` draws the
yard's pieces on the camp map itself. The bug was only in the editor's yard
pane.

## Before / after

Taken with `scripts/capture-home-yard.cjs`, the capture-script style of
`capture-town-lighting.cjs` (no Playwright test runner). Both runs use the
e2e build (1280×960), a tier-1 house on the forest camp, a pot, a sign and a
hedge in the yard and a chair in the cabin. The 2D shots hide the DOM, and
the 3D shot is the view's dialog.

| | before | after |
|---|---|---|
| 2D yard, noon | ![](2026-10-07-home-yard-before-2d-yard-noon.png) | ![](../../handoffs/2026-10-07-home-yard-after-2d-yard-noon.png) |
| 2D yard, 22:00 | ![](2026-10-07-home-yard-before-2d-yard-night.png) | ![](../../handoffs/2026-10-07-home-yard-after-2d-yard-night.png) |
| 3D yard | ![](2026-10-07-home-yard-before-3d-yard.png) | ![](../../handoffs/2026-10-07-home-yard-after-3d-yard.png) |
| 2D cabin (unchanged) | ![](2026-10-07-home-yard-before-2d-cabin.png) | ![](2026-10-07-home-yard-after-2d-cabin.png) |

The two "before" yard shots are the same picture, because the room had no
day/night.

## What changed

- **`roomSurfaces()` returns null for the yard** (`home-style.config.ts`).
  Neither the style default nor a swatch saved on the yard (the store
  already refuses new ones with `no-swatch-outdoors`) can resolve for it.
  The null type makes every caller say what an outdoor room draws instead.
- **`shared/lib/home/yard-ground.ts`** (pure, used by both views):
  - `isOutdoorRoom`;
  - `yardGroundCut`: the part of the camp painting under the yard grid, plus
    `BALANCE.homeYard.marginPx` on each side, clamped to the painting;
  - `yardPaneRect` / `yardMarginBands`: the pane, and the margin that is
    dimmed.
- **2D** (`interior-set.ts`, `plot.scene.ts`). A yard draws:
  - generic grass under the whole pane;
  - the cut of the camp painting, as a named frame on the painting texture,
    so the lighting's dusk copy carries it;
  - the margin dimmed (`BALANCE.homeYard.veil`), which is the open plot;
  - the structure standing on its door, y-sorted by its row as on the plot;
  - its pieces.

  It has no wall face, trim, contact shadow, threshold or ambient overlay.
  The room scene loads the camp's map and painting and the structure's
  sheet (`loadYardArt`). These are usually still in Phaser's caches from the
  plot. While the yard is staged, the scene puts up the camp's town lighting
  (`DistrictScene.adoptOutdoorLighting(PLOT_LIGHTING[camp])`), and the
  ground, the structure and the pieces register with it, as on the plot.
- **3D** (`home-3d-layout.ts`, `home-3d-room.ts`, `home-3d-scene.ts`,
  the view):
  - `home3dShell` knows the yard (`outdoors`): there is ground on every row
    and `faceHeight` is 0, so a pick, cursor or projection on row 0 lands
    on the ground.
  - `home3dYardShell` lays out the 2D pane's pictures in world units, and
    `Home3dRoom` builds them instead of a floor and walls: a grass plane,
    `home-3d-yard-ground` (the same painting cut, as one plane that does not
    repeat), four veil bands, and `home-3d-yard-house`, an upright facade
    with its bottom edge on the door point.
  - The facts come from the room scene (`Home3dSceneFacts.yard`: the
    painting path and cut, and the structure's sheet, size and door).
  - `Home3dScene` lights a room warm, as before, with the numbers moved to
    `HOME_3D.lighting.indoor`. The yard gets a white sun and sky multiplied
    by `lightingAtTime(TownLightingService.now())`'s tint. The sun fades
    with `nightStrength`, and the unlit cards and residents take the same
    tint (`Home3dRoom.setLightTint`).
  - `__pmdTestApi.home3d.state().lighting` reports which lighting is in use.

## Behavior (decided)

- **The ground is the camp's own painting, cut under the grid,** not a
  per-camp tile. It is the exact ground the plot draws outside, at the
  plot's scale. A cell refused as `not-your-ground` shows the tree or river
  that refuses it.
- **Generic grass** is a flat `0x78d870`, the forest clearing's own green
  sampled from `feature/district/forest.png`. It shows under any part of the
  pane the painting does not cover, and under the whole pane when the
  painting is not loaded.
- **Camps whose ground texture is missing: none.** All seven paintings
  (`forest`, `canyon`, `cliff`, `snow`, `garden`, `spring`, `cavestop`)
  answered 200 on the CDN on 2026-10-07. Each camp's door plus the
  largest tier's radius stays inside its painting.
- **There is no fence or hedge line.** The yard has an open plot instead: 32
  px of the camp round the grid, dimmed by 35%. A fence would look like a
  piece the player had not placed.
- **The structure is drawn in the yard pane in both views**, where the plot
  stands it. A piece on the rows behind the door row is hidden by the house,
  exactly as it is outside. In 3D the house is an upright facade facing the
  open front (it does not turn to the camera like the cards). That makes it
  the house wall and door between the yard and the interior.
- In 2D the leader is not graded at night in the yard pane. The plot never
  registers walkers with the lighting either, so the two views match.
- Only the room scene's yard pane changed. The yard on the outdoor plot
  (`yard-set.ts`) already stood on the camp.

## Specs

- `yard-ground.spec.ts`: `roomSurfaces` is null for the yard in every
  style, even with swatches saved on it. Also the cut, the clamp, the pane
  and the bands.
- `interior-set.spec.ts` › "the yard is outdoors": with every interior atlas
  and style loaded, the yard never asks for an atlas key or a swatch skin,
  and draws no interior texture. It stands on the painting cut, falls back to
  grass, has no wall, trim, shadow or threshold, stands the house on its
  door, and still draws a yard-only piece (`house_normal`).
- `home-3d-layout.spec.ts` › "the yard in 3D is outdoors": the shell,
  picking and the cursor on row 0, the painting laid where 2D draws it, and
  the facade.
- `home-3d-scene.spec.ts` › "the yard is outdoors": given interior surface
  art, the yard loads none of it and builds no floor or walls. It has a
  separate ground plane with the painting over grass, falls back to grass,
  stands the house, keeps its pieces and tints its cards.

## Known, not this ticket

- The room scene's camera bounds are the map's, so a small room (and now the
  yard pane) sits in the top-left of a large viewport with the camera
  background beyond it. The "before" shots show the same thing.
