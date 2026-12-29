# Food supply audit (belly and Reviver Seeds)

Phase 1 of the "hunger too weak" player request (Discord, 2026-12-08: "after
the belly change you end each dungeon with ~5 spare apples", asking for a
middle ground). Owner decision, 2026-12-09: keep Explorers of Sky's belly
mechanics exactly as they are, and make any fix on the SUPPLY side. This
document is the report only. It changes no number. The options and the
recommendation are at the end, for the owner to pick from.

Read on 2026-12-09 at `f3776df24`. Every number is quoted from code, with
its file. "My arithmetic" marks a figure derived here, and the model behind it
is stated where it is used. Paths are under `src/app/` unless they start with
`libs/`, which means `../../libs/pmd-shared/pmd-contracts/src/`.

## 1. The belly itself (unchanged, EoS parity)

| Rule | Value | Where |
|---|---|---|
| Max belly | 100, filled at the start of every run | `turn-engine.ts:1531-1543`; `docs/design/58-home-3d-walk-and-base-loop.md` |
| Drain | 0.1 a turn, the leader's own turns only (100 turns cost 10) | `BALANCE.bellyDrainPerTurnThousandths: 100` |
| Drain before #5509 | 1 every 3 turns (33 per 100 turns) | same comment, commit `aef86b6a0` |
| Warnings | below 20 and below 10 | `bellyWarningBelow` |
| At 0 | 1 HP a turn, regen paused | `starvationDamagePerTurn` |
| Max raise from eating at full | Apple +5, Big Apple +10, Huge Apple +10, Golden Apple +50, ceiling 200 | `item-registry.ts:886-894`, `maxBellyCeiling` (#5813) |
| A berry, seed or drink eaten | +5 belly | `eatenItemBelly` |
| A Gummi eaten in a dungeon | +20 belly (flat) | `gummiDungeonBelly` |
| A revive (Reviver Seed) | refills the belly to max | `turn-engine.ts:7680` (commit `8963aa68c`) |
| Drain scales | Energy Saver ×0.75, Stamina Band ×0.5, hearty café meal ×0.75 (smallest wins) | `energySaverBellyDrainScale`, `staminaBandBellyDrainScale`, the café's `hearty.bellyDrainScale` |
| Run max-belly bonuses | Well rested +20, café meal +10 to +15 | `restedMaxBellyBonus`, `maxBellyBonus.byTier` |
| Only the leader has a belly | an ally has none of its own | `turn-engine.ts:2366-2373` |

The two tunings the player compares are #5509 (drain cut from 33 to 10 per
100 turns, a 70% cut) and #5813 ("Bigger stomach": apples raise max belly
at full). The owner has ruled the first out of scope, and the second added
no food.

**What 100 starting belly buys:** 1,000 of the leader's turns before the
first bite of food. That one fact settles most of this audit: a run shorter
than about 1,000 turns never needs to eat, whatever the supply.

## 2. Floor loot

### 2.1 The pool

There is ONE floor pool for every dungeon, `FLOOR_LOOT_POOL`
(`item-registry.ts:1324`): every row with `floorLoot`, repeated
`lootWeight ?? shopWeight` × `floorLootPoolResolution` (2) times. No dungeon
has its own item table. Counted from the shipped registry:

| Item | Entries of 491 | Share of an item draw | Belly when eaten |
|---|---|---|---|
| Apple | 20 | 4.07% | 50 |
| Big Apple | 8 | 1.63% | 100 |
| Huge Apple | 2 | 0.41% | 200 |
| Grimy Food | 2 | 0.41% | 30 (status risk) |
| 18 type Gummis | 4 each, 72 | 14.66% | 20 each |
| Wonder Gummi, Nectar | 2 each | 0.41% each | 20 each |
| Oran Berry | 20 | 4.07% | 5 (heals HP) |
| Sitrus Berry | 10 | 2.04% | 5 |
| Reviver Seed | 3 | 0.61% | (revive) |
| Golden Apple, Meal Box, Rainbow Gummi, Dream Juice, Max Reviver Seed | 0 | never on a floor | |

