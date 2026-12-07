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
them on 2026-12-07, and the registry wears them the same day. Rows 6 to 15
are still open.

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
| 11 | Totter Seed | `Herb_Red` | Herb: a leaf, PMDO's Power Herb, not a seed |
| 12 | Violent Seed | `Herb_Yellow` | Herb: a leaf, not a seed |
| 13 | Vile Seed | `Herb_White` | Herb: a leaf, PMDO's White Herb (PMDO draws Vile as the dark-blue seed) |
| 14 | Quick Seed | `Herb_Green` | Herb: a leaf, not a seed |
| 15 | Life Seed | `Herb_Blue` | Herb: a leaf, PMDO's Mental Herb |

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
  §3's sources. The colors are proposals. The one rule is that all 17 seeds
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
| 12 | `item/Seed_Violent.None.png` | `Seed_Red` | The seed in deep magenta |
| 13 | `item/Seed_Vile.None.png` | `Seed_Red` | The seed in purple |
| 14 | `item/Seed_Quick.None.png` | `Seed_Red` | The seed in lime green, clearly yellower than `Seed_Green` |
| 15 | `item/Seed_Life.None.png` | `Seed_Red` | The seed in teal |

Credit: the berries and the recolors derive from PMDODump's item sprites,
so each lands with the same attribution as the sprite it was drawn from
(`docs/asset-attribution.md`).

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
