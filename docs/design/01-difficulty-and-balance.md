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
