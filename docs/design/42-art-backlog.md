# 42 — Art backlog: a prompt for every stand-in, and the next ten accessories

_2026-09-22, agent-written. A **work order**, not a design: doc 31 decides
what the art is for and what the pipeline is; this decides what to type into
it, in what order, and how to know a batch landed. Nothing here proposes a
mechanic._

**Why it exists.** `pnpm run audit:placeholders` reports 44 stand-ins — 39
furniture rows drawing a labeled tinted rectangle, 5 `objects/` sheet keys
the manifest does not carry. That number has been stable since D4, and the
reason is not that the work is hard: it is that the work is *forty-four
separate small decisions* (how big, how tall, what color family, what does
it say), and the generation tools live in `~/pokemon-assets` on the owner's
machine. An agent cannot produce pixels here. It can do every one of those
forty-four decisions, and that is what §3–§8 are.

**Where the counts come from.** Doc 31 §7 is generated
(`pnpm run audit:placeholders --write-doc`) and is the ledger of record;
re-run it after each batch and the diff is the progress. Everything in this
doc is derived from the same two registries that audit scans —
`furniture-registry.ts` and `swatch-registry.ts` — plus the frozen manifest
fixture `src/testing/fixtures/objects-manifest.json`.

---

## 1. The three numbers that govern every sheet

These are easy to get wrong because two different grids are in play and both
are correct.

| Number | Value | What it governs |
| --- | --- | --- |
| **Authoring grid** | 24 px / cell | The size you generate at. It is the dump's own grid — 54 of the 93 sheets in `objects/manifest.json` are 24² — so a new prop sits beside the existing ones without a style break. Doc 31 §3. |
| **Placement cell** | 16 px / cell | `CELL_PX` in `shared/lib/home-draw/furniture-draw.ts`. One `footprint` cell = 16 **world** px. The plot/interior scene zooms on top of this; do not author at the zoomed size. |
| **Draw box** | `art` (world px) | What `propDrawBox()` stretches the sheet to. Defaults to `footprint × 16`, so a 24-grid sheet lands at 2/3 scale, exactly as every dump prop already does. Declare `art` only to make a piece read as **tall**. |

**The overhang rule, in half-cells.** The draw box's **width** is always
`footprint.w × 16`. Its **height** is `footprint.h × 16 + 8k`, k ∈ {0, 1, 2}:

- **k = 0** — anything you look down on: rugs, floors, beds, low tables,
  crates, everything on the `wall` layer, everything on the `surface` layer.
  Declare no `art` at all; the default is already right.
- **k = 1** (+8 px) — a chair back, a mailbox post, a hanging paper lantern:
  the silhouette rises above the cell but you still read the cell as its base.
- **k = 2** (+16 px, one whole cell) — a bookshelf, a floor lamp, a stove
  hood, a well's roof, a stone lantern. Doc 31 §2.3's own worked example is
  `art: { w: 24, h: 48 }` on a 1×1 base, and `furniture-draw.spec.ts:62`
  pins that math.

**Canvas = 1.5 × the draw box.** `art: { w: 16, h: 32 }` → author a 24×48 px
sheet. `art: { w: 32, h: 48 }` → 48×72 px. No `art` on a 2×3 row → 2×3 cells
at 24 px = 48×72 px. One multiplication, and the sheet is always on the 24
grid.

> **The sideways rule is a convention, not an assertion.** Doc 31 §3 says art
> may overhang upward and never sideways, and `furniture-registry.ts:117`
> calls it "the one thing `furniture-registry.spec.ts` holds it to". It does
> not — there is no such expectation in that spec, and the three statues
> (`furniture-registry.ts:1117`) already break the rule by 8 px a side
> (`art: { w: 32, h: 32 }` on a 16 px base) with nothing going red. Author to
> the rule anyway; just do not expect a test to catch a
> breach. Widening `art.w` past `footprint.w × 16` makes a piece overlap its
> neighbors' cells in a packed room, which is what the rule is protecting.

---

## 2. The prompt format

Every prompt below is the same four lines, self-contained and ready to paste
into Retro Diffusion, PixelLab or Midjourney. The last two lines are the
invariants doc 31 §3 states for any new sheet; only **Subject**, the canvas
size and the color ramp change per row.

```text
— <id> —  <tool> · <canvas> px
Subject: <what the thing is, its materials and its pose>.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, <canvas> px canvas, single object centered, transparent background,
  no text, no character, no frame.
Palette: <ramp>, cream #FFFFC7 highlight, 1 px #635A63 gray-purple outline,
  ≤32 colors, light from the top-left, one soft gray contact shadow under
  the base.
```

**Ramps** are doc 31 §1's Object-palette families, named so a batch stays
internally consistent: `warm wood ramp`, `4-step green ramp`, `stone grey
ramp`, `cloth red`, `cloth blue`, `brass ramp`, `paper cream`, `iron dark`,
`glass blue`.

**Tool routing** (doc 31 §3, cost order):

- **`crop-decor.py` first** where the ledger says `lift` — the motif is
  already painted into `InsideHut` / `PostOffice` / `TownBase` / `GardenEnd` /
  `CanyonCamp`. `crop-decor.py <Map> --contact` for the contact sheet,
  then `--box x,y,w,h --name X --bg auto`. Every `lift` row below carries a
  generation prompt too, as the fallback for when the crop is in curved
  perspective and will not clean up.
- **RD Plus** — still props. 1–2 rerolls typical.
- **RD Tile** — seamless fills (rugs, floor tiles, wallpaper strips).
- **RD Animation** — the 4–6 frame loops in B4.
- **Midjourney** — last resort; 3–5 rerolls per usable object, and the output
  is pixel-*styled*, so it must go through `pixelize.py` before it is a sheet.

**Every result, from any tool, goes through `pixelize.py` with the Object-only
`--palette`** (doc 31 §1: the shipped `palette.json` is Object + Item, and
quantizing decor to the Item half makes props look like bag icons on the
floor; D5 makes the Object-only build the default).

---

## 3. Batch 1 — the wooden core, indoors (10 rows)

The shelf a first-tier house is furnished from: one `8×6` room at tier 1,
`12×8` from tier 2. Everything here is `layer: 'object'` and shares one ramp,
which is the point of doing them in a session — ten pieces of the same
carpentry.

