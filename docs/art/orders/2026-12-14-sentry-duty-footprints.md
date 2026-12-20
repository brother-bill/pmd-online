# Sentry Duty footprint cards: the art order (2026-12-14)

_For doc 87 §5.3 (the guild redesign, `docs/design/87-guild-redesign.md`,
ticket G-7): Sentret's guessing game at the guild gate opens a visitor on
its footprint, the callback to Explorers of Sky's sentry duty, but only for
a species that has an owned footprint card. This is the order for the
operator, who draws with PixelLab or by hand and publishes to the CDN.
Nothing waits on it: the engine is built (`features/town/lib/sentry-duty/`),
`SENTRY_DUTY_FOOTPRINTS` is empty, and until a card is listed there its
species opens on the first text clue._

## What shipped (2026-12-20)

**This order was not drawn.** On 2026-12-20 the owner decided, on a
decision page, to ship the main series' footprints instead: Game Freak's
art from the Bulbagarden Archives, served from our CDN with credits. That
supersedes "What this is not" below (the "never traced" line), the sand
card the operator was to paint, and the written lines as the clue's text.
The sections below stay as the record of what was planned.

- **The files**: `feature/sentry-duty/footprints/<dex4>.png`, 32×32,
  transparent, the print alone in one brown (`#5c3e24`). The sand card is
  drawn by the dialog, not the file: this order's sand and grain
  (`#d9bf8c`, `#c9ab74`), shown at 2× and pixelated beside the
  silhouette, captioned "Footprint" (`sentry-duty-dialog.component.ts`).
- **Where it shows**: beside the silhouette, on the same first text clue.
  The silhouette stays the primary clue, so the footprint is no longer a
  clue of its own that opens a visitor and scores 3; like the silhouette
  it never scores alone, and so it needs no written line. The key
  `story.sentry_duty.clue.footprint` is gone.
- **42 prints**: every species in the tables below except those that
  follow. Each file's credit, with its Bulbagarden Archives file page and
  the games it is from (36 from Brilliant Diamond / Shining Pearl, 6 from
  the Generation V games), is its row in
  `public/asset-attribution/manual.json`; the notice is a row of
  `THIRD_PARTY_NOTICES.md`.
- **7 blank cards, on purpose** (owner: "floating pokemon have no foot
  prints, so it makes sense that its blank"): Woobat, Geodude, Barboach,
  Slugma, Gastly, Zubat and Misdreavus. The dialog shows the bare sand,
  captioned "No footprint", as a clue: the visitor leaves no print. Their
  transparent files are on the CDN too, and never fetched.
- **No card**: Klefki, Fomantis, Cutiefly, Wooloo, Applin, Chespin, Snom,
  Binacle and Sandygast (Generation VI on, where no footprint art exists),
  and Dwebble, whose print was a 3×3 dot. Silhouette only, no empty slot.
- **The table** is `features/town/lib/sentry-duty/sentry-duty-footprints.ts`.
  The 42 keys sit on `PENDING_UPLOAD` (`scripts/assets/asset-refs.ts`)
  until the owner's cdn.upload job 10702 lands; until then a print shows
  no card at all, never the bare sand.

## What this is not

- **Not the main series' footprints.** Those are Game Freak's, cover
  Generations 1 to 5 only, and are not ours to ship (doc 87 §5.3; the
  shipped-art records are `docs/asset-attribution.md`). Do not open a
  footprint sheet or a Pokédex footprint image while drawing, and do not
  use one as a PixelLab reference. Work from the line in the table below and
  the species' body. A paw is a paw, so a card may look like some other
  print by accident; tracing is what is ruled out.
- **Not a picture of the Pokémon.** The card shows only what the visitor
  left in the sand at the gate. No face, no body, no color of its own.

## The card

- **Size**: 32×32 px, one PNG per species, one frame. The Sentry Duty
  dialog's visitor slot is 64×64 CSS px (`.visitor` in
  `sentry-duty-dialog.component.ts`, where the silhouette is drawn), so the
  card is shown at exactly 2×, `image-rendering: pixelated`.
