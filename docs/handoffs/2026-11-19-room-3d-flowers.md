# The 3D room's flower beds wear the garden look

Item 2 of `2026-11-18-3d-parity-audit.md`. A flower bed in the home's 3D
room, in the docked editor's yard box or in a slot's view used to be a
flat picture: the first frame of its strip, untinted, with no damp mark
and no radiant mark. It is now drawn the way the 3D camp draws it.

## What landed

Paths are relative to `src/app/features/home/`.

| File | What |
|---|---|
| `view-3d/home/home-3d-models.ts` | `home3dModelSpots(room, defs, gardenDay)` now returns a spot for each flower bed. Its model id comes from the camp's `camp3dPieceModelId`, and `Home3dModelSpot.flower` carries the bed's look, species and cells. `home3dModelKey` includes the model, stage and tint, so a bed that grows, wilts or breeds another color is dressed again. `home3dStandModel` hands a bed to `home3dStandFlower`, which uses the camp's `dressFlowerModel`: the registry scale, one plant a cell, the petals tinted, and a bud or wilt posed per species. It never scales a bed to fill its footprint. |
| `view-3d/home/home-3d-room.ts` | The room owns the tinted petals copies (one per source material and tint) and frees them on dispose. `syncGarden(room, day)` draws the camp's soil, damp mark (with the glint on a watered bloom) and radiant ring through `Camp3dGardenMarks` on `home3dGardenGround(room)`, the flat floor as the marks read a ground. A bed's picture wears its petal tint until its model is in. In the yard, `syncModels` now stands flower beds. Every other yard piece stays a picture, as before. |
| `view-3d/camp/camp-3d-garden.ts` | The mark drawing moved out of `Camp3dGarden` into `Camp3dGardenMarks`, which the camp and the room share. The three THREE-free mark functions take a `Camp3dGardenGround` (`toWorld` and `worldPerPx`) instead of the whole heightfield. Nothing changes in the camp. |
| `view-3d/home/home-3d-scene.ts` | New `gardenDay` option (from the facts). `standModels` stands the models, then the garden. Each frame, `followGardenDay` compares the frame's `gardenDay` with the last one and restands the beds when it moves. That is one string compare a frame. |
| `services/home-3d-overlay.service.ts`, `scenes/room-frame.ts`, `scenes/plot.scene.ts` | `Home3dSceneFacts.gardenDay` and `Home3dRoomFrame.gardenDay`, both from the scene's own `gardenDay`, which is the day the 2D room draws its beds on (`interior-set`). The facts carry it when the view opens. The frame carries it live, because a watering writes the room before the scene sets its day. |
| `view-3d/home/home-3d-view.component.ts` | Passes `facts.gardenDay` to the scene. |
| `view-3d/home/home-3d-chunk.spec.ts` | The bundle measure now counts `view-3d/camp/` as part of the home chunk, since the room imports the flower dressing and the garden marks from it. Before, those files were marked external and the budget would not have seen them. The chunk stays under its 155 KB gzip. |
| Specs | `view-3d/home/home-3d-flowers.spec.ts` (new) covers: spots and keys; one plant a cell at the registry scale; one shared tinted petals copy, freed on dispose; the wilt and bud poses; the yard standing only its beds; the soil, damp and radiant counts and where they sit; no day means no damp; the picture's tint; and the scene following each frame's day. The spec picks its multi-cell bed row and its model-less floor row from the registry at run time. `scenes/room-frame.spec.ts` covers the frame's `gardenDay`. |

## Behavior (decided)

- **The camp's look, through the camp's code.** No second copy of the
  dressing or the marks. The room imports `camp-3d-flower.ts` and
  `camp-3d-garden.ts`. Up to now the direction ran the other way (the camp
  built on `view-3d/home/`). These two files import nothing from the
  camp's scene, so no cycle forms (`check-import-cycles` passes).
- **Soil included.** Not in the brief's list, but the camp draws every bed
  on tilled soil (#1547), and without it a bloom model, which has no soil
  node, stands on bare floorboards. It is the same instanced patch, and
  it draws in the yard box too.
- **Yard pieces other than beds stay pictures.** The yard's `syncModels`
  stood nothing since #1283, with no reason recorded. I opened it only for
  flower beds, because a bed's stage and tint are its model. A bench or a
  lantern in the yard box is unchanged.
- **The same day as 2D.** The room scene's `gardenDay` is what the 2D
  interior draws on. While visiting it is the visitor's own roll (MP-1),
  exactly as 2D does.
- **No sway in the room.** Item 10's `CampFlowerSway` is driven by the
  camp's wind uniforms, and the room has no wind. Nothing in this change
  animates, so Reduce Motion has nothing to hold. A later ticket can step
  the room's beds with the 2D tempo.
- **The picture fallback is tinted, not faded.** The camp also fades a
  seed or wilt picture by its alpha. In the room the picture's opacity is
  the see-through rule's, so only the tint is applied. Every species has a
  shipped model, so the picture only shows while a model loads.

## Cost on a phone

Not measured on a device. Here is what the change adds:

- **Draw calls.** A bed is one clone of a cached file. Each of its cells
  is a plant: the stem, plus each head's petals and center, sharing
  geometry and materials. A 2x2 bed of a one-head species is about 8 to
  12 draws. A 2x2 four-headed pansy is the worst case, at about 36. The
  soil, damp and radiant marks are three instanced draws for the whole
  room, however many beds it has.
- **Shadows.** Bed models cast into the key light's shadow map only where
  the preset has one: Medium (1024), High and Ultra. Low and the software
  row draw no shadow pass, so a phone on Low pays nothing there.
- **Model tier.** Flower files are `tiered`. Low and Medium fetch the
  phone tier, and a tier change reloads the beds with the furniture
  (`reloadModels`).
- **Shaders.** The petals copies are the same material type as their
  source, so they need no new program. The soil is one extra program (the
  camp's `camp-bed-soil`), compiled once per context.
- **Network.** The room's flower files are fetched on first view, not
  prefetched (the camp's prefetch leaves flowers out for the same reason).
  Seed and sprout are shared by every species.
- **CPU.** One string compare a frame. A day change restands only the
  beds whose stage or tint moved, and redraws three instance buffers.

## Not done here

- Sway for the room's beds (above).
- The audit's other room gaps: drops and splash (3), emotes (5), sleep fade
  (7) and the rest.
