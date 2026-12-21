# Guild emblem parts: the art order (2026-12-14)

_For doc 87, the guild redesign (`docs/design/87-guild-redesign.md`, ticket
#6144), §6.2 and §7, its ticket G-11. That doc was written on fleet job
8977's branch and is not on `main` on 2026-12-14. The emblem code on `main`
cites it as "doc 87 §6". A player guild's emblem is built from parts and
never uploaded: a guild picks a shape, a symbol and two colors, and every
client draws those parts from its own art (`GuildEmblemSchema` in
`@singularity/pmd-contracts`, `libs/pmd-shared/pmd-contracts/src/guilds.ts`).
This is the order for the operator, who draws with PixelLab and publishes to
the CDN. Nothing in the game waits on it: until the strips are on the CDN,
every emblem draws the vector stand-in in
`src/app/features/town/config/guild-emblem-art.ts`, which
`GuildEmblemComponent` already renders on the Guild Roll, the founding form
and the player card._

**Status (2026-12-21): drawn, approved and wired.** The owner approved the
operator's redrawn parts ("this looks better") with one fix: a symbol did
not sit at the visual middle of the star frame. The four strips are on the
CDN under the names below, and the game draws them (wiring steps 1 to 6,
below). The fix is the symbol offset table under "How the parts layer".

## The style

- **Parts, not pictures**: 8 frame shapes and 12 symbols, each drawn at
  **two sizes, 24×24 and 64×64**. The 24 px cells are drawn again by hand
  at 24, never scaled down from 64. A symbol that has detail at 64 (the
  lantern's rays, the compass's ticks) loses it at 24 rather than turning
  to mush.
- **Four PNG strips**, transparent, one frame per cell, laid left to right
  with no gap, in the contract's order (`GUILD_EMBLEM_SHAPES` and
  `GUILD_EMBLEM_SYMBOLS`), so a part's cell index is its position in that
  list:

  | Strip | Cells | Size |
  |---|---|---|
  | `ui/guild-emblem-shapes-24.png` | 8 | 192×24 |
  | `ui/guild-emblem-shapes-64.png` | 8 | 512×64 |
  | `ui/guild-emblem-symbols-24.png` | 12 | 288×24 |
  | `ui/guild-emblem-symbols-64.png` | 12 | 768×64 |