- **Shape**: a square tile of packed sand filling the 32×32, its four corner
  pixels transparent (a 1 px rounded corner), with a 1 px grain-colored
  edge. Everything else is opaque.
- **The print**: inside a 3 px margin (the middle 26×26), pointing up the
  card (the direction of travel is toward the top edge), lit from the top
  left. One foot of a walker, never a pair or a trail of steps. For a
  species that does not walk, the one mark it leaves: a drag, a dent, a
  splash of dust, as its line says.
- **Every print is about the same size on the card.** Size is not a clue
  here (the weight clue is), so a tiny species' print is drawn as large as
  a heavy one's, and no line below says how big a print is.
- **Palette**: these six values and nothing else.

| Role | Value | Where |
|---|---|---|
| Sand | `#d9bf8c` | The card's fill |
| Grain | `#c9ab74` | The 1 px edge, and at most 8 scattered grain pixels, none touching the print |
| Lip | `#f0dfb8` | The sand pushed up around a print: 1 px along its lower-right rim, and frost, pollen or quill specks where a line names them |
| Floor | `#7a5532` | The pressed area of the print |
| Deep | `#47301c` | The deepest points: toe tips, claw points, the heel's back wall, the upper-left inner edge in shadow, and any dot a line calls singed or sooty |
| Clear | transparent | The four corner pixels only |

Contrast, measured: floor on sand 3.7:1 and deep on sand 6.9:1, so the
print clears WCAG 1.4.11's 3:1 against its card; the card's sand against the
dialog's night-blue panel (`--pmd-panel-bg`, `#0b1633`) is 10:1. Floor on
grain is 3.0:1, which is why grain never touches the print. No print carries
a species or type color: in sand a print has none, a color would be a type
clue the text cannot match, and the card then reads the same to a player
with any color vision.

- **File naming**: `feature/sentry-duty/footprints/<dex>.png`, where
  `<dex>` is the National Dex number in four digits, as the table gives it
  (`feature/sentry-duty/footprints/0001.png` for row 1). The engine already
  hands the footprint clue its `dexNo`, and every species in the pool is
  its base form, so the number is enough.
- **License**: CC BY-NC-SA 4.0, like all owned art, and each file is a
  `manual.json` row the operator made, listed in
  `public/asset-attribution/owned-art.json` by `pnpm run emit:owned-art`
  once it is on the CDN.
- **The test that matters**: each card read in the dialog at 64 CSS px on
  the panel, beside its four choice cards, never in an image viewer at 8×.
  Two prints in one row of the table that could be dealt together (the
  wrong choices prefer the same type) must not read as the same print.

## The written line is the clue's text

Doc 87 §5.4: every clue that scores is text, and a footprint scores (3
points on the first try), so each card carries a written description, and
for a player who cannot see the card the description IS the clue. The line
in the table below is that description, in English. So:

- The line describes the card and nothing more. It never names the
  species, its type, its family or where it lives, and it never says how
  big the print is.
- Draw the card to match the line. When the art cannot show something the
  line says, or shows something the line leaves out, change the line in
  this file in the same delivery; the two never disagree.
- The Spanish and Japanese lines are written when the cards are wired, from
  this file's English.

## How the pool was picked

59 species, from the code as it stood on 2026-12-14. Everyone in the pool
has a sprite (`hasSprite`), so every one can stand at the gate, and every
name is the `@pkmn/data` species name the engine's pool carries.

1. **Every starter** a player can be: the 19 of the personality quiz and
   Klefki, the list "Neither, let me choose" opens
   (`CHOOSABLE_STARTER_SPECIES`, `quiz-sitting.ts`). Every player is one of
   them, and the Partner is drawn from `PARTNER_CANDIDATES`, which holds
   all of them but Klefki.
