# 58 — The home in 3D: walking, furniture that reads, the home chest, and the base loop

_Provenance: written 2026-10-07 by the fleet planning run of ticket #1652,
from the owner's request of the same day after trying the 3D editor (#716).
**Plan only. No code has changed.** Every claim was read in the code at
`502f50fd`; line numbers drift, so a child re-reads its lines first. The
decisions here are the planning run's and each is marked **Decided**. The
two owner questions are in §6 and this doc answers neither; nothing in the
first slice waits on them._

> **Owner, 2026-10-07:** "items like tables look weird in 3D… like it's
> isometric. We have many more generations in PixelLab so we should be able
> to figure out how to do multi directions for objects perhaps? or just make
> it work better in isometric. I eventually want to swap to a 3D Paper Mario
> like world. Players should be able to move around in their house in 3D
> like in 2D. We need to really enhance the base building/crafting scene.
> Maybe a chest in the house can store items (not dungeon items since those
> are in Kangaskhan)."

Related: doc 56 (projection, the 3D view, §4), doc 57 (storage limits),
doc 53 (crafting), doc 31 (decoration objects, room effects), doc 44 (the
lake: billboards §5, budgets §8.5, measurements §9.3), doc 22 (home
building, MP-1).

---

## §0 In one screen

- **Walking in 3D is a second renderer over the SAME room scene** (§1).
  `PlotScene` keeps simulating — arcade body, colliders, door, verbs,
  prompt, presence — with Phaser stepping headless (`Game.headlessStep`, no
  draw). The three.js view draws what the scene publishes each frame. So
  collisions, doors, every interactable and co-op presence are the 2D
  room's by construction, and **nothing new goes on the wire**.
- **Walk mode mounts in place of the canvas**, under the HUD, the touch pad
  and chat, not as a full-view surface. The 3D editor stays the full view it
  is today. Interior rooms only; the yard and the plot stay 2D.
- **Characters are the lake's `PmdBillboard`**: pixel-snapped,
  eight-direction rows picked from the camera. Paper Mario's flip is a
  subset of that.
- **The 2D room stays** the simulation, the fallback (no WebGL 2,
  save-data, a lost context) and a choice the player can always make. The
  default stays 2D until walking and box furniture have shipped; flipping
  it is its own ticket (§6 Q1).
- **Furniture gets a 3D kind** (§2): `card` (today), `box` (built from
  the art the row already has: top face and front face cut from the
  sprite), `turnaround` (eight PixelLab views picked by camera angle),
  and the existing floor and wall decals. A rule assigns every row a kind,
  and a registry field `view3d` overrides it.
  - **Box** costs no generations and covers about 44 rows: the tables,
    counters, shelves, cupboards and chests. Each row's cut is measured
    from its pixels and confirmed by eye.
  - **Turnaround** covers the 28 pieces a box cannot draw: beds, seating,
    the irregular stations and the bath. That is 560 of the 1,515
    generations left this cycle, plus the Driftwood pilot, which is
    already generated.
  - **Models** (Tripo) are parked.
- **The home chest is a second door onto the same home pool** (§3): the
  `chest` verb already exists on eight rows and opens the full Kangaskhan
  dialog. It becomes home-scoped — furniture, materials and tools only. No
  save change, no contract change. Crafting already spends from storage,
  so the materials the chest holds are already the ones the bench uses.
- **The loop's first slice** (§4): themed **furniture sets** that a room
  completes for a cosmetic room effect and a residents' reaction, plus
  **recipe discovery** on the dungeon haul (doc 53 planned it, nobody built
  it). Buffs are listed, not picked (§6 Q2).

---

## §1 Walking in 3D

### 1.1 What exists

- `Home3dViewComponent` (`features/home-3d/home-3d-view.component.ts`)
  is reached only from the home editor's "3D view" toggle. It sits in a
  `FullViewHost` (`Home3dOverlayService`) that covers the canvas and
  everything above it, and it parks Phaser's loop (`PhaserLoopPark`) while
  it draws.
- Residents are `PmdBillboard`s, read once from the scene when the view
  opens (`PlotScene.mountRoom` → `home3d.attachScene`), and they never move.
- Movement is `HubWorldPlayer.update()` — Phaser keys on `window`, plus
  `activeGamepad()`, which prefers the touch pad's virtual gamepad. Arcade
  physics moves the body. `refreshRoomPhysics` builds the colliders from
  `roomBlocked(room)`.
- Interactions are `resolveHomeInteract` → `PlotScene.dispatch`, and the
  prompt is `updatePrompt`, which is Phaser text.
- Presence is `DistrictScene.syncPresence`: pixels, `dir` and `mv`, every
  50 ms, plus `homeOwner` and `homeRoom`. `peersHere()` picks the ghosts in
  this room.

### 1.2 The model — Decided

**The 3D view is a renderer, never a second simulation.** There are two
ways to build it:

