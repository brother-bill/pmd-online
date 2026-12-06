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
  enemyDamageScalar: 0.9,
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
   `enemyDamageScalar`, then by `enemyRangedPenalty` when the resolved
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
| 2nd boss | none | Articuno Lv 9, 4.5× HP with a partner | Lv 9, 2.25× (owner 2026-12-06; 1.67× was too soft) |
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
  Drenched Bluff's levels, and Tiny Woods' boss on Koffing's
  (`openingFloorLevelEase`, `openingBossLevelEase`).
- **Opening boss walls.** Frosty Forest's and Mt. Thunder's bosses face a
  leader and partner at 2.25×, not 4.5× (`openingBossHpScale` 0.5; EoS's
  Drowzee is 1.67×, which the owner found too soft for a legendary).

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
- **EXP is EoS's pace × 0.4** (`BALANCE.eosExpLadderScale`). EoS's story
  dungeons climb about two levels each and ours 0.95 (`dungeonLevelSlope`).
  At the full pace a first clear of every dungeon ran four to nine levels
  over the next one's recommendation by dungeon 20, against doc 02 §3's
  ±3. 0.4 is the largest share that holds it, and the opening keeps
  roughly EoS's pace (6.5 kills a level against Beach Cave's 8).
- **Species EoS never had** (Tiny Woods' pool is mostly Gen 5 on) take a
  derived base EXP: the median of the 15 EoS species nearest in BST at the
  same evolution stage. EoS's own yields follow neither BST (r = 0.58) nor
  where a species is first met (r = 0.28), so no closer rule exists. Those
  species pay more than Beach Cave's four (about 38 base on average against
  12). That is why the opening is faster than EoS's before the ×0.4.
- **EoS halves the award for a foe defeated without a move**, and ×1.5 for
  a few flagged foes. The award path does not yet know how the last blow
  landed, so every kill pays the full award.
- **Legendary bosses in the second and third dungeons** come from doc 02's
  dex-order boss map, the owner's design. Their wall is cut to EoS's
  opening size, but a Lv 9 Articuno still beats most solo teams in the sim
  (11% clear). The level gap is EoS's own (Drowzee stands two levels over
  the team), and the species is not.