By category the pool is food 108, berries 106, seeds 105, orbs 72,
throwables 52, drinks 24, the rest 24.

Expected belly per item draw (my arithmetic): **4.48 from apples** (Apple,
Big Apple and Huge Apple), **3.10 from Gummis**, 0.12 from Grimy Food.

### 2.2 How many draws a floor gets

- An item tile is a Poké pile on `moneyPileChance` 0.22, else one pool draw
  (`dungeon-state.ts:280-286`). One copy of anything but a throwable.
- Item tiles per floor: the generator takes `max(RandRange(d−2, d+2), 1) + 1`
  (`floor-generator/dungeon.ts:4825-4842`, top exclusive) from
  `floorItemDensityByDL` (DL ≤ 5: 2, ≤ 14: 3, ≤ 30: 4, beyond: 5), so 2.75,
  3.5, 4.5 and 5.5 a floor. Add a Monster House (0% to 8% of floors
  since generator 22, one 40% floor aside, `EOS_MONSTER_HOUSE_CHANCES` and
  `floorHazardsByDL`; up to 7 spawns, half items) and
  the generator's own sample of 60 floors each, taken at the earlier 0% to
  20%, gave **2.93, 4.18, 4.93 and 6.18** item tiles.
- Rarer extras, all drawn from the same pool: the treasure room (8 items,
  `hiddenStairsChance` 0.05 × the half that is not the Bazaar, about 2.5% of
  floors) and the sealed chamber (3 loose items, `sealedChamberChance` 0.12,
  needs a Key).
- Buried items (`buried-loot.config.ts`, 1 to 4 a floor at
  `buriedItemDensity` 3, reached only by digging): of weight 203, Golden Apple
  1 (its ONLY source), Sitrus 24, Reviver Seed 6, Wonder Gummi 4, each type
  Gummi 1. Digging costs 1 belly a tile (`wallBreakBellyCost`).

### 2.3 Three worked dungeons

Tiny Woods is the first dungeon. Sky Tower is the mid-game example (Act 2,
the 20th dungeon). Murky Cave is a late one (Act 5, the 70th).
`dungeonLevel(i) = 3 + round((i−1) × 0.95)`, floors from `DUNGEON_FLOORS`.
Expected finds in a run that picks up every item tile (my arithmetic: tiles
× 0.78 × share × regular floors):

| Dungeon | DL | Floors + boss | Item tiles a floor | Apples | Big Apples | Huge Apples | Gummis | Reviver Seeds | Belly found: apples / Gummis |
|---|---|---|---|---|---|---|---|---|---|
| Tiny Woods (1) | 3 | 3 + 1 | 2.93 | 0.28 | 0.11 | 0.03 | 1.1 | 0.04 | 31 / 21 |
| Aegis Cave: Rock (13) | 14 | 8 + 1 | 4.18 (sampled at DL 12: same density and layout) | 1.06 | 0.42 | 0.11 | 4.0 | 0.16 | 117 / 81 |
| Sky Tower (20) | 21 | 24 + 1 | 4.93 | 3.76 | 1.50 | 0.38 | 14.3 | 0.56 | 414 / 286 |
| Murky Cave (70) | 69 | 40 + 1 | 6.18 | 7.85 | 3.14 | 0.79 | 29.8 | 1.18 | 864 / 597 |

## 3. Town shops

### 3.1 Green Kecleon counter (`shared/config/shops/shop.config.ts`)

- **Staple:** `GREEN_COUNTER_STAPLES = ['apple_red']` (`:261`),
  `greenCounterStapleQty: 2`. Two Apples every game day, at list price. A
  paid refresh (100, then 150 Poké, two a day) relists the staple, but sales
  are counted across the day's rolls, so the staple gives **at most 2 Apples
  a day**.
