# 01 — Difficulty & Balance Tuning Layer

_Provenance: **written by the owner** (2026-07-05, `ade57a0`). Automated jobs have since edited it in place as each part shipped._

## Problem

We use mainline damage math (`@smogon/calc` via
`shared/lib/pokemon-data/pmd-damage.ts`). Mainline movesets/stats are balanced
for 1v1 switch battles, not for a player who is mobbed by 3–8 enemies on a
grid. The worst offenders are enemies with strong long-range moves: they open
fire from 10 tiles away, before the player can act, and stack damage across
multiple enemies per turn. Real PMD keeps enemy damage low and flat; we need
that pacing without abandoning `@smogon/calc`.

## Approach: one tunable layer, applied after the calc

Do **not** modify `pmd-damage.ts` math or species stats. Add a post-calc
modifier applied only to **enemy → player/ally** damage, driven by a single
config file so iteration is data-only.

### New file: `shared/config/balance.config.ts`

```ts
export const BALANCE = {
  // Applied to all enemy outgoing damage vs player/allies.
  // 2026-07-15: 0.65 → 0.8. Walking regen returned (naturalRegenEveryTurns),
  // making between-fight attrition recoverable — regular floors turned
  // trivial while bosses stayed on-curve. Mob damage must matter in-fight.
  // 2026-09-27 owner playtest: 0.8 → 0.9.
  // 2026-12-13, the measured retune after Explorers of Sky's move draw
  // (docs/audit/wild-move-variance.md §8): by the attacker's level, the
  // first row at or above it. Up to Lv 15 (the opening dungeons) stays 0.9.
  // Lv 51 and up stayed 0.9 at first (owner 2026-12-13, option B); the sims
  // asked for 2, and the owner met them halfway at 1.4 (2026-12-20).
  enemyDamageScalarByLevel: [
    { maxLevel: 15, scalar: 0.9 },
    { maxLevel: 35, scalar: 1.2 },
    { maxLevel: 50, scalar: 1.5 },
    { maxLevel: Infinity, scalar: 1.4 },
  ],
  // Extra multiplier when the attacking move's PMD range is beyond melee
  // (front-2, front-10, front-10-piercing, room). Compounds with the scalar.
  enemyRangedPenalty: 0.85,         // 2026-07-15: was 0.75, same rebalance
  // Enemies may not use moves above this base power until the given
  // dungeon level (DL). Prevents lvl-8 Zubat spamming Sludge Bomb variants.
  enemyMoveBpCapByDL: [
    { maxDL: 10, bpCap: 40 },
    { maxDL: 25, bpCap: 60 },
    { maxDL: 50, bpCap: 80 },
    { maxDL: 100, bpCap: Infinity },
  ],
  // Boss multipliers (see doc 03)
  bossHpMultiplier: 3.0,
  bossHpPerExtraMember: 1.5,        // added per ally/peer beyond the leader at spawn
  bossDamageScalar: 0.8,            // no ranged penalty; 1.0 two-shot on-curve players (raid bosses: raidBossDamageScalar 0.85)
  bossMoveBpCap: 60,                // bosses read their own BP cap (never below the mob tier)
  damagingWeatherTickEvery: 7,      // sandstorm/hail chip every Nth turn, just under regen's 6 (#5509)
  // Player-side safety valves
  minPlayerHpAfterFullHit: 0,       // set to 1 to enable a "endure first lethal hit per floor" mercy rule; off by default
} as const;
```

### Integration points

1. **`combat-resolver.ts`** — after `calculatePMDDamage()` returns, if
   `attacker.isEnemy && defender.isPlayerSide`, multiply by
   the attacker level's row of `enemyDamageScalarByLevel`
   (`enemyDamageScalarFor`), then by `enemyRangedPenalty` when the resolved
   `PMDMoveRange` is not `front-1`/`around-1`/`self`. Round to nearest
   (not down, so the scalars are delivered on average), min 1
   (`BALANCE.enemyMinDamage`). A story boss uses `bossDamageScalar` and a raid
   boss `raidBossDamageScalar` instead, with no ranged penalty.
2. **`enemy-ai.ts` move selection** — filter candidate moves through
   `enemyMoveBpCapByDL` for the current dungeon's DL *before* scoring.
   Capped-out moves are treated as unknown (AI falls back to basic attack /
   weaker moves), so early dungeons feel like early dungeons even when
   `@pkmn/dex` gives a species a nuke in its learnset.
3. **Spawn movesets** (`enemy-spawner.ts` / `entity-stats-factory.ts`) —
   when rolling an enemy's known moves, prefer level-appropriate learnset
   entries (moves learnable at ≤ its level), never TM/egg moves. This is the
   root fix for "why does this Dratini know Draco Meteor".

### Explicitly not doing

- No stat flattening toward PMD curves (rejected option — larger change,
  touches the player side).
- No player-side buffs to compensate (rejected — masks the problem).

## Tuning workflow

- All knobs live in `balance.config.ts`; changing them must require **no other
  code edits**.
- Add a dev-only overlay toggle (existing dungeon HUD) that prints, per hit:
  raw calc damage → post-scalar damage → HP remaining. Playtuning is blind
  without this.
- Unit-testable by construction: `applyEnemyDamageTuning(raw, ctx)` is a pure
  function. Golden tests pin the table (doc 11).

## Definition of done (M0)

_Checked 2026-09-21 (docs passthrough): every box below shipped in M0–M9 and had been sitting unticked ever since — STATUS.md has claimed "M0–M9 fully implemented" since 2026-07-05. Exceptions are called out inline._

- [x] `balance.config.ts` exists; scalar + ranged penalty applied in `combat-resolver.ts`
- [x] BP cap filters enemy AI move selection by DL
- [x] Enemy movesets rolled from level-appropriate learnset only
- [x] Dev damage-trace overlay
- [x] Unit tests: scalar math, cap table lookup, learnset filter

## Explorers of Sky parity (owner 2026-12-06)

Players on Discord (2026-12-03/04) called Tiny Woods "crazy hard", saw the
partner deal 1-2 damage, and had a Turtwig at Lv 7 after five or six runs.
The owner: measure Tiny Woods and the first three dungeons against Explorers
of Sky (enemy levels and stats, the partner's damage, the EXP each foe
yields), fix whatever departs, and give every kept departure a reason here.
No difficulty sliders.

