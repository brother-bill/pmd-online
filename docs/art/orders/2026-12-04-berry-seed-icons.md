# Berry and seed bag icons: the audit and the art order (2026-12-04)

_From phearow's list, "Fix Item Icons (Berries and Seeds)". The owner asked
(2026-12-04) for the berry and seed icons to be audited against the registry
and the bad ones listed. This is that list, and the order for the operator,
who draws with PixelLab and publishes to the CDN. The audit is pinned by
`src/app/shared/config/berry-seed-icons.spec.ts`, which numbers its rows the
way this file does._

## How it was audited

- **The registry**: every `berry` and `seed` row of `item-registry.ts`, 9
  berries and 17 seeds. None has `objects/` art ahead of its `item/` sprite
  in `itemIconChain`, so the bag, the shops, the trade screens and the
  dungeon floor (`floor-item-art.ts`) all draw the one sprite below.
- **The art that exists**: PMDODump's `RawAsset/Item`, the 287 sprites the
  CDN's `item/` prefix mirrors. It has 35 berry sprites, 7 seed sprites (one
  shape in seven colors) and 5 herb sprites. Every sprite a berry or seed
  row names loads from the CDN (HEAD 200, 2026-12-04), so nothing is
  missing outright. The problem is what is drawn.
- **PMDO's own choices**: the `Sprite` field of `DumpAsset/Data/Item/*.json`.
  PMDO draws no sprite for Pecha, Cheri, Chesto, Rawst or Aspear (an empty
  `Sprite`). It has no Stun, Heal, Eyedrop, Totter, Violent, Quick, Life or
  Max Reviver Seed at all, and it gives Sleep, Doom, Blinker and Vile the
  same dark-blue seed.
- **Looked at**: all 47 berry, seed and herb sprites side by side at 8×.

## The verdicts

**Own (11, no change):** Oran, Sitrus, Lum and Leppa Berry wear the sprite
of their own name. Reviver (yellow), Blast (red), Sleep (dark blue), Warp
(green) and Joy (white) Seed wear PMDO's own sprite. Stun (brown) and Heal
(blue) Seed are not in PMDO, but nothing else on the shelf wears theirs.

**Bad (15):** rows 1 to 5 are done. The operator made the five berries with
PixelLab (style ref `Berry_Oran`, the look approved by the owner) and published
them on 2026-12-07, and the registry wears them the same day. Row 15, the
Life Seed, is made and waits on its upload (2026-12-24, below). Rows 6 to 14
are still open.

**2026-12-09, rows 11 to 15 off the herbs** (owner: Totter and Violent Seed
drew as leaves; a seed must look like a seed, like the Reviver Seed). Until
their own recolors land, the five seeds that wore a `Herb_*` leaf wear the
dump's seed sprite in a color another seed already has, so they are now
"shared", not "herb". The herbs use the seed sprites' own palettes, so each
keeps its herb's color where that is not a problem: Totter red, Quick green,
Life blue. Vile takes PMDO's own sprite for it, the dark-blue seed. Violent
takes red, because its yellow herb would have made it the Reviver Seed's
exact picture. `berry-seed-icons.spec.ts` now also fails on any seed that is
not wearing a `Seed_*` sprite.