- **No hue in the art.** Every pixel is one of exactly five values, or
  fully transparent (no partial alpha, no anti-aliasing):

  | Pixel | Value | Drawn as |
  |---|---|---|
  | Light key | `#c0c0c0` | The slot's light step |
  | Base key | `#808080` | The slot's color |
  | Shade key | `#505050` | The slot's shade step |
  | Outline | `#141b2d` | Itself (`GUILD_EMBLEM_OUTLINE`, the stand-in's outline) |
  | Rim | `#f4efdd` | Itself (the palette's ivory) |

  The three keys are the part's body. The client swaps them for a ramp
  built from the part's color: the shape's from the emblem's `primary`, the
  symbol's from its `secondary`. That is what makes one strip serve every
  color: the art is recolored from two color tokens, never redrawn per
  color. At 24 px a part may use the base key and one of the other two;
  three steps do not fit in a 24 px body.
- **Every part has a two-pixel edge**: the dark outline directly around the
  body, and the light rim one pixel outside the outline. Why both is under
  "The color pair and its contrast check" below; in short, a dark-only edge
  vanishes on the game's dark panels and on a navy, crimson, violet or
  slate body.
- **Style reference**: `ui/type-icons.png`, the 18 type icons made with
  PixelLab for this game on 2026-11-04, and the move and bag marks ordered
  on 2026-12-04 (`2026-12-04-bag-and-move-icons.md`). Same outline weight,
  same shading direction (light from the top left), the same read on the
  HUD's night-blue panel (`#0b1633`) and the dialog navy (`#101830`).
- **Original designs**, not the Mystery Dungeon games' guild or rescue team
  insignia, not a real-world heraldic charge copied from a source, and no
  letters or numerals (the tag is text beside the emblem, in the player's
  language).
- **The test that matters**: each composed emblem read at game scale on the
  panel, beside the guild's name and tag, in a Guild Roll row (24 px art)
  and on a guild's card (64 px art), never in an image viewer at 8×.

## How the parts layer

An emblem is exactly two layers, both at the same origin, both the same
cell size, nothing else:

1. **The shape cell**, its keys drawn in the `primary` ramp.
2. **The symbol cell** on top, its keys drawn in the `secondary` ramp.

No scaling between layers and no third layer (no border, ribbon or text).
The symbol's own rim is drawn over the shape's body on purpose: it is what
separates a dark symbol from a dark field.

**The symbol offset (owner 2026-12-21).** A frame whose visual middle is
not the square's carries its symbol there: the star's two legs pull its
middle down, the shield's and the pennant's points pull theirs up. The
symbol cell is drawn shifted down by this many px of the art's own size
(negative is up), the value for each cell size set by hand, as the art is:

| Frame | 64 px cell | 24 px cell |
|---|---|---|
| `shield` | -1 | 0 |
| `circle` | 0 | 0 |
| `diamond` | 0 | 0 |
| `hexagon` | 0 | 0 |
| `star` | 3 | 1 |
| `pennant` | -4 | -1 |
| `crest` | 0 | 0 |
| `lantern` | 1 | 0 |

It is one table in the code, `GUILD_EMBLEM_SYMBOL_OFFSETS` in
`guild-emblem-art.ts`, and the vector stand-in takes the 64 px column on
its own 64 box. `guild-emblem-art.spec.ts` composes all 96 pairs from the
fixture strips at both sizes and fails if any symbol pixel (its outline and
rim included) lands off its frame's body keys. None does at either size.
Without the table the wing overhangs the star's body at 64 px, which the
spec also holds.

Two safe areas make every symbol fit every shape:

| Cell | The shape (outline and rim included) | The symbol (outline and rim included) |
|---|---|---|
| 64×64 | Inside x 1 to 62, y 1 to 62 (a one-pixel transparent margin) | Inside the centered 36×36, x and y 14 to 49 |
| 24×24 | Inside x 0 to 23 (the rim may touch the cell's edge) | Inside the centered 14×14, x and y 5 to 18 |

**Each shape's body, inside its outline, covers the whole symbol safe
area**, so no symbol ever overhangs a shape's edge or sits on transparency.
The star shape is the tight one: its arms are thick enough that its center
pentagon covers the safe area, and the operator checks it by composing the
star with the sun symbol (the widest one).

## The color pair and its contrast check

**The two colors.** `primary` (the shape) and `secondary` (the symbol) are
each one of the contract's 12 swatches (`GUILD_EMBLEM_COLORS`: gold, amber,
ember, crimson, rose, violet, navy, sky, teal, meadow, slate, ivory). The
values are `GUILD_EMBLEM_COLOR_FILLS` today. Wiring step 3 makes them CSS
tokens beside `--pmd-gold`, and the `gold` swatch becomes `--pmd-gold`
itself (`#ffd76a`, the same gold as `game.ring.color` in
`src/brand.config.json`). The contract allows the same swatch in both slots.

**The ramp.** Base is the token; light is the token mixed 40% toward white;
shade is the token mixed 35% toward the outline `#141b2d`. Contrast is
checked on the base, the color a player picks.

**The check.** WCAG 2.2's contrast ratio, (L1 + 0.05) / (L2 + 0.05) on
relative luminance, against WCAG 1.4.11's 3:1 for graphical objects. The
emblem is never the only thing that says whose guild it is (the name and
tag sit beside it, and its accessible name spells the parts out, "Emblem: a
gold beacon on a navy circle"), so it is held to 3:1 so it reads, not
because 1.4.11 strictly requires it here. Three things are checked:

1. **The emblem against the panel.** Every shape's rim (`#f4efdd`) is
   15.3:1 on the dialog navy `#101830`, 16.0:1 on `#0b1422` and 18.2:1 on
   black. A swatch alone would not do it: navy is 1.6:1 on `#101830`,
   crimson 2.7:1, slate 2.97:1, and the outline itself 1.0:1.
2. **Each part's edge against any body.** For every swatch, either the
   outline or the rim reaches 3:1 against it. The weakest is ember at
   4.7:1 (outline). That is what the two-pixel edge buys: the symbol stays
   a readable line drawing on every shape, in every pair, even the same
   color twice.
3. **The pair itself, `primary` against `secondary`.** At 3:1 or more the
   symbol reads as a filled area, not only as a line. With today's
   swatches 16 of the 66 distinct pairs pass: gold with crimson, violet,
   navy or slate; amber with crimson or navy; ember with navy or ivory;
   crimson with ivory; rose with navy; violet with ivory; navy with sky,
   teal, meadow or ivory; slate with ivory. `--pmd-gold` in place of
   today's `#f2c14e` passes with the same four.

**Behavior (decided).** A pair under 3:1 stays allowed: the contract and
api-time accept any pair, and check 2 keeps it legible. The founding
form's preview says it in words, a line under the picture ("These two
colors are close; the symbol shows as an outline"), never a refusal and
never color alone. The alternative, refusing low pairs, would put a rule in
the client that api-time does not hold.

## The order

### Shapes (the frame, `primary`)

| # | Cell | Shape | What to draw |
|---|---|---|---|
| 1 | 0 | `shield` | A heater shield: a flat top with rounded shoulders, sides curving to a point at the bottom, a light-key bevel down its left edge |
| 2 | 1 | `circle` | A ring: a raised band of light and base keys around a flat base-key field, a one-pixel shade line where band meets field. The Lampkeepers' frame |
| 3 | 2 | `diamond` | A square on its point, slightly taller than wide, a light facet top left and a shade facet bottom right |
| 4 | 3 | `hexagon` | A hexagon with points top and bottom, like a cut nut, a light-key top face line |
| 5 | 4 | `star` | A five-pointed star with thick, blunt arms, its center pentagon covering the symbol safe area |
| 6 | 5 | `pennant` | A hanging banner: a square-shouldered top bar (two pixels of the shade key under it at 64), the cloth tapering to one point at the bottom |
| 7 | 6 | `crest` | A shield whose top edge rises in three soft peaks, the middle one tallest |
| 8 | 7 | `lantern` | A lantern's frame seen flat: an octagonal body, a short cap on top with a ring, a short foot below, two vertical frame bars as shade-key lines |

### Symbols (the charge, `secondary`)

| # | Cell | Symbol | What to draw |
|---|---|---|---|
| 9 | 0 | `beacon` | A hand lantern: a cap with a small ring handle, a glass body whose window is the light key (lit from inside), a flat base. At 64, two short light-key rays each side of the glass; none at 24 |
| 10 | 1 | `flame` | A single upright flame with one curl to the right, the light key at its heart |
| 11 | 2 | `leaf` | One leaf leaning right, a shade-key midrib, the stem at the bottom left |
| 12 | 3 | `drop` | A water drop, point up, a light-key glint on its left shoulder |
| 13 | 4 | `bolt` | A lightning bolt with two bends, top right to bottom left |
| 14 | 5 | `star` | A small five-pointed star, sharper and thinner than the star shape, so the two read apart when a guild picks both |
| 15 | 6 | `moon` | A crescent opening to the right, its horns level |
| 16 | 7 | `sun` | A round disc with eight short rays (four at 24) |
| 17 | 8 | `wing` | One feathered wing rising to the right, three feather steps on its lower edge |
| 18 | 9 | `paw` | A paw print: one round pad and four toe pads above it, a generic animal paw, no Pokémon's footprint |
| 19 | 10 | `gem` | A cut gem seen from the side: a flat table on top, two light facets, a point at the bottom |
| 20 | 11 | `compass` | A four-pointed compass star, the north point in the light key; at 64, a one-pixel shade ring behind it |

**Draw first**: the `circle` shape and the `beacon` symbol at both sizes,
then compose the Lampkeepers' mark (below) and read it on the panel before
drawing the other 18 parts. It is the kit's first emblem and the one that
proves the keys, the edge and the safe areas work.

## The Lampkeepers' mark

The first emblem built from the kit: **a lit lantern in a ring**, the story
guild's own.

| Field | Value |
|---|---|
| `shape` | `circle` (the ring) |
| `symbol` | `beacon` (the lantern, its window lit) |
| `primary` | `navy` |
| `secondary` | `gold`, drawn as `--pmd-gold` |

The pair is 8.2:1 (`--pmd-gold` `#ffd76a` on navy `#1f3a68`), above all three
checks. It is data, not a fifth strip: no pixel is drawn for it beyond the
two parts.

**Behavior (decided).** A player guild may pick the same four parts. The
contract has no reserved emblem, and a reserved one would be a contract and
api-time change for something the name and tag beside every emblem already
settle; the story guild is always written out in full as "the Lampkeepers'
Guild". The founding form's default (`DEFAULT_GUILD_EMBLEM`) stays a gold
beacon on a navy *shield*, so nobody gets the Lampkeepers' mark without
choosing it.

## Wiring, once the strips are published

Steps 1 to 6 were built on 2026-12-21. Where the build differs from the
words below, it says so in that step.

1. Upload the four strips, then refresh the CDN key list with
   `pnpm run audit:asset-refs -- --write`, so `scripts/assets/cdn-keys.json`
   holds the new `ui/` keys. The code names a key only after that:
   `asset-refs.spec.ts` fails a static key the list does not hold.
2. One loader for the four strips on the `TypeIconSheetService` pattern
   (`shared/components/type-icon/`): one image per strip per app, a `ready`
   signal, the cell by index. It swaps the three keys for the color's ramp
   on a canvas and caches each (part, size, color) it has drawn. The
   vector stand-in in `guild-emblem-art.ts` stays the drawing until
   `ready`, and for good when a strip never loads. The 24 px art draws
   below a 48 CSS px box and the 64 px art from 48 up (today: the roll row
   and the picker tiles take 24, the preview and the card take 64), nearest
   neighbor (`image-rendering: pixelated`). Built as
   `GuildEmblemSheetService` (`ui/guild-emblem/`): the emblem stays the
   same `svg` with the same accessible name in both drawings, the art as
   two `image` layers, and its box is measured with a `ResizeObserver`. A
   canvas that cannot be read back keeps the vector drawing too.
3. The 12 swatches become CSS tokens, `--pmd-emblem-<id>` in
   `src/styles.scss` beside `--pmd-gold`, with
   `--pmd-emblem-gold: var(--pmd-gold)`. The canvas cannot read a CSS
   variable, so `GUILD_EMBLEM_COLOR_FILLS` stays their mirror, and
   `ui-colours.config.spec.ts` holds the two equal, as it does the status
   accents.
4. A spec beside `guild-emblem-art.ts` pins the three checks: the rim at
   3:1 or more on each of the brand config's `game.backdrops`, every swatch
   at 3:1 or more against the outline or the rim, and the list of pairs at
   3:1 (16 today), so a swatch edit that moves the list fails until the
   list is updated on purpose. It also reads each strip's pixels in its
   fixture and fails a value outside the five and transparency. The
   fixtures are the four CDN files, byte for byte, in
   `src/testing/fixtures/guild-emblem/`; a strip redrawn on the CDN is
   copied there again.
5. The founding form's low-pair line (above), with its key in en, es and ja
   and `pnpm run i18n:state`.
6. `LAMPKEEPERS_EMBLEM` beside `DEFAULT_GUILD_EMBLEM` in
   `guild-roll.model.ts`, drawn in the Guild Roll dialog's heading in the
   hall; its accessible name is "the Lampkeepers' Guild", not its parts
   (`story.guild_roll.lampkeepers-emblem`, inside the heading, so the
   heading reads "The Lampkeepers' Guild Guild Roll").
7. Nothing else moves: an emblem is decoration beside words, so no existing label,
   key or spec of the roll or the player card changes when the art arrives.

Credit: original art made with PixelLab for this game, recorded in
`docs/asset-attribution.md` when it lands.