| | (i) Scene keeps simulating, three draws | (ii) A renderer-free room sim both views drive |
|---|---|---|
| Collisions, door, verbs, prompt, presence | the scene's own, unchanged | re-implemented outside Phaser, then both views ported to it |
| Wire | nothing new | nothing new, if the port is exact |
| Risk | two GL contexts alive (Phaser's idles) | every rule in `plot.scene.ts` (3,449 lines) moves |
| Size | five tickets (H58-W1–W5) | a rewrite of the room |

**Decided: (i).** Phaser's `Game` has `headlessStep(time, delta)`, which
runs every scene's update and skips the renderer. Walk mode swaps the
loop's callback to it instead of sleeping the loop, and swaps back on the
way out. The Phaser canvas is hidden, not destroyed, so leaving 3D is
instant and loses nothing.

**The scene publishes a frame** (`Home3dRoomFrame`), read by the view once
per animation frame. All positions are in cell-space pixels: the scene's
world px minus `ROOM_ORIGIN` (`room-map.ts`), which is the origin
`propDrawBox` uses. So `home-3d-layout.ts`'s `ground()` maps them as it
maps furniture:

- `leader`: x, y, dir (the eight directions), moving, running, sitting,
  species, and the sprite variant (`spriteVariantFor`);
- `ghosts`: one per `peersHere()` peer — id, x, y, dir, moving, species,
  and `peerSpriteVariant(peer, 'town')`;
- `residents`: species, variant, x, y, dir, moving (they wander in 2D);
- `prompt`: the text `updatePrompt` set, and the point it anchors to, or
  null;
- `roomId`.

### 1.3 Mount and lifecycle — Decided

- **Walk mode is in place.** The three canvas mounts inside
  `#game-container`, over the Phaser canvas and under `app-ui-overlay`.
  The HUD, the touch pad (a sibling below), chat and the move wheel all
  stay where they are and keep working. A full-view surface would cover
  them, and the editor needs it only because the editor is itself the
  chrome.
- **When it opens.** On entering a house room, if
  `HomeRendererPreferenceService` says `3d` and the device passes
  `home3dDeviceBlock()`. There is also a toggle outside the editor:
  - the binding `home.view-3d` (V / L3) now works in the room as well as
    in the editor;
  - walk mode shows a "2D view" chip;
  - in 2D, the editor's existing "3D view" button sets the preference, so
    closing the editor lands in walk mode.

  So touch has a way in and a way out without a new HUD button.
- **When it closes.**
  - Leaving the room: the door verb closes the 3D view before the scene
    transition.
  - The toggle.
  - A lost context: back to 2D, with the alert panel the editor view already has.
  - Opening the editor: it hands over to the existing full-view editor, and
    returns to walk mode when the editor closes.
- **Yard and plot: never.** Only the interior is a room to walk in.
  `district.scene.ts` and the plot's outdoor map are untouched.

### 1.4 Camera — Decided

Paper Mario's camera is fixed and follows the player. The home's rooms are
small: `homeRoomsByTier` tops out at 12×8 cells, which is 6×4 world units.

- **Framing.** Fit the whole room at the start distance where it fits
  (landscape). Where it does not (a portrait phone), follow the leader
  along x only, with damping, clamped so the side walls stay on screen.
- **Arc.** The walking arc is narrower than the editor's: azimuth
  ±0.35 rad, and polar pinned at the editor's 0.85 (no tilt in walk mode).
  The camera actions stay Z/X, C and the right stick, as in doc 56 §4.
- **Reduced motion.** The follow snaps instead of easing, the same rule
  `PmdOrbitCamera` already applies to orbiting.
- **Numbers** live in `shared/config/home-3d-walk.config.ts`, a sibling of
  `home-3d.config.ts`. This is so the walk tickets and the furniture tickets
  do not edit the same const.

### 1.5 Input — Decided

**Room-relative, exactly as in 2D.** Up on the stick walks toward the back
wall. With the arc at ±0.35 rad (20°), screen-up and room-up never differ
by more than that. This keeps `HubWorldPlayer` untouched: there is no
input rotation in a shared class, and no difference between what a key
does in 2D and in 3D.

| | Keyboard | Pad | Touch |
|---|---|---|---|
| Walk / run | arrows, WASD; sprint as bound | left stick / d-pad; sprint as bound | the touch stick (`virtual-pad.ts`), unchanged |
| Interact | E / Space | X | the pad's button |
| Camera | Z / X, C | right stick, R3 | the view's camera buttons (2.5.7) |
| 2D ↔ 3D | V | L3 | walk mode's "2D view" chip; the editor's "3D view" button |

### 1.6 Visitors

Nothing changes on the wire. A visitor's walker publishes the same
presence, so a 2D player and a 3D player in the same room see each other.
Each sees the other in their own renderer, because ghosts come from
`peersHere()`. A visitor may switch to 3D: the frame is built from the
snapshot room `viewRoom()` already draws, and MP-1's refusals come from the
same `dispatch`.

### 1.7 Phone budget

These are the targets the walk tickets measure against. The lake's
SwiftShader floor (doc 44 §9.3) is the reference.

- **Frame rate.** At least 30 fps on the software floor at Light. Auto
  quality measures it as it does today, and drops the pixel ratio to 1 and
  the contact shadows.
- **Draw calls.** At most one per placed piece, plus 12 for the shell, plus
  one per actor. Pieces are one mesh each, a box included (§2.3). A full
  12×8 room is about 60 pieces, so about 80 calls. Today the home has no
  assertion. The scene spec gains one.
- **Phaser headless.** Arcade physics for one body against at most 96
  colliders. The PR body reports `bench()` with Phaser stepping, against
  Phaser parked.
- **Memory.** Phaser's context stays alive, so the walk-mode PR reports
  peak JS heap and texture count at the phone profile. If it is over
  budget, the fallback is to sleep Phaser's renderer textures for the
  room's atlases. That is a measured follow-up, not a guess built in
  advance.
- **Chunk.** The view is still behind its one `@defer`. Walk mode is a
  second import site, so `home-3d-chunk.spec.ts`'s "only importer" rule
  becomes "only these two". The 155 KB gzip budget stands.

### 1.8 Accessibility

- **Nothing is reachable only in 3D.** Every verb is the scene's
  `dispatch`, and 2D is always one key away.
- **The prompt** is a DOM chip, anchored by projecting the frame's
  `prompt` point. In 2D it is Phaser text, and in 3D it must still be
  there. The chip mirrors whatever the 2D prompt does for assistive tech
  (the ticket reads that first). It does not add a second announcement.
- **The canvas** keeps `role="img"` and a description that does not move
  with the camera. In walk mode the description also says where the leader
  stands ("by the Crafting Table") and the current prompt.
- **Reduced motion.** The camera moves only when the player walks or
  orbits it. There is no drift, shake or zoom punch, and the follow snaps
  instead of easing (§1.4). Actors animate as they do in the 2D room.
- **Focus.** In walk mode, the canvas is not a focus trap and takes no
  keys. Movement keys reach Phaser on `window`, as in 2D, and
  `scope-phaser-keyboard.ts` still scopes them.

---

## §2 Furniture that reads in 3D

### 2.1 Why a table looks like a cut-out

`home3dPiece` stands every `object` row up as one card at its footprint's
front edge (`home-3d-layout.ts:196-238`). A doc 56 picture is a top face
`footprint.h × 16` px deep over a front face: the cut is at
`art.h − standing height`, with the top face at the top of the picture. So
the card shows a table top standing on end. From straight ahead that is
the 2D picture. Orbit 30° and it is a flat sign. Surface items guess the
top at 55% of the host's height (`HOME_3D.surfaceTopFraction`), because a
card has no top to measure.

### 2.2 The three options, measured

| | (a) turnaround (PixelLab 8-direction) | (b) box from existing art | (c) generated model (Tripo) |
|---|---|---|---|
| Cost per piece | 20 generations (measured, Driftwood Table, 2026-10-07) | none (code only) | an operator session per piece, plus retopology and texture work |
| Coverage this cycle | 1,515 generations ÷ 20 = **75 pieces at most**, which is 29% of 258 rows. Planned: 28 (§2.5) | **every row given a `boxTop`**, about 44 (§2.4) | a handful |
| Reads at ±40° | yes: a picture of the piece from that angle | yes: real top, front and sides | yes |
| Pixel style | PixelLab's, close to the 2026-10-04 batches. **Not** doc 56's projection (it shows side faces), so it is 3D-only: 2D keeps the front-on art | the piece's own pixels: top and front at the 2D texel density (24 source px a cell). Sides are a squeezed, shaded copy of the front | smooth-shaded mesh beside pixel sprites, the look doc 44 D2 warned "most likely to look pasted-on" |
| GPU | 8 views × 68² = one 544×68 strip, about 145 KB RGBA | none beyond the existing sheet | a mesh + texture per piece |
| Draw calls | 1 (a card that swaps its UV region) | 1 (one mesh, one texture, UV regions) | 1+ |
| Rotation (doc 56 (e)) | **solves it in 3D**: rot 1 is a different view, not a squashed one | solves it: the box turns with the footprint | solves it |
| Fails on | consistency across 70 runs; the camera elevation must match the run's setting | pieces that are not boxes: chairs (the backrest is not a top), beds with headboards, sofas, round things, plants | style |

**Decided: (b) for every boxy piece, (a) for the pieces a box cannot draw,
in budget order. (c) is parked** (§5).

### 2.3 The box — how it is cut

From the row's own sheet and its `propDrawBox`:

- **Width** is the art's width. **Depth** is `footprint.h × cellWorld`
  (rotated footprint). **Height** is the standing height,
  `(art.h − boxTop − feet) × worldPerPx`.
- **`boxTop`** is the display px of the top face at the top of the
  picture, and **a row declares it**. It is not derived. Doc 56's
  `art.h = footprint.h × 16 + standing height` holds only as a bound
  (rule (b) fires when art is shallower than the footprint, never when it
  is deeper or equal). The real art foreshortens its tops: `table` is
  32×32 on 2×2, `crate` is 16×16 on 1×1, and both have a standing height
  of 0 by the formula and a visible front by eye. So the cut is
  **measured**, by a heuristic in the audit script, confirmed by a human
  on the contact sheet, and written on the row. The heuristic is the
  first row from the top where the 1 px `#635A63` outline runs at least
  70% of the opaque width, which is the top face's front edge.
- **A stretched top is flagged, not refused.** The top strip is
  `boxTop` px of art laid over `footprint.h × 16` px of floor, so a
  shallow top stretches. Nearest sampling keeps it crisp but blocky. The
  contact sheet prints the stretch, and over 2× is the human's call.
- **Faces.**
  - The top quad samples rows `[0, boxTop)`. The front quad samples
    `[boxTop, art.h − feet)`.
  - The two sides sample the front strip, squeezed to the depth: a
    table's side shows its two legs, and a cupboard's side shows a panel.
    The side away from the light (top-left, doc 31 §3) is shaded 20%
    darker.
  - There is no back face, because the arc never shows it.
  - Every face is alpha-tested like today's card, so a round table top or
    the gap between legs stays transparent.
- **One mesh, one texture.** A `BufferGeometry` of four quads with UVs into
  the piece's one image, and the shade in vertex colours. One draw call, as
  the card was.
- **Surface items** stand on the box's real top, at its height, on their
  own cell. `surfaceTopFraction` stays only for card hosts.
- **Rotation.** Rot 1 and 3 swap width and depth with the footprint, and
  the faces turn with the box. That fixes (e) for every box row in 3D.
- **The ghost** for a held box piece is a box at `ghostOpacity`.

### 2.4 The rule, and the field — Decided

`furniture3dKind(def): Furniture3dKind` in a new, pure
`shared/lib/home/furniture-3d-kind.ts`:

```ts
export type Furniture3dKind = 'floor-decal' | 'wall-decal' | 'card' | 'box' | 'turnaround';
```

**The resolved kind** is decided by these rules, in order:

1. **`layer` floor or rug** → `floor-decal`. **`wall`** → `wall-decal`.
   **`surface`** → `card`. This is today's behaviour, unchanged.
2. **`def.view3d`** wins when set: `'card' | 'box' | 'turnaround'`. It is
   the escape hatch, and the spec refuses `box` without a `boxTop` and
   `turnaround` without a `turnaround` sheet.
3. **`def.turnaround`** is set (its eight-view sheet is in the live
   manifest) → `turnaround`.
4. **`def.boxTop`** is set → `box`.
5. **Everything else** → `card`.

The two new fields are:

- `boxTop?: number`, in display px (half-px steps, like `feet`);
- `turnaround?: { sheet: string; art: { w: number; h: number }; feet?: number }`.
  The `art` box is the size the view draws in display px, so a turnaround
  stands on its footprint at the 2D piece's size.

**Who gets a `boxTop`** is a policy, because the rule only reads what a
human confirmed. The candidates are the `object` rows that hold or store
things. That means `surfaceSlots > 0`, or `table`, or `station`, or
`interact` ∈ {`chest`, `read`}, or `category` ∈ {`storage`, `workshop`},
or `category: 'tables'` with one of the first three.

The `tables` category is narrowed because lighting folds into the tables
shelf. On 2026-10-07 a bare `tables` test caught six lamps and a
candelabra. The candidates leave out:

- round or slung shapes, which stay cards: barrels and bins, baskets,
  pots, the hammock;
- the pieces in §2.5's turnaround list.

Measured on the 2026-10-07 registry, that is **about 44 rows**:

- chests and crates: `chest`, `chest_open`, `storage_box`, `crate`,
  `extra_crates`, `winter_present`, and the three blocks;
- shelves and cupboards: `bookshelf`, `bookcase_wide`,
  `extra_bookcase_tall`, `pokeball_shelf`, `plank_shelf`, `trophy_shelf`,
  `dresser`, `extra_dresser_small`, `wardrobe_closet`,
  `extra_wardrobe_small`;
- tables and desks: `table`, `driftwood_table`, `dining_table`,
  `plank_table`, `stump_table`, `stump_table_indoors`, `chess_table`,
  `card_table`, `gummi_table`, `pool_table`, `desk_study`,
  `extra_desk_writing`, `crafting_table`;
- the kitchen and bath: `stove`, `kitchen_stove_small`, `kitchen_counter`,
  `kitchen_fridge`, `kitchen_microwave`, `bath_sink`;
- the rest: `fireplace`, `extra_fireplace_small`, `aquarium`,
  `arcade_cabinet`, `piano_upright`, `market_stall`.

Six of these are doc 56 `new-art` rows whose 2D problem is rotation only
(`stove`, `trophy_shelf`, `aquarium`, the (e) list), and in 3D the box
fixes them.

The audit JSON gains `kind3d` and, for each candidate, `boxTopProposed`.
The contact sheet gains a box-cut panel: the top strip and the front strip
side by side, the cut line, and the stretch factor.
`furniture-registry.spec.ts` already fails on a JSON that no longer
describes the registry, so `kind3d` is held to the rows the same way.

**Expected kinds once the policy and §2.5 have landed:** 35 floor decals,
26 wall decals, about 44 boxes, about 29 turnarounds, and about 124 cards.
The cards are the 13 surface items and the small or round standing pieces
(lamps, pots, plants, dolls, statues, stools without a turnaround), which
read as a picture from any angle in a ±40° arc, as Paper Mario's props do.

### 2.5 The art list for turnarounds

**Which pieces.** A turnaround goes to a piece that a box cannot draw,
that the player walks up to, and that reads worst as a card today. In
practice that means seating and beds (a backrest or a headboard is not a
top), the irregular stations, and the bath. Ranking, worst first:

- deep footprint (`footprint.h ≥ 2`);
- rotatable with a non-square footprint (doc 56 (e));
- an interactive verb;
- seating;
- then area.

Excluded:

- `outdoor` and yard-only rows, since the yard is not walked in 3D;
- plants;
- 1×1 statues and dolls, which read as figures on a card the way Paper
  Mario's do;
- the §2.4 box rows.

| # | Row id | Footprint | Rot | 2D art | Why a box cannot draw it |
|---|---|---|---|---|---|
| 0 | `driftwood_table` | 2×2 | 2 | 32×34 | **pilot, already generated** (20 gens on 2026-10-07). It is also a box candidate, so the pilot gives the owner both looks on one piece. |
| 1 | `bed` | 2×3 | 4 | 32×36 | headboard; four rotations; doc 56 new-art (e) |
| 2 | `bunk_bed` | 2×2 | 2 | 32×33 | two tiers and a ladder |
| 3 | `bench` | 2×1 | 2 | 32×16 | backrest; new-art (e) |
| 4 | `sofa_cozy` | 2×1 | 1 | 32×16 | backrest and arms |
| 5 | `bed_double` | 2×2 | 2 | 32×45 | headboard |
| 6 | `bed_canopy` | 2×2 | 2 | 32×55 | canopy posts |
| 7 | `patchwork_quilt_bed` | 2×1 | 1 | 32×22 | headboard |
| 8 | `bathtub` | 2×1 | 1 | 32×18 | clawfoot tub, curved |
| 9 | `snorlax_beanbag` | 2×1 | 1 | 32×30 | a body, not a box |
| 10 | `kotatsu` | 2×1 | 1 | 32×20 | quilt skirt. The 2D redraw failed twice (doc 56 §1.3) |
| 11 | `chair_soft` | 1×1 | 4 | 16×18 | backrest; four rotations |
| 12 | `chair_wood` | 1×1 | 4 | 16×24 | backrest; four rotations |
| 13 | `extra_armchair_leather` | 1×1 | 2 | 16×18 | backrest and arms |
| 14 | `toys_rocking_horse` | 1×1 | 2 | 16×16 | a side-on animal |
| 15 | `hammock` | 2×1 | 1 | 32×26 | slung cloth between posts |
| 16 | `spinning_wheel` | 1×1 | 1 | 16×18 | a wheel side-on; a station |
| 17 | `potters_wheel` | 1×1 | 1 | 16×18 | a station |
| 18 | `anvil` | 1×1 | 1 | 16×18 | horn profile; a station |
| 19 | `loom` | 2×1 | 1 | 32×33 | open frame; a station |
| 20 | `sewing_machine` | 1×1 | 1 | 16×22 | a station |
| 21 | `bath_toilet` | 1×1 | 1 | 16×22 | curved |
| 22–28 | `rustic_stool`, `stump_chair`, `stump_chair_indoors`, `pokeball_stool`, `crystal_stool`, `cottage_mushroom_stool`, `cottage_log_stool` | 1×1 | 1 | 16×16–19×22 | round seats. They come last because a card reads nearly right for a cylinder |

**Budget.** Rows 1–28 are 28 × 20 = **560 generations** of the 1,515 left
this cycle, which resets 2026-11-04. That leaves 955, deliberately unspent
until the pilot and batch 1 have been seen in the game. If the owner then
prefers turnarounds to boxes, the box list (§2.4, by footprint area) is
the next list, and 47 more pieces fit before the reset.

**The art spec** applies to every batch:

- **Tool:** PixelLab `create-8-direction-object`, with the row's current
  2D sheet as `reference_image`, and the same view/elevation setting as the
  Driftwood run. The operator records that setting on the art ticket, so
  every batch matches.
- **Canvas.** 68×68 for pieces two cells wide, as measured. 48×48 for 1×1
  pieces, so a stool does not carry three times the floor's texel density.
  If the tool will not draw at 48, use the nearest size it allows and
  record it.
- **Frames:** eight views in camera-bearing order, with the piece's front
  facing south: **S, SE, E, NE, N, NW, W, SW**. Each frame is the view
  from a camera standing there. They are uploaded as one horizontal strip
  (8 × canvas wide), with the piece centred, a common baseline, and at most
  1 source px of empty space under the feet in every frame.
- **Key:** `objects/Turn8_<row id>` (for example `Turn8_driftwood_table`),
  listed in `objects/manifest.json` with its frame size and count. Doc 56's
  rollback rule holds: nothing overwrites an existing key.
- **The 2D sheet is not replaced.** A turnaround shows side faces, which
  doc 56 forbids in 2D, so it is 3D-only (§5).

The batches are:

- **pilot:** row 0, already generated, upload only;
- **batch 1:** rows 1–10 (200 gens), after the renderer has shipped on the
  pilot;
- **batch 2:** rows 11–28 (360 gens), after batch 1 has been seen in the
  game.

---

## §3 The home chest

### 3.1 What exists

- **The chest is already placeable.** The `chest` verb is on eight rows:
  `chest`, `chest_open`, `storage_box`, `dresser`, `wardrobe_closet`,
  `extra_dresser_small`, `extra_wardrobe_small` and `kitchen_fridge`
  (`furniture-registry.ts`). `dispatch` opens `StorageDialogComponent`
  (`plot.scene.ts:1989`). That is the **whole** Kangaskhan dialog, with
  dungeon items, the travelling-Pokémon tab and every filter. A visitor is
  refused (MP-1).
- **Home storage is a derived pool** (doc 57 §1): `storagePoolFor(itemId)`
  is `home` for furniture, materials and tools (`BASE_CATEGORIES`) on the
  one `pmdStorage` collection.
- **Crafting already spends from storage.** `craftCounts` / `spendPlan`
  (`shared/lib/crafting/craft-resolver.ts`) count the bag's loose copies,
  then storage's free copies, then its locked ones. So "stations draw from
  home storage directly" is **true today**. Nothing has to move into the
  bag to craft. The only gap is that the chest at home shows dungeon items.

### 3.2 Second door or own container — Decided: second door

| | Second door onto the home pool | Per-chest containers |
|---|---|---|
| Save | none | a new collection (or a `containerId` on `pmdStorage` rows), a schema bump and migration, and the save-schema fixture |
| Contract / api-time | none | `PmdStorageEntrySchema` is a `z.object`, which strips unknown keys. A `containerId` on the synced `storage` array is a widening, so it needs a contract change and an api-time redeploy shipped together. Otherwise an old server silently empties every chest into the shared pile on the next restore |
| Limits | doc 57's, unchanged | per-chest capacities, plus a rule for picking up a full chest (refuse? spill into which pool?) |
| Crafting | unchanged | the resolver learns containers, or the bench reaches only some chests |
| Kangaskhan | still shows Base & garden (the same rows) | must not, or two doors disagree |

The chest is a **home-scoped view** of the dialog:

- the **Base & garden** set only;
- the **home limit's counter** only;
- **no** travelling-Pokémon tab;
- the bag side **offers to deposit only home-pool items**. A dungeon item
  in the bag shows a one-line note that it goes to Kangaskhan.

Kangaskhan's counter is unchanged and still reaches the same rows. Doc
57's limits stand. Every chest row opens the same pool. A wardrobe and a
fridge are skins on one door, which is honest: a player who puts wood "in
the fridge" finds it in the chest.

Per-chest contents are parked (§5) with their cost above. They are the
right answer only if "what is in which chest" ever becomes a decorating
choice.

---

## §4 The loop

### 4.1 What the home gives back today

- **Crafting** (doc 53, mostly built): 63 recipes and 6 stations.
  - Outputs: 6 refined materials, 16 tools, 6 stations, 13 craft-only
    pieces, 18 pieces gated off the Wares counter (the owner's 2026-10-05
    rule: a recipe-made piece is crafted, not sold) and 4 wardrobe pieces.
    Nothing consumable.
  - Discovery: 8 starters, and scrolls from the workshop shelf only.
  - Doc 53's other two sources, the haul's rare roll (§2.1) and the prize
    walls (CR-8), were never built.
- **Room effects** (doc 31 §2.2): ambience, mood, light and tint, closed
  vocabularies. Declared by swatches and three furniture rows. Mood
  drives what residents do (`MOOD_BEHAVIOUR`). The header's hard rule:
  **cosmetic-plus, never a combat or economy stat**.
- **The verbs:** sleep (advances the day, rolls the garden), sit, read,
  play (a table's game, paid from the player's own save), water, craft.
- **Visits:** friends walk your rooms (co-op live, or the published
  snapshot).
- **Nothing** scores a room, completes a set, or reacts to decorating.

### 4.2 The first slice — Decided

Two features, both cosmetic-plus, and both inside rules that already exist:

1. **Furniture sets.** A set is 4–6 existing rows that read as one theme.
   The art batches already group them: `docs/art/new-furniture-2026-10-04*.json`'s
   `set` field, 23 groups.
   - A room "completes" a set with at least `minPieces` distinct members
     placed in it.
   - A completed set gives the room that set's **room effect**, from the
     closed vocabulary (fireflies in the Driftwood Cove, `cosy` in the
     Cottage Kitchen). It fills only the fields the room's swatches leave
     empty, so a chosen swatch still wins.
   - Completing a set announces it in the editor's live region ("Set
     complete: Driftwood Cove — fireflies drift here now"). The editor
     gains a **Sets** panel with progress ("3 / 4, missing: Driftwood
     Stool"), which is the shopping and crafting list.
   - Residents react (§4.2.2).
   - Pure: `furnitureSetsIn(room)`, `setEffects`, resolved by
     `room-effects.ts`.
   - No save change: a set is derived from placements, as the storage pool
     is derived from the item id.
   - Visitors see the effect, because the snapshot carries the placements.
2. **Residents notice.** `HomeResidentsService.lineKey` gains room
   context: a completed set, the room's mood, and a piece crafted since the
   last visit. Talking to a resident in a finished room says so. No wire,
   no save.
3. **Recipe discovery on the haul.** This is doc 53 §2.1 / §3.3's rare
   roll, as designed there. A dungeon clear's haul may teach one
   **unknown** scroll recipe tagged for that dungeon's `themeTags`. It is
   seeded from `hashString(dungeon id + run seed)`, never `gameplayRng`,
   and the results line is "📜 Learned: …". It gives the home loop a reason
   to go out: a set's missing piece is a recipe a biome teaches.

**Set membership lives in the sets table, not on the rows:**
`shared/config/furniture-sets.config.ts` holds, per set, its id, name key,
`members` (furniture ids), `minPieces` and effect. Its spec checks that
every member resolves in the registry and that no piece is in two sets.
Keeping the list there leaves `furniture-registry.ts` to the furniture
tickets, which edit many of the same rows. The first slice ships **six**
sets. The ticket picks them from the 23 art groups, preferring groups whose
members can all be obtained today (Wares, crafted, prize).

---

## §5 Parked ideas

- **Generated 3D models (Tripo) for hero pieces.** Only if box + turnaround
  leave a piece that still reads badly. It needs a style test first,
  because a smooth mesh beside pixel sprites is doc 44 D2's warning.
- **Per-chest contents.** §3.2 has the cost: a save collection, a contract
  widening and an api-time redeploy, and a migration.
- **Turnarounds in the 2D room for rot 1–3.** PixelLab views show side
  faces, which doc 56 forbids in 2D. Doc 56 §1.3's "(e) only" rows still
  need their own front-on rot-1 drawings.
- **The yard in 3D.** The plot is a district map with terrain and
  colliders authored in Tiled. Interiors first.
- **3D as the default renderer.** §6 Q1.
- **Comfort score.** A per-room number from pieces, sets and light, shown
  in the editor. Its only purpose would be to gate something, so it waits
  for §6 Q2.
- **Trophy display.** First clears grant a surface trophy for the trophy
  shelf (`trophy_shelf`, three slots). It needs trophy art.
- **Recipe prize kind on the yard and pond walls.** Doc 53 CR-8, unbuilt.
- **A "Storage Chest" starter recipe.** A bigger crafted chest as the first
  thing a new player makes. Under the owner's gating rule it would take the
  Wares `chest` off the counter if it reused that row, so it needs a new
  row and art.
- **Breaking furniture down into materials, and harvesting trees.** Doc 53
  §2.4's follow-ups.
- **Visitor guestbook.** A visitor leaves a stamp the host sees. It needs
  a write to the host's save from a peer, which is MP-1's line, so it needs
  a design.
- **Set bonuses beyond cosmetics.** §6 Q2.

---

## §6 Questions for the owner

**Q1. When does 3D become the default home renderer?**

- *Recommendation:* once walk mode (§1), the box kind (§2.3) and the first
  turnaround batch are live, flip the default to 3D on devices that pass
  the gate. 2D stays selectable forever (the room toggle and the
  preference), and stays the only renderer on devices that fail the gate.
- *Alternative:* keep 2D the default and let players opt in.
- The flip is one ticket (H58-W6), filed blocked on this answer.

**Q2. May a home ever give back more than cosmetics?**

Room effects are "never a combat or economy stat" (doc 31), and the
first slice keeps that. The options, so they are written down rather than
picked:

- (a) **None.** The home is self-expression plus a crafting workshop.
  This is today's rule.
- (b) **Well rested.** Sleeping in a finished bedroom (a completed set with
  a bed) gives the next dungeon run a small non-stat comfort, such as
  starting with a full belly. It touches the run, so it is a balance
  decision.
- (c) **Visitor tips.** A friend's visit pays the host Poké or a
  material. *Money-like:* it creates an incentive to farm visits.
- (d) **Crafting discounts.** A completed workshop set makes one input of
  a recipe free. *Economy-like:* doc 53 §7's invariants would need a third
  one.
- (e) **Recruit appeal.** A finished room raises the odds of a
  resident-flavoured recruit. It touches recruitment.
- *Recommendation:* (a) for the first slice. If the owner wants a reward,
  (b) is the only option that is not money-like.

---

## §7 Tickets

The tickets are filed as children of #1652. Acceptance checks live on each
ticket. The walk tickets and the furniture-kind tickets come before any
art spend. The turnaround renderer is proved on the one sheet that already
exists (the Driftwood Table) before the operator generates anything more.

| Id | Deliverable | After |
|---|---|---|
| H58-C1 | The home chest opens home storage only (§3.2) | — |
| H58-W1 | `PhaserLoopPark` can keep the loop stepping headless (§1.2) | — |
| H58-W2 | The room scene publishes `Home3dRoomFrame` (§1.2) | — |
| H58-F1a | `view3d` / `boxTop` / `turnaround` fields, `furniture3dKind`, and the audit's `kind3d` column (§2.4) | — |
| H58-A1 | **Art (operator):** upload the Driftwood turnaround pilot (§2.5) | — |
| H58-L1 | Furniture sets: table, resolver, room effects (§4.2.1) | — |
| H58-L4 | Recipe discovery on the biome haul (§4.2.3) | — |
| H58-W3 | Actors move in the 3D view from the frame | W2 |
| H58-F1b | Box cuts measured and written on the ~44 rows (§2.4) | F1a |
| H58-F2 | The box renderer (§2.3) | F1a |
| H58-W4 | Walk mode: in place, headless Phaser, camera, toggle, lifecycle (§1.3–1.5) | W3, W1 |
| H58-F3 | The turnaround renderer, on the Driftwood pilot | F2, A1 |
| H58-L2 | Sets in the editor: announcement and Sets panel | L1 |
| H58-L3 | Residents notice a finished room (§4.2.2) | L1 |
| H58-W5 | Walk-mode parity: prompt chip, description, reduced motion, draw-call budget (§1.7–1.8) | W4 |
| H58-A2 | **Art (operator):** turnaround batch 1, rows 1–10 | F3 |
| H58-F4 | Wire batch 1 | A2 |
| H58-A3 | **Art (operator):** turnaround batch 2, rows 11–28 | F4 |
| H58-F5 | Wire batch 2 | A3 |
| H58-W6 | 3D becomes the default home renderer (**owner, §6 Q1**) | W5, F2, F4 |

## §8 Found here, not in the request

1. **The chest already exists, and shows dungeon items at home.** Eight
   rows carry `interact: 'chest'`, and each one opens the whole Kangaskhan
   dialog. So the request's "not dungeon items" is a fix to today's chest,
   not a new piece.
2. **Crafting already draws from storage** (§3.1). No ticket is needed
   for it.
3. **Doc 53's recipe discovery is half-built.** The haul's rare scroll roll
   (§2.1) and the prize-wall recipe kind (CR-8) do not exist. The workshop
   shelf is the only way to learn a recipe. `learnStarterSet` does not
   exist either: the starters are always known (`CraftingService.known`).
   That contradicts doc 53 §3.2's "once you own a Crafting Table", but it
   is harmless.
4. **`HomeRendererPreferenceService`'s comment still says "view-only".**
   Step 3 added editing. H58-W4 corrects it while it is in the file.
5. **The home 3D view has no draw-call assertion** (the lake has one). It
   is one mesh and one material per piece, with no instancing. H58-W5 adds
   the budget of §1.7.
6. **Tier 0 has no chest.** The editor refuses at tier 0 (a tent), so a
   campsite player reaches home storage only at Kangaskhan's counter. This
   is unchanged and intended. The chest arrives with the cabin.
7. **Playwright refuses to run inside fleet agent jobs** (#679). Every
   walk ticket's e2e change is therefore verified by CI, not by the job.
   Each ticket's unit specs carry the engine-side proof, and the e2e spec
   carries only the seam: real keys through Phaser's window listeners, the
   in-place mount, and a real lost context.
8. **The audit's 1:1 "art.h = depth + standing height" is a bound, not a
   measurement** (§2.3). Of the boxy rows, `table` (32×32 on 2×2), `crate`,
   `chest`, `storage_box` and the three blocks all have a standing height
   of 0 by the formula. So the cut cannot be derived from the registry,
   and H58-F1b measures it from the pixels.
