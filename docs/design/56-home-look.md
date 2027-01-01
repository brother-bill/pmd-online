# 56 — How a home looks

_The old rooms and their editor were deleted on 2026-12-27 ([doc 22 §6.1](22-home-building.md)). What §4 says of the 3D view
is history. The projection audit, the redraw scoring and the starter tents and houses (§1, §3) were
deleted on 2027-01-01 ([doc 22 §5.2a](22-home-building.md))._

**Status 2026-10-13: BUILT, bar the art.** Every section below has landed:
the projection audit (#684), applied (#691), and 31 front-on redraws (#698)
— §1.3; the style floor and wall and the two-cell back wall (#685, #692) —
§1.1, §2; the starter-themed tent (#690, #694) — §3; the 3D view (#712),
editing in it (#716), 3D as the default (#737, 2026-10-07) and the stage
camera (#801, #815, 2026-10-12) — §4. `BALANCE.home3dEnabled` is `true`
(`balance.config.ts:2379` at `c98f2ff1`). Still open: the dome and tree-hut
styles wait for their art (§2), the `new-art` rows §1.3 lists as of
2026-10-06, and the stage camera's defaults, which are the owner's to
confirm (end of §4).

Written 2026-10-06 as **DECIDED, partly built** for ticket #1583 (part 1),
from the owner's playtest of the same day: furniture "does not sit on the
floor", and the Driftwood Table is angled against the floor plane. This doc
records the planning decisions for #1583. Part 1 built only the projection
audit in §1.3, and the rest of #1583's tickets built the other sections.

Related: doc 22 (home building), doc 31 (decoration objects, especially §2.3
feet-anchoring and §3's art spec), doc 33 (the plot and its structures),
doc 48 (the café's 3D view, whose shared parts §4 reuses from
`shared/lib/three/`; the café's own view was removed on 2026-10-07).

## 1. Projection

### 1.1 The rule

Every home piece is drawn in **PMD's fixed 3/4 top-down view**, the view the
dungeons and the PMDO dump props already use.

- **The floor** is orthographic, seen from straight above, on square cells.
  A cell is **16 display px**, drawn at **24 px in source** (1.5 source px
  for each display px).
- **Upright faces** are front-on, at full height. A cupboard's front is a
  rectangle, not a parallelogram.
- **Top faces** show with a depth equal to the footprint's rows × 16. A 2×2
  table's top is 32 px deep on screen.
- So **`art.w ≈ footprint.w × 16`** and
  **`art.h = footprint.h × 16 + standing height`**. The standing height is
  what rises above the back of the footprint: a table's legs, a shelf's
  height.
- **Feet** sit on the bottom edge of the last footprint row (doc 31 §2.3's
  feet-anchoring). The PNG has **at most 1 source px** of empty space below
  them.
- **Not allowed:** an isometric diamond, a vanishing point, or a visible side
  face. A piece drawn corner-on, or turned to show its side, is new art.
- **Style** is doc 31 §3's: light from the top-left, the Object palette, and
  a 1 px `#635A63` outline.
- **The back wall** is a front-on face **two cells tall**. Row 0 is the
  placement row, and one more cell hangs above it. Wall items hang
  **centered on that face**. They have no feet. **Built** (#685, #692): to
  the rules the wall is still the single row 0 (`isWallCell`,
  `placement.ts`), but it DRAWS two cells tall (`WALL_FACE_PX`,
  `furniture-draw.ts`), and `propDrawBox` hangs a wall piece centered on that
  face. (Until then wall items stood feet-anchored on row 0's bottom edge.)
- **Mirroring** (`flipX` at rot 1 and 2, `furniture-draw.ts`) is allowed only
  for **square footprints**, and since #1583 part 3 `propDrawBox` mirrors
  nothing else. A rotatable non-square piece needs its own rot-1 drawing:
  `rotatedTexture` (the `objects/` key drawn at rot 1 and 3) and `artRot`
  (that view's display box, with its own `feet`). Until a row has them,
  `artSize()` draws one picture at every rotation, so the piece sticks out
  sideways at rot 1, or is squashed when it declares no `art`. `rotations`
  is never lowered to hide that: `validatePlacement` refuses
  `rot >= rotations`, so every saved rot-1 placement would turn invalid.

### 1.2 What a fix may change

A row that breaks the rule gets one of three verdicts:

| Verdict | Meaning | What changes |
| --- | --- | --- |
| `ok` | Drawn in the projection | Nothing |
| `fix-anchor` | The art is right, but it is placed wrong | `art` (display size), `feet` (display px to lower the sprite; the shadow stays on the contact line) and/or `footprint` |
| `new-art` | No placement makes it right | The PNG is redrawn |

**A footprint may grow or shrink** (amended 2026-10-07, doc 58 §2.6).
- A smaller footprint can never make a saved placement overlap anything or leave its room.
- A larger one can, but the editor's load now reconciles the saved layout with the registry: a placement that no longer fits goes back to home storage, and the player is told (doc 58 H58-M1).
- So a row whose art is wider than its footprint may take the cells its art covers, instead of squashing the art below the 24-to-16 scale. That is the statue fix.

### 1.3 The audit

`pnpm run audit:furniture-projection` checks every furniture row at every
rotation it allows. The rules are in
`src/app/features/home/lib/projection-audit.ts`. They are pure and spec'd, and
they import only types, like `placeholder-art.ts`.

| | Rule | Fires when |
| --- | --- | --- |
| (a) | `width` | The drawn width is more than 4 px off `footprint.w × 16` |
| (b) | `shallow` | An object-layer row's `art.h` is under `footprint.h × 16`, so its top is shallower than its footprint (the Driftwood Table: 2×2, art 32×26) |
| (c) | `feet-gap` | More than 1 source px of empty space below the feet (not wall items, which hang) |
| (d) | `angled` | The base is under a quarter of the widest row and both sides are straight diagonals, or a human judged a side face on the contact sheet |
| (e) | `one-box` | A rotatable non-square footprint is drawn with one art box |
| (f) | `aspect` | The drawn aspect differs from the PNG frame's by more than 10% |

The script writes **`docs/art/furniture-projection-audit.json`**, which is
committed. It has one verdict per row, the findings behind it, and the
anchor fix. A `new-art` row keeps its anchor fix, which is how the piece
should be drawn until the new art lands. The script also writes a **contact
sheet** to `node_modules/.cache/projection-contact/`, which is gitignored.
The sheet shows every piece at every rotation on a 16 px floor grid with its
footprint outlined, placed by the game's own `propDrawBox`, at 4×
nearest-neighbor. `new-art` rows come first. Pixels come from the live CDN
(only keys `objects/manifest.json` lists), or from the operator's staging
directory with `--from <dir>`. `--only <ids>` limits the sheet to those
rows.

**Rule (d) has two halves, because one would not do.** The ticket's
wording, "bottom rows under half the widest and diagonal sides", flags every
pot, ball and doll: a round thing drawn front-on narrows to its foot as well.
The silhouette half is calibrated on all 197 standing rows. It needs a base
under **a quarter** of the widest row, which is one corner or one front leg.
It also needs both edges to move a steady 1–3 px a row for 5 rows or more,
averaging at least 1.5 (2:1 isometric is 2). A curve does not do that.
`furniture-silhouettes.json` pins this against the real outlines of two
corner-on tables, a vase and a ball. That half cannot see a piece drawn
nearly front-on with a side face showing, because its outline is a
rectangle. So **`JUDGED_SIDE_FACE`** lists the 16 pieces a human saw that
way on the 2026-10-06 sheet, each with what is visible. Only PixelLab pieces
were judged. The PMDO dump's own props are the style this section
describes.

**Result on 2026-10-06** (live CDN, 258 rows): 193 `ok`, 16 `fix-anchor`,
49 `new-art`. Rows per rule: (a) 3, (b) 19, (c) 19, (d) 22, (e) 13, (f) 8.
The Driftwood Table is `new-art` under (d). Under (b) alone it would be
`fix-anchor` with footprint 2×1, the cells its 26 px of art actually cover.
The JSON keeps that fix. The `new-art` rows are the redraw list for #1583's
art ticket. The audit is a report, not a gate: re-run it after art lands,
and commit the JSON.

**Applied 2026-10-06** (#1583 part 3). Every `fix-anchor` verdict is now on
its registry row: twelve `feet`, three `art` boxes (the open chest, the
mission board and the little house, each 64×64) and one shrink (the hot
spring, 2×2 → 2×1). The re-run reads **209 `ok`, 0 `fix-anchor`, 49
`new-art`**, and only those 16 rows moved. `furniture-registry.spec.ts` now
fails on a `fix-anchor` left in the committed JSON, and on a JSON that no
longer describes the registry (ids, footprint, rotations, art, sheet). The
audit knows the new fields: (c) measures what `feet` leaves, (e) clears only
for a `rotatedTexture`, and that rot-1 view is held to (a), (b), (c) and (f).
A miss there is `new-art`, because the rot-1 drawing is new art.

The **Driftwood Table kept 2×2** in part 3. (b) would allow 2×1, but the
table has `rotations: 2`. A 2×1 footprint is not square, so at rot 1 it
stands on 1×2 cells and still draws its 32 px picture, a cell wider than
the cells it now claims, over cells the shrink just freed. That adds an
(e) finding to a row that is already `new-art`. Its redraw (the art ticket)
is the fix, and that ticket can take the footprint to 2×1 as it lands.

**Redrawn 2026-10-06** (#1583, the art ticket). 31 `new-art` pieces were
redrawn front-on and uploaded under new keys, so the old key still serves
a rollback (`docs/art/front-redraw-2026-10-06.json` lists them). Most are
`<Asset>_Front.None`. Each row now draws its new key at 2/3 of the source
to the nearest px. The chess, card and gummi tables shrank from 2×2 to
2×1, the cells their shallower art covers. They have one rotation, so they
never turn.

The Driftwood Table and the camping tent did **not** shrink. Both have
`rotations: 2`, so at 2×1 they would be non-square. That fails (e), as the
paragraph above expected, and a turned one already in a save would draw
over a neighboring cell. The operator drew them a second time, deep
enough for a square 2×2: `Table_Driftwood_Deep.None` (art 32×34) and
`Tent_Camping_Tall.None` (art 32×35). They keep 2×2 and both rotations,
and mirror at rot 1 like any square piece.

The redrawn ids left `JUDGED_SIDE_FACE`, and only `kotatsu` is still
there. The re-run reads **240 `ok`, 0 `fix-anchor`, 18 `new-art`**, and
all 31 redraws are `ok`.

Still open after the redraw:

- **`kotatsu`**: two redraw attempts came out too shallow or too narrow.
- **The three statues**, under (a). A 32 px statue on one cell needs a
  wider footprint or a narrower drawing, and a footprint never grows
  without a decision (§1.2).
- **(e) only**: `tent`, `carpet_gust`, `tree_town`, `sign_crossroads`,
  `tent_plain`, `bed`, `rug_long`, `plant_tall`, `stove`, `bench`,
  `flowerbed`, `trophy_shelf`, `aquarium`. Each draws one art box at
  every rotation. They need a code rule for rotation, not new art.
- `floor_tiles` got its art on 2026-11-18 (`Floor_Tiles.None`, 32×32 on
  its 2×2 footprint, flat). It was the last placeholder row.

What reads wrong in the 3D stage camera (§4), rather than in this
projection, is audited separately: every standing row is captured at the
Stage and Plan pitches, with a PixelLab batch for the worst 22, in
[`docs/art/perspective-redraw-2026-10.md`](../art/perspective-redraw-2026-10.md)
(2026-10-13).

## 2. Home styles

There is **one style per building**: the tent and the house now, and the
dome and the tree-hut (doc 33 §4) when their art lands. A style gives the
**default floor and wall** for a room whose owner has not chosen a swatch.
A chosen swatch always wins. The style also covers what a new room looks
like before any decorating. **Lighting is done in the game** when the room
is drawn, so a style's art does not bake in light or shadow.

**Built** (#685, #692, 2026-10-06): `shared/config/home/home-style.config.ts`
holds all four styles (`tent`, `house`, `dome`, `hut`). The tent and house
sheets are on the CDN; the dome and hut sheets are still rows in doc 31 §7's
art ledger, so those rooms draw a still dungeon tile until the art is
uploaded, with no deploy needed then.

## 3. Themed exterior

**Superseded in 2D, 2026-12-21 (owner): one regular tent for everyone.** In
2D every camp, your own, a visited one and the 2D-only default camp, draws the
plain tent (`Tent.Flip`) at tier 0 and the plain house (`House_Normal_V2`) from
the deed on, whatever the hero (`drawableHouse`, `house-registry.ts`). A picked
dome or hut still stands. **Adding a starter needs no tent or house art.** The
ids below (`tent_<starter>`, and doc 67 §7's `h1sNN`) are still resolved and
still ride the snapshot, because the 3D camp keeps the sixteen lines' own
models; a hero on any other line stands the plain models. The sixteen
`Tent_<Species>.None` sheets stay on the CDN: the craftable yard tents
(`tent_<starter>` furniture) draw them. What follows is the record of the 2D
rule before that.

At **tier 0** the plot's tent is chosen by the hero's **evolution line**: it
draws `objects/Tent_<Species>.None`. If that sheet is not in the live
manifest, it falls back to the plain tent (`Tent.Flip`, `house-registry.ts`).
Like every optional sheet (doc 30 §3), the manifest is asked first and a key
it does not list is never requested. **All 16 sheets are on the CDN** since
2026-10-06 (PixelLab, 120² source drawn at the plain tent's 80²), so the
rows no longer carry `awaitingArt` and the fallback is only a safety net.

- `<Species>` is the **starter the quiz gave** (one of 16), so evolving does
  not change the tent. That is our call. The brief says "the evolution line",
  and keying on the current species would swap the tent at every evolution.
  The lines are `starter-home.config.ts`, held to `evolutionTargets()` by
  its spec; Pikachu's includes Pichu but the sheet is still `Tent_Pikachu`.
- The hero is the **original** one (`StoryStateService.cast().original.hero`),
  not the party leader: a leader swap does not move house. A hero on no
  starter line, or no cast yet, gets the plain tent.
- The id is `tent_<starter>`, carried by the home snapshot's `house` field
  (no contract or save change). A visitor's `houseForTier` reads it back as
  the themed tent at tier 0 and as the plain house at tier 1+, and an older
  build clamps it to the plain tent. **Today no visitor sees it**: a tier-0
  home publishes no snapshot (`HomeService.buildMine` returns null), so the
  wire path only matters once tier-0 camps are visitable.
- **Tiers 1+ are unchanged.** `houseForTier` still picks the structure, and
  any tent id there is the plain house.
- **The tent follows the hero, the ground follows the partner** (owner,
  2026-10-13). The zone under the tier-0 tent is the **partner's** own
  friend area, written once by the tutorial plot grant
  (`starterTerrainFor()` beside `starterHomeTheme()` in
  `starter-home.config.ts`; doc 22 §3.1's 2026-10-15 note). So a Charmander
  hero with a Pikachu partner pitches the Charmander tent in Energetic Forest.
  The #2017 source cohort completes the six missing primary-type fallback
  homes: Frigid Cavern, Poison Swamp, Flyaway Forest, Sky Blue Plains, Boulder
  Cave and Magnetic Quarry. The 20 native homes retain the original partner
  line coverage and seven optional camps. An exact Rescue Team area outside
  that authored set (for example Legendary Island) still gets no granted
  ground and keeps the free deed pick; it is not replaced by another area's
  look. Native browser acceptance and deployment are separate release gates.

## 4. 3D view

A second renderer for the home, in the pattern the 3D café set (doc 48;
the café itself is 2D only since 2026-10-07). It uses
**three.js**, with each furniture piece drawn as an **upright card**
standing on a 3D floor. The camera is **Paper Mario's stage** (owner,
2026-10-12: "less rotating perspective"): a fixed yaw and pitch that
nothing turns, only a zoom (owner playtest 2026-10-27), so a card is never seen edge-on — see "The stage camera"
below.

- **Editing works in both views** through the same `HomeEditorStore`
  (`features/home/services/home-editor.store.ts`). A placement made in 3D is the
  same `PlacedItem`, and the same rules check it.
- **The toggle is device-local**, as the café's renderer choice was, and
  **3D is the default** on a device that can draw it (owner playtest
  2026-10-07; it was 2D until then).
- **Nothing is reachable only in 3D.** Every verb, station and piece works
  in 2D. The 3D view is a way of looking at the home, not a second home.

**Built (2026-10-06, ticket #1583 steps 2 and 3): the view, and editing in
it. `BALANCE.home3dEnabled` is on since step 3. Since 2026-10-07 the editor
opens in 3D for a player who has never chosen.**

- **The toggle** is a native button in the home editor, "3D view", with
  `aria-pressed` and its own bindable action `home.view-3d` (J / L3). The 3D
  view's bar mirrors it with "2D view", and Escape, B and the configured
  view key (J by default) lead back too.
  The choice is stored in `localStorage` `pmd:home-renderer`
  (`HomeRendererPreferenceService`), never in the save or on the wire, and
  only when the player presses the toggle. Exactly these routes store:
  the editor's "3D view" button, the 3D bar's "2D view" button, walk
  mode's "2D view" chip, and the J / L3 binding (in the editor, in the 3D
  view, or in the room). Nothing else does: not Escape or B out of the 3D
  view, not a lost GPU context, and not the button on the lost-context
  alert, which only acknowledges it (walk mode stays closed for the rest of
  that room visit). With nothing stored the editor
  opens in 3D; a stored choice wins once made. The 3D chunk is still fetched
  only when the editor opens. On a device that
  fails the gate (`features/home/services/home-3d-capability.ts`: no WebGL 2)
  the button is disabled and the reason is shown beside it. Save-data is not
  a block since 2026-11-19 (owner: 3D is the primary view, 2D the last
  resort): on Auto it opens 3D at the Low preset (`GraphicsSettingsService`). With the
  flag off, neither the button nor its Controls row exists.
- **The surface** is `Home3dOverlayService`, a `FullViewHost`. Its overlay's
  `@defer` is the only import of `features/home/view-3d/home/`, which
  `home-3d-chunk.spec.ts` holds under 155 KB gzip. The lifecycle is the
  lake's and was the café's: Phaser's loop is parked, and on the way out everything is disposed,
  the context is force-lost, and the loop is woken.
- **The room** is the 2D room in world units (`home-3d-layout.ts`, three-free).
  The floor is one plane, repeated per cell, using the room's swatch or the
  style default. The back wall is a box extruded behind the two-cell face.
  The side walls are low and the front is open. Standing pieces are cards
  that face the VIEW PLANE (their yaw is the camera's), turning about Y
  only, anchored at `propDrawBox`'s feet. Rugs and floor
  pieces are floor decals, wall pieces are face decals, and surface items
  stand on their host's top. Residents are `PmdBillboard`s.
- **The camera** is the stage camera below (`Home3dStageCamera`,
  `home-3d-stage.config.ts`). It replaced the editor's front-arc orbit
  (±0.7 rad, `PmdOrbitCamera`, which the lake keeps) on 2026-10-12.
  Reduced motion snaps it. Density, the key light's shadow map and the
  models' tier are Settings → Video's (`GraphicsSettingsService`, the camp's
  presets), applied live (doc 67, "The camp and the home room read it").
- **Accessibility:** the canvas is focusable, `role="img"`, and named by a
  description of the room that does not change with the camera. It has a
  two-tone focus ring.

**Editing in 3D (step 3).** The editor is the same `HomeEditorComponent`,
docked inside the full view with no scrim (`docked` input), so every verb,
key and button is the 2D editor's; the 2D copy under the surface stands
down and its live region goes quiet. No rule moved into the view.

- **Picking** is `THREE.Raycaster` (`home-3d-pick.ts`), the codebase's
  first: pointer → ray → `home3dPickCell` (three-free) → a cell for the
  same store calls the 2D scene makes. Hover is `previewAt`; a click or a
  one-finger tap is `placeAt` with a piece in hand and `setCursor` without.
  A cell outside the room goes to `placeAt`, which refuses it out loud.
- **Picking a piece** (empty hands only): the ray meets the standing
  pieces first (`Home3dPicker.pickPiece` over `Home3dRoom.standingPieces`,
  the nearest card, turnaround or box) and a hit is that placement's ANCHOR
  cell, so a click on the top of a tall card aims at the card, not at the
  floor cell behind it. A hit counts only where the picture is drawn: the
  texture's alpha is sampled at the hit's uv against the material's
  `alphaTest` (`home3dOpaqueAt`), so a gap in a card falls through to the
  floor; a piece with no readable picture is hit on its bounds. With a
  piece in hand the pick stays the floor cell, where the piece will land.
- **The selection highlight** outlines the piece a click or Lift would
  take (`HOME_3D.highlight`, `ObjectOutline`): the piece a mouse points at — a view-local
  "pointed piece" that moves nothing in the store — else the piece under
  the cursor. None with a piece in hand. The ring is gold (`PMD_GOLD`),
  `outlinePx` CSS px at any zoom, round what is drawn: a model stays its
  model, never swapped for its picture (owner 2026-11-20; it brightened the
  picture, and showed it in a model's place, before). Walking, the same
  ring marks the walk-up prompt's target (a piece, the house, a sign, a
  pickup), in the room and the camp alike.
- **The cursor** is a floor outline, 2 CSS px of white inside a black band,
  drawn over everything; a refused cell is crossed out, so the verdict is
  never color alone (2.4.11, 1.4.1). The piece in hand is a ghost card.
- **Input.** Arrows, W/A/S/D and the d-pad move the cursor; Enter and A
  place. Nothing turns the camera (owner playtest 2026-10-27, below). A
  right-button drag or a two-finger drag slides the stage
  along x. The wheel, a pinch and the triggers zoom (the triggers only while
  no list has focus to page with them). A one-finger drag does nothing.
  Every gesture has a named camera button (2.5.7), and the touch d-pad
  stays.
- **Escape and B** go back to 2D with the editor still open and the piece
  still in hand; focus returns to the "3D view" button. They store
  nothing (`Home3dOverlayService.close()`, not `show2d()`), so closing the
  editor afterwards returns to walk mode, and the next editor opens in 3D
  again. Only the "2D view" button and J / L3 remember 2D.

**Why the camera is not on Q/E/R (owner decision, 2026-10-06).** The brief
for step 3 asked for Q/E to rotate the camera and R to recenter it. In the
editor those keys are taken: Q/E switch its panes (`DIALOG_TAB_*`, as in
every tabbed dialog) and R turns the piece in hand (`HOME_ROTATE`). Giving
them to the camera only while the canvas had focus was considered and
rejected by the owner: **one key must never do two things depending on
where focus is.** So the camera has its own remappable actions, listed in
Controls under "Home in 3D" (and, for a screen reader, in the docked
editor's legend, which is off screen since 2026-10-07):

| Action | Keyboard | Pad | Touch |
| --- | --- | --- | --- |
| `home3d.camera-zoom-in` / `-out` | = / - | RT / LT | zoom buttons, pinch |
| `home3d.camera-recentre` | C | R3 | Recenter |

The look actions (`home3d.camera-left` / `-right`, Z / X and a flick of the
right stick), the Plan / Stage views and their buttons and strings went on
2026-10-27, when the camera stopped turning. A player's saved remap of a
look is ignored on restore (`InputBindingsService` reads only known ids).

The Controls group `home3d` holds the camera beside the editor's actions
and the pane tabs and pages, so a remap that would give one key two
meanings in the 3D view is refused by name — Q or E for a zoom, R for
the recenter, and the other way round. The triggers are shared with list
paging by design (a shipped overlap, not a collision): they zoom only while
no list has focus. With `home3dEnabled` off, the section is not listed.

**The stage camera (decided, owner 2026-10-12: "less rotating
perspective").** One camera for both 3D surfaces, `Home3dStageCamera`
(`features/home/view-3d/home/home-3d-stage-camera.ts`), on the numbers in
`features/home/config/home-3d-stage.config.ts`. It is Paper Mario's: the room is a
stage seen from the front, and nothing turns continuously.

- **Zoom only, never a turn (owner playtest 2026-10-27: "Don't allow
  rotating the camera view when in the house in 3D. Only allow zooming
  in/out.").** Yaw is 0 and pitch the stage's 1.0 rad, in walk mode and the
  editor alike, and no key, button, stick, drag or pinch changes either.
  Zoom is continuous, within its clamps (2.5–14 world units), and Recenter
  puts it back. Before this the editor stepped between three looks (yaw
  ±0.35 rad) and two views (Stage 1.0, Plan 0.6) on Z/X, a right-stick
  flick and buttons.
- **Walk mode** keeps zoom and Recenter; no drag moves it. The camera follows the leader along x (a small dead zone, then
  `home3dWalkFollowX`, clamped so the side walls stay on screen). When
  walk mode mounts, `enter()` swings the camera from the 2D view's overhead
  angle down to the stage over 0.6 s; under reduced motion it snaps.
- **The editor.** A right-button drag or a two-finger drag SLIDES the stage along x instead
  of orbiting; up and down do nothing. The camera follows the editor's
  cursor along x when the room is wider than the view, to the view's edge
  less `cursorMargin`, never to its center — and not at all from a slide
  until the cursor next moves. A slide's single-pointer twin (2.5.7) is the
  cursor itself: tap a cell near the edge, or use the touch d-pad, and the
  camera follows.
- **Framing.** `home3dFrameDistance` (`home-3d-frame.ts`) finds the distance
  that holds the floor's corners and the top of the back wall's face inside
  the framed area at the stage pitch, through the same
  projection the scene draws with. The yard (no wall face) frames by the
  same rule. The editor fits the whole room; walk mode on a portrait screen
  fits its depth and follows. The fit is also where Recenter returns.
- **The docked palette.** It covers the right of the canvas, so the room is
  framed in what it leaves. `Home3dOverlayComponent` publishes the inset as
  `--home3d-dock-inset` on its `.room` (restating the docked palette's
  geometry; its spec pins the numbers against the editor's rule), the view
  measures it with an invisible `.frame-area` probe, and the scene moves the
  lens's center with `setViewOffset`. The pick reads the same matrix, so a
  click lands where it is drawn. Where the palette would leave under 40% of
  the canvas (a phone), the room is framed on the whole canvas instead.
- **Cards face the view plane.** Cards, turnarounds and the ghost in hand
  all take the camera's yaw (`Home3dRoom.faceView`, `Home3dCursor.frame`),
  as Paper Mario's flat props do, instead of each turning to the lens's
  position. Boxes are unchanged, and so is `PmdBillboard` (the lake shares
  it).
- **The owner's to confirm (defaults built):** the stage pitch (1.0 rad),
  and whether walk mode keeps zoom (yes, clamped). The looks and Plan were
  answered on 2026-10-27: no.

## Open items

- #1583 done: the projection audit and its fixes, 31 front-on redraws, the
  home styles, the starter-themed tent and the 3D view with editing (status
  note at the top). The art and decisions below are what it left.
- none (proposed as a fleet ticket by job 10667) Redraw `kotatsu` front-on
  (§1.3, "Still open after the redraw": two attempts came out too shallow
  or too narrow).
- none (proposed as a fleet ticket by job 10667) A code rule for rotation
  for the thirteen (e)-only rows (`tent`, `carpet_gust`, `tree_town`,
  `sign_crossroads`, `tent_plain`, `bed`, `rug_long`, `plant_tall`, `stove`,
  `bench`, `flowerbed`, `trophy_shelf`, `aquarium`), which draw one art box at
  every rotation (§1.3).
- none (needs the owner's decision first: a footprint never grows without
  one, §1.2) The three statues under (a): a wider footprint or a narrower
  drawing (§1.3).
- none (owned by doc 31 §7's art ledger) The dome and tree-hut style sheets;
  their rooms draw a still dungeon tile until the art is uploaded (§2).
- none (the owner's to confirm; defaults are built) The stage camera's pitch
  (1.0 rad) and whether walk mode keeps zoom (§4, end).