2. **The first six dungeons' regulars.** Act 1's first six dungeons (Tiny
   Woods, Frosty Forest, Mt. Thunder, Mt. Blaze, Western Cave, Buried Relic)
   are on every player's path. From their tables in
   `features/dungeon/config/dungeon-spawn-tables.generated.ts` the pool
   takes the common rows (weight 10 or 5, about a tenth or a twentieth of
   a floor's spawns each, against 1 for a rarity), first those in more
   than one Act 1 or Act 2 table: Wooper is in five, Gastly in four,
   Binacle, Lileep, Golett, Barboach and Woobat in three. All ten of Tiny
   Woods' common rows are in, because every player clears it first, plays its
   one-floor tutorial (Fomantis and Wingull are the tutorial's enemies,
   `TUTORIAL_FLOOR`) and returns to it most. Tiny Woods' boss Bidoof is in:
   no player skips that fight. Western Cave's Purrloin and Murkrow come
   back on the floors of Act 2's story run, the Rascal chase
   (`story-runs.config.ts`). Of Buried Relic's, only Slowpoke and
   Misdreavus.
3. **The tutorial's lost child**, Smeargle (`TUTORIAL_CAST_ID`), whom every
   player finds in the tutorial.
4. **Act 2's most common faces**, few, since Act 2 is later and its tables
   share little: Vibrava (in five Act 2 tables), Hoothoot (Northern Range
   and Foggy Forest), Pachirisu (the largest share of
   Foggy Forest's spawns) and Psyduck (Stormy Sea, and a Partner
   candidate). Machop, also a Partner candidate, came in from Mt. Thunder.

Left out on purpose: the Keepers and other bosses but Bidoof (a legend does
not queue at the gate), the weight-1 rarities, Surrounded Sea's evolved
sea pool, Act 1's dungeons 7 to 10 where they share nothing with earlier
floors, and the Partner candidates outside the starters and the first
dungeons (Meowth, Cubone, Munchlax, Snivy, Tepig, Oshawott, Axew, Fennekin,
Froakie): a player meets one Partner, not all of them. Any of them can be a
second order; the engine needs only a name added to its list.

## The order

Draw in table order: the starters first, then Tiny Woods, and so on. A
partial delivery is useful, since each species goes live on its own.

**Do rows 1, 3 and 52 first** (a paw with claws, a bird's toes, a mark with
no foot), show them in the dialog, and use the three as the style
reference for the rest once they read well there.

### The starters

| # | Species | Dex | The print (its text alternative) |
|---|---|---|---|
| 1 | Bulbasaur | 0001 | A broad, flat pad with three short, pointed claws spread wide across its front edge. |
| 2 | Charmander | 0004 | Three slim toes with sharp claw points on a narrow heel, and a small singed dot just behind it. |
| 3 | Torchic | 0255 | Three thin toes spreading forward from one point, the middle toe longest, and no toe behind. |
| 4 | Squirtle | 0007 | A short, wide sole with three round toe dots, ringed by a damp, darker edge. |
| 5 | Pikachu | 0025 | A small oval with four tiny toe dots in an arc, and a jagged zigzag line dragged past the heel. |
| 6 | Vulpix | 0037 | A slim paw: four small toe pads in a tight arc over a heart-shaped heel pad. |
| 7 | Chikorita | 0152 | A small teardrop-shaped dent, pointed at the front, with no toes at all. |
| 8 | Cyndaquil | 0155 | A small paw with four short toes pressed close together, and a fine scatter of soot specks behind it. |
| 9 | Totodile | 0158 | A broad foot with three thick toes splayed wide, each tipped with a short claw, over a heavy heel. |
| 10 | Eevee | 0133 | A small round paw with three toe pads, its outline soft and blurred as if brushed by fur. |
| 11 | Treecko | 0252 | Three long, thin toes fanned out wide, each ending in a round pad. |
| 12 | Mudkip | 0258 | A small rounded paw with three tiny toes, and a fan-shaped sweep dragged out behind it. |
| 13 | Skitty | 0300 | A small round paw with four pads spread wide over a round heel, and a curly tail mark beside it. |
| 14 | Turtwig | 0387 | A thick, round stump pressed deep, with no toes, and a few flecks of soil around its rim. |
| 15 | Chimchar | 0390 | A hand-like print: four short toes in a row and a thumb set apart at the side. |
| 16 | Piplup | 0393 | A flat, webbed print with three blunt toes turned outward, and a wide belly-slide smear behind it. |
| 17 | Shinx | 0403 | A wide paw with four toe pads, a crackle of fine branching lines spreading from its rim. |
| 18 | Riolu | 0447 | A light, toe-only print: three oval pads close together, the heel barely touching the sand. |
| 19 | Phanpy | 0231 | A broad round pad with four flat nail marks scalloping its front edge. |
| 20 | Klefki | 0707 | No foot at all: a ring dragged in a curve, with a few small notched outlines pressed beside it. |

### Tiny Woods, the tutorial's lost child, and Tiny Woods' boss

| # | Species | Dex | The print (its text alternative) |
|---|---|---|---|
| 21 | Bidoof | 0399 | A short, wide paw with four stubby, evenly spaced toes over a broad heel. |
| 22 | Smeargle | 0235 | A rounded foot with no toes, and one long, curling brush stroke swept across the sand beside it. |
| 23 | Fomantis | 0753 | Two narrow leaf-shaped dents side by side, each pointed at both ends. |
| 24 | Wingull | 0278 | Three toes fanned forward with smooth webbing filled in between them. |
| 25 | Wurmple | 0265 | No feet: a wavy crawl line lined with paired tiny dots, ending in a small forked mark. |
| 26 | Cutiefly | 0742 | Almost nothing: a ring of fine dust specks blown outward, as if by fast-beating wings. |
| 27 | Wooloo | 0831 | Four tiny hoof dots in a square, almost hidden under a soft, round smudge of pressed fluff. |
| 28 | Pansage | 0511 | A long, narrow, hand-like foot with five slender toes spread in a fan. |
| 29 | Applin | 0840 | No feet: a single round dent with a short stem-shaped nick at its top. |
| 30 | Chespin | 0650 | A sturdy foot with three rounded toes, and a few sharp prick marks scattered around it. |
| 31 | Archen | 0566 | Three clawed toes forward and one hooked toe behind, pressed hard at the claw tips. |
| 32 | Whismur | 0293 | A plain oval sole with two small round toes, and rings rippling out around it. |

### Frosty Forest

| # | Species | Dex | The print (its text alternative) |
|---|---|---|---|
| 33 | Starly | 0396 | A hair-thin perching print: three toes forward and one behind, and nothing else. |
| 34 | Dwebble | 0557 | A cluster of sharp pinpoint stabs from many pointed legs, around a rough square dent. |
| 35 | Snom | 0872 | A short, smooth crawl groove with a crust of tiny frost crystals along both edges. |
| 36 | Deerling | 0585 | A hoof split in two: two pointed halves side by side, like a split heart. |
| 37 | Woobat | 0527 | No foot: one small heart-shaped stamp, where something round and fuzzy bumped the sand. |

### Mt. Thunder

| # | Species | Dex | The print (its text alternative) |
|---|---|---|---|
| 38 | Wooper | 0194 | A smooth, toeless oval smeared long by a slick, wet slide. |
| 39 | Meditite | 0307 | A small, neat oval sole with no toes, beside a round dent where it sat cross-legged. |
| 40 | Binacle | 0688 | Five short finger marks spread in a fan, set in a rough, stony crust. |
| 41 | Lileep | 0345 | No feet: a round base with stubby root marks spreading out on every side, like a star. |
| 42 | Golett | 0622 | A flat, perfectly round sole pressed deep, its edge sharp, with one straight seam across it. |
| 43 | Geodude | 0074 | No feet: two fist prints side by side, each with four round knuckle dents. |
| 44 | Machop | 0066 | A bare, human-like foot: a long sole, a firm heel and five short toes in a row. |

### Mt. Blaze

| # | Species | Dex | The print (its text alternative) |
|---|---|---|---|
| 45 | Timburr | 0532 | A human-like foot with three stubby toes, beside a long, straight groove where a beam was set down. |
| 46 | Barboach | 0339 | No feet: a wriggling S-shaped slide, with two long whisker lines trailing from its front. |
| 47 | Numel | 0322 | A blunt, flat foot with two wide toenails side by side, pressed shallow. |
| 48 | Slugma | 0218 | No feet: a wide, glossy trail that dried into a cracked, bubbled crust. |

### Western Cave

| # | Species | Dex | The print (its text alternative) |
|---|---|---|---|
| 49 | Gastly | 0092 | No print: a soft ring of wispy swirls brushed into the sand, with an empty middle. |
| 50 | Murkrow | 0198 | Three toes forward and one behind, with a long tail-feather sweep dragged out behind. |
| 51 | Purrloin | 0509 | A paw with four toe pads, and long curved claw scratches drawn across the sand in front. |
| 52 | Zubat | 0041 | No print: two faint, sharp wingtip scrapes in a V, where something swooped low. |
| 53 | Sandygast | 0769 | No print: sand heaped into a small mound, with a little spade-shaped dent beside it. |

### Buried Relic

| # | Species | Dex | The print (its text alternative) |
|---|---|---|---|
| 54 | Slowpoke | 0079 | A thick, round foot with three faint toe dots, pressed deep and damp from standing still. |
| 55 | Misdreavus | 0200 | No print: a curve of small round bead dents, like a dropped necklace. |

### Act 2

| # | Species | Dex | The print (its text alternative) |
|---|---|---|---|
| 56 | Vibrava | 0329 | Six fine needle marks in two rows, inside a faint fan of wind-swept sand. |
| 57 | Hoothoot | 0163 | A single foot with two toes forward and two behind, as if it stood on one leg. |
| 58 | Pachirisu | 0417 | A tiny paw with four long, thin toes, and a wide, fluffy brush mark swept beside it. |
| 59 | Psyduck | 0054 | A flat, webbed print with three wide, rounded toes, the whole foot turned inward. |

Prints that share a type and could be dealt together, and what keeps each
pair apart: the webbed feet (Piplup turned out with a belly slide, Psyduck
turned in, Wingull fanned and narrow, Mudkip a paw with a fan sweep); the
paws with four pads (Vulpix's heart-shaped heel, Skitty's tail curl,
Shinx's crackle, Purrloin's scratches, Bidoof's stubby toes); the birds
(Torchic has no back toe, Archen hooked claws, Starly nothing else, Murkrow
a tail sweep, Hoothoot two and two); the marks with no foot (Gastly a
swirl ring, Misdreavus beads, Zubat a V, Woobat a heart, Sandygast a
mound, Klefki a dragged ring). Keep those differences in the drawing.

## Wiring, once cards are published

1. Upload each card under `feature/sentry-duty/footprints/`, then refresh
   the CDN key list with `pnpm run audit:asset-refs -- --write`, so
   `scripts/assets/cdn-keys.json` holds the keys before code names them
   (`asset-refs.spec.ts` fails a key the list does not hold).
2. Add each file to `manual.json` with its source (PixelLab or by hand, the
   date), run `pnpm run emit:owned-art` for `owned-art.json`, and add a row
   to the operator-made art table in `docs/asset-attribution.md` naming this
   file.
3. Then the wiring ticket, doc 87 §5.3's next step after G-7. Its shape, so
   the art and the text land together:
   - Add each published species to `SENTRY_DUTY_FOOTPRINTS`
     (`features/town/lib/sentry-duty/sentry-duty-footprints.ts`). A species
     whose card is not published stays off it and opens on its type clue.
   - The footprint clue's line ("Its footprint is at the gate.",
     `story.sentry_duty.clue.footprint`) carries the species' description
     from this table: one key a species, in en, es and ja, built from the
     species' id and registered as a family in `src/app/i18n-keys.spec.ts`,
     then `pnpm run i18n:state`.
   - The dialog shows the card in the visitor slot while the footprint is
     the newest clue. The slot stays `aria-hidden` and the image `alt=""`,
     because the description is already the clue's text in the list.

Credit: original art made for this game (PixelLab or by hand), recorded in
`docs/asset-attribution.md` and `owned-art.json` when it lands.