- **The rest of the day's rows** (6 to 10 rows with the staple, more by rank)
  are drawn by `shopWeight` without replacement from 92 items of total weight
  263.35. Food rows: Big Apple 4, Meal Box 2, Rainbow Gummi 1, 18 type Gummis
  2 each, Wonder Gummi 1, Nectar 1, Berry Snack 3 (18.2% of the weight). Each
  row lists 1 to 3 copies.
- Approximate odds a food item is on the counter on a given day (agent tally,
  first order, rank 1-2 / rank 9-10): Big Apple ~11% / ~13%, Meal Box ~5% /
  ~7%, each Gummi ~5% / ~7%, Oran ~27% / ~33%, Sitrus ~13% / ~17%, Reviver
  Seed ~8% / ~10%. The exact figure is `greenCounterOdds()`
  (`shared/lib/items/treasure-rates.ts:259`).
- Never stocked (`shopWeight: 0`): Huge Apple, Golden Apple, Grimy Food,
  Dream Juice.

### 3.2 The per-clear delivery (#5807, `BALANCE.shopFoodRestock`)

Every clear (`dungeon.scene.ts:6359-6367` → `TownRecordsService.recordFoodRestock`)
puts **2 Apples, 2 Oran Berries and 1 Elixir** on the green counter, beside
the staple. The next clear REPLACES what was left. Each further delivery on
the same game day is 25% dearer (`priceStep: 0.25`, no cap; back to 1× on a
new day).

| Clear that day | Apple | Oran Berry | Elixir |
|---|---|---|---|
| 1st | 40 | 50 | 120 |
| 2nd | 50 | 63 | 150 |
| 3rd | 60 | 75 | 180 |
| 5th | 80 | 100 | 240 |

So a player who clears once a day can buy **4 Apples a day** (2 staple + 2
delivered), and 2 more for each further clear. Haggler takes 20% off
(`HAGGLER_DISCOUNT`). The comment at `dungeon.scene.ts:6360-6363` still
describes the old random delivery and is out of date.

### 3.3 Prices against Explorers of Sky

| Item | Ours: buy / sell | EoS cost (Mystery Dungeon Wiki) |
|---|---|---|
| Apple | 40 / 10 | 25 |
| Big Apple | 120 / 35 | 50 |
| Huge Apple | 300 / 90 (not sold) | 450 |
| Golden Apple | 2,500 / 750 (not sold) | 5,000 |
| Grimy Food | 10 / 2 (not sold) | 5 |
| Gummi | 80 / 20 | |
| Meal Box | 100 / 30 | (not in EoS) |
| Reviver Seed | 500 / 150 | |

Our Apples already cost more than EoS's.

### 3.4 Other counters

- **Dream Bar** (the Club): Dream Juice (+50 belly), 80 Poké, no limit
  (`features/rhythm/config/rhythm.config.ts:451-467`).
- **Kecleon Imports** (Post Vault): 6 to 10 rows a day drawn evenly from
  669 vault ids, 3 to 12 each, at 1.5× (`libs/market.ts:34, 81-85`). Each
  food id is there about 1.2% of days.
- **Crafting:** a Meal Box from 4 Apples, 2 Oran Berries and 3 Planks
  (`craft-recipes.config.ts:711-716`). It turns 200 belly of Apples into 100.

## 4. In the dungeon, besides floor loot

