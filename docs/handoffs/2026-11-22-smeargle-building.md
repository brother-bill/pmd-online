# pmd-online: why Smeargle's building looks like Ampharos (2026-11-22)

Owner, 2026-11-22: "smeargle's building in the plaza. Their booth looks like
ampharos or some other pokemon that isn't smeargle, whats the reason for
that, the ticket should investigate that. potentially even change the
building or move it to the north room as another booth."

**Short answer.** The house behind Smeargle's counter IS Ampharos. It was
drawn for Ampharos's Lampkeepers' Guild. The square v4/v5 art export named it
`guild-ampharos`, its counter `counter-lampkeepers` and the lamp beside it
`e-guild-s`. But the station table kept Ampharos's guild desk out on the
crossroads at (476,340), so the house never got its keeper. Smeargle had
stood on that corner's doorstep since 2026-10-12, when it was still a plain
leaf house. On 2026-11-22 (#1699) he was put behind the empty counter as the
look studio. No art was reused, and no shape is shared by accident: a house
built for one keeper got a different one.

Evidence images (composites from the CDN's own files, not game screenshots):
`docs/review/smeargle-building/se-corner-5327-v4-v5.png` (the south-east
corner on the shipped 5327.png, square v4 and square v5, 2x) and
`docs/review/smeargle-building/north-stall-row.png` (the Guild Grounds' stall
row, 2x).

## 1. Which object, where the art came from, and why it reads as Ampharos

### The objects (live `feature/hub-world/square-v5/square-v5.json`, identical to `src/testing/fixtures/square-v5.json` on 2026-11-22)

| Contract entry | Sheet | Placed at | Size | Foot row | Opaque pixels (world) |
|---|---|---|---|---|---|
| object `guild-ampharos` (kind `building`) | `objects/guild-ampharos.png` | (715,367) | 90×106 | 472 | x 716..803, y 368..471 |
| object `counter-lampkeepers` (kind `counter`) | `objects/counter-lampkeepers.png` | (731,483) | 58×22 | 504 | x 732..787, y 484..503 |
| window `guild-ampharos-l` | `windows/guild-ampharos-l.png` | (730,437) | 12×16 | 472 | color `#f8b860`, radius 32 |
| window `guild-ampharos-r` | `windows/guild-ampharos-r.png` | (778,437) | 12×16 | 472 | color `#f8b860`, radius 30 |
| window `guild-ampharos-orb` | `windows/guild-ampharos-orb.png` | (752,368) | 17×17 | 472 | the red ball on the roof, `#ff7a40`, radius 44 |
| lamp `e-guild-s` | `objects/lamp-e-guild-s-824-393.png` | (812,339) | | 388 | the lamp east of the house |
| colliders | | | | | house `[720,440,80,8]`, `[720,448,88,8]`, `[712,456,96,8]`, `[720,464,80,8]`; counter `[728,480,64,24]` |
| ground | `base.png` | | | | the sand lot, x 708..810, y 470..540 |

The house's door is at x 751..769 (outline), y 447..469, centered on x 760,
directly behind the counter's center line. Smeargle stands at (760,479),
facing down (`SQUARE_V5_TOWNSFOLK_SPOTS` in
`src/app/features/town/scenes/hub-world/square-v5-layout.ts`).

### What the art is

The roof is Ampharos's head: yellow, with two black-striped ears, two eyes
and a cream band like its neck. On top, a red orb sits on a striped stalk,
which is Ampharos's tail light, and it is a lit window at night. The ids
say the same thing three times: `guild-ampharos`, `counter-lampkeepers`
(the Lampkeepers' Guild, doc 15 A1-4) and `e-guild-s`. It is a building made
for Ampharos's guild, not a generic house that happens to look like him.

### Where it came from (commits)

| Date | Commit | What happened at the south-east corner |
|---|---|---|
| before 2026-10 | `feature/hub-world/5327.png` (the shipped square, still the fallback) | A plain orange leaf-crowned gourd house, doorway (748,465) (doc 42 §13b's table), no counter in front. No keeper; scenery. |
| 2026-10-12 | `9524d2fce` (#812) | Smeargle added as a plain talkable townsfolk "on the doorstep of the south-east leaf house, beside the clay pot", (752,474), facing left. He never had a building, only a doorstep. |
| 2026-10-22 | `0a3775432` (#1123, square v4 preview) | The operator's v4 export (the "r4 export", produced in `~/pokemon-assets`, doc 42 §13) redraws the corner. Its art already draws the Ampharos house and the counter (`feature/hub-world/square-v4/base.png` + `above.png`, middle panel of the review image). Its station table still says `guild: (476,340)`: the app's own `SQUARE_STATIONS` row, which keeps the guild "by the crossroads" so a new player stumbles into it. |
| 2026-10-23 | `1dab7faa0` (#1127, v5 preview), `c59a2b9d0` (v5 for every player) | v5 cuts the painting into y-sorted objects and names them. The house becomes `guild-ampharos` with its lit orb, the counter `counter-lampkeepers`. Stations unchanged: Ampharos still on the crossroads. The house has no keeper; the counter stands empty. The presence map carries Smeargle's 5327 spot across and nudges him onto free ground at (755,511), in front of that empty counter. |
| 2026-11-21 | owner playtest | "smeargle … is infront of his booth/shop, although maybe he doesn't belong there". It was never his booth. It was the guild's counter with nobody behind it. |
| 2026-11-22 | `3e63545e4` (#1699) | Smeargle moved BEHIND `counter-lampkeepers` as the look studio. Its handoff (`docs/handoffs/square-smeargle-look-studio.md`) records that the export names the house after Ampharos's guild and that "nothing moved it. So the counter is the studio". |
| 2026-11-22 | `22fe87517` (#1713) | Night lighting work. Ampharos's tail light follows Ampharos himself (`SquareGuildLight`) on the crossroads, while the house's orb window still lights up over Smeargle. |

The brief the operator gave the v4 export is not in this repository (art is
made in `~/pokemon-assets`), so the reason the guild was drawn in that
corner is not on record here. The contract's ids are the record.

So, against the brief's three guesses: not reused art and not a shared
shape. It is closest to "a station that changed keeper", except the house
never had its keeper. It was drawn for Ampharos, Ampharos stayed on the
crossroads, and Smeargle was put in front of it.

## 2. Is any other station in the square in a building made for a different keeper?

No other one. Every station on v5, with the building it uses:

| Station | Keeper | Building / booth on v5 | Made for that keeper? |
|---|---|---|---|
| `shop`, `tmshop` | the Kecleon brothers | the walled carpet stall (`yard-*` bands) | Generic stall, no species look. 5327's Kecleon stall. Yes |
| `party` | Chimecho | `house-teal` (leaf gourd house) and its alcove | Generic gourd house, no species look. Keeper changed Munchlax → Chimecho on 2026-09-20, but the house never looked like either. Fine |
| `bank` | Persian | `house-green` + `counter-bank` | Generic gourd house. Fine |
| `team` | Chansey | `house-orange-784-256` + `counter-team` | Generic gourd house. Fine |
| `storage` | Kangaskhan | `storage-body` + `storage-counter` | The creature-shaped storage house 5327.png already drew for the storage. Yes |
| `appraisal` | Xatu | `dome-body` (red dome) + `dome-counter` | 5327's "red appraisal dome", no species look. Fine |
| `wareshop` | Sudowoodo | `stall-back` + `stall-counter` (green awning) | Generic stall. Fine |
| `board` | (notice) | `board` | Fine |
| `guild` | **Ampharos** | **none**: he stands on the crossroads at (476,340), walked through (`swappable`) | **The other half of the same mismatch**: his building is the south-east house, where Smeargle is |
| `gate`, `plot`, `visitor` | | road mouths and a spot | n/a |
| (townsfolk) Smeargle's studio | Smeargle | **`guild-ampharos` + `counter-lampkeepers`** | **No: made for Ampharos's guild** |

The Guild Grounds, for completeness: Electivire's relearner stands at PMDO's
`tutor` stall, whose PMDO placement is a Blaziken, and Kecleon's mega-stone
counter at PMDO's `shop` stall. Both are plain counters with no species
look, so neither reads as another Pokémon's. Voltorb's stone dome
holds Voltorb (`Appraisal_Owner`, townsfolk).

## 3. Options

### (a) A new Smeargle building in the square, in the gourd-house style

Replaces `guild-ampharos` in place: same slot, same counter, same spot for
Smeargle, so his walk-up and `[E]` do not change.

**Art brief (operator):**

- **Sheet** `objects/studio-smeargle.png`, **91×114** (the gourd houses'
  size, `house-teal` / `house-green`), 1 px transparent border (opaque
  89×112), bottom-aligned on the current foot row: placed at **(715,359)**,
  opaque x 716..804, y 360..471, **footY 472**. Taller than the current
  90×106 by 8 rows; the ground above it is grass and nothing else stands
  there (`tuft-194` at (799,421), foot row 426, draws behind it and is
  hidden, which is fine).
- **Footprint**: the body's bottom 32 rows (y 440..471) stay inside x
  712..807, so the four house colliders hold unchanged:
  `[720,440,80,8]`, `[720,448,88,8]`, `[712,456,96,8]`, `[720,464,80,8]`.
  If the base outline comes out different, the export re-cuts those 8-px
  rows to the new outline the same way.
- **Door**: arched, **17×22**, wood x 752..768, y 448..469 (outline at x
  751 and 769), threshold on row 471, centered on **x 760**, the counter's
  center line. It is behind the counter, so nobody enters (no square house
  is entered).
- **Look**: the square's gourd house (cream body in the `#f8f8d0` /
  `#c0b878` family, round lattice windows, dark `#202020` outline, RGB
  channels on multiples of 8, about 35 to 50 colors). The roof is Smeargle's
  identity instead of a leaf crown: a soft beret-shaped dome in Smeargle's
  brown head-cap tone, splashed and dripping with paint over the eave in
  three or four colors (green first, the tail tip's color; then red, blue,
  yellow). **No face, no ears, no eyes**: the building is a painter's studio,
  not a Smeargle mask, and a face is exactly what made this one read as
  Ampharos.
- **Sign**: a hanging sign on a short bracket at the door's east side,
  about 12×20, shaped like Smeargle's curled tail with the brush tip dipped
  in green. Baked into the house sheet.
- **Windows**: two lit windows as separate sheets, `windows/studio-smeargle-l.png`
  and `-r.png`, 12×16, on the same rows as today's (top at y 437), color
  `#f8b860`, radius 30 to 32, `building: 'studio-smeargle'`, footY 472. No
  orb window.
- **Counter re-skin** (optional, same geometry): `objects/counter-studio.png`,
  58×22 at (731,483), footY 504, opaque x 732..787, y 484..503. Paint pots
  and a palette on the top instead of the two plaques.
- **Easel**: its own object so it y-sorts, `objects/easel-studio.png`,
  16×24 (opaque 14×22), kind `prop`, placed at (790,478), **footY 501**,
  collider `[792,494,12,8]`. On the sand at the counter's east end, a
  canvas on it with a splash of the roof's colors. It closes the gap
  between the counter and the lot's east edge, which is ground nobody needs.
- Not baked: Smeargle, shadows, light pools, labels.

**Contract changes**: in the objects, `guild-ampharos` becomes
`studio-smeargle`. In the windows, the three `guild-ampharos-*` go and
`studio-smeargle-l/-r` come in. Add `easel-studio`. Optionally rename
`counter-lampkeepers` to `counter-studio`. The lamp `e-guild-s` keeps its id:
the id seeds when it lights (`lampThreshold` in `lamp-lights.ts`).

**Files touched (build ticket)**: `src/testing/fixtures/square-v5.json` and
`src/testing/square-v5-night.fixture.ts` (refresh from the live contract);
`square-v5-layout.ts` (`SQUARE_V5_TOWNSFOLK_SPOTS`'s object id, only if the
counter is renamed); `square-studio.spec.ts` (it finds `guild-ampharos` and
`counter-lampkeepers` by id); `square-v5-reach.spec.ts` (the counter row);
`docs/design/60-character-bible.md`. **e2e**: none.
`smeargle-studio.spec.ts` asserts Smeargle at (760,479) and the prompt from
(760,504), and both stay. `e2e/fixtures/square-v5/` does not carry these
objects.

**What the player sees**: Smeargle behind a paint-splashed gourd house with a
tail-brush sign and an easel, the same prompt ("Smeargle's Look Studio") and
the same `[E]`. Ampharos's house leaves the square. Ampharos stays on the
crossroads with no building, as on the 5327 square.

### (b) Move Smeargle to the Guild Grounds' stall row (the north road)

The north road leads to the Guild Grounds (`north.json`, painting
`feature/district/north-v3.png`, 912×696, 8 px tiles). Along its south road
stands a row of PMDO stalls: Kecleon's mega-stone stall (`shop`, 248,520),
Electivire's relearner (`tutor`, 360,536), **the swap stall** (`swap`,
472,536) and Voltorb's stone dome (`appraisal`, 588,520). The swap stall is
the empty one. Its townsfolk row says it is "a counter this game does not
have" (`townsfolk.config.ts`).

**Placement**: a new Guild Grounds station `studio` on the map's own `swap`
marker, **(472,536), tile (59,67)**. It is a counter keeper like Electivire:
`behindCounter: { keeperDy: -9, front: { x: 448, y: 528, w: 48, h: 20 } }`,
so he is drawn at y 527, not `swappable`. Measured off the painting: the
counter's outline runs x 448..495, y 528..547, and the obstacle layer
already blocks y 528..544 there (`[368,528,96,16]`, `Swap [464,528,16,16]`,
`[480,528,64,16]`). The swap stall is the tutor stall's twin, 112 px east.
78% of the stall's pixels match; the rest are the tutor's backboard and
props. Spacing: 112 px from the relearner (doc 32 §3 wants 64), 56 px
from the `stall-row` landmark (416,540), 44 px from the `water-jar` (513,552).

**What it displaces**: Sableye (`north:Swap_Owner`, PMDO's swap keeper,
drawn at (472,528)). `ambientNpcPlacements` drops any placement within 24 px
of a station, and he is 8 px from it, so he simply stops being drawn. His
first line ("I used to run a swap stall. … Nobody here wanted to swap.")
fits him standing BESIDE the stall the painter took. So move his placement
in `north.json`'s NPCs layer onto standable road in front of the row (pick
the point with `townsfolk-reach.spec.ts`'s flood; somewhere near (528,568)
is the first candidate). Otherwise mark his row `null` with a `why`.
`GUILD_GROUNDS_POI_TOWNSFOLK` (`stall-row`, `water-jar`) follows whichever
is chosen.

**Booth art brief**: **none is needed to ship.** The stall is painted, with
a plain counter and a sand lot, and a plain stall does not read as anyone
else's. Optional dressing, as Guild Grounds props (`objects/` sheets like
`Picnic_Blanket`, PMDO style on the north painting's palette, `#202020`
outlines, 8 px grid):
- `Studio_Backboard`, 48×16, a stretched canvas splashed in green, red, blue
  and yellow, behind the counter where the tutor stall has its brown board
  (y 512..527, x 448..495).
- `Studio_Easel`, 16×24, on the sand at the counter's west end.
- `Paint_Pots`, 16×8, on the counter top.

**The vacated square building**: recommended, **Ampharos's guild desk moves
behind its own counter**. This needs no pixels: one point in the contract,
`stations.guild` from (476,340) to **(760,479)**, re-exported. It is the
spot Smeargle leaves, and it is ≥96 px from the wareshop and ≥112 px from
the appraisal. Then the house holds the keeper it was drawn for, its orb
window and Ampharos's tail light (`SquareGuildLight`) sit together, and
the crossroads stops being a keeper players walk through. Costs:
`V4_SWAPPABLE` (`square-v4-layout.ts`) and `OPEN_AIR_SQUARE_STATIONS`
(`square-lighting.ts`) drop `guild`. Every scene staged off his station
key needs its staging re-checked: `guild-induction-cutscene.ts`,
`charter-cutscene.ts`, `act3-north-cutscenes.ts` (`GUILD_DESK_STATION`),
`jirachi-week-cutscene.ts` (`JIRACHI_STAGE_CLEARS`). So do their specs,
plus `hub-station-reach.spec.ts`, `square-v5-reach.spec.ts`,
`square-v5-station-lights.spec.ts` and `hub-story-moments.spec.ts`. The
presence map's `guild` anchor moves with it (peers near the guild map to
the new point). The alternative is to leave the counter empty, which
brings back the 2026-11-21 complaint ("not sure what to do with this spot
in the plaza").

**Files touched (Smeargle's move)**: `guild-grounds-stations.ts`
(`NorthStationKey` gains `studio`, and the row); `guild-grounds.scene.ts`
(`openStation('studio')`: the greeting, then `openOwnCard('key', { editLook:
true })`, with `HubWorldScene.visitStudio` lifted into `DistrictScene` so one
copy serves both maps); `square-pois.ts` (Smeargle's row and
`SQUARE_STUDIO_KEY` go, so there is no second Smeargle); `square-v5-layout.ts`
and `square-layout.ts` (`SQUARE_V5_TOWNSFOLK_SPOTS` goes); `hub-world.scene.ts`
(the studio route); `hub-chatter.ts` (cast `studio` moves to the Grounds'
`district-chatter.ts`); `townsfolk.config.ts` and `north.json` (Sableye);
`guild-grounds-pois.ts`; i18n (a north station label, or a neutral rename of
`story.square.studio.prompt`); `60-character-bible.md`. Specs:
`square-studio.spec.ts` and `hub-studio.spec.ts` move to the Grounds;
`district-station-reach.spec.ts`, `townsfolk-reach.spec.ts`,
`district-pois-content.spec.ts` and `townsfolk.config.spec.ts` re-judge.
**e2e**: `smeargle-studio.spec.ts` warps to the Grounds
(`openDistrictStation`) and stands the walker on the road in front of the
counter (about (472,556)) instead of at (760,504). It is not a `@smoke`
test, so the deploy tier does not change.

**What the player sees**: on the Guild Grounds' stall row, a painter between
the move tutor and Voltorb's dome, with "Smeargle's Look Studio" and the same
`[E]`. In the square, Ampharos behind his own counter in his own house, and
an open crossroads.

### (c) Keep the building and dress it

Art: the easel and the counter re-skin from (a), plus a free-standing
tail-brush sign on a post at the lot's west edge, about 12×24 with a
collider. Contract: two or three objects added; files are (a)'s fixture
refresh and specs; e2e none. **What the player sees**: Smeargle with an easel
and paint pots in front of a house that still has Ampharos's face, ears and
lit tail orb. Dressing the counter cannot overrule a face on the roof.
**Not recommended.**

### Recommendation

**(b), with Ampharos moved behind his own counter**, in one build ticket.
Nothing in it needs new art, so it can ship as soon as it is built. Every
building in the square then holds the keeper it was drawn for. Smeargle
gets a booth in a real stall row beside Kecleon and Electivire. The swap
stall stops being a painted counter with nobody behind it, and Ampharos stops
being walked through on the crossroads. The booth dressing is optional and
can follow from the brief above.

**(a) is the alternative** if the owner wants the look studio to stay in the
square every player stands in. It costs the operator one house, two windows
and an easel. Ampharos's house then leaves the art, and the guild stays a
desk on the crossroads.

## What changed in this ticket

| File | Change |
|---|---|
| `docs/handoffs/2026-11-22-smeargle-building.md` | This note |
| `docs/review/smeargle-building/se-corner-5327-v4-v5.png` | The south-east corner on 5327.png, v4 (base + above) and v5 (base + objects in foot-row order), world x 690..829, y 350..544, 2x nearest neighbor, from the CDN's files |
| `docs/review/smeargle-building/north-stall-row.png` | `north-v3.png`, world x 200..659, y 440..579, 2x |
| `docs/design/60-character-bible.md` | Smeargle's and Ampharos's rows now say whose house the studio stands at, and point here |

No game code changed. No wrong label or sign was found in game. The prompt
"Smeargle's Look Studio" names what the counter does, his chatter's "Xatu's
house" is the red dome next door (correct), and every station keeps its own
label. The rest needs art or a layout decision.

## Behavior (decided)

- **Investigation only, no placeholder art**, as the brief says. Moving
  Smeargle to the Grounds or moving Ampharos would need no new art, but each
  is a layout change the brief leaves to the build ticket the operator files
  from this note. So neither was done here.
- **The recommendation pairs (b) with Ampharos's move**, because (b) alone
  leaves the counter empty again, which is the 2026-11-21 complaint.
- **(a)'s house is a studio, not a mask**: no face, ears or eyes, since a
  face is what made this one read as somebody's.

## Verification

- The live contract (`assets.tahatime.com/feature/hub-world/square-v5/square-v5.json`)
  was fetched and compared: its objects, stations and every other key equal
  `src/testing/fixtures/square-v5.json`.
- Sheet sizes and opaque bounds were read from the CDN PNGs. The door, the
  sand lot and the north swap counter were read pixel by pixel. The swap and
  tutor stalls were compared at a 112 px offset.
- `pnpm run lint:spelling`: green after this note.
- Not run: Playwright (fleet job) and the unit suite, since no code changed.