**Sources.** EoS's formulas are from the decompilation, pret/pmd-sky
(`GetExp` in `main_0205283C.c`, the defeat handler in
`overlay_29_02308FBC.c`, `CalcDamage` in `overlay_29_0230BBAC.c`) and
pmdsky-debug's constants. EoS's numbers are from the Mystery Dungeon
Franchise Wiki: each species' base EXP and stats, the Explorers dungeon
tables (floors, levels, the EXP a kill paid), the level tables, and "Bosses
and Special Enemies". The EXP figures check out: `base + ⌊base × (Lv − 1) /
10⌋` reproduces Beach Cave's table row for row (`scripts/generate-eos-exp.ts`
refuses to write if it stops). The game side is the shipped code:
`src/testing/opening-sim` and the damage and XP functions themselves.

### What was measured

Tiny Woods, Frosty Forest and Mt. Thunder stand where EoS has Beach Cave,
Drenched Bluff and Mt. Bristle. A Lv 5 team meets them in both games.

| | EoS | before | after |
|---|---|---|---|
| 1st dungeon floors | Beach Cave B1F-B4F: Lv 1-2 | Tiny Woods: 2 / 4 / 6 | 1 / 2 / 2 |
| 1st boss | Koffing Lv 6 (27 HP) + Zubat Lv 3 (15 HP) | Bidoof ×2, Lv 8 | Bidoof ×2, Lv 6 |
| 2nd dungeon floors | Drenched Bluff B1F-B6F: Lv 3-5 | Frosty Forest: 4 / 5 / 6 / 8 | 3 / 4 / 4 / 5 |
| 2nd boss | none | Articuno Lv 9, 4.5× HP with a partner | Lv 7, 2.25× (owner: 1.67× was too soft on 2026-12-06; Lv 9 → 7 on 2026-12-07) |
| 3rd dungeon floors | Mt. Bristle B1F-B9F: Lv 5-9 | Mt. Thunder: 5 / 6 / 7 / 8 / 9 | unchanged |
| 3rd boss | Drowzee Lv 12, 100 HP (1.67× a wild one) | Zapdos Lv 10, 4.5× | Lv 10, 2.25× (owner 2026-12-06) |

A Lv 5 team member's fight against the floor's foes, every quiz starter and
partner (30) with its default moves, the mean over each floor's spawn table.
EoS's side is the decompiled formula with EoS's own stats, Tackle's power 6
for the starters' first attacks (the wiki lists no other powers), and EoS's
×64/85 on a foe's hit.

| floor | your hit | your hits to KO | foe's hit on you | foe's hits to KO you |
|---|---|---|---|---|
| EoS Beach Cave (Lv 1-2) | 13.6 | 1.3 | 2.0 | 21 |
| EoS Drenched Bluff (Lv 3-5) | 12.4 | 2.1 | 6.5 | 5.8 |
| EoS Mt. Bristle (Lv 5-9) | 10.0 | 3.9 | 12.2 | 3.0 |
| before: Tiny Woods B1F (Lv 2) | 6.1 | 3.9 | 1.4 | 17 |
| before: Tiny Woods B3F (Lv 6) | 4.1 | 8.2 | 3.9 | 6.8 |
| after: Tiny Woods B1F (Lv 1) | 7.2 | 3.0 | 1.1 | 19 |
| after: Tiny Woods B2F-B3F (Lv 2) | 6.1 | 3.9 | 1.4 | 17 |

A hit worth 2.5 or less was 16% of the pairings on Tiny Woods' B3F and is
10% now. That was the partner's "1-2 damage": a resisted move into a foe
at or above its level. Half EXP had also kept the partner a level or more
behind the leader.

EXP a kill pays a Lv 5, and kills to Lv 6:

| | a kill pays | kills to Lv 6 |
|---|---|---|
| EoS, Beach Cave | 9-16 (mean 12), every team member | about 8 |
| before, Tiny Woods B1F | killer 2-7 (mean 3.4), partner half (1.4) | 27 (leader), 65 (partner) |
| after, Tiny Woods B1F | 4-28 by species (mean 14), every team member | about 6.5 |

The opening sim (`pnpm sim:opening`, 3 seeds a pair, every fifth partner)
says what that adds up to. A Frosty Forest or Mt. Thunder row starts its
team at the level a player brings (`OPENING_SIM_LEVEL`), with the
tutorial's bag only. Before, those dungeons were run from Lv 5 and nobody
cleared either.

| clear rate | solo, tutorial played | solo, tutorial skipped | party of 2, played |
|---|---|---|---|
| Tiny Woods before | 23% (leader ends Lv 6) | 0% | 80% |
| Tiny Woods after | 100% (leader ends Lv 7) | 78% | 100% |
| Frosty Forest after, from Lv 7 | 11% | 0% (no bag) | 61% |
| Mt. Thunder after, from Lv 8 | 8% | 2% (no bag) | 37% |

EoS's team leaves Beach Cave at about Lv 7, as ours now leaves Tiny Woods.

### What changed

- **EXP** (doc 03 §5, `xp-engine.ts`). A foe is worth EoS's `GetExp` at
  its EoS base EXP. Every team member takes the whole award, and nothing
  about the receiver damps it. Before, the yield was BST² ÷ 1500 with the
  mainline receiver scaling, and allies got half.
- **Enemy levels.** Tiny Woods and Frosty Forest sit on Beach Cave's and
  Drenched Bluff's levels, Tiny Woods' boss on Koffing's, and Frosty
  Forest's Articuno at the team's own Lv 7 (`openingFloorLevelEase`,
  `openingBossLevelEase`; the Articuno step is the recheck's, below).
- **Opening boss walls.** Frosty Forest's and Mt. Thunder's bosses face a
  leader and partner at 2.25×, not 4.5× (`openingBossHpScale` 0.5; EoS's
  Drowzee is 1.67×, which the owner found too soft for a legendary).
- **Half EXP for regular attacks alone** (owner 2026-12-07,
  `BALANCE.regularOnlyExpScale`). A foe whose every point of damage came
  from regular attacks pays half the award. A move that landed on it at
  any point (a status move too), Struggle, a thrown item, a trap or a
  status tick keeps the award whole, even with a regular attack as the
  last blow. Doc 03 §5 has the ledger, doc 10 §2.2 the party's half.

### Departures kept, and why

- **The damage formula and stats are the main series'** (this doc's own
  rule above, and doc 83 §6(a), the owner's to change). Measured at equal
  level, a Tackle takes 14-18% of the target's HP in this game and 24-43%
  in EoS, at every level from 1 to 30. Both sides use the same formula, so
  fights last about twice as long while the trade of hits is about EoS's.
  What made Tiny Woods hard was the level gap and the starved EXP, both
  fixed above, not the formula.
- **The level curve stays level³.** It is the contract's `pmdXpForLevel`,
  shared with brobot, and every save's XP total is on it. EoS's curve is
  one shape scaled per species, cheaper than ours to Lv 8 and about 4.5×
  steeper from Lv 15. An award is converted onto our curve, the same share
  of a level for the same share (`eosExpToGame`).
- **EXP is the main games' formula past the opening** (owner 2026-12-26,
  `BALANCE.expFormula`; "One formula from the main games", below). EoS pays
  the same whatever the receiver's level, and its story dungeons climb about
  two levels each where ours climb 0.95 (`dungeonLevelSlope`). At its full
  pace a first clear of every dungeon ran four to nine levels over the next
  one's recommendation by dungeon 20. The formula weighs the foe's level
  against the receiver's instead, so a team settles near the ladder. EoS's
  award stands in the opening (×1.0, "The opening's pace and walls",
  below), the tutorial (×0.4) and the Pit (its own). From 2026-12-06 to
  2026-12-26 it was paid everywhere, at a share by dungeon.
- **Species EoS never had** (Tiny Woods' pool is mostly Gen 5 on) take a
  derived base EXP: the median of the 15 EoS species nearest in BST at the
  same evolution stage. EoS's own yields follow neither BST (r = 0.58) nor
  where a species is first met (r = 0.28), so no closer rule exists. Those
  species pay more than Beach Cave's four (about 38 base on average against
  12). That is why the opening is faster than EoS's before the ×0.4.
- **EoS halves the award for a foe defeated without a move**, and ×1.5 for
  a few flagged foes. Ours halves only for a foe regular attacks alone
  hurt (above): the owner keeps a thrown item, a trap or a tick at the
  whole award. The ×1.5 foes are not carried over.
- **Legendary bosses in the second and third dungeons** come from doc 02's
  dex-order boss map, the owner's design. Their wall is cut below the main
  quest's 4.5×. A Lv 9 Articuno still beat most solo teams in the sim (5%
  clear at 2.25×), so it now stands at the team's level, not EoS's two
  over ("Recheck after the deploy" below). EoS's gap is for Drowzee's
  stats, not a legendary's. Zapdos keeps Lv 10, two over the team.

### Recheck after the deploy (2026-12-07)

The Discord pass of 2026-12-07 (#5821, item 8) still called Tiny Woods and
Frosty Forest brutal. Both posts went up before #2381 was live, so the
owner asked for the same measure again on the build that ships (#2381,
#2394's 2.25× legendary wall, the combat changes since). The opening sim
was run on `main` at 48e179663, 3 seeds a pair, every fifth partner
(`OPENING_SIM_RUNS=3 OPENING_SIM_PARTNER_STEP=5 pnpm sim:opening`, with
`OPENING_SIM_LEVEL` for the Frosty Forest rows).

**Tiny Woods needs nothing.** Floors Lv 1 / 2 / 2, the Bidoof pair Lv 6:

| | solo, tutorial played | solo, skipped | solo, skipped, no items | party of 2, played | party of 2, skipped |
|---|---|---|---|---|---|
| clear | 100% | 98% | 96% | 100% | 99% |
| leader Lv after a clear | 7.0 | 7.0 | 7.0 | 7.0 | 6.8 |

The few losses are the boss floor. No run died on a regular floor.

**Frosty Forest's floors need nothing; its boss is the wall.** From Lv 7
(where a Tiny Woods clear leaves the team) with the tutorial's bag, at most
6% of runs end on floors 1-4. Everything else ends on Articuno (Lv 9, 2.25×
with a partner, its EoS kit: Gust, Powder Snow, Mist). Clear rates, with
each lever moved alone (a what-if is a temporary edit to `BALANCE`, not
shipped):

| Frosty Forest | solo, tutorial played | party of 2, played | solo, skipped |
|---|---|---|---|
| as shipped, team Lv 7 | 5% | 36% | 0% |
| as shipped, team Lv 8 | 33% | 80% | 4% |
| as shipped, team Lv 9 | 55% | 95% | 8% |
| Articuno at 1.67× (#2381's scale), team Lv 7 | 17% | 64% | 2% |
| Articuno Lv 8, team Lv 7 | 12% | 58% | 0% |
| Articuno Lv 7, team Lv 7 | 38% | 83% | 4% |
| Articuno Lv 6, team Lv 7 | 59% | 92% | 14% |

The HP multiplier is the weaker lever, because the fight is lost on
Articuno's bulk and not its HP. A traced Lv 7 Charmander's super-effective
Ember does 4-5 to a Lv 9 Articuno (Sp. Def 125) and Scratch does 2, against
81 HP. Room-wide Powder Snow takes the partner in two turns and the leader
in about five. Even at 1× (36 HP) that is nine Embers against five turns.
Drowzee, the boss EoS puts two levels over the team, has a base stat total
of 328 against Articuno's 580. Two levels over the team is EoS's gap, and
a legendary's stats on top of it is not.

**What changed (owner 2026-12-07).** Articuno stands at Lv 7, the level a
Tiny Woods clear leaves the team at (`openingBossLevelEase['frosty-forest']`
2), and keeps the 2.25× HP wall with a partner. In the sim that is a 38%
clear solo and 83% as a party of two, from Lv 7 with the tutorial's bag. A
team that loses and comes back a level higher meets an Articuno below it.
The gate's recommended level reads the same `dungeonBossLevel`, so it moved
with it. Tiny Woods, Frosty Forest's floors and Mt. Thunder are unchanged.

### The opening's pace and walls (owner 2026-12-09)

Players on the wiki (2026-12-09) still called the beginning a grind: faint,
repeat. The audit (`docs/audit/early-xp.md`) found Tiny Woods fine, but a
run from Frosty Forest on was worth 0.4-0.8 of a level, against 1.1-1.7 in
EoS's matching dungeons, and from Mt. Blaze on no team in the sim cleared at
the level it arrives with: 70-97% of runs ended on the boss. The owner
chose its option D, both halves:

- **EoS's full EXP pace in dungeons 1-5** (`BALANCE.openingExpPace`): ×1.0
  through dungeon 5, sliding linearly to the main quest's ×0.4 at dungeon 10
  (0.88, 0.76, 0.64, 0.52 between). Since 2026-12-26 it is ×1.0 through
  dungeon 7, and the main games' formula takes over at dungeon 8 ("One
  formula from the main games", below); dungeons 1-5, measured here, did not
  change. Read through `dungeonExpLadderScale`,
  which the run hands the engine every floor. The tutorial, raids
  and story descents kept ×0.4 then (the Pit has its own since 2026-12-19, below). Tiny Woods now pays a Lv 5 10-69 EXP a kill
  (it was 4-28), three kills a level: its species carry derived base EXP
  about three times Beach Cave's, now unscaled.
- **Moltres and Mewtwo eased as Articuno is**: two levels off (Lv 11 → 9,
  12 → 10), half the HP wall (2.25× with a partner) and their EoS level kit
  (Moltres Wing Attack, Ember, Fire Spin; Mewtwo Disable, Confusion,
  Barrier). Each now stands one level under its dungeon's last floor.
- **Doc 02 §3's guard is a band**: a first-clear team between three under
  the next recommended level and three over the next boss (it was ±3 of the
  recommended level, which any faster opening failed).

Measured with the opening sim (3 seeds a pair, every fifth partner, 2 foes a
floor), each dungeon started where the clears of the one before leave a
solo team that played the tutorial (rounded). "Before" is the same build
with the old values put back at run time. Before, no team cleared Mt.
Blaze, so Western Cave was started from Mt. Blaze's level.

| clear rate: solo played / solo skipped / party of 2 | before | after |
|---|---|---|
| Tiny Woods (new save) | 100 / 98 / 100 | 100 / 100 / 100 |
| Frosty Forest | from Lv 8: 71 / 24 / 95 | from Lv 9: 89 / 41 / 100 |
| Mt. Thunder | from Lv 9: 10 / 1 / 56 | from Lv 10: 40 / 10 / 89 |
| Mt. Blaze | from Lv 10: 0 / 0 / 3 | from Lv 11: 61 / 19 / 99 |
| Western Cave | from Lv 10: 0 / 0 / 0 | from Lv 12: 41 / 16 / 92 |

Levels one run is worth to a solo team that played the tutorial, from the
same start both times (the change alone):

| | before | after |
|---|---|---|
| Tiny Woods, new save (Lv 6.4) | +1.3 | +2.2 |
| Frosty Forest, from Lv 7 | +0.8 | +1.6 |
| Mt. Thunder, from Lv 8 | +0.4 | +1.0 |
| Mt. Blaze, from Lv 9 | +0.6 | +1.4 |
| Western Cave, from Lv 10 | +0.4 | +1.1 |

### The Pit's EXP (owner 2026-12-19)

A player reached floor 50 of the Pit of 104 Trials at level 13 against a
level-47 boss (Discord 2026-12-11), and asked for at least double the EXP.
The Pit's foes climb 0.8 levels a floor (`pitEnemyLevel`), ten times the
main quest's ladder, from a level-5 entry, and it paid the main quest's
×0.4. A kill's EoS award grows linearly with the foe's level while the curve
grows cubically, so no flat share keeps up: in the sim (four kills a floor,
each the floor's spawn-table average, no seeds) ×0.4 reached level 14 on
floor 49 among level-41 foes, and ×0.8 only 17. The owner kept the ramp and
raised the Pit's EXP (`BALANCE.pitExp`):

- **EoS's whole award, ×1.0**, as the opening pays.
- **A catch-up** for a member below the foe's level, by its real level: the
  award doubles for every two levels it trails, up to ×64
  (`experienceCatchUp`, set on the engine through
  `DungeonRunService.expCatchUp`). At or above the foe's level it pays ×1.0
  alone, so the early floors, where an entrant leads the ramp, stay as they
  were.

| four kills a floor | floor 10 | floor 30 | floor 49 | floor 99 | floor 124 |
|---|---|---|---|---|---|
| foes | 10 | 26 | 41 | 81 | 100 |
| before (×0.4) | 9 | 12 | 14 | 22 | 26 |
| ×0.8, no catch-up | 10 | 14 | 17 | 28 | 33 |
| after | 11 | 22 | 35 | 75 | 96 |
| after, with rest floors (2026-12-22) | 11 | 22 | 35 to 36 | 75 | 96 |

Two kills a floor or six move the after row by a level or two either way.
The last row is the Pit since its rest floors (doc 97): one floor in every 20
to 25 has no foes, and the next fighting floor holds twice as many
(`BALANCE.pitRest.foesAfterRest`). It is the spread over 400 run seeds, in
the same sim. The team is never more than two levels from the row above it,
and never more than eight below the foes from floor 30 down, so
`BALANCE.pitExp` did not change.
`pit-exp.spec.ts` holds the entrant within eight levels of the floor's foes
from floor 30 down, never more than four above them, and a team that fights
more never lower. Seeded runs (doc 87) climb the same ramp and pay the main
games' formula since 2026-12-26 (below).

### One formula from the main games (owner 2026-12-26)

Past the opening a knockout pays each team member

`max(1, round(0.13 * base * foe / 7 * ((2 * foe + 10) / (foe + own + 10)) ^ 2.5))`

with `base` the species' base EXP (EoS's), `foe` the foe's level and `own`
the level of the member paid (`mainSeriesExp`, `BALANCE.expFormula`). It is
the main games' formula from generation 5 on. The 2.5 is theirs. The 0.13 is
ours, fitted so that three wins a floor keep a team at the recommended level.
It replaced a share of EoS's award that changed by dungeon (×0.8 in dungeons
12 to 40, ×0.4 from 70 on), which no single number could keep on the ladder:
the late dungeons are long, and a share that suited one act ran over or under
the next.

Who pays what:

| run | award |
|---|---|
| dungeons 1-7, their jobs and rescues | EoS's, ×1.0 (unchanged) |
| dungeons 8-104, their bosses, jobs and rescues | the formula |
| Daily Descent, Weekly Trial | the formula (was EoS's ×0.4); nothing leaves the run |
| weekly raid, Act 4's story descents | the formula (was EoS's ×0.4) |
| the tutorial | EoS's ×0.4 at its authored level (unchanged) |
| the Pit of 104 Trials | its own (unchanged, above) |
| the Marowak Dojo, the Colosseum, sparring | no EXP |

What did not change: every member is paid in full, half for a foe only
regular attacks hurt (`BALANCE.regularOnlyExpScale`), Exp. Elite, the bright
café meal and the exclusive items' share on top, at least 1, and the level
cap. A member held at a first-clear cap is paid for its real level.

A team's level on arrival, every dungeon before it cleared once (each kill
the floor's spawn-table average, plus the bosses; `progression.spec.ts` pins
the level after all 104 dungeons):

| kills a floor | dungeon 10 | 14 | 20 | 27 | 40 | 60 | 80 | 104 |
|---|---|---|---|---|---|---|---|---|
| recommended level / boss | 12 / 17 | 15 / 20 | 21 / 26 | 28 / 33 | 40 / 45 | 59 / 64 | 78 / 83 | 100 / 100 |
| 2, share by dungeon | 14 | 17 | 22 | 28 | 38 | 51 | 64 | 91 |
| 2, the formula | 14 | 16 | 20 | 26 | 36 | 52 | 70 | 94 |
| 3, share by dungeon | 15 | 19 | 25 | 32 | 43 | 59 | 78 | 100 |
| 3, the formula | 14 | 17 | 22 | 29 | 40 | 58 | 77 | 100 |
| 4, share by dungeon | 16 | 21 | 27 | 35 | 47 | 66 | 92 | 100 |
| 4, the formula | 15 | 18 | 23 | 31 | 43 | 62 | 83 | 100 |
| 6, the formula | 17 | 20 | 26 | 34 | 47 | 68 | 91 | 100 |

At three kills a floor the team is never more than two levels under a
dungeon's recommended level or five over it, from dungeon 2 to 104. At two it
falls behind by nine at most, at six it runs ahead by fourteen at most.

**A low-level teammate catches up.** A level-70 Machoke pays a level-70
leader 55 EXP and a level-25 teammate 133.

**Dungeons 8 and 9 pay the least.** EXP a floor kill at three kills a floor:

| | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
|---|---|---|---|---|---|---|---|
| share by dungeon | 14.6 | 15.6 | 11.4 | 12.4 | 32.7 | 25.6 | 21.0 |
| the formula | 14.6 | 15.6 | 6.4 | 7.9 | 23.4 | 16.3 | 12.4 |

Their foes average a base EXP of about 35, against 50 in dungeons 6 and 7 and
86 in dungeon 10, and the team arrives three or four levels over their
recommended level, which the formula pays less for. A team at three kills a
floor gains no level in either, and still leaves both two or three levels
over the next dungeon's recommended one.

In a party each game works out its own team's EXP from the foe's species and
level, so a member on an older build is paid by the older rule for its own
team and nothing between the two games disagrees.

### The main quest's line (owner 2026-12-29)

Players noticed "Surrounded Sea being full of fully evolved mons out of
nowhere". Dungeon 10 averaged 467 base stats between neighbors at 299 and 330.
So each main quest dungeon now has a line its wild Pokémon may not be over on
average (`BALANCE.mainQuestStrength`, straight lines between the rows):

| dungeon | 1 | 10 | 20 | 40 | 104 |
|---|---|---|---|---|---|
| average base stats | 300 | 330 | 390 | 440 | 510 |

- **It only tones down.** A dungeon over its line has every wild Pokémon's
  stats multiplied by one number, line over average. 42 of the 104 are over it,
  26 of them by 5% or less. A dungeon under it is as it was. Who lives where does not
  change, and neither does any level.
- **The scaling is the Pit's** (`applyFoeStrength`, doc 106 §3.1): the share a
  stat has from the species is multiplied, the share every body gets for its
  level is not.
- **One number for the dungeon, not one a floor.** The Pit's is a floor's. Here
  that would flatten a dungeon that gets harder on its way down: Temporal Tower
  goes from 381 to 540.
- **The average** is that of the regular floors, each as its table spawns.
- **EXP is what it was** (`FoeStrength.exp` stays 1), so a toned-down Pokémon
  pays what the same species at the same level always paid.
- **A recruit has its species' own stats.** The factor is the wild body's, and
  one that joins gets a body of its own from its species and level.
- **Expeditions only**, with their jobs and rescues
  (`DungeonRunService.wildStrength`). Not the Pit, a raid, the Daily Descent, the
  Weekly Trial or a story run, so no generator version moves. Not an Act 4 story
  descent either: it has a level of its own, off the dungeon's place. Bosses,
  outlaws and story encounters are not wild and keep their stats.

**In a party the number of the player who set out counts.** The run start
carries it (`RunStartPayload.wildStrength`), and so does the answer to a
rejoiner. Two games with different tables therefore still agree. An older game
does not read the field, and says so by not advertising `wsv` in its presence:

| who is on an older game | what happens |
|---|---|
| a member, as the run sets out or is resumed | nobody's wild Pokémon are toned down, for that run |
| the player who sets out | the same: no word means no toning down |
| somebody who joins a toned-down run later | they are not offered the run and stay in town until they reload, as with the Pit's order of the day (doc 106 §5.3) |

The gate says it, under Rules, where the number is 0.95 or less
(`sayUpTo`, 16 dungeons).

**The ten most toned down**, by `pnpm sim:main-quest` (the opening simulator,
the same teams and seeds before and after). Every quiz starter with every tenth
partner, two runs a pair, at the dungeon's recommended level, with 10 Oran
Berries, 5 Sitrus Berries and 5 Reviver Seeds:

| # | dungeon | Lv | average base stats | stats × | reach the boss | clear | floors survived |
|---|---|---|---|---|---|---|---|
| 10 | Surrounded Sea | 12 | 467 → 330 | 0.71 | 5% → 32% | 3% → 5% | 5.0 → 7.9 of 10 |
| 36 | Hidden Land | 36 | 506 → 430 | 0.85 | 0% → 1% | 0% → 0% | 8.0 → 10.8 of 23 |
| 27 | Spacial Rift | 28 | 475 → 408 | 0.86 | 0% → 1% | 0% → 0% | 7.6 → 10.6 of 23 |
| 32 | Miracle Sea | 32 | 465 → 420 | 0.90 | 15% → 31% | 13% → 23% | 7.6 → 8.9 of 12 |
| 26 | Temporal Tower | 27 | 445 → 405 | 0.91 | 0% → 0% | 0% → 0% | 9.3 → 10.8 of 23 |
| 49 | Darknight Relic | 49 | 492 → 450 | 0.91 | 0% → 0% | 0% → 0% | 6.5 → 8.1 of 28 |
| 30 | World Abyss | 31 | 449 → 415 | 0.92 | 1% → 1% | 0% → 0% | 10.1 → 12.1 of 24 |
| 54 | Deep Sealed Ruin | 53 | 492 → 455 | 0.93 | 0% → 0% | 0% → 0% | 5.8 → 6.7 of 27 |
| 29 | Concealed Ruins | 30 | 446 → 413 | 0.93 | 0% → 1% | 0% → 0% | 9.5 → 11.3 of 22 |
| 57 | Joyous Tower | 56 | 492 → 459 | 0.93 | 0% → 0% | 0% → 0% | 7.6 → 9.3 of 34 |
| | *for comparison* | | | | | | |
| 9 | Northwind Field | 11 | 299 | 1 | 83% | 3% | 8.8 of 9 |
| 11 | Mt. Faraway | 13 | 330 | 1 | 68% | 3% | 10.4 of 11 |

Read the floors, not the clears. The simulated team fights whatever it meets to
the end and never goes home to rest, so past the opening it seldom reaches a
boss either way. Surrounded Sea goes from half its floors to
four in five and is still a little harder than its neighbors.

### What stays hard in the opening

What stays hard: a solo team that skipped the tutorial (no bag) clears Mt.
Thunder 10% of the time and Mt. Blaze 19%. Zapdos is the least eased of the
five bosses (Lv 10, its HP wall halved, the guardian kit in the game where
the sim gives every boss its level kit, so the sim reads it softer than it
plays). It was not part of this change.

### Western Cave's Mewtwo retuned (2026-12-16)

#6785 moved every level kit onto the modern level-up lists
(`docs/audit/modern-learnsets.md` §3). Mewtwo, eased above with its
Explorers kit (Disable, Confusion, Barrier: one 50-power attack), came out
of it at Lv 10 with Life Dew, Confusion, Swift and Ancient Power: three
attacks, two of them 60-power, and a heal for its side. Its fight got
harder, while every other opening guardian's got softer or stayed. The
weak-kit starters' parties fell hardest.

**Measured** with `OPENING_SIM_RUNS=3 OPENING_SIM_PARTNER_STEP=5
OPENING_SIM_DUNGEONS=western-cave OPENING_SIM_LEVEL=12 pnpm run
sim:opening`, every candidate from the same build and seeds, through the
sim's what-ifs `OPENING_SIM_BOSS_HP_SCALE` and `OPENING_SIM_BOSS_KIT`. The
targets are the table above's Western Cave row (41 / 16 / 92). "Distance"
sums the three gaps. "Spread" is the standard deviation of the 19 starters'
clear rates, with the worst starter's rate in brackets.

| Mewtwo | solo played / solo skipped / party played | distance | spread, solo played | spread, party played |
|---|---|---|---|---|
| modern kit, HP scale 0.5 (before) | 54 / 22 / 76 | 35 | 26.5 (11) | 21.2 (19) |
| modern kit, HP scale 0.45 | 61 / 29 / 84 | 41 | 26.2 (22) | 17.6 (32) |
| modern kit, HP scale 0.4 | 69 / 36 / 88 | 52 | 25.5 (22) | 15.8 (39) |
| modern kit, HP scale 0.35 | 77 / 41 / 93 | 62 | 20.5 (44) | 12.6 (49) |
| Disable, Life Dew, Confusion, Swift (its list before Lv 8), HP scale 0.5 | 68 / 36 / 85 | 54 | 23.9 (27) | 18.1 (35) |
| **Disable, Confusion, Barrier, HP scale 0.5 (after)** | **77 / 38 / 97** | 63 | 21.5 (33) | **7.4 (67)** |
| Disable, Confusion, Barrier, HP scale 0.6 | 68 / 27 / 95 | 41 | 25.6 (22) | 11.0 (51) |

The solo targets cannot be met by easing Mewtwo. The solo rows were already
13 and 6 points over them before this change, and both levers raise every
row. The solo gain is the team side's: modern kits gave Squirtle, Shinx and
Eevee new attacks (modern-learnsets §1.1), as at Mt. Blaze, where the audit
kept the same gain. So the levers are compared on what they can reach, the
party row and the spread:

- **A lower HP wall** reaches the party target only at 0.35 (93). There it
  is as far from the targets as the kit (62 against 63), and its party
  spread is wider (12.6 against 7.4, worst starter 49 against 67).
- **The Explorers kit** has the smallest spread of every candidate, and it
  gives the weak-kit starters back their parties of before #6785
  (Chikorita, Vulpix, Cyndaquil 98 / 96 / 84 in the audit's "before").
  It is also the fight the owner chose on 2026-12-09.

**What changed.** Western Cave's registry row names the kit
(`levelKit(def, WESTERN_CAVE_MEWTWO_KIT)`, `BossDef.kit` holding a move
list, read through `bossFixedKit`). It holds exactly where the level kit
would: Mewtwo as itself in its own dungeon, never as a crew's stand-in, a
raid boss or a Pit trial. `BALANCE.openingBossHpScale['western-cave']` stays
0.5. Barrier is not on the modern list (gen 8 dropped it), but the game
plays it, and Disable and Confusion are still on the modern list at Lv 1.
The sim reads the row too (`opening-run-sim.ts`).

By starter, solo played / solo skipped / party played:

| starter | before | HP scale 0.35 | after |
|---|---|---|---|
| Bulbasaur | 73 / 20 / 93 | 93 / 27 / 100 | 93 / 13 / 100 |
| Charmander | 56 / 11 / 75 | 78 / 28 / 100 | 78 / 50 / 100 |
| Chikorita | 33 / 0 / 39 | 53 / 20 / 72 | 47 / 0 / 95 |
| Chimchar | 39 / 17 / 68 | 56 / 28 / 96 | 67 / 28 / 98 |
| Cyndaquil | 11 / 6 / 51 | 44 / 17 / 84 | 67 / 17 / 93 |
| Eevee | 100 / 72 / 100 | 100 / 100 / 100 | 100 / 78 / 100 |
| Mudkip | 53 / 33 / 88 | 93 / 60 / 96 | 87 / 47 / 100 |
| Phanpy | 28 / 22 / 75 | 50 / 39 / 96 | 72 / 44 / 100 |
| Pikachu | 50 / 17 / 86 | 72 / 22 / 96 | 72 / 28 / 100 |
| Piplup | 50 / 17 / 74 | 78 / 39 / 96 | 83 / 33 / 100 |
| Riolu | 56 / 6 / 70 | 89 / 11 / 96 | 33 / 0 / 98 |
| Shinx | 83 / 50 / 96 | 94 / 72 / 100 | 100 / 61 / 100 |
| Skitty | 11 / 0 / 19 | 44 / 17 / 49 | 33 / 11 / 67 |
| Squirtle | 89 / 44 / 96 | 94 / 72 / 100 | 100 / 67 / 100 |
| Torchic | 83 / 0 / 95 | 100 / 39 / 100 | 100 / 44 / 100 |
| Totodile | 78 / 44 / 95 | 100 / 78 / 100 | 100 / 72 / 100 |
| Treecko | 78 / 28 / 93 | 100 / 44 / 100 | 94 / 44 / 100 |
| Turtwig | 22 / 17 / 60 | 56 / 33 / 82 | 72 / 44 / 100 |
| Vulpix | 28 / 6 / 72 | 61 / 22 / 95 | 56 / 33 / 98 |

Riolu is the one starter the kit makes harder solo (56 → 33), not traced
run by run. The likely reason: Confusion, super effective on a Fighting
type, is now the only attack Mewtwo picks, and Barrier raises its Defense
against Riolu's physical kit. Riolu's party clears 98%. Skitty, already the weakest (its Lv 12 kit has one attack), rose in
every column.

## Damage audit 2026-12-06

The owner, after playing Tiny Woods on the new build: the early difficulty
stays ("Bidoof did 2 damage, Tackle is fine, it needs to feel fair") unless
damage is calculated wrong, or in a way the wiki does not tell players. This
section is a report only: no code or balance value changed with it.

**Sources.** The code: `calculatePMDDamage` / `explainPMDDamage`
(`shared/lib/pokemon-data/pmd-damage.ts`), `strikeDamageContext`
(`strike-inputs.ts`), the resolver's crit roll and roll pick
(`combat-resolver.ts`), `landedDamage` (`landed-damage.ts`) and
`applyEnemyDamageTuning` (`balance.config.ts`). The wiki: its "Battle
calculations" and "Damage calculator" sections (`wiki.content.ts`). EoS:
`CalcDamage` in pret/pmd-sky `src/overlay_29_0230BBAC.c`, with the constants
pmdsky-debug names (`symbols/overlay29.yml`, `arm9.yml`). EoS's type step,
`CalcTypeBasedDamageEffects` (type, STAB, pinch, weather, burn), was not
decompiled on 2026-12-06. It is now (`src/type_effectiveness.c`, with
`GhostImmunityIsActive` in `src/overlay_29_0230AB58.c` and the chart in
`src/type_matchup_table.c`, pret/pmd-sky at 0952645 of 2026-12-05), and rows
7c, 7d and 16 were checked against it on 2026-12-13 (below the table).

**EoS's formula**, as decompiled. A and D are the stats after the stage
table, the stat-side abilities (Guts A ×2, Intimidate A ×0.8, Hustle and
Plus/Minus A ×1.5, Marvel Scale D ×1.5) and the stat items (Power Band and
the rest, added). P is the move's power, also multiplied by the offense
stage. Then:

```
base = 153/256 × (A + P) − D/2 + 50 × ln(10 × (L + (A − D)/8 + 50)) − 311
base ÷= 85/64                 attacker not on the team
base  = clamp(base, 1, 999)
hit   = trunc(base × M × move multiplier × random 0.875–1.125)
```

M is type, STAB, pinch, weather, Reflect/Light Screen and the crit (×1.5,
Sniper ×2). The random factor is `(0xE000 + rand(0x4000)) / 0x10000`.

**Ours.** `@smogon/calc`'s generation-9 base damage,
`⌊⌊(⌊2L/5⌋ + 2) × P × A / D⌋ / 50⌋ + 2`, with the calc's own STAB, type,
crit, weather and abilities, rolled 85-100%. The middle of that range, × the
PMD type factor ÷ the main-series one, ÷ 340/256 for an attacker not on the
team, × the PMD multipliers (pinch, Guts, Marvel Scale, Iron Fist, Reckless,
Sniper, Dry Skin, fog and cloudy, Intimidate, Plus/Minus, stat stages, the
move's own rule), spread into 16 rolls from 87.5% to 112.5%,
floored, at least 1. One roll is picked, then burn, the enemy tuning layer,
screens and floor conditions.

| # | Term | Code | Wiki | EoS | Verdict |
|---|---|---|---|---|---|
| 1 | Formula: level, Atk/Def | Main series: `⌊2L/5⌋ + 2` times `P × A / D`, ÷ 50, + 2 | "The generation-9 damage calculator" | Additive: about `0.6 (A + P) − D/2 + L + (A − D)/8` | DEPARTURE (this doc's own rule, doc 83 §6(a), the owner's). The Tiny Woods gap, below. |
| 2 | Which stats | Each body's own Attack, Defense, Sp. Atk and Sp. Def (`attackerStats` / `defenderStats`, `BodyPokemon` in `pmd-damage.ts`), since 2026-12-07 (owner). A caller with no body (the wiki's calculator builds paper ones) gets the stats `createEntityStats` builds: IV 15 (`BALANCE.statIv`), EV 0. Before, the calc rebuilt both sides at IV 31 | The calculator prints the body's Attack and Defense | The body's own stats | Match (was BUG, minor: two stat sets, about ±2% of damage at Lv 5-40, up to ~5% at Lv 100). |
| 3 | Stat changes on the sheet | Everything that changes the four stats reaches the damage, because the damage reads them: vitamins, held stat items, Aggressor and Defender (×1.2 / ×0.8), an outlaw's ×1.1 Attack and Defense, a Mega forme, a level-capped build, a Colosseum kit (since 2026-12-07) | The status panel's IQ line: "Attack and Sp. Atk ×1.2; Defense and Sp. Def ×0.8"; the wiki's IQ table says Works | Aggressor is +1 offense stage on the holder's hits and −1 defense stage on hits it takes; Defender the reverse | DEPARTURE in size (×1.2 / ×0.8 on the stat, where EoS moves a stage), was BUG: before 2026-12-07 only `combatBonuses` reached the damage, as a ratio, and Aggressor, Defender and an outlaw's edge changed no damage at all. |
| 4 | Move power | Main-series base power (Tackle 40) | The move pages show it | EoS's scale (Tackle 6 on doc 01's EoS side), plus Ginseng | DEPARTURE (doc 83 §6(a)). Power and formula go together: EoS's formula at power 40 gives about 33 for a Lv 5 Tackle. |
| 5 | Regular attack | Typeless, wearing Tackle's numbers: power 40, physical, contact | "No type, no STAB, ignores weaknesses and resistances, hits Ghosts" | Typeless | Documented 2026-12-14 (#6479): the wiki says it hits with Tackle's numbers, power 40, physical, contact, and that Wooloo's Fluffy halves it. |
| 6 | STAB | ×1.5 (Adaptability ×2), inside the calc | ×1.5 (×2) | ×1.5 | Match. |
| 7a | Type: hit and resist | ×1.4, ×0.7 | Table | ×1.4 (raw 0x166), about ×0.7 | Match. |
| 7b | Type: main-series immunity | ×0.5 delivered: the calc rolls the immune slot neutral and the chart halves it (`isHalvedImmunity`), since 2026-12-06 (#5647, #5657). Before, declared ×0.5 and delivered as a flat 1: the calc returned 0 and no ratio recovered it | "Worked out as if the hit were neutral, then halved", "It had little effect" | ×0.5 (`MATCHUP_IMMUNE_MULTIPLIER`) | Match (was BUG, documented: the wiki said "does exactly 1"). |
| 7c | Type: no ×0 pairing | No type pairing is ×0. Every main-series immunity is ×0.5 ("It had little effect"), Ghost on Normal and Electric on Ground included since 2026-12-14 (owner 2026-12-10, epic #84); Normal and Fighting on Ghost since 2026-12-06 (#5647 Option A). Only an ability, item or status is an immunity (Levitate against Ground, Volt Absorb, Flash Fire, Wonder Guard). A one-hit-KO move still fails on a main-series immune matchup, as in EoS | "No type is immune to another" | No type pairing is ×0. Every immune pairing is ×0.5, Normal and Fighting on an unexposed Ghost included; the OHKO moves fail on an immune matchup (decompiled 2026-12-13, below) | Match (was DEPARTURE until 2026-12-14: Ghost on Normal and Electric on Ground dealt zero). |
| 7d | Erratic Player | ×1.7 / ×0.5 / ×0.25, the attacker's skill only, and only on a real swing: a near-neutral composite (×0.98, a weakness and a resistance) is ×1 (owner 2026-12-10, epic #84) | The table's column, and the ×0.98 row | ×1.7 / ×0.5 / ×0.25 when the attacker OR the defender has it, except on the regular attack and a thrown item; per slot, so a weakness and a resistance give ×0.85 (decompiled 2026-12-13, below) | Values: match. Side: MISMATCH. A defender with Erratic Player takes ×1.4 / ×0.7 / ×0.5 here, where EoS gives it ×1.7 / ×0.5 / ×0.25. Near-neutral: DEPARTURE by the owner's call (2026-12-10). |
| 8 | Foe factor | ÷ 340/256 (= ×64/85) for an attacker not on the team | Said, "about ×0.75" | ÷ 85/64 | Match. |
| 9 | Enemy tuning | ×0.9 to Lv 15, ×1.2 to Lv 35, ×1.5 to Lv 50 and ×0.9 again from Lv 51, by the attacker's level (since 2026-12-13, wild-move-variance §8), ×0.85 more for a ranged move; bosses ×0.8, raid bosses ×0.85 (×1.4 enraged); rounded, at least 1 | Said | None | DEPARTURE (this doc, "Approach"). |
| 10 | Random | 85-100% taken at its middle, then 16 rolls 87.5-112.5%, floored | Both said | 87.5-112.5%, mean 1.0 | The spread matches. The middle step's cost is documented since 2026-12-14 (#6479): the wiki says it is 7.5% under the top on paper and about 14% at Tiny Woods' single digits (the 85% end is floored first), on a Lv 5 Charmander's regular attack into a Lv 1 Fomantis (5-7, middle 6). |
| 11 | Critical hit | 12% for every move (+15 Super Luck, +15 Sharp Shooter, +15 Type-Advantage Master), ×1.5, Sniper ×2; ignores the attacker's drops and the defender's raises | All said, with "every move has the same chance" | Per-move rate, ×1.5, Sniper ×2; stages are not touched | Multiplier: match. Rate: DEPARTURE (said). Stage rule: DEPARTURE kept from the main-series calc (`pmdStageFactors`), said. |
| 12 | Stat stages | EoS's offensive table as a factor on the damage: the attacking stage read straight (+10 ×1.85, −10 ×0.5), the defending stage read from the other end and divided out (−10 ×1.85 through, +10 halves). Before 2026-12-07 a table that was not EoS's (+10 ×2.25, −10 ×0.25), so +10 Attack into −10 Defense was ×9 | Said | `OFFENSIVE_STAT_STAGE_MULTIPLIERS` (×0.5 to ×473/256) on A and P, `DEFENSIVE_STAT_STAGE_MULTIPLIERS` (×7/256 to ×844/256) on D, inside the formula | DEPARTURE, follows from row 1, measured (below). |
| 13 | Stat items, vitamins | Added to the body's stats, which the formula reads (row 2), since 2026-12-07. Before, `(A + bonus) / A` and `D / (D + bonus)` on the damage | Said | Added to A and D inside the formula | Match in placement; the formula they sit in is row 1's DEPARTURE. |
| 14 | Abilities | The calc's own, in main-series form (Hustle, Rivalry ×1.25, Technician). Here: pinch ×2 under 25%, Guts damage ×2, Marvel Scale ÷1.5, Intimidate ×0.8, Huge/Pure Power ×1.5 on a physical hit when the resolver's 33% roll lands (since 2026-12-07; it was the calc's ×2 on every hit), Iron Fist and Reckless ×1.5, Sniper, Dry Skin's Fire ×1.5 | Each ability's own line says what it does | On A and D: Guts ×2, Intimidate ×0.8, Marvel Scale D ×1.5, Huge/Pure Power ×1.5 on a third of hits, Hustle ×1.5, Rivalry ±1 stage. Iron Fist and Reckless ×1.5 on the move. | Iron Fist, Reckless, Sniper, Huge/Pure Power: match. The rest: DEPARTURE, each said in its line. |
| 15 | A suppressed ability | A caller that names the body's abilities and has none for the calc hands it the dex's "No Ability" (`calcAbilityFor`), since 2026-12-07. Before, `@smogon/calc` filled in the species' first (`options.ability \|\| species.abilities[0]`) | Gastro Acid: no ability | No ability | Match (was BUG: a suppressed Wooloo kept Fluffy, and a Mega Mawile would have kept the calc's Huge Power once this file applied it). |
| 16 | Burn | ×204/256 (`BALANCE.burnDamageScalar`, about ×0.8) on every damaging hit a burned attacker lands, physical or special, after the roll, rounded down, at least 1; not on a flat hit, and not for a Guts holder (`burnWeakens`, `landed-damage.ts`), since 2026-12-20 (owner, #7048 (a)). Before, ×0.75 on physical hits only | Said: the Battle calculations page, the calculator's burn step and the Status panel's burn row | ×204/256 (about ×0.8) on every hit a burned attacker lands, physical or special, Guts or not. It is in the type step, not in `CalcDamage` or its `damage_mult` (decompiled 2026-12-13, below) | Match, except Guts: a recorded DEPARTURE (owner 2026-12-20, #7048 (a)), a burned Guts holder is not weakened here. Was MISMATCH in size (×0.75), reach (special hits) and Guts. |
| 17 | Weather, screens | Sun, rain and sand through the calc; fog and cloudy here; screens ×0.5 | Said | In the type step; cloudy and fog; screens ×0.5 | Match as far as doc 17 audited; not re-audited here. |

### Rows 7c, 7d and 16 against the decompile (2026-12-13)

pret/pmd-sky decompiled `CalcTypeBasedDamageEffects`, the multiplier
`CalcDamage` puts on its base before the crit, the screens and the random
factor. The constants are fixed point over 256
(`asm/overlay_10_rodata_022C464C.s`). No code or balance value changed with
this check.

- **The type factor.** For each of the defender's two types the game reads
  a matchup and multiplies in that matchup's factor: ×0.5 immune (0x80,
  `MATCHUP_IMMUNE_MULTIPLIER`), ×181/256 resisted, ×1 neutral and ×358/256
  super effective. An immune matchup has no zero factor, so no pairing does
  zero. The chart's immune cells are Ghost on Normal, Electric on Ground,
  Ground on Flying, Psychic on Dark and Poison on Steel. Normal and Fighting
  read neutral there, and `GhostImmunityIsActive` turns them into the
  immune matchup on a Ghost, unless it is exposed (Foresight, Odor Sleuth)
  or the attacker has Scrappy (the ability, or an exclusive item's Scrappy
  effect). That gives the same ×0.5, and records
  `ghost_immunity_activated`. Our Scrappy and Exposed substitution
  (`pmd-damage.ts`) is EoS's rule.
- **Where EoS does deal zero.** These are not type pairings. Ground into
  Levitate (unless Mold Breaker) or a Magnet Rise holder, Fire into Flash
  Fire, and a typed move short of super effective into Wonder Guard all deal
  zero. The OHKO moves (`DoMoveOhko`, Horn Drill, Fissure) also fail on any
  immune matchup or Ghost immunity (`ov29_0230D4A4`), but a damaging move
  does not.
- **Erratic Player.** The Erratic factors (×435/256 ≈ 1.7, ×0.5, ×0.25,
  neutral ×1) replace the plain ones when `IqSkillIsEnabled` holds for the
  attacker or the defender. The skill does nothing on the regular attack or
  a thrown item (`IsRegularAttackOrProjectile`). This game's regular attack
  is typeless, so that difference cannot show here.
- **Burn.** `if (attacker burned) × BURN_DAMAGE_MULTIPLIER` (0xCC = 204/256)
  sits in the type step with no category test and no Guts test. Guts only
  doubles the attack stat inside `CalcDamage` (physical moves, any bad
  status). So a burned Guts holder's physical hit in EoS is ×2 on A and
  ×0.8 on the damage. `CalcDamage`'s own `damage_mult` carries Me First,
  Reckless and Iron Fist, and no burn. Since 2026-12-20 (owner, #7048 (a))
  the burn here is EoS's ×204/256 on every hit, Guts holders still exempt,
  and burn's own damage is EoS's too: 6 HP at the end of the next turn,
  then every 50 turns (`BALANCE.statusDot.burn`, whose comment cites
  `BURN_DAMAGE`, `BURN_DAMAGE_COOLDOWN` and `ActivateEndOfTurnEffects`).

### Stat stages against EoS's formula (row 12, 2026-12-07)

The Discord pass of 2026-12-04 reported stacked buffs and debuffs one-shotting
everything (Belly Drum Azumarill, Mega Mawile). Three terms stacked
multiplicatively here: a stage table that was not EoS's (+10 ×2.25, and
−10 Defense ÷0.25, so ×4 through), and the calc's main-series Huge Power, ×2
on every physical hit. The worst stack was ×18.

EoS's two stage tables (pret/pmd-sky `asm/overlay_10_rodata_022C490C.s`,
pmdsky-debug's names) cannot be lifted onto this formula as they stand. The
defensive one is ×7/256 at −10, and EoS's Defense only subtracts half of
itself from a sum, so ×0.03 Defense gives about ×2 damage there and would
give ×37 here. What each table does to EoS's damage was measured instead,
EoS's formula on main-series stats at IV 31 (Lv 5–100, power 0 and 10,
the attacker's base stat at or above the defender's: 50/50 to 150/100; where
the defender's dwarfs it, EoS's numbers run far past these), with a
throwaway script:

| Stage | Attack in EoS | Table here | Defense in EoS | Mirror here |
|---|---|---|---|---|
| +1 | ×1.22–1.29 | ×1.2 | ×0.69–0.85 | ×0.8 |
| +2 | ×1.33–1.43 | ×1.3 | ×0.14–0.70 | ×0.7 |
| +4 | ×1.55–1.72 | ×1.5 | ×0.01–0.46 | ×0.63 |
| +10 | ×1.9–2.4 | ×1.85 | about 1 damage | ×0.5 |
| −1 | ×0.71–0.77 | ×0.8 | ×1.15–1.32 | ×1.2 |
| −4 | ×0.46–0.59 | ×0.63 | ×1.35–1.74 | ×1.5 |
| −10 | ×0.27–0.44 | ×0.5 | ×1.5–2.4 | ×1.85 |

So an Attack stage is EoS's offensive table read straight, and a Defense
stage the same table read from the other end (`defenseStageMultiplier`). A
+10 attacker into a −10 defender is ×3.4, where EoS gives ×2.4–3.9. Raised
Defense is the one departure: EoS walls a Pokémon at +4 (about 1 damage on an
even match-up), and this game does not follow it there. A ratio of EoS's
formula per hit was tried and dropped: on these stats it is unstable (×300 to
a defender whose stat dwarfs the attacker's, ×0.27 from +2 Defense).

Huge Power and Pure Power are EoS's rule now: ×1.5 on a physical hit when a
33-in-100 roll lands, drawn by the resolver for a holder's physical hit
only. With the roll, the worst stack is ×5.1. Belly Drum (Attack to stage
20) and the stage caps (0–20) were already EoS's and are unchanged; a stat
move's step count was held to EoS's on 2026-12-05.

### The Tiny Woods gap

"Explorers of Sky parity" measured a Lv 5 team member hitting Tiny Woods'
foes for 6.1-7.2 against 12.4-13.6 on Beach Cave. Row 1 is the cause.

Measured over `explainPMDDamage`: 12 starters' Tackle into the 19 Tiny Woods
species it can hit, abilities left out, with a throwaway script that is not
committed. EoS's formula is put on the same calc stats and EoS's Tackle
power of 6.

| Lv 5 into | EoS formula, our stats | ours before rounding (base × STAB × type) | after the integer steps | shipped (the middle of 85-100%) |
|---|---|---|---|---|
| Lv 1 foe | 12.6 | 7.9 | 7.1 | 6.1 |
| Lv 2 foe | 11.7 | 7.0 | 6.2 | 5.3 |

- **The formula's shape, about ×0.6.** At Lv 5 the main-series level factor
  `(⌊2L/5⌋ + 2) / 50` is 0.08, multiplying `P × A / D`, plus 2. EoS's
  formula has no level ratio. It pays about `0.6 × (A + P) − D/2`, and its
  log term adds roughly `L + (A − D)/8`, so even a weak hit lands near the
  attacker's level.
- **Integer steps, about ×0.88.** The calc floors at each step, and the 16
  rolls are floored again. That is a large share of a single-digit hit.
- **The middle of 85-100%, about ×0.86** (row 10).

The stats are not the cause: EoS's formula on our stats (11.7-12.6) lands
on the EoS figures computed with EoS's own (12.4-13.6). Nor is it the early
game alone: at equal levels the formula gives 14.8 against our 5.4 at
Lv 10, and 24.9 against 9.1 at Lv 20. A foe's hit is short by the same
factor. A Lv 2 foe's Tackle into a Lv 5 starter is 1.1 here, after ×0.9,
and 2.6 on EoS's formula. That is the owner's "Bidoof did 2".

So the gap is the documented departure in row 1, and nothing in it is a
miscalculation. The bugs above (rows 2, 3, 7b and 15, all fixed since) were
real, but none of them moved the Tiny Woods numbers. Wooloo's Fluffy
halving the regular attack (row 5) is the one a Tiny Woods player can
notice.

## Open items

Checked against the code on 2026-12-12. The damage audit's rows that are
not a match or a recorded departure, each with where it stands.

- #6785 done: **Western Cave's Mewtwo fights with its Explorers kit again**
  ("Western Cave's Mewtwo retuned", 2026-12-16). A played party clears
  from Lv 12 97% (was 76%). The solo rows stay over this doc's 2026-12-09
  targets from the team side's modern kits, which no Mewtwo lever lowers.
  The table's last row (the same kit at HP scale 0.6) is the measured way
  back toward them, if the owner wants the solo rows lower.

- #6479 done: **the wiki says what the regular attack hits as** (row 5,
  2026-12-14). The Battle calculations page's "STAB and the regular attack"
  says it hits with Tackle's numbers (`REGULAR_ATTACK_MOVE`): power 40,
  physical, contact, so Wooloo's Fluffy halves it (`REGULAR_ATTACK_WORDS`,
  read off the move data).
- #6479 done: **the wiki says what taking the middle costs** (row 10,
  2026-12-14). The folded steps say it is 7.5% under the top on paper and
  about 14% on a Tiny Woods hit, where the 85% end is floored first
  (`MIDDLE_EXAMPLE`, recomputed from the calculator by
  `wiki.content.spec.ts`).
- #5647 #5657 done: **a main-series immunity the chart halves deals half**
  (row 7b, a732f4380, 2026-12-06). The calc rolls that slot neutral and the
  chart's ×0.5 applies, where it used to land as a flat 1.
- #6480 checked 2026-12-13: **rows 7c, 7d and 16 against the decompile**
  ("Rows 7c, 7d and 16 against the decompile"). Normal and Fighting on Ghost
  are halved in EoS, as #5647 shipped, and Ghost on Normal and Electric on
  Ground are halved too since 2026-12-14 (owner 2026-12-10, epic #84).
  - **Erratic Player helps only its attacker here.** EoS also applies it to
    every hit its holder takes, so a defender with it takes ×1.7 from a
    super-effective move. A change is the owner's call.
  - **Burn matches EoS except for Guts** (row 16, owner 2026-12-20 on
    #7048 (a)). Every hit a burned attacker lands, physical or special, is
    ×204/256, and burn deals 6 HP at the end of the next turn, then every
    50 turns. A burned Guts holder is not weakened, where EoS weakens it: a
    recorded departure, the owner's.