| Source | Food and seeds | Frequency | Where |
|---|---|---|---|
| Boss drop, DL < 25 (dungeons 1 to ~23) | 1 of 4: **Apple ×2**, Oran ×2, Blast Seed, Escape Orb | every boss defeat, every run | `rank-engine.ts` `BOSS_DROP_POOLS` |
| Boss drop, DL 25 to 54 | 1 of 4: Big Apple, Sitrus, Max Elixir, Reviver Seed (seed on the FIRST defeat only, else 1 of 3) | every boss defeat | same, `bossDropSeedFirstDefeatOnly` |
| Boss drop, DL ≥ 55 | Reviver Seed (first defeat only), Sitrus ×2, Max Elixir ×2, Joy Seed | every boss defeat | same |
| In-dungeon Kecleon stall | same candidates and weights as the counter (Apple included, weight 10), 4 to 8 wares, ×(1 + 0.03·DL) | 10% of floors since generator 22, 20% before (none with a Monster House, rescue or boss floor) | `kecleon-shop.config.ts`, `floor-generation-profile.ts:111` |
| Secret Bazaar | Ursaring sells 3 stall rows; Mime Jr. fills the belly for 120 × markup | ~2.5% of floors | `secret-bazaar.config.ts`, `secretBazaarPrices` |
| Find-item mission target | Apple or Oran (1 of 5 targets), placed on the floor | per accepted find-item notice | `board-gen.ts:42`, `dungeon.scene.ts:12487` |
| Grimy Trap | turns 1 to 3 food into Grimy Food (a sink, not a source) | trap weight 8/8/6 | `trap-effect-handler.ts:186` |

Enemies hold no items, so nothing drops from a defeat.

At an in-dungeon stall an Apple shows on about 22% of stalls, a Big Apple
on about 9% and a Reviver Seed on about 7% (agent tally at the mean 6
wares).

## 5. Rewards, gifts and the home

| Source | What | How often | Where |
|---|---|---|---|
| Tutorial floor | 1 Apple, 1 Oran, 1 Reviver Seed | once a save | `tutorial.config.ts:39-40` |
| Starter kit | none: a new save has no starting bag | | |
| Story quests | Oran (Whismur), Reviver Seed (lake guardians 3); find-item targets Sitrus and Apple | once a save | `story-quests.ts:67, 82, 166, 201` |
| Rank-up to Bronze | 2 Reviver Seeds | once | `rank.config.ts:91` |
| First clear | Reviver Seed, dungeons 1-13 (13 a save); then Max Elixir and up | once a dungeon | `rank-engine.ts:57`, `firstClearReviverSeedDungeons` |
| Mew's quiz (Buried Relic) | Reviver Seed | once | `mew-encounter.ts:35` |
| Dojo first clears | Reviver Seed (bidoof-gang), Oran ×3 (kecleon-dispute) | once each | `dojo.config.ts:172, 194` |
| Rescue reward, dungeons 1-21 | Reviver Seed on 1 rescue in 3, else Max Elixir | per rescue | `rescue.service.ts:201-222`, `rescueSeedOneIn: 3` |
| Daily board notices | an item on 35% to 85% of notices by difficulty, uniform in its band. Apple, Oran, Grimy Food, Dream Juice and the 18 type Gummis are 22 of the 42 "common" rows; Big/Huge Apple, Meal Box, Nectar, Sitrus "uncommon"; Reviver Seed "rare"; Golden Apple, Max Reviver "unique" | 8 to 12 notices a day | `libs/board-rewards.ts`, `libs/board-gen.ts:50, 62` |
| Post Vault board credit | 1 of Apple, Oran, Pecha, Chesto, Sleep Seed, Blast Seed, Max Elixir (server roll, not in this repo) | difficulty 4+ notices | `libs/market.ts:93-94, 252-260` |
| Daily Dig, gold tier | the day's prize, 1 of 5: Oran, **Apple**, Blast, Sleep, Escape Orb | once a day | `libs/daily-gen.ts:127-143` |
| Café 3-star service | 1 of Big Apple, Sitrus, Dream Juice, Wonder Gummi | per 3-star service, no daily cap | `BALANCE.restaurant.starGrantPool` |
| Café daily quests (3 of 10 a day) | `chop_40` **Apple ×3**, `three_star` Big Apple, `clean_day` Sitrus ×2, `drinks_8` Dream Juice, `serve_type` a Gummi | each quest offered 3 days in 10 | `restaurant-quests.config.ts:73-84` |
| Fishing junk | Oran ~1.7% of bites | per bite | `fishing.config.ts:219-225`, `fishing-roll.ts:105` |
| Reviver crop bed | **1 Reviver Seed a game day**, for good | per home | `crops.config.ts:39`, `homeCrops.reviverYield` |
| Tier-1 deposit box | Max Reviver Seed 1 of 5 | per box opened | `deposit-box.ts:43-52` |
| Admin gifts, rescue thanks, trades, parcels | move existing copies; admin gifts are hand-chosen | | `libs/gifts.ts` |

