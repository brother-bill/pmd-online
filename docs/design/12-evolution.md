# 12 — Evolution (shipped; was the M4 design deliverable for README question 2)

_Provenance: **written by the owner** (2026-07-04, `3f13967`). Automated jobs have since edited it in place as each part shipped._

> ~~Status: proposal for review. Nothing here is implemented; implementation
> is scoped to land alongside the doc 06 item expansion (evolution items).~~
>
> **SHIPPED (corrected 2026-09-21).** All four boxes below are done:
> `features/dungeon/lib/progression/evolution.ts` (+ the generated
> `pmd-evolution.generated.ts` and `evolution.spec.ts`), the Luminous Spring
> station in the square, and the evolution items in the doc 06 registry.
> STATUS.md and doc 30 §1.5 have both listed evolution as done for months
> while this header still said "nothing here is implemented".

## Model: Luminous Spring in the hub

PMD-faithful: evolution never happens mid-dungeon. A seventh hub station,
the **Luminous Spring**, lists roster members whose evolution conditions
are met and evolves them on confirm.

- **Conditions from dex data** (`species.evos` + the evo fields on the
  target): level-up evolutions require `evoLevel`; item evolutions
  (`evoItem` — Fire Stone etc.) require the item in the bag and consume it
  (items land in doc 06); trade/friendship/other conditions map to a
  **Luminous Ribbon** catch-all item sold rarely by Kecleon (PMD1's IQ/hold
  item approach, simplified). The item or Ribbon the Pokémon itself holds
  counts as a bag copy and is spent first (`spendableHeldItem`; a stuck
  one never counts), since players give a Gligar its Razor Fang to hold as
  the main series has it (player reports 2026-12-04). The bag's Give list
  says, per Pokémon, what an evolution item or the Ribbon does for its
  evolution (`evolutionFitFor`).
- **Branching evolutions** (Eevee…): the spring lists each eligible target;
  the player picks.
- **What changes**: species/dexNo on the roster doc, stats recomputed at the
  same level (same formula as level-up.ts), sprite id. Moves are kept;
  the moves the evolved form would know at that level become learnable via
  the (future) hub relearner. XP total carries unchanged — the curve is
  shared, so no level jump.
- **What never changes**: roster id (history/persistence stable), party
  slot, recruitedAt, boss flag.
- **Uniqueness guard**: a boss recruit evolving is fine (Kubfu → Urshifu is
  the only legendary chain in range and stays unique by species-line).

## The hour: Rockruff and Lycanroc

A few evolutions depend on the hour on the town clock, the clock the town
sky follows (New York time; `HOUR_EVOLUTIONS` in `evolution.ts`, windows in
`evolution-hours.ts`). Owner 2026-12-14: a Rockruff becomes Lycanroc
(Midday Form) by day, Lycanroc-Dusk at dusk and Lycanroc-Midnight at
night. The Spring lists all three forms with each window written out in
the player's own time, and only the form of the current hour can be
picked.

Owner 2026-12-15 (#6651): a Lycanroc may change into the form of the
current hour at the Spring, free and as often as wanted, and only when it
is not already that form (`hourFormSwapFor`). The Spring offers it as a
button on the Lycanroc's row ("Free"); a Lycanroc already in the hour's
form gets a quiet line naming its form and when the next window opens, and
one hint line states the rule. The change is saved as an evolution is
(`SaveService.applyEvolution`: id, level, moves, IQ, held item and nickname
kept), needs no Ribbon and no save-schema change, and plays the evolution
scene worded as a change of form (`kind: 'form'`). Any Lycanroc may take
it, not only one evolved before the hour rule, because the save does not
record which ones did. A registered Lycanroc is offered only a change the
Guild Register accepts (`registerSpeciesChange`, whose
`REGISTER_FORM_SWAPS` must hold the same groups as `hourFormGroups`).

## Where evolution items come from

Owner ruling 2026-12-04 (#5498), after a player could not work out how to
get a Water Stone: Explorers of Sky's model, with variance. Some items are
common, some are worth hunting for, and a few stay valuable because they
are rare.

**Bands.** Every evolution item has exactly one band, the `band` column of
the evolution-item table in `item-registry.ts` (`ItemDef.evolutionBand`,
type in `shared/config/evolution-band.config.ts`, a band's list from
`evolutionItemsInBand` in `shared/lib/items/evolution-bands.ts`). The split
is Explorers of Sky's own shop lists:

| Band | Items | Explorers of Sky |
|---|---|---|
| common (9) | Fire, Water, Leaf, Moon and Sun Stone, Thunderstone, Link Cable, King's Rock, Metal Coat | Common Evolution Shop |
| special (16) | Oval, Shiny, Dawn and Dusk Stone, Coronet, Mossy and Frozen Rock, Dragon Scale, DeepSeaTooth, DeepSeaScale, Reaper Cloth, Razor Claw, Razor Fang, Electirizer, Magmarizer, Protector | Special Evolution Shop (Upgrade and Dubious Disc do not exist here) |
| treasure (3) | Sun Ribbon, Lunar Ribbon, Beauty Scarf | never sold: top-rank jobs and Deluxe Boxes only |

**Sources.** Three, every number in `BALANCE.evolutionItems`:

- **Evolution stalls in dungeons.** On designated mid- and late-game
  dungeons, a share of the floor's Kecleon stalls sell evolution items
  instead: the common band in the mid game, the special band later, never
  treasure. A few items a stall, 1000 Poké before the depth markup, every
  band alike, as in EoS.
- **The tier-2 deposit boxes**, one band each: a Pretty Box holds a common
  item, a Shiny Box a special one, a Deluxe Box a special or treasure one
  (the only box that can hold a ribbon-type item). The box itself cannot
  know its floor once it is in the bag, so the dungeon level decides WHICH
  box a floor places: mostly Pretty in shallow dungeons, more Shiny and
  Deluxe deep. Every box stays possible at every depth, so a jackpot can
  turn up early (owner, 2026-12-04); a ribbon-type item is about 0.8% of
  tier-2 boxes in the shallowest dungeons and about 4.7% in the deepest.
- **5-star daily board notices**: a small chance of a treasure-band item on
  top of the notice's reward.

**No town counter.** Nothing in town stocks evolution items all the time:
it would flatten every item to one price and remove the hunt.

**Off the Post Vault.** Evolution items are not Vault goods, so the market
does not trade them. A stall, box or notice find is minted on the client,
and the Vault only holds what the server mints. The Post's trade table
(`TRADE_RULES` / `isVaultEligible` in `@singularity/pmd-contracts`) leaves
every evolution item out as progression-bound
(`vault-eligibility.spec.ts`).

## UI

Same overlay pattern as the other stations: list of eligible members with
before → after preview (name, types, stat deltas), confirm dialog, then a
short StoryTextDialog ceremony ("What? {name} is evolving!").

## Sprite-coverage note

The evolved form must pass the sprite-coverage check
(`sprite-coverage.ts`); an eligible evolution whose target has no CDN
sprite is hidden with a "sprite missing" dev warning rather than producing
a Substitute leader.

## Definition of done (when scheduled)

- [x] Luminous Spring station + overlay in the hub
- [x] Level/item/ribbon condition evaluation from dex data (pure, unit-tested) — `evolution.ts`, `evolution.spec.ts`
- [x] Roster mutation preserving id/slot/xp; stat recompute specs
- [x] Evolution items + Luminous Ribbon in the doc 06 registry & shop tables

## Open items

- none (nothing left undone: all four Definition of done boxes shipped by
  2026-09-21, and the later rulings, the item bands of #5498 and the
  Lycanroc hour swap of #6651, are built as described above)
