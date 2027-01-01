# 77 — Yard editing in 3D: over the 3D camp, or on the flat yard

_The editor this page is about was deleted on 2026-12-27 ([doc 22 §6.1](22-home-building.md)):
the yard is furnished from the packs' own rooms (`PackRoomDialogComponent`). What it
says of the docked editor is history; the camp's own walk (§6) stands. The camp's
editor layer (`Camp3dEditor`, §2.2) was deleted on 2027-01-01._

**Status 2026-11-20: Option A taken up and BUILT (owner, 2026-11-20).** The
docked editor edits the Yard over the 3D camp, and the flat 3D yard is no
longer an editor surface, so there is no second yard editor to keep in
step. A1–A5 have landed (§2.2 records each). This replaces the Option B
decision below, which stands as the record of 2026-11-19. B1 and C1, built
under B, are kept: the house model stands in walk mode's slot view, and a
deed holder's lot is decorated over its camp.

2026-11-19, automated job 6376 (planning ticket #4397). From doc 76 §2.4 rows
E1–E3 and §4 item 1 (the 3D parity audit, automated job 6370), and the handoff
`records/handoffs/2026-11-18-3d-parity-audit.md` item 13. Read from the code;
nothing was run.

All paths are relative to `src/app/features/home/` unless they start with
`shared/`, `core/` or `docs/`.

_Friend plots were removed on 2026-12-25 ([doc 22 §6.4](22-home-building.md#64-friend-plots--ticket-2018-design)):
what this page says of a slot, a lot, plot mode or C1 is history._

## §0 In one screen

- **The yard has never been edited on the camp, in 2D or in 3D.** The
  editor's door is `HomeEditorStore.insideHouse`, which only a room scene
  sets: the owner's house (`PlotScene.mountRoom`) or a deed holder's
  friend-plot slot (`watchPlotPermission`). Leaving the room sets it false
  (`leaveInterior`, and the scene's shutdown), and `setInsideHouse(false)`
  closes an open editor. The yard is reached from
  inside, through the editor's room switch (Main Room / Yard), and drawn as a
  **yard pane**: in 2D by `interior-set.ts` (`yardGround`: a cut of the camp
  painting, the house's sheet on its door), in 3D by the docked editor's view
  on `home3dYardShell` with the same cut and the same sheet.
- So removing the **2D camp** changes nothing about yard editing. Removing
  the **2D home room** is what leaves the flat 3D yard as the only yard
  editor. That flat yard already does everything the 2D yard pane does:
  cursor, footprint, verdict, lift and carry, keyboard, pad and tap.
- **What has no 3D editor at all is the friend plot.** The docked 3D view is
  refused in plot mode (`HomeEditorComponent.view3d`: "a friend plot has
  none"; doc 58 §1.6). Removing 2D removes friend-plot decorating. The
  `!editor.open()` term in `Camp3dWalkService.offered` matters only here
  today: a slot's view on a pilot camp walks the 3D camp
  (`PlotScene.attachLotCamp3d`), and opening the editor drops it into the
  2D yard pane.
- **Option A, an editor cursor over the 3D camp, is additive.** It works only
  on the 7 pilot camps (`CAMP_3D_TERRAINS`) and on devices that can draw them.
  The flat yard stays for the ~51 home-zone grounds with no 3D camp, for a
  lost context and for a failed heightmap. Until every ground has a 3D camp,
  A adds a second yard surface and does not replace the first.
- **Decided 2026-11-20: Option A, built** (owner). The docked editor's full
  view mounts `Camp3dViewComponent` in editor mode for the Yard and
  `Home3dViewComponent` for a house room (`Home3dOverlayService.dockedView`).
  A yard with no camp under it (a non-camp ground in the dev map preview, a
  plot view entered without a camp) has no docked 3D view: the editor offers
  no 3D there and shows that yard in 2D. Walk mode's outdoor slot view in
  `Home3dViewComponent` is unchanged. #4403 part (a) is closed by A5.
- **Superseded: Option B** (operator, 2026-11-19, following this doc's
  recommendation and the owner's 2026-11-18 note on #4376 that 3D should be
  solid and 2D may be removed). The flat yard stays the one editor surface.
  Its two real gaps get closed: friend-plot editing in 3D, and the house
  standing as its model, as on the camp. **Option A is the later step**, for
  when the 3D camp covers every ground and A could replace the flat yard.
  Its five tickets are described in §2.6 and are not filed. Both options
  need the friend-plot ticket and the free-placement drag on the 3D pointer
  (§4).
- **#4403 overlaps this plan.** Its part (a), editing the camp without
  leaving 3D, is Option A, so it is deferred with A. Its other asks are
  still wanted under B, and §6 files them: friend-plot editing, taps in walk
  mode, camera-relative walking, and the sit and run poses. §6 maps each
  part of #4403 to the ticket that replaces it.

| | A: cursor over the 3D camp | B: the flat yard stays |
|---|---|---|
| Tickets | 5 own + 2 shared (§2.6, §4) | 1 own + 2 shared (§3.4, §4) |
| Size | about 3 L + 2 M + shared | 1 M + shared |
| Hot files | `plot.scene.ts`, `camp-3d-scene.ts`, `camp-3d-view.component.ts`, `home-3d-overlay.component.ts` | `home-3d-room.ts`, `home-3d-view.component.ts` |
| Yard surfaces kept | two (camp on pilot camps, flat yard elsewhere) | one |
| What the player sees | the yard on the live camp: hills, trees, scenery, the house model, the camp's light | the yard pane: the camp painting's cut, dimmed margins, the town's tint; the house model with B1 |
| Keyboard | as today, plus the camp turn keys | as today |
| Pad | as today, plus the right-stick turn | as today |
| Touch | new: one-finger tap on the camp canvas (none today) | already works |

## §1 What the code does today

| Surface | Where the yard is drawn | Cursor and input | Gaps |
|---|---|---|---|
| 2D editor, yard | `PlotScene` room scene: `interior-set.ts` yard pane (`yardGroundArt`, `yardOnCamp`, `yardCut`) | `updateCursorVisual` (outline, fill, "fits/blocked" words), pointer `previewAt` / `placeAt` / `setCursor`, Free drag (`freeDragArmed`) | none against itself |
| 3D editor, yard | `Home3dViewComponent` (editor mode) in `Home3dOverlayComponent`'s full view: `home3dYardShell` plus `Home3dYardArt` (the same cut, the house sheet as a facade, the dimmed margin bands) | `cursorState` → `Home3dCursor` (two-tone outline, fill, cross), `highlighted`, the name chip, `home3dHover` / `home3dTap` over `Home3dPicker`, `fitTo` the yard less the docked palette | house is a facade card, never the camp's model (`camp3dHouseModelIds` is read only by `camp-3d-props.ts`) (_built 2026-11-19, B1:_ the model stands); no Free drag on the 3D pointer (taps place at the whole `hit.cell`) |
| 3D editor, friend plot | none: `view3d` is null in `plotMode` (_built 2026-11-19, C1:_ the docked view draws the lot and its sign) | — | **no 3D editing** (closed by C1) |
| 3D camp | `Camp3dScene`: the yard on `campYardSquare`, flat at the door's height for every tier (`camp-heightfield.ts`), pieces through `camp3dYardPieces` (the room's own `home3dPieces` moved by `yardOffset`) | camera only (`Camp3dControls`): one finger does nothing | never an editor surface |

Three facts make Option A smaller than the ticket feared:

1. **The yard square is already flat.** `campYardSquare` flattens the largest
   tier's yard at the door's height, so "pick against the heightfield" over
   the yard is a pick against one plane. Only the ghost's shadow and the
   pieces' feet read `field.heightAt`, and both already do.
2. **The editor's 3D parts are store-driven and room-shaped.** `Home3dCursor`,
   `Home3dPicker`, `home3dHover` and `home3dTap` take a room and a camera,
   and `camp3dYardPieces` lays the yard out with the room's own builder. A
   cursor in a group at the yard's offset, with the ray moved into yard
   space, is the room's cursor and pick unchanged.
3. **A room scene can already hand the camp a source.** `attachLotCamp3d` /
   `lotCampFacts` (`scenes/lot-camp-view.ts`) build `PlotFacts` for a slot's
   view from inside the room scene. The owner's yard needs the same thing,
   built from what `yardOnCamp` and `home3dYardFacts` already read.

The camp's camera turns only between `CAMP_3D` stops of −0.4, 0 and 0.4 rad
(about 23°). Up on screen is therefore always grid up, and the arrows need
no remap under a turned camera.

## §2 Option A: an editor cursor over the 3D camp

**Taken up and built** (owner, 2026-11-20). On 2026-11-19 it was the later
step, not filed, for when every ground had a 3D camp. The owner's call of
2026-11-20 takes it up now and drops the flat yard from the editor instead
of keeping a second surface, so §2.1's fallback to the flat yard became a
fallback to the 2D editor (§2.1, _as built_). This section is its plan, each
part marked where it landed. It is also part (a) of #4403, which A5 closes.

### §2.1 Behavior (decided here, for when A is built)

The entry point does not change, so no new interaction model is needed.
The editor still opens inside the house, and the room switch still goes
Main Room ↔ Yard. Only the picture of the Yard changes. On a pilot camp,
on a device that can draw it, the docked editor's full view
(`Home3dOverlayComponent`) mounts `Camp3dViewComponent` in editor mode in
place of `Home3dViewComponent`. Anywhere else (a non-pilot ground, a
failed heightmap, a lost context this visit) it keeps the flat yard.
Opening Decorate from the camp itself is a separate interaction model.
This plan does not propose it.

Switching rooms swaps the 3D view's component: one WebGL context at a time,
as the phone budget requires (doc 58 §1.7). The swap therefore shows the
overlay's loading line while the camp builds, about one camp boot each time
(heightmap, foliage, models; the models come from `ModelPrefetchService`'s
cache after the first).

_As built (2026-11-20, owner):_ entry is unchanged. While
`Home3dOverlayService.campYard()` is true, `Home3dOverlayComponent` mounts
`Camp3dViewComponent` in editor mode, handed `yardCamp()`, behind its own
`@defer`; otherwise `Home3dViewComponent`, behind its own. The one rule is
`dockedView` (`'camp'`, `'room'` or `'none'`). A room switch swaps the
component behind the overlay's loading line, one context at a time. The
mount deadline is armed again for each view a swap mounts, and a chunk
error, a lost context or a missed deadline on either view takes the
existing route to the 2D editor (`Home3dWalkService.fail`). There is **no
flat yard**: on a yard with no camp (`'none'`: a non-pilot ground, a camp
map not cached, a plot view entered without a camp) the 2D editor offers
no "3D view", and a surface up when the editor switches onto that yard
goes down to the 2D editor, storing nothing. That close waits for the next
render, so a camp the room scene attaches in the same pass
(`syncYardCamp`) is never closed on, and the room scene asks for the camp
again once the yard pane's camp map lands (`loadYardArt`). Walk mode's
outdoor slot view in `Home3dViewComponent` stays as it was. Removed from
the room view as editor-only: the editor's lot (a deed holder decorates
over the lot's camp now) and the editor's yard fit
(`home3dEditorYardDistance` is `home3dYardDistance`, walk mode's slot view
only).

_Follow-up (owner playtest 2026-11-20):_ the docked editor's surface has ONE
2D/3D toggle, `app-view-3d-toggle` (the walk views' dock switch), in a
quick-actions row at the top right of the framed room. The bar keeps only
the title, and the docked editor draws no "3D view" of its own (the 2D
editor keeps its button, the only toggle there). J / L3 are unchanged. The
camera strip (both views) and that row are sized on screen as they are while
walking, `12px × --ui-magnification` restated through the zoom's inverse,
not a fixed 16 real px (`ui-scale.config.spec.ts`). The house door
(`HomeEditorStore.setInsideHouse`) now has an owner: a scene that Phaser
shuts down after the room it walked into opened its door
(`leaveHouse`) no longer closes that door. Before, Decorate, Residents
and F were sometimes gone in the house.

_Follow-up (2026-11-21, `records/handoffs/decorate-entry.md`):_ the door is one
rule, `decorate-entry.ts`. On the player's own ground Decorate is always in
the dock: the room opens the editor, and the yard's Decorate walks through
the house's door and opens the editor on the Yard (the entry is still the
house's; the walk is the real door). A tent and a frozen lot show it
`aria-disabled`, and a press says why.

_Follow-up (2026-11-22, `records/handoffs/decorate-return.md`):_ that walk in
is the editor's business, not the player's. Closing an editor the yard's
Decorate opened (Done, the last Back) walks the player back out under the
curtain, onto the spot they pressed it on, facing as they were, in the
view they were in, the 3D camera on the same stop and distance
(`decorate-return.ts`). Decorate pressed inside the house stays inside.
### §2.2 What is new

- **Scene (A2).** `Camp3dScene` gains an editor layer: a `Home3dCursor` in a
  group at `yardOffset` and the yard's ground height, `setCursor(state)`,
  `setHighlight(id)`, and `pick` / `pickPiece`. The ray goes into yard space
  and on to `Home3dPicker`. Pieces are `Camp3dProps`' standing meshes and
  model holders by instance id; a model is hit on its bounds where it has no
  readable alpha. A follow target overrides the leader (the cursor's center),
  so `StageSetCamera.step` follows the cursor. The camera's dock inset frames
  the yard in the part the palette leaves. The house goes see-through while
  the cursor's cells are behind it, as a room's pieces do
  (`HOME_3D.seeThrough`). The cursor's subjects never go see-through.
  `PlotSceneSource` gains an optional `garden()`, so a source with no walker
  (the editor's) still restages on a commit.
  _Built 2026-11-20 (#4403):_ `camp-3d-editor.ts` (`Camp3dEditor`), built
  on the editor's first call, so the walk has none and draws as before.
  `Camp3dScene` takes `setCursor`, `setHighlight`, `pick` / `pickFree` /
  `pickPiece`, `cellToClient`, `yardToCanvas` (the name chip's point) and
  `setFrameInset` (the room's view offset). The cursor stands in a group
  at `camp3dYardOffset` and the flat square's ground. Every ray goes through
  the camp camera moved back by that offset, into the room's `Home3dPicker`
  and `Home3dOccluders` unchanged. The pieces are `Camp3dProps.editorStanding`:
  a picture through a proxy with its own geometry and alpha, and a model
  through a box over its world bounds. A modeled piece's picture was kept
  so a lit or faded piece could show it; the owner's playtest of 2026-11-20
  ("when hovering over a 3d object in my base, it switches to the 2d sprite
  of that object which is very jarring") retired that. A modeled piece is
  its model from the moment it lands: lit, it is ringed by the scene's
  `ObjectOutline` (`home3dOutlineTarget`, gold, `HOME_3D.highlight.outlinePx`
  CSS px), and faded, it fades in place in its own copies of the library's
  materials, as the house does. The picture is freed when the model lands.
  Scenery standing inside `campYardSquare` fades in see-through twins of its
  kind's instanced meshes, which are made the first time a piece of that
  kind fades. While the cursor is up the camera follows its center at
  `CAMP_3D.editor`'s distance (1.6 per unit of the yard's larger side,
  7..12), and the walk's distance comes back when it goes. With `frame()`
  null, the scene reads `source.garden?.()`. The camp chunk is now 171,414 B,
  under `CAMP_3D.maxGzipBytes` of 170 KB, so the layer stays in the chunk.
- **Restage per piece (A3).** Today a new yard object rebuilds every prop,
  the house included, and keeps the old ones up until all their models answer
  (`restageYard`). An editor commits on every Lift and every placement, so a
  restage diffs by instance id instead. Unchanged pieces and the house stay;
  only added, moved or removed pieces are built or taken down. This helps the
  garden's restages as well.
  _Built 2026-11-20 (#4403):_ `Camp3dProps.restage(facts, gardenDay)`. The
  scene keeps one `Camp3dProps` for the view's life. Each yard piece is a
  stand by instance id, keyed on everything it draws from (its moved
  `Camp3dYardPiece` and whether it burns), so a piece that rides on a moved
  table is rebuilt too. A stand carries its picture, model, blob, strip,
  flower sway, fire and lamp. A piece gone from the yard goes at once. A
  piece added, moved, turned or grown is built beside the one it replaces,
  its placeholder held, and swaps in (`land`) only when its model has
  answered. A newer restage overtakes a rebuild still waiting, and a yard
  that goes back drops it. The highlight and see-through are by id, so a
  rebuilt piece wears them as it lands. `restood` tells the scene to give
  the lamp pool its new sources, and to rebuild the lit programs when a
  campfire comes or goes. The house, signs, pickups and dressing are never
  rebuilt. A piece with no model slot (a decal, an indoor row) swaps at
  once: there is no answer to wait for. Chunk 172,230 B, still in the
  170 KB step.
- **Source (A4).** A pure `yardCampFacts` beside `lotCampFacts` builds the
  camp's facts for the owner's yard from the room scene: terrain, painting,
  `yardOrigin`, the editor's yard, the house, the road sign, the dressing and
  the exits. It is built from the same cached map `yardOnCamp` reads, and the
  outdoor plot's `campFacts` shares the pure part, so the two cannot drift.
  The room scene publishes it, and the lot's camp, to `Home3dOverlayService`
  while the editor is up.
  _Built 2026-11-20:_ `scenes/yard-camp-view.ts` (`yardCampFacts`, and
  `campPlotFacts`, which `PlotScene.campFacts` now ends in too). The room
  scene's `syncYardCamp` attaches it through `attachYardCamp` while the
  editor is open on a pilot camp, and takes it away when the editor closes,
  on `leaveInterior`, in `teardownInterior` and on a failed handoff. A camp
  map not yet cached when the editor opens is tried again on the switch to
  the Yard. The dressing is stood from the map's raw colliders (the room
  scene mounts no ground supports). No view reads it yet (A5).
- **View and wiring (A5).** `Camp3dViewComponent` takes an editor source in
  place of `Camp3dWalkService`'s. In editor mode it feeds the scene the same
  cursor state, highlight and name chip as the room view (A1's helper). A
  pointer goes through `home3dHover` / `home3dTap`. The canvas takes focus,
  the editor's keys are kept out of the camera, and its `aria-keyshortcuts`
  lists both. `Home3dOverlayComponent` picks which view to mount, behind its
  own `@defer`, so the camp chunk stays lazy (`camp-3d-chunk.spec.ts`).
  `INPUT_ACTION_GROUPS`' `home3d` group gains the camp turns, so a remap is
  checked against the editor's keys. The docked legend and the Controls
  dialog's 3D page name the turns on the yard.
  _Built 2026-11-20 (the view half, #1611):_ `Camp3dViewComponent`'s editor
  mode (`editorSource`), `camp-3d-editor-mode.spec.ts`.
  _Built 2026-11-20 (the wiring, owner's call):_ `Home3dOverlayComponent`
  picks the view by `Home3dOverlayService.dockedView` (§2.1, _as built_);
  `camp-3d-chunk.spec.ts` accepts the overlay as the chunk's second door,
  inside `@defer`. `e2e/tests/home-3d.spec.ts`'s yard test edits the Forest
  yard over the camp (the `camp3d` probe, a keyboard and a pointer
  placement on the camp canvas, back to 2D).
  _Built 2026-11-20 (the input half):_ `home3d` carries
  `CAMP_3D_TURN_ACTIONS` and lists them in `listedBelow`, so their rows stay
  under Camp in 3D and Home in 3D names them in a "set below" note, beside a
  second intro line (`story.controls.intro.home3dCampTurn`). While
  `Home3dOverlayService.campYard()` is true the docked legend gains a turn
  line from the player's bindings, and `cameraHolds` (so the Free glyph and
  Free's pad route) counts the turns' pad buttons as the camera's. No editor
  action ships on `,` `.` or a right-stick flick
  (`input-bindings.service.spec.ts`).
  _Built 2026-11-20 (the piece toolbar, #4474, §2.4's both surfaces):_ in
  editor mode the camp view publishes the piece's box on screen (the
  corners `home3dEditorToolbarAnchor` gives, the ghost's while carrying,
  each through `Camp3dScene.yardToCanvas` as its name chip is placed, then
  `home3dScreenBox`), in client px into `HomePieceToolbarService`; the bar
  centers on it, stands a small gap over its top and flips below its base
  (owner 2026-11-20: "a small toolbar above the object you clicked").
  _Revised the same day:_ the corners were the piece's PICTURE, so over a
  modeled piece the bar floated ~220 px above a low driftwood table at
  2560x1440 (~70 px on a phone). A placed piece is now measured as drawn,
  `Camp3dScene.pieceScreenBox` (the room's `Home3dScene.pieceScreenBox`):
  `visibleScreenBox` over its `pieceObjects`, the model's own vertices,
  and the corners stay for the ghost and a piece not drawn yet. The gap is
  `PIECE_TOOLBAR_GAP_PX`, 12 real px at every zoom, pinned with a low and a
  tall piece in `piece-toolbar-gap.spec.ts`. It
  takes the anchor down when the bar goes, when every corner is behind the
  lens and when the view goes. The name chip hides while the
  bar stands. The overlay's `app-home-piece-toolbar` sits outside the view
  switch, so it draws over either view. A tap opens the menu through
  `home3dTap`, as in the room. The anchor code adds a few hundred bytes to
  the camp chunk, which stays under `CAMP_3D.maxGzipBytes`
  (`camp-3d-chunk.spec.ts`). Specs: `camp-3d-editor-mode.spec.ts`, "the
  piece toolbar".
- **Shared derivations (A1).** `cursorState`, `highlighted` and `namedPiece`
  move out of `Home3dViewComponent` into one pure helper both views read.
  Without it the camp would get a second copy of the editor's cursor rules.

### §2.3 Input parity

| Input | Today on the flat yard | Over the camp |
|---|---|---|
| Keyboard | arrows / WASD move the cursor, Enter, R, G, Delete, Backspace, H, Escape; `=` `-` zoom, C recenters | the same, plus `,` `.` turn (stops ≤ 23°, so arrows stay grid-aligned) |
| Pad | d-pad, A, B, X, Y, SELECT, START; LT / RT zoom (only when no list pages on them, `home3dTriggersFree`), R3 recenters | the same, plus a right-stick flick turns (the editor does not use the right stick) |
| Mouse | hover previews and highlights, click aims or places, wheel zooms | the same, through the camp canvas's new pointer intents |
| Touch | tap aims or places, pinch zooms; no Free drag (§4, C2) | **new**: one-finger tap aims or places (the camp ignores one finger today), pinch zooms, the turn buttons stay; Free drag as C2 |
| Reduce Motion | camera snaps | the camp's `setReducedMotion` already stills wind, water, actors and camera |

### §2.4 Cost

Five tickets: A1 S, A2 L, A3 M, A4 M, A5 L, plus C1 and C2.
`plot.scene.ts` (A4) is the file most of the parity siblings also edit, so
A4 waits its turn there. Ongoing cost: two yard editor surfaces. Every later
editor feature (a new cursor state, a new verdict shape, a new pointer
gesture) has to land on both until the flat yard can go.

### §2.5 Risks

- **Framing.** The camp's camera keeps a fixed pitch and a zoom range made for
  walking. The top tier's yard (radius 6, `BALANCE.yardRadiusByTier`) behind
  a 560 px palette may need the editor's own zoom
  stop (A2 adds it to `CAMP_3D`, not as a literal).
- **The swap.** Each Main Room ↔ Yard switch costs a context and a camp boot.
  The overlay's loading line covers it, but it is slower than today's
  in-place `showRoom`.
- **Occlusion.** The house stands on the yard's door, and the camp's scenery
  can stand at the yard's edge. A2 makes the house see-through; scenery
  inside `campYardSquare` would also need it.

### §2.6 Tickets (Option A: built 2026-11-20)

A5 takes the flat yard out of the overlay instead of choosing between the
two views (owner, 2026-11-20): a yard with no camp is edited in 2D. All
five have landed; §2.2 marks each.

| Id | Title | Size | Waits on |
|---|---|---|---|
| A1 | One editor-surface helper for the 3D cursor, highlight and name chip | S | — |
| A2 | `Camp3dScene` editor layer: cursor, pick, highlight, follow, house see-through | L | — |
| A3 | The camp restages a yard per piece | M | A2 |
| A4 | The room scene hands the editor the camp under its yard (`yardCampFacts`) | M | A2 (the `garden()` seam) |
| A5 | The docked editor edits the yard over the 3D camp | L | A1, A2, A4, C1 |

## §3 Option B: the flat yard stays the editor's surface

### §3.1 Behavior (unchanged)

The docked 3D editor draws the yard as it does now, on every ground and every
device that has 3D. Nothing about entry, chrome, framing or input changes.

### §3.2 What is new

- **B1: the yard's house stands as its model.** `Home3dRoom`'s yard house
  asks the same model chain the camp does (`camp3dHouseModelIds`, already in
  `lib/camp-model-ids.ts`), through the room's model source. The facade card
  stays as the placeholder and as the fallback. The room's lit model path
  then lights it, so the house in the editor is the house on the camp.
  _Built 2026-11-19:_ `Home3dYardArt.houseModels` is the view's
  `camp3dHouseModelIds` over the scene's `Home3dYardHouse` (the owner's
  yard facts now carry `intended`, as the camp's do; a slot's show home
  is a house like any other). `Home3dRoom.standHouse`, called by
  `Home3dScene.buildRoom` with the room's model source, holds the facade or
  card off the yard while the chain is asked. The first model that comes
  stands on the facade's door point (`home3dYardShell(...).house`) at its
  registry scale, casting and taking the key light's shadow like the room's
  models. A miss or a failed download asks the next slot, and with none the
  facade stands back. A tier change re-asks through `reloadModels`. A
  structure with no picture still stands its model. The see-through now
  covers the house: each frame the cursor's sight lines are tested against
  the house's world box (`Home3dOccluders.hides`), and the model fades in
  the room's own copies of its materials, the facade in its shader, the
  card as a piece does. The lazy chunk stays under `HOME_3D.maxGzipBytes`
  (161,774 of 161,792 bytes), so the next 3D view change needs room there.
- Not proposed: foliage, hills and the camp's look round the flat yard. Doing
  that is drawing the camp, which is Option A.

### §3.3 Input parity

As §2.3's left column: complete except the Free drag (C2).

### §3.4 Tickets (Option B)

| Id | Title | Size | Waits on |
|---|---|---|---|
| B1 | The flat editor yard stands the camp's house model | M | — |

## §4 Needed under either option

| Id | Title | Size | Waits on |
|---|---|---|---|
| C1 | Friend-plot decorating in the docked 3D editor | M | — |
| C2 | Free placement drags on the 3D editor's pointer | M | C1 (both edit `home-3d-view.component.ts`) |

- **C1** reverses doc 58 §1.6's "own-plot editing … uses the 2D editor".
  It is the one yard-editing case with no 3D surface, and with 2D gone it
  has none. The store already edits a lot (`plotMode`, `openPlot`), and
  the flat yard already draws a lot (`home3dLotFacts`). What is missing is
  the toggle, the view in editor mode on a lot, and its sign.
  _Built 2026-11-19:_ `HomeEditorComponent.view3d` offers the toggle in
  plot mode under the same switch and device checks, and
  `Home3dViewComponent`'s `lot()` reads the scene's slot in editor mode
  too when `plotMode()`: the room is `editor.room()`, the ground and house
  are the scene's `home3dLotFacts`, the sign stands and its chip shows,
  and the canvas is named by `story.home.view3d.lot-description`. No new
  string, and `plot.scene.ts` is unchanged.
- **C2** gives the 3D pointer the 2D scene's Free drag (doc 73 §6). A press
  arms it, the piece follows the held pointer, and a release places it
  through `placeAt`. A press and release in one spot is still a tap. The
  arrows still reach every point (WCAG 2.5.7).

## §5 Why B

- The ticket's worry was that the flat yard would be "the only yard editor
  left". The flat yard is already the 3D twin of the 2D yard pane: the same
  painting cut, the same house sheet, the same store and the same verbs.
  Nothing a player can do in the 2D yard editor is missing from it except
  the Free drag, and C2 closes that.
- A cannot retire the flat yard while ~51 grounds have no 3D camp, so A is
  a second surface to keep in step, at about five times B's cost.
- The two visible things the camp has and the flat yard lacks are the house
  model (B1 closes it) and the surroundings, which an editor framed on the
  yard mostly crops out anyway.
- When the 3D camp covers every ground (handoff item 1), A becomes a
  replacement instead of an addition, and §2 is its plan.

## §6 What is filed, and what it replaces in #4403

Six tickets, filed under #4397. B1, C1 and C2 are this plan's. W1, W2 and
P1 are #4403's asks that are still wanted under B.

| Id | Ticket | Waits on | Replaces in #4403 |
|---|---|---|---|
| C1 | Friend-plot decorating in the docked 3D editor (reverses doc 58 §1.6) | — | (b) friend-plot editing |
| C2 | Free placement drags on the 3D editor's pointer | C1 | — (doc 76 E1, handoff item 13) |
| W1 | Camera-relative walking on the 3D camp | — | camera-relative walking |
| P1 | Sit and run poses in both 3D views | — | sit and run poses |
| W2 | Taps in 3D walk mode: stand up, and a visitor's aim | W1, C2 | taps in walk mode |
| B1 | The flat editor yard stands the camp's house model | W2, P1 | — (this plan's Option B) |

#4403's part (a), "edit the camp without leaving 3D", is Option A and is
not filed (§2). With these six filed, nothing else in #4403 is left open.

**Why the order.** No two tickets that edit the same file run at once:

- `home-3d-view.component.ts`: C1 → C2 → W2 → B1.
- `home-3d-input.ts`: C2 → W2.
- `plot.scene.ts`, `camp-3d-walk.service.ts` and
  `camp-3d-view.component.ts`: W1 → W2.
- `home-3d-scene.ts`: P1 → B1.

W1, P1 and C1 share no file, so they start together.

### Behavior (decided)

- **Camera-relative walking (W1).** On the 3D camp, up on the keys or the
  stick walks away from the camera as the screen shows it. The input is
  turned by the camera's azimuth. The turn stops are ±0.4 rad, so it is a
  small turn, and at the middle stop nothing changes. The 3D room has no
  turns and is left alone. 2D is unchanged.
- **Run (P1).** In 3D a sprinting leader plays Walk sped up by
  `BALANCE.walkerRunLegsTimeScale`, as 2D does (`HubWorldPlayer.playWalk`).
  PMD sheets have no run animation of their own.
- **Sit (P1).** 2D has no sit animation: the walker stands on the seat
  facing down. 3D matches that and holds the Idle pose facing down. The
  seated billboard is always drawn in front of its own seat, whether the
  seat is a card, a box or a model, so a seat never hides the one sitting
  on it.
  Nothing hangs over whoever sits or lies, here, in 2D and in the packs'
  rooms, and no key line is drawn (owner 2026-12-30): any walk, by keys,
  stick, click or tap, gets them up. A screen reader is told how once, as
  they sit down. In the packs' rooms the arrows no longer turn a sitter; the
  camera looks around.
- **Taps in walk mode (W2).** These are the 2D scene's taps and nothing
  more. Any one-finger tap or click on a 3D walk canvas stands a seated
  leader up (`standUpOnInput`), and that is all it does. There is no tap to
  walk, because 2D has none.
  _Built 2026-11-19:_ `PlotSceneSource.tap` and `Home3dSceneSource.tap`
  (optional, `cell | null`) reach `PlotScene.walkTap` from the camp, a
  slot's lot camp and the room. `Camp3dControls` reads a lone finger or a
  primary click within `CAMP_3D.input.tapSlopPx` as a tap and hands it to
  `Camp3dWalkService.tap` (null). In the room, walk mode's tap picks
  `Home3dScene.pick` and goes through `Home3dOverlayService.sceneTap`. A
  pinch, a moved press or a canceled one is no tap. No string changed,
  because neither walk-controls line names taps.
  _Visitor's aim, dropped (operator, 2026-11-19):_ this plan first said a
  visitor's room tap aims their interaction cell (`visitCursor`). 2D does
  not do that. Since 2026-09-17 (the walkable room scene), 2D's
  `visitCursor` has had no effect on interact: in a walked room interact
  acts on the walker's own cell (`roomInteractionCell`), and 2D's
  pointerdown writes `visitCursor` only with the editor open, which a
  visitor can do only in their own slot on a friend's road. So W2 matches
  2D: the room's cell reaches the scene, and walk mode reads none of it.
  A possible later change, the owner's to decide (#6478): a visitor's
  tapped cell becomes the cell their next interact acts on until they next
  walk, in 2D and 3D alike.
  _Superseded in 3D by click to walk (#1674, 2026-11-21); closed by the
  owner, 2026-12-14:_ two days after this decision, a tap or click on the
  3D camp, the 3D room or a slot's lot camp walks the leader there, and a
  tap on a piece walks up to it and uses it, as `[E]` there would
  (`PlotScene.campWalkTap`, `roomWalkTap`, `lotCampWalkTap` through
  `pieceUse`), with the visitor's read-only rules. That already makes a
  visitor's tap choose what they act on, and goes further than aiming the
  next interact, so "no tap to walk" above no longer holds in 3D. 2D keeps
  its rule: the plot has no click walk (`PlotScene.clickWalkEnabled`), and
  a visitor's tap in a walked 2D room does nothing.

## §7 The house and the shop, placed as finely as furniture (2026-12-29)

**Status: release 1 of two is built, and nothing writes a finer place yet**
(plan approved by the owner, 2026-12-29). The owner asked on 2026-12-27 for
the house and Sudowoodo's shop to be placed as finely as the furniture
outdoors. A place between two cells broke the server and the game of that day
(§7.1), so it takes two releases (§7.2).

### §7.1 What read a stored place before release 1

A place is `{ x, y }`, yard cells (1 m) from where the camp puts the
house or the shop. It is kept in the save (`pmdHome.placed`, the `pack-home`
record's `spots`) and sent to visitors (`spots` in the home upload and in a
live visit). It was whole cells only. The table is what each reader did with a
house at `x: 2.3`, run against `main` on 2026-12-29.

| Reader | What happens |
|---|---|
| api-time, `PUT /pmd/homes/mine` (`CellsAwaySchema`: whole numbers, strict) | **The whole home is refused**, not only the place. Visitors keep the last copy, and a change from public to friends-only goes out in the same request, so it does not land either |
| The same, with the finer part in a new key inside `house` | Refused too: the object is strict |
| The same, with a new key beside `spots` | Accepted, and the new key is dropped |
| A visitor's game from before (`sanitizeHomeSnapshot`) | The home opens, without `spots`: house and shop both stand where the camp puts them |
| The owner's game from before (`readCells`), on a second device or in an old tab | The finer place is dropped and the house stands in the middle. **The next change to the home writes the save back without it**, so the place is lost everywhere |
| The save's own schema on the server | Accepts it: the home is a free record there |

A new key beside the whole cells would avoid the refusal, but every reader
would then need two places for one house, for good, and an older game would
still erase the finer one. So the plan widens the field that is there.

### §7.2 Two releases

1. **Everything reads it, nothing writes it.**
   - pmd-contracts: `CellsAwaySchema` takes any number within
     `HOME_LIMITS.cellsAway`. api-time ships with that first.
   - The game: `readCells` takes the same, rounded to a hundredth, and what
     §7.4 lists works between cells. The editor still moves by whole cells,
     so a player sees no difference.
2. **The editor writes it**, once api-time runs release 1 and the game's
   release 1 has been live long enough that few open tabs are older. The
   update prompt never reloads by itself, so an older tab can still erase a
   finer place. That costs the player one more move of the house, no more.

Whole cells are valid numbers under the wider rule, so every place kept today
is read as the same place, and nothing is migrated.

### §7.3 Behavior (decided; the first bullet and the line come with release 2)

- **House and shop:** the furniture's own steps, 0.1 m a press and 0.01 m with
  Shift. A drag and the stick follow the hand and settle on 0.01 m.
- **Garden beds stay on whole cells.** Flowers breed with the beds that touch
  them, and a seedling takes a free cell beside its parents (`flowersTouch`).
  Between cells, "touching" has no answer a player could see.
- **No turning.** The house's walls are a box square to the map, its doorstep
  is straight below the door, and the shop is bought from at its front. A turn
  needs new rules for all three, and for the guard against locking a player
  in.
- **The 2D camp** stays the default one, with nothing moved, as now.
- **Player lines.** One changes, `packRooms.yard.move.keys`, in en, es and ja.
  Old: "Arrow keys or the left stick: move it one step. Enter: set it down.
  Escape: put it back where it was." New: "Arrow keys or the left stick: move
  it. Shift with the arrows: a small step. Enter: set it down. Escape: put it
  back where it was."

### §7.4 What works between cells since release 1

- **The readers.** `CellsAwaySchema` takes any number within
  `HOME_LIMITS.cellsAway`. `readSpots` rounds it to a hundredth, for the save
  and for a visitor's copy alike, so the owner and a visitor see one place. A
  change to something else of the home keeps it.
- **The guard (`camp-spots-check.ts`)** works in pixels and needed no new
  rule. `camp-spots-check.spec.ts` asks it about places between the cells for
  every house there is (42 different grounds) and for the shop, on all four
  camps, and walks to some of what it allows on the finer 2 px reach map.
  Forty places a house and a hundred for the shop held on 2026-12-29; the test
  walks four and eight. One thing it allows is no better than on whole cells:
  on the spring, the dome or the hut at the largest size may stand against the
  front of the shop's counter. The shop is then served from its side. A
  stricter rule would move houses that stand there now.
- **The guard's memory of answers (`known`)** starts again after 500 places.
- **The ground at the door** that furniture keeps off is a box
  (`doorwayGround`), no longer two named cells, which a door between cells
  never matched.
- **`YardMover`** still moves by whole cells. From between two cells it goes
  on between two cells.

## Open items

Checked against the code on 2026-12-12. A1–A5 (§2.2), B1, C1, C2, W1, W2 and
P1 are built, and #4403's part (a) is closed (the status line). Nothing that
plan filed is left undone. §7 is a later plan, and is open.

- #6478 superseded by #1674 **A visitor's tapped cell as their next
  interact's target** (§6, taps in walk mode). Closed by the owner on
  2026-12-14: in 3D, a tap on a piece already walks the leader to it and
  uses it, for a visitor too, and 2D keeps its no-tap rule.
- none (ships with the job that built it) **§7 release 1: the readers.** Built
  2026-12-29. api-time has to run the wider `CellsAwaySchema` before release 2.
- none (filed as a proposal with release 1; waits for it to be live on api-time
  and in the game) **§7 release 2: the editor.** `YardMover`'s steps, rounded
  to a hundredth, Shift, and the one line in en, es and ja.