## 6. Reviver Seeds, summed

Per-run sources: floor loot (0.04 a Tiny Woods run to 1.18 a Murky Cave
run, §2.3), buried rows, the boss's first defeat in DL 25+, in-dungeon
stalls (~7%), rescues in dungeons 1-21 (1 in 3).
Per-day sources: the counter (~8% to 10% of days, 1 to 3 copies), the
Imports stall (~1.2%), the crop bed (1 a day once built, costing one seed).
Once-a-save sources: 13 first clears, 2 at Bronze, the tutorial, a quest,
Mew and a dojo prize, so 19 seeds a save before any repeatable source.

The crop bed is now the largest steady source: a seed every game day for as
long as the save lasts, with no cap beyond one harvest a day. The
2026-11-04 seed review (`reviverSeedSupply`'s comment) names floor loot, the
boss drop and rescues, and does not mention it. Seeds are out of scope for the belly request but were
asked for here; they need no change for hunger.

## 7. Belly spent against belly found

### 7.1 The model

There is no telemetry for turns per floor, so this is a model and its
assumptions are explicit. The generator was sampled (60 seeded floors at
each DL), and on each floor two walks were measured over 8-way moves with
EoS's no-corner-cutting rule: start to stairs ("dive"), and a greedy tour
of every item tile ending at the stairs ("careful"). Real play wanders under
the fog and fights, so each walk is multiplied by **3**, and a boss floor is
30 turns.

| DL | Dive walk | Item tour walk | Dive turns (×3) | Careful turns (×3) |
|---|---|---|---|---|
| 3 | 17 | 53 | ~50 | ~160 |
| 12-14 | 23 | 97 | ~70 | ~290 |
| 21 | 34 | 130 | ~100 | ~390 |
| 69 | 34 | 143 | ~100 | ~430 |

A careful player is assumed to pick up every item. A diver is assumed to
pick up a third of them.

### 7.2 A run's belly budget

Start 100. Food from the bag = drain − 100 − food found on the floors, and
zero when that is negative.

| Dungeon | Style | Turns | Drain | Found (apples + Gummis) | Needed from the bag | In Apples |
|---|---|---|---|---|---|---|
| Tiny Woods | careful | ~510 | 51 | 52 | 0 | **0** |
| Tiny Woods | dive | ~180 | 18 | 17 | 0 | **0** |
| Aegis Cave: Rock | careful | ~2,360 | 236 | 198 | 0 | **0** |
| Aegis Cave: Rock | dive | ~580 | 58 | 66 | 0 | **0** |
| Sky Tower | careful | ~9,390 | 939 | 700 | 139 | **~3** |
| Sky Tower | dive | ~2,480 | 248 | 233 | 0 | **0** |
| Murky Cave | careful | ~17,190 | 1,719 | 1,461 | 158 | **~3** |
| Murky Cave | dive | ~4,110 | 411 | 487 | 0 | **0** |

The model is sensitive in long dungeons only. If careful play takes twice the
turns, Sky Tower needs ~21 Apples from the bag and Murky Cave ~37, while
Tiny Woods and Aegis Cave still need none. A cleaner way to read it is
the **break-even pace**: a floor whose items are all picked up pays its own
drain if it takes fewer than this many turns.

| DL | Break-even turns a floor, apples and Gummis | Apples only |
|---|---|---|
| 3 | 173 | 102 |
| 14 | 247 | 146 |
| 21 | 291 | 172 |
| 69 | 365 | 216 |

On top of that, the run's 100 starting belly covers 1,000 turns, and a Well
rested start or a café meal adds 200 to 350 turns more.

### 7.3 Where the player's spare Apples come from

What an Act 1 run (DL < 25) is handed, if the player buys the town's
Apples (my arithmetic, expected values):

| Source | Apples a run |
|---|---|
| Green counter staple, one run a day | 2 |
| Per-clear delivery | 2 |
| Boss drop (1 in 4 for ×2) | 0.5 |
| Floor loot, Tiny Woods / a 10-floor Act 1 dungeon | 0.3 to 1.3 (plus Big Apples and Gummis) |
| Daily Dig gold (1 day in 5), café `chop_40` (3 days in 10, ×3), board notices | ~0.2 + ~0.9 + small, on days the player does them |
| **Total** | **~5 to 6** |

Against that, the same run needs **0** (§7.2). That matches the report
exactly: about five Apples left at the end of every dungeon. Mid-game careful
play needs ~3 a run and is roughly fed by the town's 4. Divers never need
food in any dungeon.

Two conclusions follow:

1. **In short dungeons no supply cut can create hunger.** Under EoS's drain
   the starting 100 covers any run under ~1,000 turns. This is EoS parity
   too: hunger in EoS bites in long dungeons, not in the opening ones. A
   supply cut can only remove the visible surplus.
2. **The surplus is mostly bought, not found.** In Act 1 the floors give
   under 1 Apple a run. The guaranteed town Apples (4 a day for one clear)
   and the boss's Apple ×2 are about 90% of it. Floor weights matter in long
   dungeons, where they are what a careful player eats.

## 8. Against Explorers of Sky

- **Same:** max 100, refilled on entering a dungeon; 0.1 a turn; warnings at
  20 and 10; 1 HP a turn at 0; Apple 50 (+5 max at full), Big Apple 100 (+10),
  Huge Apple full (+10), Golden Apple full (+50); +5 for an eaten berry, seed
  or drink; a revive refills the belly; Grimy Food's status risk.
- **Prices:** EoS's Apple costs 25 and its Big Apple 50 (Mystery Dungeon
  Wiki); ours are 40 and 120.