| Row | Piece | Footprint | `art` to add | Animated | Ramp | In game |
| --- | --- | --- | --- | --- | --- | --- |
| `table` | Table | 2×2 | — (k=0) | no | warm wood | Wares · Tables · 2 surface slots (a vase and a tea set stand on it) |
| `chair_wood` | Wooden Chair | 1×1 | `{ w: 16, h: 24 }` | no | warm wood | Wares · Seating · `sit` verb, 4 rotations |
| `chair_soft` | Soft Chair | 1×1 | `{ w: 16, h: 24 }` | no | cloth blue + wood | Wares · Seating · `sit`, the upholstered twin of `chair_wood` |
| `bed` | Bed | 2×3 | — (k=0) | no | warm wood + cloth red | Wares · Seating · `sleep` — the only way to pass a day without leaving, so the garden's stage timer runs off it |
| `bookshelf` | Bookshelf | 1×1 | `{ w: 16, h: 32 }` | no | warm wood + paper cream | Wares · Storage · `read` opens the Team Log. Doc 31 §2.3's canonical tall piece |
| `trophy_shelf` | Trophy Shelf | 2×1 | `{ w: 32, h: 48 }` | no | warm wood + brass | Prize wall · Storage · 3 surface slots; judge the top-shelf line in the gallery before committing the height |
| `driftwood_table` | Driftwood Table | 2×2 | — (k=0) | no | pale driftwood (warm wood, desaturated) | Whiscash Pond prize · Tables · 2 surface slots |
| `chess_table` | Chess Table | 2×2 | — (k=0) | no | warm wood + stone gray | Play Yard prize · `table: 'chess'` (doc 26) — the board must read at 32×32 world px |
| `card_table` | Card Table | 2×2 | — (k=0) | no | cloth green + wood | Play Yard prize · `table: 'concentration'` (the yard's card game; it said `'cards'`, which named no game) |
| `gummi_table` | Gummi Drop Table | 2×2 | — (k=0) | no | warm wood + gummi purple | Play Yard prize · `table: 'gummi-drop'` (added 2026-09-28 with the prize wall; no prompt below yet) |
| `punching_bag` | Punching Bag | 1×1 | `{ w: 16, h: 32 }` | no | leather brown + iron dark | Marowak Dojo prize · Statues shelf (standing ornaments, doc 31's broad sense) |

```text
— table —  RD Plus · 48×48 px
Subject: a sturdy square four-legged wooden table with a plank top and a
  visible grain, seen from above at a shallow angle, all four legs on the
  ground, nothing on it.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 48×48 px canvas, single object centered, transparent background,
  no text, no character, no frame.
Palette: warm wood ramp, cream #FFFFC7 highlight, 1 px #635A63 gray-purple
  outline, ≤32 colors, light from the top-left, one soft gray contact
  shadow under the base.

— chair_wood —  RD Plus · 24×36 px
Subject: a small wooden chair with a slatted back and four turned legs,
  facing the viewer, the back rising above the seat.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 24×36 px canvas, single object centered, transparent background,
  no text, no character, no frame.
Palette: warm wood ramp, cream #FFFFC7 highlight, 1 px #635A63 gray-purple
  outline, ≤32 colors, light from the top-left, one soft gray contact
  shadow under the base.

— chair_soft —  RD Plus · 24×36 px
Subject: a small padded armchair, blue quilted cushion and rolled arms on a
  short wooden frame, facing the viewer.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 24×36 px canvas, single object centered, transparent background,
  no text, no character, no frame.
Palette: cloth blue over a warm wood ramp, cream #FFFFC7 highlight, 1 px
  #635A63 gray-purple outline, ≤32 colors, light from the top-left, one
  soft gray contact shadow under the base.

— bed —  RD Plus · 48×72 px
Subject: a low wooden bed frame with a woven straw mattress, a folded red
  blanket across the foot and a round pillow at the head, legs flat on the
  ground, seen lengthwise.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 48×72 px canvas, single object centered, transparent background,
  no text, no character, no frame.
Palette: warm wood ramp with cloth red bedding, cream #FFFFC7 highlight,
  1 px #635A63 gray-purple outline, ≤32 colors, light from the top-left,
  one soft gray contact shadow under the base.

— bookshelf —  RD Plus · 24×48 px  (lift first: PostOffice bookshelf)
Subject: a narrow three-shelf wooden bookcase, the shelves packed with
  upright books and rolled scrolls in mixed colors, standing flat against
  nothing.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 24×48 px canvas, single object centered, transparent background,
  no text, no character, no frame.
Palette: warm wood ramp with paper cream and mixed book spines, cream
  #FFFFC7 highlight, 1 px #635A63 gray-purple outline, ≤32 colors, light
  from the top-left, one soft gray contact shadow under the base.

— trophy_shelf —  RD Plus · 48×72 px
Subject: a wide two-tier wooden display shelf with a brass rail along the
  front edge of each tier, empty, the top tier clear enough to stand small
  objects on.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 48×72 px canvas, single object centered, transparent background,
  no text, no character, no frame.
Palette: warm wood ramp with a brass ramp for the rails, cream #FFFFC7
  highlight, 1 px #635A63 gray-purple outline, ≤32 colors, light from the
  top-left, one soft gray contact shadow under the base.

— driftwood_table —  RD Plus · 48×48 px
Subject: a low table made from bleached driftwood, an irregular slab top on
  three knotted branch legs, a few barnacles near one leg.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 48×48 px canvas, single object centered, transparent background,
  no text, no character, no frame.
Palette: pale desaturated driftwood ramp, cream #FFFFC7 highlight, 1 px
  #635A63 gray-purple outline, ≤32 colors, light from the top-left, one
  soft gray contact shadow under the base.

— chess_table —  RD Plus · 48×48 px
Subject: a square wooden game table whose top is an eight-by-eight chequered
  board in cream and dark gray, no pieces on it, four straight legs.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 48×48 px canvas, single object centered, transparent background,
  no text, no character, no frame.
Palette: warm wood ramp with a stone gray ramp for the dark squares, cream
  #FFFFC7 highlight, 1 px #635A63 gray-purple outline, ≤32 colors, light
  from the top-left, one soft gray contact shadow under the base.

— card_table —  RD Plus · 48×48 px
Subject: a square card table with a green felt top, a wooden rim and four
  slim legs, two face-down cards resting near one corner.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 48×48 px canvas, single object centered, transparent background,
  no text, no character, no frame.
Palette: 4-step green ramp for the felt over a warm wood rim, cream #FFFFC7
  highlight, 1 px #635A63 gray-purple outline, ≤32 colors, light from the
  top-left, one soft gray contact shadow under the base.

— punching_bag —  RD Plus · 24×48 px
Subject: a heavy leather training bag hanging from a short iron floor stand,
  a strap and buckle at the top, the bag just clear of the ground.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 24×48 px canvas, single object centered, transparent background,
  no text, no character, no frame.
Palette: leather brown ramp with iron dark fittings, cream #FFFFC7
  highlight, 1 px #635A63 gray-purple outline, ≤32 colors, light from the
  top-left, one soft gray contact shadow under the base.
```

**After this batch:** `pnpm run audit:placeholders` must say
`34 rows render a stand-in: 29 furniture placeholders, 5 absent sheets`.

---

## 4. Batch 2 — underfoot and on the table (6 rows)

Four seamless fills and the two `surface` ornaments that stand on B1's table.
The rugs are **RD Tile** — they tile within themselves, not across
instances, so the seam that matters is the piece's own edge.

| Row | Piece | Footprint | `art` to add | Animated | Ramp | In game |
| --- | --- | --- | --- | --- | --- | --- |
| `rug_round` | Round Rug | 2×2 | — (k=0) | no | cloth red | Wares · Rugs · `walkable`, `rug` layer under a table |
| `rug_long` | Long Rug | 3×1 | — (k=0) | no | cloth teal | Wares · Rugs · `walkable`, 2 rotations (runs along a wall) |
| `cushion` | Cushion | 1×1 | — (k=0) | no | cloth pink | Dungeon floor loot · Rugs · `walkable`; §3's own recolor example |
| `floor_tiles` | Floor Tiles | 2×2 | — (k=0) | no | stone gray | Wares · Floor · the `floor` layer, under everything |
| `vase` | Vase | 1×1 | — (k=0) | no | glass blue | Wares · Tables · `surface` layer — sits on a table, never on the floor |
| `teaset` | Tea Set | 1×1 | — (k=0) | no | paper cream + brass | Wares · Tables · `surface` layer |

> `vase` and `teaset` are k=0 **because they are surface pieces**: they draw
> on top of a host, so upward overhang would float them over the host's back
> edge instead of standing them on it.

```text
— rug_round —  RD Tile · 48×48 px
Subject: a round woven rug seen flat from directly above, a deep red field
  with two concentric cream bands and a short fringe all round, the corners
  of the canvas empty.
Style: Pokémon Mystery Dungeon object sprite, flat top-down view, 24 px
  grid, 48×48 px canvas, single object centered, transparent background,
  no text, no character, no frame.
Palette: cloth red with cream bands, cream #FFFFC7 highlight, 1 px #635A63
  gray-purple outline, ≤32 colors, light from the top-left, no cast shadow
  (it lies on the floor).

— rug_long —  RD Tile · 72×24 px
Subject: a long narrow woven runner seen flat from directly above, teal field
  with a repeating cream diamond down the middle and fringed short ends.
Style: Pokémon Mystery Dungeon object sprite, flat top-down view, 24 px
  grid, 72×24 px canvas, single object centered, transparent background,
  no text, no character, no frame.
Palette: cloth teal with cream, cream #FFFFC7 highlight, 1 px #635A63
  gray-purple outline, ≤32 colors, light from the top-left, no cast shadow
  (it lies on the floor).

— cushion —  RD Plus · 24×24 px  (recolor first: any dump cushion motif)
Subject: a small square floor cushion seen flat from above, plump, a tassel
  at each corner and a shallow dent in the middle.
Style: Pokémon Mystery Dungeon object sprite, flat top-down view, 24 px
  grid, 24×24 px canvas, single object centered, transparent background,
  no text, no character, no frame.
Palette: cloth pink with cream tassels, cream #FFFFC7 highlight, 1 px
  #635A63 gray-purple outline, ≤32 colors, light from the top-left, no cast
  shadow (it lies on the floor).

— floor_tiles —  RD Tile · 48×48 px  (lift first: TownBase plaza medallion)
Subject: a two-by-two patch of square stone floor tiles seen flat from
  directly above, mortar lines between them, faint wear in the centers,
  edges that meet a copy of themselves seamlessly on all four sides.
Style: Pokémon Mystery Dungeon object sprite, flat top-down view, 24 px
  grid, 48×48 px canvas, seamless tileable, transparent background, no text,
  no character, no frame.
Palette: stone gray ramp, cream #FFFFC7 highlight, 1 px #635A63 gray-purple
  outline on the patch border only, ≤32 colors, light from the top-left,
  no cast shadow (it is the floor).

— vase —  RD Plus · 24×24 px
Subject: a small round-bellied glazed vase with a narrow neck holding two
  short sprigs, standing upright.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 24×24 px canvas, single object centered, transparent background,
  no text, no character, no frame.
Palette: glass blue ramp with a 4-step green ramp for the sprigs, cream
  #FFFFC7 highlight, 1 px #635A63 gray-purple outline, ≤32 colors, light
  from the top-left, one soft gray contact shadow under the base.

— teaset —  RD Plus · 24×24 px
Subject: a small cream teapot with a brass handle and two stacked cups on a
  round tray, seen from a shallow angle.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 24×24 px canvas, single object centered, transparent background,
  no text, no character, no frame.
Palette: paper cream with a brass ramp, cream #FFFFC7 highlight, 1 px
  #635A63 gray-purple outline, ≤32 colors, light from the top-left, one
  soft gray contact shadow under the base.
```

**After this batch:**
`28 rows render a stand-in: 23 furniture placeholders, 5 absent sheets`.

---

## 5. Batch 3 — what hangs on the wall (7 rows)

Every row is `layer: 'wall'`, which places on the room's top row only and
draws with its bottom on the wall line. **All seven are k=0** — a wall item's
footprint *is* its picture, and upward overhang would push it through the
ceiling.

The whole batch is a `lift` in the ledger, and it is the one batch where that
is likely to be true: `MenuBorder.png` is fifteen ready-made nine-patch
frames, and `InsideHut` / `PostOffice` already hold framed pictures, sconces,
garlands, a round window and a notice board (doc 31 §1). Run
`crop-decor.py <Map> --contact` on both before generating anything. The
prompts are the fallback.

| Row | Piece | Footprint | `art` | Ramp | In game |
| --- | --- | --- | --- | --- | --- |
| `clock` | Wall Clock | 1×1 | — | brass + paper cream | Wares · Wall art |
| `painting_small` | Small Painting | 1×1 | — | warm wood frame + mixed | Wares · Wall art |
| `painting_large` | Large Painting | 2×1 | — | warm wood frame + mixed | Wares · Wall art |
| `window` | Window | 2×1 | — | warm wood + glass blue | Wares · Wall art — it is decor, not a light source; nothing reads through it |
| `banner` | Banner | 1×1 | — | cloth red | Wares · Wall art. Ship the still below; a 4 f @ 4 fps sway is the obvious upgrade later, and §6 is what it would cost |
| `fish_mount` | Fish Mount | 1×1 | — | warm wood + glass blue | Whiscash Pond prize · Wall art |
| `bidoof_plaque` | Bidoof Plaque | 1×1 | — | warm wood + brass | Prize · Wall art — the joke reward; keep it deadpan and well made |

```text
— clock —  RD Plus · 24×24 px  (lift first: PostOffice / InsideHut)
Subject: a round wall clock in a brass case, cream face, simple black hands
  near the top of the hour, a small ring at the top for hanging.
Style: Pokémon Mystery Dungeon object sprite, flat front view, 24 px grid,
  24×24 px canvas, single object centered, transparent background, no text,
  no character, no frame.
Palette: brass ramp with a paper cream face, cream #FFFFC7 highlight, 1 px
  #635A63 gray-purple outline, ≤32 colors, light from the top-left, no cast
  shadow (it hangs on a wall).

— painting_small —  RD Plus · 24×24 px  (lift first: InsideHut Painting_Hut)
Subject: a small framed landscape painting, carved wooden frame, a green
  hillside under a pale sky inside it.
Style: Pokémon Mystery Dungeon object sprite, flat front view, 24 px grid,
  24×24 px canvas, single object centered, transparent background, no text,
  no character, no frame.
Palette: warm wood frame over a 4-step green ramp and pale sky, cream
  #FFFFC7 highlight, 1 px #635A63 gray-purple outline, ≤32 colors, light
  from the top-left, no cast shadow (it hangs on a wall).

— painting_large —  RD Plus · 48×24 px
Subject: a wide framed seascape painting in a carved wooden frame, a blue
  horizon with one small sail.
Style: Pokémon Mystery Dungeon object sprite, flat front view, 24 px grid,
  48×24 px canvas, single object centered, transparent background, no text,
  no character, no frame.
Palette: warm wood frame over a glass blue ramp, cream #FFFFC7 highlight,
  1 px #635A63 gray-purple outline, ≤32 colors, light from the top-left,
  no cast shadow (it hangs on a wall).

— window —  RD Plus · 48×24 px  (lift first: InsideHut Window_Round)
Subject: a wide wooden-framed window with four panes and a shutter latched
  open on each side, clear blue daylight behind the glass.
Style: Pokémon Mystery Dungeon object sprite, flat front view, 24 px grid,
  48×24 px canvas, single object centered, transparent background, no text,
  no character, no frame.
Palette: warm wood frame with a glass blue ramp, cream #FFFFC7 highlight,
  1 px #635A63 gray-purple outline, ≤32 colors, light from the top-left,
  no cast shadow (it hangs on a wall).

— banner —  RD Plus · 24×24 px  (lift first: PostOffice banner)
Subject: a narrow red cloth banner hanging from a short wooden crossbar, a
  cream chevron down its length, a pointed fringed hem.
Style: Pokémon Mystery Dungeon object sprite, flat front view, 24 px grid,
  24×24 px canvas, single object centered, transparent background, no text,
  no character, no frame.
Palette: cloth red with a cream chevron, cream #FFFFC7 highlight, 1 px
  #635A63 gray-purple outline, ≤32 colors, light from the top-left, no cast
  shadow (it hangs on a wall).

— fish_mount —  RD Plus · 24×24 px
Subject: a mounted trophy fish on a shield-shaped wooden plaque, the fish
  arched in profile with a glossy blue flank.
Style: Pokémon Mystery Dungeon object sprite, flat front view, 24 px grid,
  24×24 px canvas, single object centered, transparent background, no text,
  no character, no frame.
Palette: warm wood plaque with a glass blue fish, cream #FFFFC7 highlight,
  1 px #635A63 gray-purple outline, ≤32 colors, light from the top-left,
  no cast shadow (it hangs on a wall).

— bidoof_plaque —  RD Plus · 24×24 px
Subject: a round wooden commemorative plaque with a brass rim and a simple
  engraved beaver-like rodent head in profile at its center, earnest and
  well made.
Style: Pokémon Mystery Dungeon object sprite, flat front view, 24 px grid,
  24×24 px canvas, single object centered, transparent background, no text,
  no character, no frame.
Palette: warm wood with a brass ramp, cream #FFFFC7 highlight, 1 px #635A63
  gray-purple outline, ≤32 colors, light from the top-left, no cast shadow
  (it hangs on a wall).
```

**After this batch:**
`21 rows render a stand-in: 16 furniture placeholders, 5 absent sheets`.

---

## 6. Batch 4 — things that flicker (6 rows, animated)

The only batch whose output is a **horizontal strip**, and therefore the only
one with a code cost beyond the row itself: an animated row is
`animatedProp()` rather than `prop()`, and it needs an entry in
`ANIMATED_OBJECTS` (`animated-objects.config.ts`). That entry is not
optional — `animated-objects.config.spec.ts` asserts that **every** multi-
frame strip in the manifest has a declared rate, so uploading an animated
sheet and refreshing the fixture turns that spec red until the rate is
written, *even if no furniture row points at it yet*.

Strip format (doc 31 §3): frames laid left to right, each frame the canvas
size, 4–10 frames, suffix `.Flip` only if the art is mirrorable. Rates below
follow the dump's own families (`ANIMATED_OBJECTS`: flowers 4–6 fps, signals
8, `Updraft` 15).

| Row | Piece | Footprint | `art` to add | Strip | Ramp | In game |
| --- | --- | --- | --- | --- | --- | --- |
| `candle` | Candle | 1×1 | — (k=0, surface) | 4 f @ 4 fps | paper cream + flame gold | Dungeon floor loot · Tables · `surface` layer |
| `lamp` | Lamp | 1×1 | `{ w: 16, h: 32 }` | 4 f @ 4 fps | brass + flame gold | Wares · Tables (the folded Lighting tab) · stands on the floor |
| `stove` | Stove | 2×1 | `{ w: 32, h: 32 }` | 4 f @ 6 fps | iron dark + flame gold | Wares · Tables · the kitchen anchor of a tier-2 room |
| `lantern_paper` | Paper Lantern | 1×1 | `{ w: 16, h: 24 }` | 4 f @ 4 fps | paper cream + warm glow | Prize · Statues · `outdoors` |
| `lantern_stone` | Stone Lantern | 1×1 | `{ w: 16, h: 32 }` | 4 f @ 4 fps | stone gray + flame gold | Prize · Statues · `outdoors` |
| `aquarium` | Aquarium | 2×1 | `{ w: 32, h: 32 }` | 6 f @ 6 fps | glass blue + brass | Whiscash Pond prize · Statues |

> **Keep the loop tiny.** Four frames where only the flame's 6–10 pixels move
> is the whole effect at 16 px per cell; animating the body of the object
> reads as jitter, and a 10-frame strip is 2.5× the bytes for something
> nobody can see. `Flowers_Town_3..5` are 4-frame strips for exactly this
> reason.

```text
— candle —  RD Animation · 24×24 px · 4-frame horizontal strip
Subject: a short cream candle on a small dish, a single teardrop flame at the
  wick. Across four frames ONLY the flame moves — it leans left, straightens,
  leans right, straightens — and the candle body is pixel-identical in all
  four.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, four 24×24 px frames laid left to right in one 96×24 px strip, single
  object centered in each frame, transparent background, no text, no
  character, no frame.
Palette: paper cream body with a gold-to-cream flame ramp, cream #FFFFC7
  highlight, 1 px #635A63 gray-purple outline, ≤32 colors, light from the
  top-left, one soft gray contact shadow under the base.

— lamp —  RD Animation · 24×48 px · 4-frame horizontal strip
Subject: a standing brass floor lamp with a slender column, three splayed
  feet and a round glass housing at the top holding a flame. Across four
  frames ONLY the flame and the glow inside the glass move; the column and
  feet are pixel-identical in all four.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, four 24×48 px frames laid left to right in one 96×48 px strip, single
  object centered in each frame, transparent background, no text, no
  character, no frame.
Palette: brass ramp with a gold flame, cream #FFFFC7 highlight, 1 px #635A63
  gray-purple outline, ≤32 colors, light from the top-left, one soft gray
  contact shadow under the base.

— stove —  RD Animation · 48×48 px · 4-frame horizontal strip
Subject: a wide cast-iron cooking stove with a flat hotplate, a small barred
  fire door at the front and a short chimney hood above. Across four frames
  ONLY the fire behind the bars moves; the iron body is pixel-identical in
  all four.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, four 48×48 px frames laid left to right in one 192×48 px strip,
  single object centered in each frame, transparent background, no text, no
  character, no frame.
Palette: iron dark ramp with a gold-to-red fire, cream #FFFFC7 highlight,
  1 px #635A63 gray-purple outline, ≤32 colors, light from the top-left,
  one soft gray contact shadow under the base.

— lantern_paper —  RD Animation · 24×36 px · 4-frame horizontal strip
Subject: a round paper lantern glowing warm, hanging from a short curved
  wooden post planted in the ground. Across four frames the lantern swings a
  pixel left and right and its glow pulses; the post is pixel-identical in
  all four.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, four 24×36 px frames laid left to right in one 96×36 px strip, single
  object centered in each frame, transparent background, no text, no
  character, no frame.
Palette: paper cream with a warm orange glow, warm wood post, cream #FFFFC7
  highlight, 1 px #635A63 gray-purple outline, ≤32 colors, light from the
  top-left, one soft gray contact shadow under the base.

— lantern_stone —  RD Animation · 24×48 px · 4-frame horizontal strip
Subject: a carved stone garden lantern — square base, tapered pillar, a
  hollow head with an arched opening and a flat capstone — a small flame
  inside the opening. Across four frames ONLY the flame moves; the stone is
  pixel-identical in all four.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, four 24×48 px frames laid left to right in one 96×48 px strip, single
  object centered in each frame, transparent background, no text, no
  character, no frame.
Palette: stone gray ramp with a gold flame, cream #FFFFC7 highlight, 1 px
  #635A63 gray-purple outline, ≤32 colors, light from the top-left, one
  soft gray contact shadow under the base.

— aquarium —  RD Animation · 48×48 px · 6-frame horizontal strip
Subject: a wide glass tank in a brass frame on a low stand, gravel and two
  green fronds inside, one small orange fish. Across six frames the fish
  swims from the left side of the tank to the right and the fronds sway one
  pixel; the tank, frame and stand are pixel-identical in all six.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, six 48×48 px frames laid left to right in one 288×48 px strip, single
  object centered in each frame, transparent background, no text, no
  character, no frame.
Palette: glass blue water in a brass frame, 4-step green ramp for the fronds,
  cream #FFFFC7 highlight, 1 px #635A63 gray-purple outline, ≤32 colors,
  light from the top-left, one soft gray contact shadow under the base.
```

**After this batch:**
`15 rows render a stand-in: 10 furniture placeholders, 5 absent sheets`.

---

## 7. Batch 5 — the yard (10 rows)

Everything here is `outdoors: true` and lands on the plot's 8×4 yard beside
the house, drawn on the outdoor map with the hub's ambient-prop depth rules.
Judge this batch against the West's terrain paintings, not against an
interior: the yard's ground is `forest` / `canyon` / `snow` / `garden` /
`spring` / `peak` / `cavestop` (doc 33), so a prop with an interior's warm
cast will look pasted on.

| Row | Piece | Footprint | `art` to add | Animated | Ramp | In game |
| --- | --- | --- | --- | --- | --- | --- |
| `bench` | Bench | 2×1 | — (k=0) | no | warm wood | Wares · Seating · `sit`, `outdoors`; the ledger says `lift` (TownBase bench) |
| `crate` | Crate | 1×1 | — (k=0) | no | warm wood | Dungeon floor loot · Storage |
| `barrel` | Barrel | 1×1 | — (k=0) | no | warm wood + iron dark | Dungeon floor loot · Storage — the row the owner named: barrels render as stand-ins today |
| `mailbox` | Mailbox | 1×1 | `{ w: 16, h: 24 }` | no | cloth blue + wood | Wares · Outdoor — reads as the Post Vault's parcel drop (doc 24) |
| `well` | Well | 2×2 | `{ w: 32, h: 48 }` | no | stone gray + warm wood | Wares · Outdoor · the yard's biggest single piece |
| `plant_leafy` | Leafy Plant | 1×1 | `{ w: 16, h: 24 }` | no | 4-step green ramp | Wares · Plants · ledger says `recolour` (the dump's flowerpots) |
| `plant_tall` | Tall Plant | 1×2 | `{ w: 16, h: 48 }` | no | 4-step green ramp | Wares · Plants |
| `flowerbed` | Flower Bed | 2×1 | — (k=0) | no | earth brown | Wares · Plants · `floor` layer, `walkable` — this is the **empty** bed; the ten `flowers_*` strips are the plants that grow in it (doc 31 §2.1) |
| `weeds` | Weeds | 1×1 | — (k=0) | no | dull olive green | What a flower that died of thirst leaves behind. `shopWeight: 0` — nobody sells weeds |
| `bell` | Bell | 1×1 | `{ w: 16, h: 32 }` | no | brass + warm wood | Prize · Statues · `outdoors` |

```text
— bench —  RD Plus · 48×24 px  (lift first: TownBase bench)
Subject: a two-seat wooden garden bench, slatted seat and back, stout legs,
  seen from the front at a shallow angle.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 48×24 px canvas, single object centered, transparent background,
  no text, no character, no frame.
Palette: warm wood ramp weathered slightly gray, cream #FFFFC7 highlight,
  1 px #635A63 gray-purple outline, ≤32 colors, light from the top-left,
  one soft gray contact shadow under the base.

— crate —  RD Plus · 24×24 px
Subject: a square wooden crate with plank sides, corner battens and a lid
  nailed shut, standing square to the viewer.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 24×24 px canvas, single object centered, transparent background,
  no text, no character, no frame.
Palette: warm wood ramp, cream #FFFFC7 highlight, 1 px #635A63 gray-purple
  outline, ≤32 colors, light from the top-left, one soft gray contact
  shadow under the base.

— barrel —  RD Plus · 24×24 px
Subject: a short wooden barrel standing upright, curved staves, two dark iron
  hoops and a round lid.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 24×24 px canvas, single object centered, transparent background,
  no text, no character, no frame.
Palette: warm wood ramp with iron dark hoops, cream #FFFFC7 highlight, 1 px
  #635A63 gray-purple outline, ≤32 colors, light from the top-left, one
  soft gray contact shadow under the base.

— mailbox —  RD Plus · 24×36 px
Subject: a small blue letterbox with a rounded top and a red flag on its
  side, mounted on a short wooden post planted in the ground, one letter
  corner showing at the slot.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 24×36 px canvas, single object centered, transparent background,
  no text, no character, no frame.
Palette: cloth blue box on a warm wood post with a cloth red flag, cream
  #FFFFC7 highlight, 1 px #635A63 gray-purple outline, ≤32 colors, light
  from the top-left, one soft gray contact shadow under the base.

— well —  RD Plus · 48×72 px
Subject: a round stone well with a low mortared wall, two wooden uprights
  carrying a small shingled roof, and a bucket on a rope over the opening.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 48×72 px canvas, single object centered, transparent background,
  no text, no character, no frame.
Palette: stone gray ramp with a warm wood frame and roof, cream #FFFFC7
  highlight, 1 px #635A63 gray-purple outline, ≤32 colors, light from the
  top-left, one soft gray contact shadow under the base.

— plant_leafy —  RD Plus · 24×36 px  (recolor first: dump Flowerpot_Pink)
Subject: a bushy round houseplant with broad overlapping leaves in a plain
  terracotta pot, no flowers.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 24×36 px canvas, single object centered, transparent background,
  no text, no character, no frame.
Palette: 4-step green ramp over a terracotta pot, cream #FFFFC7 highlight,
  1 px #635A63 gray-purple outline, ≤32 colors, light from the top-left,
  one soft gray contact shadow under the base.

— plant_tall —  RD Plus · 24×72 px
Subject: a tall slender potted plant, a bare stem carrying a crown of long
  drooping fronds, in a plain terracotta pot.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 24×72 px canvas, single object centered, transparent background,
  no text, no character, no frame.
Palette: 4-step green ramp over a terracotta pot, cream #FFFFC7 highlight,
  1 px #635A63 gray-purple outline, ≤32 colors, light from the top-left,
  one soft gray contact shadow under the base.

— flowerbed —  RD Plus · 48×24 px
Subject: a rectangular raised bed of turned dark soil edged with low wooden
  boards, seen flat from above, EMPTY — no plants, no sprouts, just soil with
  two or three small stones.
Style: Pokémon Mystery Dungeon object sprite, flat top-down view, 24 px grid,
  48×24 px canvas, single object centered, transparent background, no text,
  no character, no frame.
Palette: earth brown ramp with a warm wood edge, cream #FFFFC7 highlight,
  1 px #635A63 gray-purple outline, ≤32 colors, light from the top-left,
  no cast shadow (it lies in the ground).

— weeds —  RD Plus · 24×24 px
Subject: a small clump of dead and dying weeds in dry cracked soil, seen flat
  from above, stems bent and colorless, a few brown curled leaves.
Style: Pokémon Mystery Dungeon object sprite, flat top-down view, 24 px grid,
  24×24 px canvas, single object centered, transparent background, no text,
  no character, no frame.
Palette: dull olive green desaturated toward the earth brown ramp, cream
  #FFFFC7 highlight used sparingly, 1 px #635A63 gray-purple outline, ≤32
  colors, light from the top-left, no cast shadow (it lies in the ground).

— bell —  RD Plus · 24×48 px
Subject: a brass bell hanging from a short wooden A-frame stand, a knotted
  pull-rope down one side, the bell just clear of the ground.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 24×48 px canvas, single object centered, transparent background,
  no text, no character, no frame.
Palette: brass ramp on a warm wood frame, cream #FFFFC7 highlight, 1 px
  #635A63 gray-purple outline, ≤32 colors, light from the top-left, one
  soft gray contact shadow under the base.
```

**After this batch:**
`5 rows render a stand-in: 0 furniture placeholders, 5 absent sheets` — every
furniture row in the catalog has real art.

---

## 8. Batch 6 — the five animated fill strips (5 sheet rows)

> **Not wanted (owner, 2026-12-19, narrowed 2026-12-21, #7148 item 5).** None
> of these strips was ever exported, and none is coming: new wall textures
> come from an asset pack instead. The two walls are retired
> (`RETIRED_SHEET_SWATCH_ROWS` in `swatch-registry.ts`, never offered; a room
> already wearing one draws its still tile as before). The three floors stay
> on offer as named still floors (`STILL_FLOOR_SWATCH_ROWS`): each draws its
> dungeon's still floor tile, which is its art. How they all looked before:
> `docs/art/home-surfaces/dropped/before.png`.

These are **not furniture** and they are not really a generation job. They are
doc 31 §2.2's "batch 2" swatch rows: `swatch-registry.ts` already declares
them with a sheet key, an fps and a dungeon unlock, and
`SheetLoaderService` only ever requests keys its manifest carries — so today
each one silently draws its static atlas twin instead. The art exists: it is
the animated fill tile (blob index 7) of the wall or floor section of a
dungeon tileset already on the CDN, and **D5's tileset fill-strip exporter is
what cuts it out**. Run the exporter first. The RD Tile prompts below are the
fallback for a strip whose source tileset turns out not to animate its fill
tile at all.

| Row | Theme | Section | Sheet key | fps | Source tileset |
| --- | --- | --- | --- | --- | --- |
| `swatch_wall_crystalglow` | Crystal Cave Glow | wall | `Wall_CrystalCave1.None` | 6 | crystal-cave |
| `swatch_wall_steam` | Steam Cave Vents | wall | `Wall_SteamCave.None` | 8 | steam-cave |
| `swatch_floor_lavaflow` | Magma Cavern Lavaflow | floor | `Floor_MagmaCavern2.None` | 8 | magma-cavern |
| `swatch_floor_shallows` | Waterfall Pond Shallows | floor | `Floor_WaterfallPond.None` | 6 | waterfall-pond |
| `swatch_floor_tide` | Miracle Sea Tide | floor | `Floor_MiracleSea.None` | 6 | miracle-sea |

A swatch strip is drawn **one frame per cell** with the phase taken from the
cell (never random, so a visitor sees the same room — doc 31 §2.2), so the
frame must be a seamless 24² fill tile and the loop must be continuous: frame
N back to frame 0 with no jump. `MAX_SWATCH_FPS` is 24 and every row above is
well under it.

```text
— swatch_wall_crystalglow —  RD Tile · 24×24 px · 6-frame horizontal strip
Subject: a seamless cave wall of packed violet crystal facets, lit from
  within. Across six frames the internal glow rises and falls in a continuous
  loop (frame 6 leads back into frame 1 with no jump); the facet edges do not
  move at all.
Style: Pokémon Mystery Dungeon dungeon wall tile, flat front view, 24 px
  grid, six 24×24 px frames laid left to right in one 144×24 px strip, each
  frame seamlessly tileable with itself on all four sides, no transparent
  pixels, no text, no character, no outline around the tile.
Palette: violet-to-white crystal ramp, cream #FFFFC7 highlight, ≤32 colors,
  light from within the crystal.

— swatch_wall_steam —  RD Tile · 24×24 px · 8-frame horizontal strip
Subject: a seamless cave wall of damp dark rock with a narrow vent fissure,
  steam escaping. Across eight frames a wisp of pale steam rises from the
  fissure and fades, continuous into frame 1; the rock does not move.
Style: Pokémon Mystery Dungeon dungeon wall tile, flat front view, 24 px
  grid, eight 24×24 px frames laid left to right in one 192×24 px strip, each
  frame seamlessly tileable with itself on all four sides, no transparent
  pixels, no text, no character, no outline around the tile.
Palette: stone gray ramp with pale steam whites, cream #FFFFC7 highlight,
  ≤32 colors, light from the top-left.

— swatch_floor_lavaflow —  RD Tile · 24×24 px · 8-frame horizontal strip
Subject: a seamless floor of dark basalt crust cracked open over moving lava.
  Across eight frames the lava in the cracks flows steadily in one direction
  and loops continuously; the crust does not move.
Style: Pokémon Mystery Dungeon dungeon floor tile, flat top-down view, 24 px
  grid, eight 24×24 px frames laid left to right in one 192×24 px strip, each
  frame seamlessly tileable with itself on all four sides, no transparent
  pixels, no text, no character, no outline around the tile.
Palette: iron dark basalt over a red-orange-gold lava ramp, cream #FFFFC7
  highlight, ≤32 colors, light from the lava.

— swatch_floor_shallows —  RD Tile · 24×24 px · 6-frame horizontal strip
Subject: a seamless floor of clear shallow water over pale pebbles. Across
  six frames small ripples drift across the surface and the caustic
  highlights shift, looping continuously; the pebbles below do not move.
Style: Pokémon Mystery Dungeon dungeon floor tile, flat top-down view, 24 px
  grid, six 24×24 px frames laid left to right in one 144×24 px strip, each
  frame seamlessly tileable with itself on all four sides, no transparent
  pixels, no text, no character, no outline around the tile.
Palette: glass blue water over a stone gray pebble ramp, cream #FFFFC7
  caustics, ≤32 colors, light from the top-left.

— swatch_floor_tide —  RD Tile · 24×24 px · 6-frame horizontal strip
Subject: a seamless floor of deep sea water with a slow swell. Across six
  frames the swell travels across the tile and loops continuously, with two
  or three pale foam flecks.
Style: Pokémon Mystery Dungeon dungeon floor tile, flat top-down view, 24 px
  grid, six 24×24 px frames laid left to right in one 144×24 px strip, each
  frame seamlessly tileable with itself on all four sides, no transparent
  pixels, no text, no character, no outline around the tile.
Palette: deep blue-to-teal water ramp, cream #FFFFC7 foam, ≤32 colors,
  light from the top-left.
```

**After this batch:**
`0 rows render a stand-in: 0 furniture placeholders, 0 absent sheets`, and
doc 31 §7 regenerates to an empty ledger.

---

## 9. Landing a batch — the exact steps

Two halves, and **the order between them is not negotiable**:
`scripts/audit-item-assets.ts` (which `pnpm run validate:content` runs)
HEAD-checks `objects/<baseTexture>.png` on the live CDN for every row that
has art. A registry row that names a sheet not yet uploaded **fails CI**. So:
upload first, land the rows second.

### 9a. Operator side — `~/pokemon-assets` (doc 31 §3, doc 30 §3.5)

```bash
cd ~/pokemon-assets
# 1. generate / crop into custom/Object/ as <Family>_<Variant>.<None|Flip>.png
#    (e.g. Bookshelf_Wood.None.png, Lantern_Stone.Flip.png)
# 2. every AI render goes through pixelize.py with the Object-only palette
#    (doc 31 §1; D5 makes that the default)
scripts/sheet/pixelize.py <inbox file> --palette <Object-only palette.json>
# 3. merge custom/Object/ into objects/ and build atlas JSON + manifest
pipeline/bin/ingest.sh objects
# 4. serve staging and judge at GAME SCALE, never in an image viewer
pipeline/bin/serve-staging.sh              # http://localhost:8788, CORS *
#    game: http://localhost:4201/?assets=http://localhost:8788&debug
#          → F3 → Asset gallery → objects tab → animated rows play
pipeline/bin/diff-cdn.sh objects           # what would change
# 5. publish: the operator's step, in the private asset-publishing runbook
```

Two traps recorded from earlier rounds, both still live:

- **`upload.sh` syncs `--size-only`.** A *replaced* file of the same byte
  length is skipped silently. Re-cutting a sheet at the same size needs
  `aws s3 cp` and a Cloudflare purge for that key.
- **Judge in the gallery, not in Aseprite.** Everything here is drawn at 2/3
  of its authored size (24 px grid → 16 px cell) and then zoomed by the
  scene. A 1 px outline that reads beautifully at 400 % can vanish.

### 9b. App side — `apps/pmd-online`

```bash
pnpm run emit:objects-manifest   # refresh the frozen fixture from the live CDN
```

Then, per row:

1. **`placeholder('id', {…})` → `prop('id', 'Sheet.None', {…})`** in
   `furniture-registry.ts` — same object, one extra argument, and drop
   nothing else. For an animated row use `animatedProp()` instead.
2. **Add `art: { w, h }`** where §3–§7 says so. Nothing else changes: the
   footprint, the layer, the price band, the shelf and the verb are already
   right on the row.
3. **Animated rows only:** add the key to `ANIMATED_OBJECTS` in
   `animated-objects.config.ts` with the fps and `loop: true` from the table.
   Required whether or not a furniture row points at it — see §6.
4. **i18n: nothing to do.** All 97 `story.home.furniture.*` keys already
   exist in `en` / `es` / `ja`, because the rows already exist. Landing art
   does not add a string.
5. `pnpm run generate:market-items` — the market inventory is generated from
   the registry and writes into the superproject (doc 30 §3).

**What goes red, and is supposed to:**

| File | Expectation | Why |
| --- | --- | --- |
| `furniture-registry.spec.ts:112` | `expect(real.length).toBe(58)` | the count of non-placeholder rows. Bump it by the batch size — 68 after B1, 74 after B2, 81 after B3, 87 after B4, 97 after B5 |
| `placeholder-art.spec.ts` | scanner set ≡ registry's `placeholder` rows | holds the audit honest; it follows the registry automatically |
| `animated-objects.config.spec.ts` | every multi-frame manifest strip has a rate | §6's trap |
| `audit:items` / `validate:content` | every non-empty `baseTexture` HEADs 200 | the reason 9a comes before 9b |

**Verify:**

```bash
cd apps/pmd-online
pnpm run audit:placeholders             # the count drops; see each batch's §
pnpm run audit:placeholders --write-doc # rewrite doc 31 §7 — the diff IS the progress
pnpm run validate:content               # HEAD-checks the new baseTextures
pnpm exec eslint .
pnpm exec tsc --noEmit -p tsconfig.app.json
pnpm run test
```

Then look at it: `ng serve --port 4201`, walk to the plot, open the home
editor, place the new piece and check three things a table cannot tell you —
that a tall piece's feet land on its bottom row, that a resident walking one
row below draws **in front** of it, and that its drop shadow is the width of
the footprint rather than of the picture.

---

## 10. Wardrobe: the next ten accessories

`accessories.config.ts` has **three** entries — `straw-hat`, `ribbon-hat`,
`gold-pendant` — and has had since the rig shipped. This is the cheapest art
in the project and the only art an agent *can* produce: accessories are not
CDN assets at all. They are code-authored pixel strings baked once into one
generated Phaser texture (`pmd-accessories-v1`), so a new one is a config
entry and three i18n lines. No upload, no manifest, no CDN round trip.

### 10.1 The rig, exactly

| Fact | Value |
| --- | --- |
| Art | `pixels: readonly string[]` — one character per pixel, `.` transparent |
| Palette | the 16 characters of `ACCESSORY_PALETTE` (`0`–`9`, `A`–`F`); a character outside it fails `accessory-pose.spec.ts` |
| Size | rectangular (every row the same length). Today's three are 15×7, 13×9 and 9×7 — the shared texture is the max width by the summed heights, **15×23** |
| Slots | `hat` and `neck`, one equipped per slot (`selectAccessories` dedupes) |
| Anchors | `head` / `body` — read off the species' own offset dots per frame, so a hat follows every animation of every Pokémon with no per-species work |
| Pivot | `pivot: {x, y}` in the art's own pixels; becomes the image origin, and is mirrored with the body on `flipX` |
| Facing | `directions` overrides `rotation` / `layer` / `offset` / `hidden` per `Direction8`; a hat goes `layer: 'behind'` on the three up-facings, a neck item `hidden: true` on them |
| Prone | `frameRules: HIDE_PRONE` hides the item on `Sleep` / `Faint` / `Tumble` |
| Cost | +N rows of pixels on one small texture; the club floor's mirror already redraws `rig.images`, so a new item reflects for free |

**Width discipline.** `ensureTexture` pads every row to the widest row in the
whole catalog, so one 24-wide accessory makes all 13 rows 24 wide. Keep new
art ≤ 15 columns unless the design genuinely needs more; the ten below are
9–15.

### 10.2 The ten

Six hats and four neck pieces — the existing split is 2 hats / 1 neck, and
hats read better at this size because the head anchor is the most reliable
dot in the offset data.

| # | Id | Slot | Rig | Pivot | Palette chars | Facing rules | What it is |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `explorer-bandana` | hat | 15×6 | 7.5, 5 | `0 4 5 3 8` | `behind` on the three up-facings; ±10° roll left/right | A knotted red bandana with the tails trailing back — the expedition-team look, the most "PMD" hat on the list |
| 2 | `leaf-hat` | hat | 15×7 | 7.5, 6 | `0 C D 3 A` | `behind` up-facings; ±12° roll | One broad green leaf worn as a sunhat, stem curling forward. Reads native to the world in a way a manufactured hat never will |
| 3 | `snow-cap` | hat | 13×8 | 6.5, 7 | `0 6 7 8 A` | `behind` up-facings; ±8° roll | A knitted blue cap with a white bobble and a turned-up brim. Pairs with the `snow` terrain (doc 33) |
| 4 | `flower-crown` | hat | 15×5 | 7.5, 4 | `0 5 8 D C` | `behind` up-facings; no roll (a ring sits level) | A circlet of pink and white blossoms. The obvious reward for the Garden Ledger's first hybrid (doc 31 §2.1) |
| 5 | `guild-cap` | hat | 14×7 | 7, 6 | `0 1 2 B 3` | `behind` up-facings; ±10° roll | A soft peaked cap in guild gold and brown, peak forward — the Wigglytuff-guild uniform read |
| 6 | `crown-gold` | hat | 13×7 | 6.5, 6 | `0 2 B 3 5` | `behind` up-facings; no roll | A small five-point gold crown with three red stones. Keep it modest: a top-rank flex, not cosplay |
| 7 | `explorer-scarf` | neck | 15×8 | 7.5, 0 | `0 4 5 3 A` | `hidden` on the three up-facings; ±3 px offset and ∓15° on left/right, like `gold-pendant` | A red neckerchief with two tails swept to one side — the companion to #1 and the single most recognizable PMD silhouette |
| 8 | `berry-necklace` | neck | 11×7 | 5.5, 0 | `0 5 4 D 3` | as #7 | Red berries threaded on a dark cord with two green leaves |
| 9 | `bell-collar` | neck | 11×7 | 5.5, 0 | `0 1 2 B 9` | as #7 | A leather collar with a brass bell — deliberately rhymes with the `bell` furniture row in B5 |
| 10 | `pearl-string` | neck | 11×6 | 5.5, 0 | `0 8 7 3 A` | as #7 | A single strand of pale pearls with a small clasp |

**Authoring notes that apply to all ten.**

- Start from `straw-hat`'s shape language: a `0` (`#42394b`) outline ring, one
  or two mid tones, and `3` (`#ffffc7`) as a single highlight run — not a
  dither field. At 15 px there is room for three tones and no more.
- The pivot is the attachment point, normally the **bottom-center of the
  brim** for a hat and the **top-center of the cord** for a neck item; the
  renderer turns it into an origin fraction, so it must be inside the art.
- No new palette entries are needed: the 16 existing characters already carry
  a wood ramp (`1 2 B`), a red/pink ramp (`4 5`), a blue ramp (`6 7`), a green
  ramp (`C D`), a purple ramp (`E F`) and cream/white/black. Adding a
  character to `ACCESSORY_PALETTE` is allowed but changes a shared constant —
  prefer reusing.
- Hats with a wide brim take a `rotation` per side facing (`straw-hat` uses
  ±8/±12°); flat-topped items (crown, flower ring) take none, because a
  rotated ring reads as a broken ellipse at this size.

**What landing them costs:**

1. Ten entries appended to `ACCESSORIES` in `accessories.config.ts`.
2. `accessory-pose.spec.ts:67` — `expect(ACCESSORIES).toHaveLength(3)` becomes
   `13`, and its title ("ships three nonempty rectangular pixel assets")
   changes with it. That spec already walks the whole array for palette and
   rectangularity, so the new art is covered the moment it is added.
3. Thirty i18n lines: `story.wardrobe.<id>` in `en` / `es` / `ja`. The
   wardrobe dialog renders `t(choice.key)` off the id, so a missing key shows
   the raw key. Run `pnpm run validate:story-keys`.
4. Nothing else. `parseAccessoryIds`'s wire cap is derived from the catalog
   (`ACCESSORIES.map(id).join(',').length`), presence/settings carry ids as a
   comma string, and the club mirror reads `rig.images` — all three widen
   themselves.

### 10.3 Two decisions this doc does not make

Both are recorded rather than assumed, because either answer is defensible
and the code is currently silent on both.

- **Are accessories earned?** Today the wardrobe lists every entry in
  `ACCESSORIES` unconditionally — there is no unlock check anywhere. Ten more
  free items is consistent and costs nothing. The alternative is to gate some
  (flower-crown ← first hybrid bloom, crown-gold ← a rank tier, bell-collar ←
  a Play Yard prize), which needs an owned-set on the save and a filter in the
  dialog — a real ticket, not a config change. **Recommendation:** ship all
  ten free, and gate later if the wardrobe ever needs to be a reward sink;
  ungating is easy, and taking an item away from someone who has worn it is
  not.
- **Should a hand slot open?** `AccessoryAnchor` already carries `leftHand`
  and `rightHand` and the offset data already has the red/blue dots for them,
  but `AccessoryDefinition['slot']` is `'hat' | 'neck'`, so nothing can be
  held. A lantern, a flag or a scarf-on-the-arm would be the first genuinely
  new silhouette since the rig shipped. **Recommendation:** not in this ten.
  Held items move with the animation far more than a head does, so they need
  per-animation `frameRules` work that a hat does not, and it is better to
  spend that once on a deliberate batch than to smuggle it in here.

---

## 11. Where this fits

- Doc 31 §7 is the ledger; this is the work order against it. Re-run
  `pnpm run audit:placeholders --write-doc` after every batch.
- Doc 31 §4 **D6** is the ticket this doc is the content of: B1–B5 here
  refine D6's "B2 generate beds, tables, shelves, lamps, wardrobes" into ten
  at a time, and B6 here is D6's dependency on **D5**'s fill-strip exporter.
- Doc 22 §8 is why a placeholder is a first-class state and not a bug; doc 33
  is the terrain B5 has to sit on.

## 12. Café kitchen batch (ticket #688)

The eight dining/storage pieces reuse the prompts already written above: `table`,
`chair_wood`, `teaset`, `stove`, `bench` (lift first), `crate`, `barrel`, and
`bell`. Their registry rows keep their existing footprints, prices, verbs and
sources. The nine new kitchen groups below are station/vessel art, not home
furniture rows. Render every named sheet separately: the counter's
left/middle/right pieces and the plate's clean/dirty/stack pieces are distinct
outputs, not animation frames or recolors of one output.

These prompts follow §2 exactly. Every result goes through `pixelize.py` with
the Object-only palette before review. The art authoring size does not change a
station footprint, reach rule or kitchen mechanic.

```text
— Cafe_Sink —  RD Plus · 48×24 px
Subject: a shallow cream wash basin recessed into a warm wooden counter, a
  short curved brass tap at the back, dark blue water inside, and a clear front
  edge. No dishes.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 48×24 px canvas, single object centered, transparent background, no text,
  no character, no frame, halo or glow.
Palette: paper cream basin with warm wood, brass ramp and glass blue water,
  cream #FFFFC7 highlight, 1 px #635A63 gray-purple outline, ≤32 colors,
  light from the top-left, one soft gray contact shadow under the base.

— Cafe_Drying_Rack —  RD Plus · 24×24 px
Subject: a compact wooden dish rack standing on a shallow cream drip tray, four
  clearly separated vertical slats and two upright plain cream plates.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 24×24 px canvas, single object centered, transparent background, no text,
  no character, no frame, halo or glow.
Palette: warm wood ramp with paper cream plates, cream #FFFFC7 highlight, 1 px
  #635A63 gray-purple outline, ≤32 colors, light from the top-left, one soft
  gray contact shadow under the base.

— Cafe_Chopping_Board —  RD Plus · 24×24 px
Subject: a thick rectangular wooden chopping board resting on a counter, with
  one short broad kitchen knife laid diagonally across it, gray blade and dark
  wood handle. No food or lettering.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 24×24 px canvas, single object centered, transparent background, no text,
  no character, no frame, halo or glow.
Palette: warm wood ramp with iron dark blade and cream #FFFFC7 highlight, 1 px
  #635A63 gray-purple outline, ≤32 colors, light from the top-left, one soft
  gray contact shadow under the base.

— Cafe_Pan —  RD Plus · 24×24 px
Subject: a round dark iron frying pan seen from above at the shared angle, with
  a shallow visible rim and one short wooden handle pointing toward the lower
  right. Empty pan.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 24×24 px canvas, single object centered, transparent background, no text,
  no character, no frame, halo or glow.
Palette: iron dark ramp with warm wood handle, cream #FFFFC7 highlight, 1 px
  #635A63 gray-purple outline, ≤32 colors, light from the top-left, one soft
  gray contact shadow under the base.

— Cafe_Juice_Press —  RD Plus · 24×48 px
Subject: a friendly Shuckle-shell-shaped red juice press with cream circular
  shell markings, a short wooden lever on top, one brass spout and a small empty
  cream cup underneath. An appliance, not a living Pokémon.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 24×48 px canvas, single object centered, transparent background, no text,
  no character, no frame, halo or glow.
Palette: cloth red shell with paper cream markings, warm wood and brass ramp,
  cream #FFFFC7 highlight, 1 px #635A63 gray-purple outline, ≤32 colors,
  light from the top-left, one soft gray contact shadow under the base.

— Cafe_Counter_Left —  RD Plus · 24×24 px
Subject: a warm wooden kitchen counter tile with a cream worktop and simple
  vertical plank front, finished on the left side and open for a seamless join
  on the right. Match the height, lighting and front edge of the other tiles.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 24×24 px canvas, single object centered, transparent background, no text,
  no character, no frame, halo or glow.
Palette: warm wood ramp with paper cream worktop, cream #FFFFC7 highlight, 1 px
  #635A63 gray-purple outline, ≤32 colors, light from the top-left, one soft
  gray contact shadow under the base.

— Cafe_Counter_Middle —  RD Plus · 24×24 px
Subject: a warm wooden kitchen counter tile with a cream worktop and simple
  vertical plank front, seamless on both sides so it can adjoin another tile.
  Match the height, lighting and front edge of the other tiles.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 24×24 px canvas, single object centered, transparent background, no text,
  no character, no frame, halo or glow.
Palette: warm wood ramp with paper cream worktop, cream #FFFFC7 highlight, 1 px
  #635A63 gray-purple outline, ≤32 colors, light from the top-left, one soft
  gray contact shadow under the base.

— Cafe_Counter_Right —  RD Plus · 24×24 px
Subject: a warm wooden kitchen counter tile with a cream worktop and simple
  vertical plank front, open for a seamless join on the left and finished on the
  right side. Match the height, lighting and front edge of the other tiles.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 24×24 px canvas, single object centered, transparent background, no text,
  no character, no frame, halo or glow.
Palette: warm wood ramp with paper cream worktop, cream #FFFFC7 highlight, 1 px
  #635A63 gray-purple outline, ≤32 colors, light from the top-left, one soft
  gray contact shadow under the base.

— Cafe_Plate_Clean —  RD Plus · 24×24 px
Subject: a plain cream round plate with a clearly visible rim, seen from the
  shared shallow angle. No utensils, lettering or food mound.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 24×24 px canvas, single object centered, transparent background, no text,
  no character, no frame, halo or glow.
Palette: paper cream crockery with a muted gray shadow, cream #FFFFC7
  highlight, 1 px #635A63 gray-purple outline, ≤32 colors, light from the
  top-left, one soft gray contact shadow under the base.

— Cafe_Plate_Dirty —  RD Plus · 24×24 px
Subject: the same plain cream round plate and visible rim as `Cafe_Plate_Clean`,
  with only a few small brown food smears. No utensils, lettering or food mound.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 24×24 px canvas, single object centered, transparent background, no text,
  no character, no frame, halo or glow.
Palette: paper cream crockery with a small warm brown smear, cream #FFFFC7
  highlight, 1 px #635A63 gray-purple outline, ≤32 colors, light from the
  top-left, one soft gray contact shadow under the base.

— Cafe_Plate_Stack —  RD Plus · 24×24 px
Subject: a short stack of three clean plain cream round plates, their rims
  visibly separated. No utensils, lettering or food mound.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 24×24 px canvas, single object centered, transparent background, no text,
  no character, no frame, halo or glow.
Palette: paper cream crockery with a muted gray shadow, cream #FFFFC7
  highlight, 1 px #635A63 gray-purple outline, ≤32 colors, light from the
  top-left, one soft gray contact shadow under the base.

— Cafe_Serving_Pass —  RD Plus · 48×24 px
Subject: a low warm wooden serving counter with a clean cream top and a small
  open shelf beneath, leaving the center unobstructed for a plated order. No
  bell, food, lettering or wall.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 48×24 px canvas, single object centered, transparent background, no text,
  no character, no frame, halo or glow.
Palette: warm wood ramp with paper cream top, cream #FFFFC7 highlight, 1 px
  #635A63 gray-purple outline, ≤32 colors, light from the top-left, one soft
  gray contact shadow under the base.

— Cafe_Bin —  RD Plus · 24×24 px
Subject: a small square dark wooden kitchen scrap bin with a visible open rim,
  dark empty interior and two narrow iron corner straps. Clearly distinct from a
  cooking pot or food crate.
Style: Pokémon Mystery Dungeon object sprite, fixed 3/4 top-down view, 24 px
  grid, 24×24 px canvas, single object centered, transparent background, no text,
  no character, no frame, halo or glow.
Palette: warm wood ramp with iron dark straps and interior, cream #FFFFC7
  highlight, 1 px #635A63 gray-purple outline, ≤32 colors, light from the
  top-left, one soft gray contact shadow under the base.
```

The façade remains a separate painted district asset: cream-and-red Spinda café,
striped awning, two warm windows, a double door (main leaf centered, second
24 world px to its right — both into the one café since the 3D door was
removed on 2026-10-07), empty sign panel for
crisp runtime text. Keep the existing next-door Shuckle placement and all door
and collision geometry. Smoke and lights remain runtime effects.


### September 25 static publication

The seven dining/storage rows `table`, `chair_wood`, `teaset`, `bench`, `crate`,
`barrel`, and `bell` now use their reviewed Object sheets. Their prices,
footprints, verbs and sources are unchanged; the chair and bell use the
authored heights above. Café tables, seats and ingredient crates share those
rows. The thirteen static kitchen sheets are published in the object manifest
under the `Cafe_*` keys, and the station/vessel renderer bound them on
September 26 (below).
The stove remains a placeholder: no stable `Stove.*` strip is published, so its
`animatedProp()` row and `ANIMATED_OBJECTS` rate must land together after the
four-frame body/fire consistency review. The painted facade and SFX remain
pending. Reproduction sources and host-pipeline patches are in
`docs/reference/restaurant-art/`.

The seven published reusable rows are already bound in
`furniture-registry.ts`. The `Cafe_*` sheets are station art rather than home
furniture and must not be added as catalog `ItemDef` rows merely to make them
load; the restaurant station renderer owns that binding. The facade swap,
station/vessel binding, animated-object entry, and SFX integration are separate
owned paths in doc 45 §11.

### September 26 runtime integration

The published static `Cafe_*` sheets are now bound in the restaurant renderer:

- `Cafe_Counter_Left/Middle/Right` select the exposed ends and seamless middle
  of each authored counter run, including station counter blocks.
- `Cafe_Chopping_Board`, `Cafe_Sink`, `Cafe_Drying_Rack`,
  `Cafe_Juice_Press`, `Cafe_Bin`, and `Cafe_Serving_Pass` replace their
  station primitives once loaded; the primitives remain the load-time fallback.
- `Cafe_Pan` replaces the pan vessel body, and the clean/dirty/stack plate
  sheets replace the corresponding rack, sink, carried and plated-token art.

These are static object sheets, so `ANIMATED_OBJECTS` and the home catalog
remain unchanged. No station rules, vessel state or multiplayer payloads were
changed.

**Stove published (2026-09-27).** The four-frame strip is live in the
`objects/` manifest as `Stove_Iron.4` (48×48 frames, 192×48 strip, count 114):
the iron body is pixel-identical in all four frames and only the firebox
animates. It is bound in both places that drew a placeholder:

- `furniture-registry.ts`: the `stove` row is `animatedProp('stove',
  'Stove_Iron.4', …)` with `art: { w: 32, h: 32 }` on its unchanged 2×1
  footprint (k = 2, §1), and the same price band, shelf and source.
- `ANIMATED_OBJECTS['Stove_Iron.4'] = { fps: 6, loop: true }` (§6's rate).
- The café's stove station (`CAFE_STATION_STRIPS` in `cafe-furniture.ts`)
  plays the same strip through `SheetLoaderService` at 32×32, the café's
  2/3 scale, feet on the station's cell and phased per cell. The hob
  primitive in `station-art.ts` stays as the load-time fallback, and a
  second stove bought for a run gets the strip the moment its slot resolves.

Two operator inputs remained on 2026-09-27. The facade has since landed
(#873, doc 45 §5.4); the SFX are still stand-ins, and #6477 holds them:

- Publish the approved painted district asset at
  `feature/district/restaurant-facade.png`; until that CDN publication exists,
  `restaurant-facade.ts` keeps its runtime-drawn facade and geometry.
- Publish the restaurant SFX named by doc 45 §5.4: chop, sizzle, boil bubble,
  pour, plate clink, wash, order bell, customer-happy and customer-cross.

---

## 13. Pokémon Square, native density

> **Status 2026-10-23: square v5 is every player's square.** The owner
> approved v5 (built from its art contract,
> `feature/hub-world/square-v5/square-v5.json`; `hub-world/square-v5-layout.ts`
> on v4's tables in `square-v4-layout.ts`). The Settings → Developer square
> picker is gone, and v2/v3 (§13a–13f) and v4 as a separate square are
> retired from the code: `square-v3-layout.ts`, the decor pass
> (`square-decor*.ts`, `SquareDecorService`), `square-painting.config.ts`,
> `public/maps/square-v3.json` and the `?square-v3-base=` /
> `?square-v4-base=` bases were deleted. `5327.png` (`SQUARE_LAYOUT`) stays as
> the fallback an entry lands on when v5's contract or art does not arrive,
> and as the wire's coordinate space. An admin under `?dev` can still point
> v5 at a local export with `?square-v5-base=<url>`. What follows is the
> history of the earlier previews.

_2026-10-14 — operator work order, not published art. One paired painting;
production and upload happen in `~/pokemon-assets`, integration follows in a
separate change. Behavior (decided): use the brief's default **1.5× world
size**, so walking distances grow by 1.5×. No current-footprint variant._

### 13a. Sources and the density measurement

Measured the actual CDN responses on 2026-10-14, decoding PNGs to 8-bit RGBA:

| Source | Canvas | Visible RGB colors | SHA-256 of downloaded PNG |
| --- | --- | --- | --- |
| [Current square](https://assets.tahatime.com/feature/hub-world/5327.png) | 944×704 | 157 | `aeff325562facf1aaed4df63962ac07fca3bb4a17a9e70653cb5098d4a69f0cb` |
| [North style reference](https://assets.tahatime.com/feature/district/north-v3.png) | 912×696 | 151 | `13af34a687e11b9055c7aa5ad2b114ca1c4f267f27bc96ff6443893facb3627d` |

Both are fully opaque. The square's RGB channels are all multiples of 8.
Of its 166,144 non-overlapping 2×2 blocks starting at (0,0), **60,291
(36.2884%)** have four identical RGBA pixels; north has 75,651 / 158,688
(47.6728%). At square origins (1,0), (0,1), (1,1), the corresponding counts
are 63,583 / 165,792, 58,286 / 165,672 and 58,254 / 165,321. Ignore incomplete
edge blocks. This is observed block uniformity, not a reconstruction of the
original artist's process. A simple 2× nearest-neighbor enlargement would
have 100% uniform blocks at its aligned origin; these bytes contradict that
hypothesis. The 59×44 **16 px placement grid** does not establish 8 px art.
Do not claim an original art pixel covers eight screen pixels.

Ticket A has landed in the current source: `square-stations.ts` and
`public/maps/square.json` draw one 944×704 image at zoom 3, replacing the
16 px quads and zoom 4. Its comment records the same 157-color result and
absence of doubled structure. This work order improves detail through a
**new redraw** at final resolution; changing dimensions alone adds no art.
The PMDO 24 px family and north's foliage, sand, fences, roof shading and
outlines are the style target, not evidence that every district pixel or
map cell has the same origin or density.

### 13b. Geometry contract — enlarge layout, redraw pixels

Author both layers at **1416×1056**, a 59×44 layout at **24 px / cell**.
Origin stays top-left (0,0). Every current coordinate, width and height is
multiplied by exactly 1.5: no crop, padding, recentering, moving a counter,
widening a lane or adding buildings. Retain the entire river's bends, both
banks, every fence/hedge gap, tree footprint and counter recess. Use a scaled
source as a locked **guide only**; replace its pixels with final-size art.
For half-pixel guide positions retain the exact vector coordinate in the
geometry record; rasterize boundaries consistently to the nearest pixel
(half upward), within 0.5 px. Do not round points before scaling.

The following anchors make the overlay review concrete. Rectangles are
`(x,y,w,h)`, points `(x,y)`; road rectangles are current trigger geometry,
river bounds are measured color-mask bounds, not new collision polygons.
The east mouth is the contiguous sand/stone road band read at source column
943; its edge lies at x 944. It is a painted departure, not a fourth district
trigger in `SQUARE_ROADS`.

| Landmark | Current coordinate | Target coordinate |
| --- | --- | --- |
| West fence-gap road trigger | (0,292,12,44) | (0,438,18,66) |
| West return spawn | (20,306) | (30,459) |
| North road trigger | (472,0,68,16) | (708,0,102,24) |
| North return spawn | (506,96) | (759,144) |
| South road trigger | (504,688,40,16) | (756,1032,60,24) |
| South return spawn | (524,656) | (786,984) |
| East painted road mouth at right edge (sand band, end-exclusive) | x 944, y [301,331) | x 1416, y [451.5,496.5) |
| East departure station | (881,318) | (1321.5,477) |
| Upper river lit-surface bounds | (46,0,107,300) | (69,0,160.5,450) |
| Lower river lit-surface bounds | (134,360,139,344) | (201,540,208.5,516) |
| Bridge + downstream shadow crop | (107,296,84,65) | (160.5,444,126,97.5) |
| Teal party-house doorway | (388,250) | (582,375) |
| Storage-house doorway | (325,488) | (487.5,732) |
| Red appraisal-dome doorway | (652,440) | (978,660) |
| Green bank-house doorway | (652,232) | (978,348) |
| South-east orange-house doorway | (748,465) | (1122,697.5) |
| North-east orange-house doorway | (805,250) | (1207.5,375) |
| Kecleon open-counter anchor | (293,240) | (439.5,360) |
| Kecleon brothers' clear strip, x interval | 280–305 | 420–457.5 |
| Kecleon keeper anchors | (280,237), (304,237) | (420,355.5), (456,355.5) |
| Party counter / keeper anchor | (388,264) | (582,396) |
| Storage counter / keeper anchor | (324,484) | (486,726) |
| Bank counter / keeper anchor | (653,259) | (979.5,388.5) |
| Team Register counter / keeper anchor | (773,260) | (1159.5,390) |
| Appraisal counter top edge, x interval | 626–680 at y 480 | 939–1020 at y 720 |
| Appraisal carpet rectangle | (633,456,40,24) | (949.5,684,60,36) |
| Appraisal keeper anchor | (653,476) | (979.5,714) |

The river bounds come from four-connected regions (≥64 pixels) with hue
175–215°, saturation ≥0.55, lightness 0.35–0.95, **before erosion**: upper
7,442 pixels, lower 8,887. Keep those cyan reaches separate across the bridge;
retain the dark bank and bridge-shadow bands. Trace the full shoreline, not
just these bounding boxes. Source geometry is `public/maps/square.json`,
`SQUARE_ROADS` / `SQUARE_STATIONS` / `SQUARE_RIVER` in `square-stations.ts`,
and all six building footprint polygons, doors and 23 opening seeds in
`square-lighting.ts`. Copy these into the operator's geometry guide and scale
every point, including landmarks not sampled in the table. Do not bake NPCs,
station props, labels, lighting pools or runtime water shimmer into the art.

### 13c. Layer split and acceptance

Deliver `feature/hub-world/square-v2.png` (**below**) and
`feature/hub-world/square-v2-above.png` (**above**), same full canvas, same
origin, no trimmed exports. The `feature/district/snow.png` /
`snow-above.png` pair is the full-canvas layer precedent, not the palette
reference. Below is opaque: ground, water, bridge deck/rails/shadow, fences,
counters, building walls/doors/windows and tree trunks. Above has transparent
empty space and contains tree crowns and roofs/eaves that must occlude a
walker. Paint the hidden ground/walls underneath; do not leave cut-out holes
or a duplicate crown/roof on below. Keep counter fronts and the traversable
bridge below the player; neither belongs in the overhead layer. Export a
flattened review composite as evidence, not as a third CDN deliverable.

Acceptance before upload:

- Both PNGs are exactly 1416×1056. Below alpha is 255 everywhere; above alpha
  is only 0 or 255 (no softened edges). All guide landmarks and silhouette
  boundaries match the ×1.5 overlay within 0.5 native px; record the rounding
  for half-pixel points. Compare each road, all six buildings, each counter
  recess, the bridge and the entire shoreline, not just the canvas size.
- Use a documented shared palette of **at most 256 visible RGB colors across
  both layers**, excluding fully transparent pixels. Record per-layer and
  union counts alongside the north reference's 151; do not apply the ≤32
  single-object limit from §2 to this whole map.
- No bilinear/bicubic smoothing, antialiasing or retained enlarged guide
  pixels. Building contour strokes are **one native pixel wide** away from
  corners and joins, with new one-pixel roof, foliage and ground detail.
  Inspect all six building contours at 1:1 and integer enlargement with
  nearest-neighbor display. Record close-ups of roof, crown and counter
  detail against the scaled guide; reject a merely resampled source even if
  its size, palette and alpha pass. Recompute 2×2 block counts as a diagnostic,
  not proof of new detail (flat ground legitimately has uniform blocks).
- Composite above on below at (0,0): no doubled outlines, halos or displaced
  roof edges. Review with a player-sized marker behind each crown/eave and
  in front of every counter, plus a crossing of the bridge. Compare beside
  north at the same zoom 3 without stretching either painting. Geometry and
  native-pixel review must both pass; generated resemblance alone is not enough.

### 13d. Operator steps — `~/pokemon-assets` (same order as §9a)

1. Download and retain the two source PNGs linked in §13a; verify their hashes.
   If either changed, remeasure and update this order before drawing. Keep the
   snow pair as layer examples. Save source bytes, geometry guide, palette,
   prompts/tool/model/version/settings, output originals and edit history in
   the batch record. No tool has been selected or run by this PR.
2. Create a 1416×1056 layered working file. Lock the ×1.5 layout guide, draw
   in the PMDO 24 px family using north as style reference, then separate
   below/above as §13c specifies. Any generation or pixel cleanup must keep
   the geometry guide fixed. Export at final size with no post-export resize.
3. Stage the pair at `pipeline/staging/feature/hub-world/square-v2.png` and
   `square-v2-above.png`. Run the acceptance above; retain the composite,
   landmark overlay, color/alpha counts, close-ups and final SHA-256 hashes.
   Do not ingest these map paintings as `objects/` sheets.
4. Run `pipeline/bin/serve-staging.sh` and review the staged art beside north.
   The game still requests `5327.png` for everybody; an assets-base URL
   override alone will not select v2. Once the pair is published, an admin
   can walk it in the game (step 6); until then a local preview must
   composite the pair with player markers.
5. Use the operator pipeline's supported manual `feature/` publication route
   (`docs/asset-pipeline.md` identifies it as hand-managed). Review a diff and
   dry run restricted to these two exact keys before publishing; do not sync
   unrelated staged feature art. The `objects` ingest/upload commands in §9a
   are examples for object sheets, not commands to run for this pair.
   Follow §9a's same-byte-length replacement/purge warning if replacing an
   existing key. Download both published keys and verify hashes and dimensions.
6. Complete the planned provenance row in `docs/asset-attribution.md` with
   actual production evidence. Retain the original square's source credit;
   a redraw does not erase it. Record actual author/editor/tool and reuse
   terms only when established. Publish first; downstream work then changes
   the square's images, 24 px map geometry, stations, lighting and water data
   together and adds runtime attribution records. This PR does none of those.
6. Walk it (owner, 2026-10-20: a preview, NOT the default). Open the game with
   `?dev`, signed in as an admin, and turn on Settings → Developer →
   "Native-density square"; it applies the next time you enter the square
   and is remembered per browser. The layout it walks is derived, not typed:
   `square-layout.ts` multiplies every authored coordinate by 1.5 (roads,
   stations, river, POIs, townsfolk, props, lighting, and `square.json`'s
   colliders at 24 px a cell), and `square-layout.spec.ts` holds it to the
   §13b table. Until both keys answer, the row reads "unavailable" and the
   square stays `5327.png`. Presence travels in 944×704 px, so a peer on
   either painting stands at the same counter.

### 13e. Animated decor and cloud shadows (owner, 2026-10-20)

"Animated light posts, lamps, animated flowers, and details like cloud
shadows." The paintings stay static; the movement is a runtime pass over the
repaint, drawn only when the native-density square is the one standing
(never over `5327.png`). The operator publishes it through the same
hand-managed `feature/` route as the pair, after the painting batch (batch
folder `~/pokemon-assets/custom/maps/square-v2-20261020`). Until a key
exists, its part of the pass draws nothing and logs nothing.

- `feature/hub-world/square-v2-decor.json`:

  ```json
  { "cell": 24,
    "sprites": [ { "id": "lamp-post", "sheet": "feature/hub-world/decor/lamp-post.png",
                   "frame": [24, 60], "frames": 4, "fps": 6,
                   "layer": "below", "anchor": [0.5, 1] } ],
    "placements": [ { "id": "lamp-post", "x": 600, "y": 480 } ] }
  ```

  `x`/`y` are square-v2 native px (1416×1056), the repaint's world px.
  Presence never sees them; it stays in 944×704. `below` sprites y-sort by
  their feet with the walkers, like the flower beds. `above` sprites draw
  over the walkers and the above painting. Each placement's loop starts on
  its own frame, so neighboring beds never sway together. A sprite whose id
  contains `lamp` or `lantern` glows. Two optional sprite fields cover the
  rest: `"light": true|false` overrides that rule, and `"glow": [dx, dy,
  radius]` places the light in native px from the placement point (the
  default is the head of the frame, as wide as it). The glow fades in with
  the windows' evening curve and flickers by ±5% at 2–3 Hz once lit. A
  malformed row is dropped with a console warning naming it, and the rest
  still mounts.
- Sheets: horizontal strips of `frames` cells, PNG, binary alpha, at most 32
  colors each (§2).
- `feature/hub-world/square-v2-cloud-shadow.png`: one tileable, soft-alpha
  shadow (e.g. 512×512, alpha ≤ 0.35). It is multiplied over the ground,
  the decor and the Pokémon, and under the above painting, at 0.25. It
  drifts 6–10 native px/s in one direction per session, holds still under
  reduced motion, and fades out with the night, as the sun shadows do.

Code: `hub-world/square-decor.ts` (contract, parser, depths),
`square-decor-layer.ts` (the mount), `SquareDecorService` (the fetch).
A probe can see the pass before any of this is published:
`__pmdTestApi.squareDecorFixture()` mounts a two-placement fixture (a lamp
post and a flower, drawn in the page) on the live square, and
`__pmdTestApi.squareDecor()` reports what stands.

### 13f. Square v3 replaces v2 behind the toggle (owner, 2026-10-21)

The owner approved concept "style A" (faithful PMD Explorers / PMDO, matching
the north), so v2's 1.5× repaint is retired from the preview and v3 takes its
place behind the **same** Settings → Developer toggle (admin + `?dev`, off by
default; storage key still `pmd:square-v2`). The live square stays
`5327.png`. v3 is a new square, not a repaint: 960×704 (60×44 cells of
16 px), drawn 1:1 in world px from PixelLab Wang tilesets and separately
generated buildings and props, composed by script. Its layout is authored for
it (`hub-world/square-v3-layout.ts`, from the batch's `layout-v3.json`).

- **Keys** (unpublished until the owner approves; the game falls back to
  `5327.png` while they 404): `feature/hub-world/square-v3.png`,
  `square-v3-above.png`, `square-v3-decor.json`. The lamp and flower sheets
  and `square-v2-cloud-shadow.png` are reused from v2, already published.
- **Batch**: `~/pokemon-assets/custom/maps/square-v3-20261021/`
  (`batch-record.json`: prompts, job ids, sha256, generations;
  `staging/feature/hub-world/` is exactly what to upload).
- **Walk it before upload**: `serve.sh 8790` in the batch folder, then open
  the game with `?dev&square-v3-base=http://localhost:8790` and turn the
  toggle on. The base param is honored only while the toggle is visible.
- **Presence** stays in 5327.png's 944×704 px on the wire. v3's counters stand
  elsewhere, so `square-presence.ts` maps through an anchored
  inverse-distance displacement field (every station, the road mouths and
  their landings, the four corners): exact at every anchor, continuous, and
  a translation near a counter. A v3 client sends `toWire` and draws
  `fromWire`; a 5327 client draws the wire as is.
- **The gate is a walk-in**: v3 has no `[E]` gate prompt; stepping into
  `V3_GATE_TRIGGER` opens the world map once per entry.
- **Water**: only the west river shimmers (`WaterMaskSpec.region`); baking the
  north-east moat into the same strip made it 9864 px wide, past a GPU's
  texture limit, and it drew as a black rectangle over the whole map.

## 14. Open items

B1–B5 and the café batch are landed: doc 31 §7 counts 0 furniture
placeholders (the last, `floor_tiles`, on 2026-11-18), and the stove strip
and the painted facade are live (§12).

- none (proposed as a fleet ticket by job 10667) §8's Batch 6: the five
  animated fill strips (`Wall_CrystalCave1`, `Wall_SteamCave`,
  `Floor_MagmaCavern2`, `Floor_WaterfallPond`, `Floor_MiracleSea`) are still
  absent from the `objects/` manifest, so each swatch draws its static atlas
  twin (doc 31 §7). Operator work after doc 31 §4 D5's fill-strip exporter.
- #6477 §12's restaurant SFX: the nine kitchen sounds are stand-ins from
  `sound/battle/`; doc 45 owns the swap.
- none (agent proposal, never approved or ticketed) §10's ten accessories
  (`explorer-bandana` … `pearl-string`) and §10.3's two decisions (earned
  accessories, a hand slot). The wardrobe has grown since with other items
  (`chef-toque`, `monocle`, `bow-tie` and more), none of these ten.