| # | Item | Wears today | What is wrong |
|---|---|---|---|
| 1 | Pecha Berry | `Berry_Payapa` | Stand-in: no Pecha sprite exists, so it wears Payapa's (pink) |
| 2 | Cheri Berry | `Berry_Chople` | Stand-in: Chople's red chunk |
| 3 | Chesto Berry | `Berry_Ganlon` | Stand-in: Ganlon's purple |
| 4 | Rawst Berry | `Berry_Rindo` | Stand-in: Rindo's green pod |
| 5 | Aspear Berry | `Berry_Charti` | Stand-in: Charti's yellow |
| 6 | Doom Seed | `Seed_DarkBlue` | Shared: the same picture as the Sleep Seed (PMDO does the same) |
| 7 | Blinker Seed | `Seed_DarkBlue` | Shared: Sleep's too, so three seeds in one bag look identical |
| 8 | Eyedrop Seed | `Seed_Blue` | Shared: the same picture as the Heal Seed |
| 9 | Golden Seed | `Seed_Yellow` | Shared: the same picture as the Reviver Seed (PMDO does the same) |
| 10 | Max Reviver Seed | `Seed_White` | Shared: the same picture as the Joy Seed |
| 11 | Totter Seed | `Seed_Red` | Shared with the Blast Seed (wore `Herb_Red`, a leaf, PMDO's Power Herb, until 2026-12-09) |
| 12 | Violent Seed | `Seed_Red` | Shared with the Blast and Totter Seed (wore `Herb_Yellow`, a leaf, until 2026-12-09) |
| 13 | Vile Seed | `Seed_DarkBlue` | Shared: PMDO's own sprite for it, also the Sleep, Doom and Blinker Seed's (wore `Herb_White`, PMDO's White Herb, until 2026-12-09) |
| 14 | Quick Seed | `Seed_Green` | Shared with the Warp Seed (wore `Herb_Green`, a leaf, until 2026-12-09) |
| 15 | Life Seed | `Seed_Blue` | Shared with the Heal and Eyedrop Seed (wore `Herb_Blue`, PMDO's Mental Herb, until 2026-12-09) |

None of the 15 can be fixed from the sprites the CDN has. The dump draws no
sprite for the five berries, and all seven seed colors and all five herbs
are already worn by a seed. Swapping rows around only moves a duplicate
from one seed to another. Each one needs a new 16×16 icon.

## The order

- **Size**: 16×16, transparent, one frame, the outline weight and shading of
  the dump's item sprites. Published as `item/<Id>.None.png`.
- **Berries**: drawn fresh in the dump's berry style (style ref
  `item/Berry_Oran.None.png`). The shape is the main-series berry's.
- **Seeds**: a recolor of the dump's seed shape (style ref
  `item/Seed_Red.None.png`; all seven share it). That is how PMD tells seeds
  apart, so a recolor is the right fidelity, and the cheapest of doc 31
  §3's sources. The colors are proposals. The one rule is that all 18 seeds
  read apart from each other at game scale, judged in the F3 Asset gallery
  and a bag cell, never in an image viewer.

| # | Id | Style ref | What to draw |
|---|---|---|---|
| 1 | `item/Berry_Pecha.None.png` | `Berry_Oran` | **Published 2026-12-07.** A soft pink, heart-shaped berry with two small green leaves at the top |
| 2 | `item/Berry_Cheri.None.png` | `Berry_Oran` | **Published 2026-12-07.** Two small round red berries hanging from one forked green stem |
| 3 | `item/Berry_Chesto.None.png` | `Berry_Oran` | **Published 2026-12-07.** A hard, round, dark blue-purple berry with a short green leaf cap |
| 4 | `item/Berry_Rawst.None.png` | `Berry_Oran` | **Published 2026-12-07.** A pale teal-green berry with long, curling leaves flaring from its top |
| 5 | `item/Berry_Aspear.None.png` | `Berry_Oran` | **Published 2026-12-07.** A yellow, pear-shaped berry with a hard skin and a short stem |
| 6 | `item/Seed_Doom.None.png` | `Seed_Red` | The seed in charcoal black with a dull purple shine |
| 7 | `item/Seed_Blinker.None.png` | `Seed_Red` | The seed in pale gray |
| 8 | `item/Seed_Eyedrop.None.png` | `Seed_Red` | The seed in bright cyan, clearly lighter than `Seed_Blue` |
| 9 | `item/Seed_Golden.None.png` | `Seed_Yellow` | The seed in rich gold with two white sparkle pixels, brighter than the Reviver's yellow |
| 10 | `item/Seed_MaxReviver.None.png` | `Seed_Yellow` | The seed in orange-amber with a white highlight |
| 11 | `item/Seed_Totter.None.png` | `Seed_Red` | The seed in pastel pink |
| 12 | `item/Seed_Violent.None.png` | `Seed_Red` | A new color to choose: this order said deep magenta, which is too close to the Life Seed's rose |
| 13 | `item/Seed_Vile.None.png` | `Seed_Red` | The seed in purple |
| 14 | `item/Seed_Quick.None.png` | `Seed_Red` | The seed in lime green, clearly yellower than `Seed_Green` |
| 15 | `item/Seed_Life.None.png` | `Seed_Blue` | **Made 2026-12-24, waiting on the upload.** The seed in rose (this order first said teal) |
| 16 | `item/Seed_Plain.None.png` | `Seed_Red` | The seed in a dull, washed-out beige, plainer than `Seed_Brown` (added 2026-12-15 with the Plain Seed, doc 06 §3.12) |

The lookalike berries and seeds (the Oren Berry, Dough Seed, Reviser Seed
and Via Seed, doc 06 §3.12) are not ordered: each wears its counterpart's
sprite on purpose, and `berry-seed-icons.spec.ts` audits them as `disguise`.

Credit: the berries and the recolors derive from PMDODump's item sprites,
so each lands with the same attribution as the sprite it was drawn from
(`docs/asset-attribution.md`).

## Row 15, the Life Seed: rose (2026-12-24)

![The Life Seed today, in pink and in three recolors, at 1x, at 3x and in the bag](../../design/previews/life-seed/sheet.png)

**The owner picked D, the rose** (2026-12-24). The file is
`docs/art/life-seed/cdn/item/Seed_Life.None.png`, and it goes to the CDN as
`item/Seed_Life.None.png`. The registry row names it as the Life Seed's
`icon`, ahead of its `texture`, so the bag, the shops and the floor show the
blue seed until the file is there. The static item pages, which cannot fall
back, pass over a key on `PENDING_UPLOAD`. After the upload, take the key off
that list and run `pnpm run audit:asset-refs -- --write`.

What the sheet weighed:

- **Explorers of Sky has no picture of its own for it.** Its item table
  gives the Life Seed item sprite 14 in palette 13, the look 26 of the 28
  items drawn as a seed share. Only the Golden Seed (palette 3) and the
  Cherubi Seed (palette 4) differ.
- **A, pink** is the one unused color of the seed shape we already have:
  `item/Seed_Pink.None.png`, online since 2026-12-22. No berry or seed row
  wears it, but the Cherubi Seed, an exclusive item, does.
- **B, teal; C, sprout; D, rose** are `Seed_Blue` with its five colors
  swapped one for one, so the outline and shading are the seed sprite's own.
  The 16x16 files are in `docs/design/previews/life-seed/`.
- **What each pick would have cost the rows still open:** pink is close to Totter's
  pastel pink (row 11), and rose to Violent's deep magenta (row 12). Teal is
  the color this order gave the Life Seed. Sprout is no other row's.

How far each stands from the seeds it shares a bag with (mean CIE76 color
difference over the sprite's colored pixels; higher is easier to tell apart,
and `Seed_Blue` against `Seed_DarkBlue` is 22):

| Choice | Heal (blue) | Closest other seed | Cherubi (pink) |
|---|---|---|---|
| A, pink | 52 | 35, Joy | 0, the same file |
| B, teal | 37 | 33, Joy | 65 |
| C, sprout | 53 | 32, Joy | 55 |
| D, rose | 59 | 43, Blast | 23 |

`node scripts/capture-life-seed.cjs` draws the recolors and the sheet again.

## Wiring, once a row is published

1. Set the row's `texture` in `item-registry.ts` to the new key.
2. `berry-seed-icons.spec.ts` now fails on that row. Its fix is the new
   texture in `AUDIT` with `verdict: 'own'` and no `order`. Renumbering is
   not needed: the spec only asks that the rows still bad are numbered once.
3. `pnpm validate:content` HEAD-checks the new key (`audit-item-assets.ts`).
4. Nothing else moves. Floor loot and the shops key on item ids, not
   textures, so no floor seed or daily stock changes.

## Also seen, not ordered here

The 36 flower beds drawn on a stage strip (`stageStripBed` in
`furniture-registry.ts`, twelve breeds of three beds each) show a dungeon
seed sprite as their bag icon (`itemTexture`), because no one frame of
their strip is the plant (`item-icon.ts`). So in a bag a Rose bed is the
Blast Seed's picture, and 18 beds wear `Seed_Red`. A seed-packet icon per
breed would fix that. It is a garden ticket, not this one, because it is
twelve new icons and a different shape.