- **Spawn rates:** EoS has a per-dungeon item table. The wiki lists the floors
  where Apples appear on the ground and in Kecleon Shops in most dungeons, but
  marks the rates "research required". No EoS spawn rate is compared here.
  Ours is one table for every dungeon.
- **Town supply:** no EoS source was found for a guaranteed Apple in Treasure
  Town's Kecleon Shop or a delivery after each clear. Both are this game's
  own.
- **Bag:** EoS's bag holds 16 after Beach Cave and 24 after Mt. Bristle
  (Mystery Dungeon Wiki, Treasure Bag). Ours is 16 to 56 by rank, and food
  stacks to 99 in one slot (`itemStackCap`).

## 9. EoS belly polish we do not have

Listed as asked. None is a supply lever, and the owner's ruling keeps the
mechanics as they are, so these are for the record, not proposals.

1. **Gummi fullness varies by the eater's type** in EoS (wiki: "Fullness:
   Varies"). Ours is a flat 20 (`gummiDungeonBelly`), and its comment says
   so.
2. **Food takes a slot per copy.** To our knowledge EoS stacks only thrown
   items (Sticks, Iron Thorns, Gravelerocks…), so every Apple costs a bag
   slot, and carrying five spares costs five slots. Ours stacks to 99 in one.
   (From memory: no source was checked for this in this pass.)
