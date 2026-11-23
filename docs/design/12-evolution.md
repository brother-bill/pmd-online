# 12 — Evolution (DRAFT — M4 design deliverable, README open question 2)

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
  item approach, simplified).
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