3. **Teammates' bellies.** Ours is the leader's alone (`turn-engine.ts:2368`).
   Whether EoS drains a partner's belly too needs checking against
   pmd-sky before anyone relies on it. The `belly` field sits on every
   monster's struct in `dungeon_mode.h`, which proves only that a partner
   has one.
4. **A collapse costs each item with a 50% chance in EoS**, and half the
   Poké carried (`MainGame`, read 2026-12-29, doc 110 §8; this line said
   "every item" from memory before). Ours takes half of each row
   (`collapseItemLossPct: 0.5`).

Checked and already built: warnings and the held-walk stop, starvation
damage, max raise at full, the Huge and Golden Apples, Gluttony, Energy
Saver, the Stamina Band, the Grimy Trap, Mime Jr.'s refill, the revive
refill, and the +5 for eaten items.

## 10. Options (for the owner)

The levers, with what each removes from an Act 1 run (expected Apples) and
its cost.

| # | Change | Act 1 spare Apples a run | Mid/late effect | Cost |
|---|---|---|---|---|
| A | Green counter staple 2 → 0 (the Apple goes back into the weighted roll at weight 10, ~27% to 33% of days, 1 to 3 copies) | −2 | town still delivers 2 a clear | one constant; `shop.config.spec.ts` |
| B | Per-clear delivery Apples 2 → 1 | −1 | careful mid-game runs eat more floor food | one row in `shopFoodRestock` (owner's #5807 design) |
| C | Boss drop DL < 25: Apple ×2 → ×1, or the row swapped for a Big Apple ×1 | −0.25 | none | one row in `BOSS_DROP_POOLS` |
| D | Lower floor food weights (Apple 10 → 6, Gummis' belly unchanged) | −0.1 to −0.5 | apple belly per draw −17%: a careful Sky Tower run needs ~1.5 more Apples from the bag, Murky Cave ~3 | `FLOOR_LOOT_POOL` remaps every floor seed: `GENERATOR_VERSION` bump, goldens; overlaps #6021 (loot-pool sources) |
| E | Apple price 40 → 60 | 0 found, fewer bought | money sink | departs further from EoS's 25 |
| F | No change: EoS parity already means short dungeons never pressure the belly | 0 | | the surplus stays visible |

**Recommendation: A + C, and leave the floor pool alone.**

- A and C take out ~2.25 of the ~5 spare Apples, and they are the parts of the
  supply that EoS does not have (a guaranteed daily Apple, a boss that pays
  Apples every run).
- The per-clear delivery stays, because it is the "known top-up" the owner
  chose on 2026-12-06, and its two Apples are about what a careful mid-game
  run needs (§7.2).
- The floor pool stays because Act 1 floors give under one Apple a run
  anyway, so cutting it does nothing for the report. It is also what long
  dungeons run on, and any change to it remaps every floor seed. If the owner
  wants D as well, it belongs in #6021's pass, which touches the same pool,
  so the generator version moves once.
- Even after A + C an Act 1 player ends a run with two or three spare Apples.
  That is EoS-faithful: the first dungeons cannot starve a careful player.
  The pressure the player asked for exists only from the long Act 2
  dungeons on, and the honest reply to the request says so.

## 11. Owner decision (2026-12-09)

**A + C.** The green counter's daily Apple staple is gone
(`GREEN_COUNTER_STAPLES` is empty, and the Apple is back in the day's roll at
its `shopWeight` of 10), and the early boss drop pays one Apple, not two
(`BOSS_DROP_POOLS`, DL < 25). Everything else stays as it is:

- the per-clear delivery of 2 Apples, 2 Oran Berries and 1 Elixir;
- the floor pool. The owner's EoS ROM puts EoS's floor Apple share at about
  6.3% of item tiles, against ours at about 4.8% (Apple, Big Apple and Huge
  Apple are 6.1% of draws in §2.1, and 78% of item tiles are draws), so ours
  is already under it;
- every belly mechanic in §1.
