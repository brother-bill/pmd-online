# Belly costs audit: Explorers of Sky vs this game

A report only, no code or balance change. On Discord (2026-12-10) the owner
pasted a fan-wiki "Belly Mechanics" table and asked that our belly work like
Explorers of Sky (EoS), "or have more variance". The table was unverified:
two rows were blank (digging through walls, Tight Belt / Wish), and "Passing
off moves/attacks" was unclear. This document sources each row from the
game's own code, says what this game does, and recommends a change for each
difference. The owner approved every recommendation on 2026-12-12
([Decision](#decision-owner-2026-12-12)). The build is a separate ticket,
named in this document's pull request.

Every claim about EoS cites its source. [P] is pmdsky-debug's symbol notes
and headers. [D] is the pret/pmd-sky decompilation (C where it is
decompiled, the matching assembly where it is not). Both are pinned to the
commits under [Sources](#sources), the same two commits
`wild-move-variance.md` used. The fan-wiki table is not used as a source.
Bulbapedia returned 403 and the Mystery Dungeon wiki has no EoS belly page,
so no wiki row is cited either. Where the decomp and the table disagree,
the decomp wins. Claims about this game cite files in this repository as of
`1e09f6d51`.

## Summary

EoS has ONE belly drain, and it is the leader's. It runs after every action
the leader takes ([D] `ActivateEndOfTurnEffects`, called after each
monster's action, `overlay_29_023047B8.c` L541):

```
index = 10
index -= 10 if holding Tight Belt
index -= 1  if holding Stamina Band
index -= 1  if Energy Saver
index += 1  if holding Diet Ribbon, Heal Ribbon or Munch Belt (each)
index += 1  if Gluttony
index  = clamp(index, 0, 19)
drain  = 0.1 * MULTIPLIER[index]  +  LINK_EXTRA[moves in this turn's linked chain]
```

`MULTIPLIER` ([D] `ov10_022C4FC4`, 20 fixed-point entries) is:

| index | 0-5 | 6 | 7 | 8 | 9 | **10** | 11 | 12 | 13 | 14 | 15 | 16 | 17-19 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| x | 0 | 0.1 | 0.25 | 0.5 | 0.75 | **1** | 2 | 4 | 8 | 16 | 32 | 64 | 128 |

`LINK_EXTRA` ([D] `ov10_022C4A5C`) is whole belly points: **+1** for a
chain of 2 moves, **+2** for 3 and **+4** for 4. It is added AFTER the
multiplier, so nothing scales it, not even a Tight Belt.

On top of that drain there are two flat costs: **5** belly when the leader
ends an action standing inside a wall, and **2** belly from a Pokémon that
passes a move on with a Pass Scarf. Nothing else in the game takes belly as
a cost. Breaking walls is free, and so is a throw beyond its turn. The
other belly losses are effects done TO a Pokémon (a Hunger Seed, a Famish
move), not costs.

What that means for the pasted table:

- **Correct:** walking 0.1; Energy Saver 0.075; a ribbon or belt 0.2, or
  0.1 with Energy Saver; Stamina Band 0.075, or 0.05 with Energy Saver
  (it DOES stack, one table row each); passing off 2; ending a turn in a
  wall 5; the apples and the 200 cap.
- **Wrong:** a 4-move link costs **4**, not 3.
- **The blank rows:** a Tight Belt drains **0** (Energy Saver on top does
  not matter, but linked moves still cost). Wish does nothing to the belly.
  Digging through walls costs **0** beyond the step.
- **Half right:** "0 belly immobilizes everyone but the leader" holds only
  for a non-leader whose OWN belly is 0, and per-turn drain never empties a
  non-leader's belly (see row 14).

What this game gets wrong against EoS: the Stamina Band alone (0.05 vs
0.075), how slow-downs combine with each other and with Gluttony, the
in-wall cost (2 vs 5), Absolute Mover's dig (1 vs 0), the Huge and Golden
Apples (which only raise max belly at full belly here), and the linked-move
cost, which is missing. Tight Belt, the three ribbons and belts, and the
Pass Scarf are missing because the items are.

## The rows

Belly is per action of the leader in both games. EoS calls the drain after
every leader action. Ours runs it on the local player's personal clock
(`turn-engine.ts` L2658-L2687, doc 10 §3), which in a solo run is the same
thing.

### 1. Walking (base drain)

- **EoS: 0.1 a turn.** `BELLY_LOST_PER_TURN`, raw `0x199A`, "the closest
  approximation to 0.1" in 16-fraction-bit fixed point ([P]
  `overlay29.yml` L11975). The drain routine uses the same `0x199A`
  literal ([D] `overlay_29_02311010.c` L196-L198). Multiplier row 10 is
  exactly 1 ([D] `ov10_022C4FC4`).
- **Ours: 0.1.** `bellyDrainPerTurnThousandths: 100`
  (`balance.config.ts` L3516), accumulated in thousandths
  (`turn-engine.ts` L2674-L2679).
- **Verdict: SAME.**

### 2. Energy Saver

- **EoS: 0.075.** `IQ_ENERGY_SAVER` takes one off the index ([D]
  `overlay_29_02311010.c` L186-L187), row 9 is x0.75. Our comment said "no
  source found gives its number". This is that source.
- **Ours: x0.75**, `energySaverBellyDrainScale` (`balance.config.ts`
  L3550, `iq-skills.ts` L379-L380).
- **Verdict: SAME** alone. Combinations: see rows 3 and 4.

### 3. Stamina Band, and how slow-downs stack

- **EoS: 0.075 alone, 0.05 with Energy Saver.** The band takes one off
  the index, the same as Energy Saver ([D] `overlay_29_02311010.c` L185).
  The two are summed in the index, so together they land on row 8 (x0.5).
  This is the table's 0.075 / 0.05, and it is how they stack: one row down
  each, not a product of 0.75 x 0.75.
- **Ours: 0.05 alone, and 0.05 with Energy Saver.**
  `staminaBandBellyDrainScale: 0.5` (`balance.config.ts` L3557,
  `item-registry.ts` L1141). The engine takes the SMALLEST of Energy
  Saver's, the band's and a hearty café meal's scale, never a combination
  (`max-belly.ts` L24, #5813). The hearty meal (x0.75,
  `balance.config.ts` L6621) has no EoS counterpart.
- **Verdict: DIFFERENT.** The band alone drains a third less than EoS.
  Energy Saver with the band happens to land on the same 0.05.

### 4. Gluttony

- **EoS: x2, one row UP.** `ABILITY_GLUTTONY` adds one to the index ([D]
  `overlay_29_02311010.c` L191). So Gluttony with Energy Saver is row 10,
  plain 0.1: they cancel. With a ribbon it is row 12, x4.
- **Ours: x2 on top of whichever slow-down won**
  (`gluttonyBellyDrainScalar: 2`, `balance.config.ts` L2849,
  `ability-engine.ts` L358, `turn-engine.ts` L2669-L2673). Gluttony with
  Energy Saver is 0.15 here, not 0.1. Gluttony, Energy Saver and the band
  together are 0.1 here, against EoS's 0.075.
- **Verdict: SAME alone, DIFFERENT in combination.**

### 5. Diet Ribbon, Heal Ribbon, Munch Belt

- **EoS: 0.2 held by the leader, 0.1 with Energy Saver.** Each adds one to
  the index ([D] `overlay_29_02311010.c` L188-L190; item IDs 34, 17 and 50
  in [P] `enums.h` L791, L774, L807).
  - A NON-leader pays when the item is equipped, not per turn. Picking up,
    swapping or starting a floor with a Heal Ribbon or Munch Belt takes 10
    belly. A Diet Ribbon sets that member's belly to 0 ([D]
    `ov29_022F9EA0`, `overlay_29_022F9744.s` L641-L754, called from
    `TryNonLeaderItemPickUp`, `HandleHeldItemSwaps`, `InitTeamMember` and
    `ChangeLeader`).
  - A non-leader holding a Diet Ribbon also cannot eat: `TryIncreaseBelly`
    logs a refusal and returns ([D] `overlay_29_0231516C.s` L2055 onward,
    the item `0x22` check).
- **Ours: none of the three items exists** (no `diet`, `heal_ribbon` or
  `munch` id in `item-registry.ts`).
- **Verdict: MISSING** (the items are missing, not just their belly half).

### 6. Tight Belt, and Wish

- **EoS Tight Belt: 0.** It takes ten off the index ([D]
  `overlay_29_02311010.c` L184), and every row from 0 to 5 is x0. Gluttony
  cannot lift it out of zero. A linked chain still costs its +1/+2/+4,
  because that is added after the multiplier ([D] L199-L200).
- **EoS Wish: no belly effect.** The drain routine reads only the held
  item, Energy Saver, Gluttony and the link counter. `STATUS_WISH` ([P]
  `dungeon_mode/enums.h` L217) appears nowhere in it, and no store to the
  belly field mentions it (method under [Sources](#sources)). The table's
  "during Wish" is not an EoS rule.
- **Ours:** there is no Tight Belt. Wish has no belly effect here either.
- **Verdict: Tight Belt MISSING. Wish SAME** (no effect in either).

### 7. Digging through walls

- **EoS: free.** Absolute Mover makes the holder's mobility
  `MOBILITY_INTANGIBLE` ([D] `overlay_29_022FF898.c` L21-L23), and the
  wall it steps into is smashed by `AbsoluteMoverSmashWall`. That is called
  from `CheckNonLeaderTile` ([D] `overlay_29_0230558C.c` L87-L107) and
  `CheckLeaderTile` ([D] `overlay_29_022F2B3C.s` L772, the call at L798),
  and neither path touches the belly. Rock Smash's `TrySmashWall` ([D]
  `DoMoveRockSmash`, `overlay_29_0232BF88.s` L248) does not either. The
  wall is floor by the time the terrain check runs, so the in-wall 5
  (row 11) is not charged. A dig costs one action's 0.1, like a step.
- **Ours: 1 belly a wall the leader breaks.** `wallBreakBellyCost: 1`
  (`balance.config.ts` L3486), charged only for the leader
  (`turn-engine.ts` L2402, L2426-L2427). Our comment calls it "Forge a
  Path's price (one belly per tile dug)". No EoS source gives a price, and
  [D] shows none. Rock Smash and the Tunnel Wand are free here, as in EoS
  (`wall-dig.ts` L13-L16).
- **Verdict: DIFFERENT** (1 vs 0).

### 8. Linked moves

- **EoS: +1 belly for a 2-move chain, +2 for 3, +4 for 4.**
  - `UseMove` counts the chain from the chosen slot through every following
    move flagged `f_subsequent_in_link_chain` ([D]
    `overlay_29_0232145C.s` L77-L92; the flag is bit 1 of the move's
    flags, [P] `dungeon_mode_common.h` L36-L39). It passes "chain of 2 or
    more" to each move's execution.
  - Each executed move of such a chain adds 1 to a per-monster counter,
    capped at 4 ([D] `ov29_02322374`, `overlay_29_0232145C.s`
    L1396-L1401). pmdsky-debug names that counter `rollout_hit_counter`
    and guesses it counts Rollout hits ([P] `dungeon_mode.h` L452-L454).
    The writes say it counts linked moves.
  - At the end of the leader's action, a counter above 1 adds
    `ov10_022C4A5C[counter]` whole belly points, and then the counter is
    reset ([D] `overlay_29_02311010.c` L199-L201). The table holds
    `{1, 1, 1, 2, 4}` ([D] `overlay_10_rodata_022C490C.s` L72-L74), so a
    chain costs 1, 2 or 4.
  - Only the leader pays (the read is inside the leader branch). Nothing
    scales it, and a chain cut short after its first move costs less.
  - The pasted table's "3 extra for 4 moves" is wrong: it is 4.
- **Ours: no belly cost.** Linked chains exist (doc 30 §1.6, `linkedToNext`
  in `entity-types.ts` L963-L972), taxed only by accuracy,
  `linkedMoveAccuracyScale: 0.9` (`balance.config.ts` L7380).
- **Verdict: MISSING.**

### 9. "Passing off moves/attacks"

- **EoS: 2 belly, paid by the Pokémon that passes a move on to a
  neighbor.** It means the Pass Scarf (item 51, [P] `enums.h` L808), or IQ
  skill 42 (`IQ_PARRY_EXPERT` in [P] `enums.h` L3650). Klutz blocks the
  scarf.
  - In `ExecuteMoveEffect`, a target with either one, which can act, is hit
    by a move with front range ([D] `overlay_29_0232E864.s` L176-L207) and
    has at least `ov10_022C45F8` belly ([D] L208-L214), passes the move to
    an adjacent Pokémon. Not in a fixed-room boss fight (L220).
  - The target loses that amount of belly ([D] L305-L337).
  - `ov10_022C45F8` is 2 ([D] `overlay_10_rodata_022C4584.s` L92-L94).
- **Ours:** no Pass Scarf, and no IQ skill that passes moves.
- **Verdict: MISSING** (with the item).

### 10. Throwing an item

- **EoS: no cost of its own.** A throw is an action, so it pays that
  action's drain (row 1) and nothing more. Every store to the belly field
  in the decomp is listed under [Sources](#sources), and none is on a
  throw path.
- **Ours: the same.** A throw goes through the turn commit
  (`turn-engine.ts` L1719-L1729) and on to the world phase like any item
  use, paying one tick of drain.
- **Verdict: SAME.**

### 11. Ending a turn on a wall

- **EoS: 5 belly per action, leader only, on a wall tile.**
  `ActivateTerrainEffects` ("decreasing hunger in the walls", [P]
  `overlay29.yml` L3670) runs after an action.
  - When the tile under the monster is `TERRAIN_WALL` and the monster is
    the team leader ([D] `overlay_29_022F9744.s` L539-L580; field `0x7` is
    `is_team_leader`, [P] `dungeon_mode.h` L350), it subtracts
    `BELLY_DRAIN_IN_WALLS`: integer part 5, thousandths 0 ([D]
    `overlay_29_rodata_0235179C.s` L412-L414; [P] `overlay29.yml`
    L12599-L12618).
  - It is the same 20/10 warning check as the normal drain.
  - Who stands in a wall: a Pokémon that moves through walls, "the innate
    ability of Ghost types and outside modifiers like Mobile Scarf/Orb"
    ([P] `CanMoveThroughWalls`, `overlay29.yml` L4363). It is NOT the
    wall-breaker: Absolute Mover leaves floor behind (row 7).
- **Ours: 2**, the leader's tile only (`inWallBellyPerTurn: 2`,
  `balance.config.ts` L3501; `turn-engine.ts` L2680-L2686,
  `standsInWall` L2747). The comment already says EoS charges 5 and that 2
  was a deliberate start (#5595).
- **Verdict: DIFFERENT** (2 vs 5, deliberate).

### 12. Starting belly

- **EoS:** a team member's belly and max belly are copied in from its
  team record when the floor's team is built ([D] `InitTeamMember`,
  `overlay_29_022FC9C0.s` L911-L922). The 100 itself is set outside the
  code read for this audit. **UNVERIFIED** here, though no source
  disagrees.
- **Ours: 100**, times Survivalist, plus the Well-rested and café bonuses
  (`turn-engine.ts` L1550-L1556).
- **Verdict: SAME** (unsourced on the EoS side).

### 13. Raising max belly, and the cap

- **EoS:** `TryIncreaseBelly(restore, maxBoost)` raises max belly by
  `maxBoost` when the belly was already full, OR when `restore` is 999
  ([D] `overlay_29_0231516C.s`, `TryIncreaseBelly` from L2055). It caps
  max belly at 200 (`0xC8`, L2199). The callers ([D]
  `overlay_29_0231CBC8.c` L360-L368, L432-L434):

  | item | restores | max belly + | raises when |
  |---|---|---|---|
  | Apple | 50 | 5 | belly full |
  | Big Apple | 100 | 10 | belly full |
  | Huge Apple | 999 | 10 | **always** |
  | Golden Apple | 999 | 50 | **always** |

- **Ours:** the same amounts and the same 200 cap (`item-registry.ts`
  L898-L906, `maxBellyCeiling: 200` at `balance.config.ts` L3567). But the
  raise happens only when the eat gained nothing (`gained === 0`,
  `item-use-handler.ts` L1120), so a Huge or Golden Apple eaten hungry
  raises nothing.
- **Verdict: DIFFERENT** (Huge and Golden Apple), SAME otherwise.

### 14. At 0 belly

- **EoS, leader:** 1 HP per action at 0 belly ([D]
  `overlay_29_02311010.c` L235, `DAMAGE_SOURCE_HUNGER`). A sleeping or
  petrified leader is woken first (L234).
- **EoS, everyone else:** a NON-leader whose own belly is 0 takes no
  action ([D] `dungeon_ai_movement.c` L88). Its damage is forced to 1 ([D]
  `overlay_29_0230BBAC.c` L200-L210). Per-turn drain never empties a
  non-leader's belly (row 1 is leader-only). It reaches 0 only through
  something done to it: a Famish move (-10, [D] `overlay_29_0232CF74.c`
  L7-L12, `ov10_022C45BC` = 10), or a Diet Ribbon equipped (row 5). The
  table's "immobilizes everyone but the leader" is that rule, not a team
  rule.
- **Ours:** the leader loses `starvationDamagePerTurn: 1`
  (`balance.config.ts` L3541, `turn-engine.ts` L2702-L2709). Allies have
  no belly of their own (`turn-engine.ts` L2395-L2397).
- **Verdict: SAME for the leader.** DIFFERENT for partners, but moot while
  we have neither the ribbons nor Famish.

## Verdicts at a glance

| # | row | EoS | ours | verdict |
|---|---|---|---|---|
| 1 | walking | 0.1 | 0.1 | SAME |
| 2 | Energy Saver | 0.075 | 0.075 | SAME |
| 3 | Stamina Band | 0.075; 0.05 with Energy Saver | 0.05; 0.05 | DIFFERENT |
| 4 | Gluttony | x2, one row up (with Energy Saver: 0.1) | x2 after the min (0.15) | SAME alone, DIFFERENT combined |
| 5 | Diet / Heal Ribbon, Munch Belt | 0.2 (leader); -10 or 0 on equip (others) | no items | MISSING |
| 6 | Tight Belt / Wish | 0 / no effect | no item / no effect | MISSING / SAME |
| 7 | digging through walls | 0 | 1 a wall | DIFFERENT |
| 8 | linked 2 / 3 / 4 moves | +1 / +2 / +4 | 0 | MISSING |
| 9 | passing off (Pass Scarf) | 2 | no item | MISSING |
| 10 | throwing | the action's 0.1 | the action's 0.1 | SAME |
| 11 | ending a turn in a wall | 5 | 2 | DIFFERENT |
| 12 | starting belly | 100 (UNVERIFIED) | 100 | SAME |
| 13 | max belly raise, cap | full belly, or always for Huge/Golden; 200 | full belly only; 200 | DIFFERENT |
| 14 | 0 belly | leader -1 HP; a non-leader at 0 idles | leader -1 HP; allies have no belly | SAME / moot |

## Recommendations

EoS-faithful first. Where a row is kept different on purpose, the variance
option says what we gain.

1. **Adopt EoS's index model for the drain** (rows 3 and 4). Each
   slow-down is one step down the multiplier table and each speed-up one
   step up. The table is copied whole, clamped to its 20 rows. That gives
   the band 0.075, Energy Saver with the band 0.05, and Gluttony with
   Energy Saver 0.1. It replaces the "smallest wins" rule of #5813, which
   was our own pick, not EoS's. The hearty café meal is ours. Make it one
   more slow-down step, so a meal with Energy Saver is 0.05, like the
   band. Or keep the meal on "larger of it and Energy Saver" if the owner
   still wants a meal never to stack with the skill (#5813's intent).
   - *Variance option:* the index model IS the variance EoS has. Items,
     skills and abilities push the rate by whole steps (x0.1 to x128), so
     two teams drain very differently. Keeping "smallest wins" flattens
     that.
2. **Charge linked moves** (row 8): +1, +2, +4 belly for an executed chain
   of 2, 3, 4 moves, leader only, after any scale. This is the one cost EoS
   puts on links besides PP, and it is what makes a 4-link a choice rather
   than free damage.
   - *Variance option:* none needed. It already scales with the chain.
3. **Ending a turn in a wall: 5** (row 11), EoS's number. #5595 started at
   2 to see how phasing feels.
   - *Variance option:* keep 2 if playtests say Ghost leaders feel punished.
     The cost is only ever the leader's, so it is low risk either way.
4. **Absolute Mover digs free** (row 7): `wallBreakBellyCost` 1 → 0. EoS
   charges nothing, and the in-wall cost does not apply either, because the
   wall is gone.
   - *Variance option:* keep 1. It is our own price, and the one thing that
     makes a digging leader think before tunneling. If kept, the comment
     should stop calling it an EoS price.
5. **Huge and Golden Apples always raise max belly** (row 13), as a 999
   restore does in EoS, instead of only when eaten at full belly.
6. **The missing items** (rows 5, 6, 9): Tight Belt, Diet Ribbon, Heal
   Ribbon, Munch Belt and Pass Scarf do not exist here. Their belly effect
   is one row of the index model (Tight Belt ten rows down, each ribbon or
   belt one row up) or a flat 2 (Pass Scarf). Nothing to build until the
   items are added. Adding them is content work beyond this audit. If they
   come, Tight Belt is the cheapest win: one line in the index model.
7. **No change:** walking, Energy Saver alone, throwing, Wish, the starting
   belly, the 0-belly leader, partners' bellies.
8. **More variance beyond EoS** (the owner's "or"), not recommended now: a
   per-dungeon drain step (a scorching or freezing dungeon one row up) would
   be a single field on the dungeon definition fed into the same index. It
   is not in EoS. Ship the EoS model first and see whether it is enough.

## Decision (owner, 2026-12-12)

Approved: belly costs become EoS-faithful on every row above, with no
variance exceptions. The build ticket filed with this audit builds exactly
this list:

1. The step table replaces "smallest wins" (#5813). Stamina Band alone
   0.075, with Energy Saver 0.05. Gluttony with Energy Saver 0.1. The
   hearty café meal is one more slow-down step, as recommendation 1 says
   first.
2. A linked chain of 2, 3 or 4 executed moves costs +1, +2 or +4 belly,
   leader only, after any scale.
3. Ending a turn in a wall costs 5 (`inWallBellyPerTurn` 2 → 5).
4. Absolute Mover digs for free (`wallBreakBellyCost` 1 → 0).
5. Huge and Golden Apples raise max belly whether or not the belly was
   full.

Tight Belt, Diet Ribbon, Heal Ribbon, Munch Belt and Pass Scarf wait until
those items exist. Their belly rules are rows 5, 6 and 9 above. The per-dungeon
variance in recommendation 8 is not built.

## Sources

- [P] pmdsky-debug, commit `5ab2adc61b3eacbece68a0df9ab41a1eabbac262`:
  - [`symbols/overlay29.yml`](https://github.com/UsernameFodder/pmdsky-debug/blob/5ab2adc61b3eacbece68a0df9ab41a1eabbac262/symbols/overlay29.yml):
    `ActivateTerrainEffects` (L3670), `CanMoveThroughWalls` (L4363),
    `ActivateEndOfTurnEffects` (L6235), `TryDecreaseBelly` (L7029),
    `TryIncreaseBelly` (L7043), `UseMove` (L8306), `ExecuteMoveEffect`
    (L8572), `TrySmashWall` (L9048), `AbsoluteMoverSmashWall` (L9066),
    `BELLY_LOST_PER_TURN` (L11975), `BELLY_DRAIN_IN_WALLS_INT` /
    `_THOUSANDTHS` (L12599-L12618).
  - [`headers/types/dungeon_mode/dungeon_mode.h`](https://github.com/UsernameFodder/pmdsky-debug/blob/5ab2adc61b3eacbece68a0df9ab41a1eabbac262/headers/types/dungeon_mode/dungeon_mode.h):
    `struct monster` `is_team_leader` (L350), `belly` (L421),
    `rollout_hit_counter` (L452-L454).
  - [`headers/types/dungeon_mode/dungeon_mode_common.h`](https://github.com/UsernameFodder/pmdsky-debug/blob/5ab2adc61b3eacbece68a0df9ab41a1eabbac262/headers/types/dungeon_mode/dungeon_mode_common.h):
    `struct move` flags (L36-L39).
  - [`headers/types/common/enums.h`](https://github.com/UsernameFodder/pmdsky-debug/blob/5ab2adc61b3eacbece68a0df9ab41a1eabbac262/headers/types/common/enums.h):
    items (L774 Heal Ribbon, L787 Tight Belt, L791 Diet Ribbon, L795
    Stamina Band, L807 Munch Belt, L808 Pass Scarf), `ABILITY_GLUTTONY`
    (L2959), `IQ_ABSOLUTE_MOVER` (L3621), `IQ_ENERGY_SAVER` (L3624),
    `IQ_PARRY_EXPERT` (L3650).
  - [`headers/types/dungeon_mode/enums.h`](https://github.com/UsernameFodder/pmdsky-debug/blob/5ab2adc61b3eacbece68a0df9ab41a1eabbac262/headers/types/dungeon_mode/enums.h):
    `TERRAIN_WALL` (L27), `STATUS_WISH` (L217).
- [D] pret/pmd-sky decompilation, commit `0952645cc9ef21b19945f9c1fd36499704dabd81`:
  - [`src/overlay_29_02311010.c`](https://github.com/pret/pmd-sky/blob/0952645cc9ef21b19945f9c1fd36499704dabd81/src/overlay_29_02311010.c):
    `ActivateEndOfTurnEffects` (L133), the drain (L182-L213), starvation
    (L214-L238).
  - [`asm/overlay_10_rodata_022C490C.s`](https://github.com/pret/pmd-sky/blob/0952645cc9ef21b19945f9c1fd36499704dabd81/asm/overlay_10_rodata_022C490C.s):
    `ov10_022C4A5C`, the link extra (L72-L74); `ov10_022C4FC4`, the
    multiplier (L271-L282).
  - [`asm/overlay_10_rodata_022C4584.s`](https://github.com/pret/pmd-sky/blob/0952645cc9ef21b19945f9c1fd36499704dabd81/asm/overlay_10_rodata_022C4584.s):
    `ov10_022C45BC` = 10, Famish (L47-L49); `ov10_022C45F8` = 2, passing
    off (L92-L94).
  - [`asm/overlay_29_rodata_0235179C.s`](https://github.com/pret/pmd-sky/blob/0952645cc9ef21b19945f9c1fd36499704dabd81/asm/overlay_29_rodata_0235179C.s):
    `BELLY_DRAIN_IN_WALLS_INT` = 5 (L412-L414).
  - [`asm/overlay_29_022F9744.s`](https://github.com/pret/pmd-sky/blob/0952645cc9ef21b19945f9c1fd36499704dabd81/asm/overlay_29_022F9744.s):
    `ActivateTerrainEffects` (L448; the wall branch L539-L580);
    `ov29_022F9EA0`, the equip-time ribbon and belt effect (L641-L754).
  - [`asm/overlay_29_0232145C.s`](https://github.com/pret/pmd-sky/blob/0952645cc9ef21b19945f9c1fd36499704dabd81/asm/overlay_29_0232145C.s):
    `UseMove` chain count (L77-L92), the link counter in `ov29_02322374`
    (L1396-L1401).
  - [`asm/overlay_29_0232E864.s`](https://github.com/pret/pmd-sky/blob/0952645cc9ef21b19945f9c1fd36499704dabd81/asm/overlay_29_0232E864.s):
    `ExecuteMoveEffect`, passing off (L176-L337).
  - [`asm/overlay_29_0231516C.s`](https://github.com/pret/pmd-sky/blob/0952645cc9ef21b19945f9c1fd36499704dabd81/asm/overlay_29_0231516C.s):
    `TryIncreaseBelly` (L2055; the 200 cap L2199).
  - [`src/overlay_29_0231CBC8.c`](https://github.com/pret/pmd-sky/blob/0952645cc9ef21b19945f9c1fd36499704dabd81/src/overlay_29_0231CBC8.c):
    apples (L360-L368, L432-L434), an eaten berry or seed's 5 (L187).
  - [`src/overlay_29_0230558C.c`](https://github.com/pret/pmd-sky/blob/0952645cc9ef21b19945f9c1fd36499704dabd81/src/overlay_29_0230558C.c)
    `CheckNonLeaderTile` (L87-L107);
    [`asm/overlay_29_022F2B3C.s`](https://github.com/pret/pmd-sky/blob/0952645cc9ef21b19945f9c1fd36499704dabd81/asm/overlay_29_022F2B3C.s)
    `CheckLeaderTile` (L772-L798);
    [`src/overlay_29_022FF898.c`](https://github.com/pret/pmd-sky/blob/0952645cc9ef21b19945f9c1fd36499704dabd81/src/overlay_29_022FF898.c)
    Absolute Mover's mobility (L21-L23).
  - [`src/dungeon_ai_movement.c`](https://github.com/pret/pmd-sky/blob/0952645cc9ef21b19945f9c1fd36499704dabd81/src/dungeon_ai_movement.c)
    (L88) and
    [`src/overlay_29_0230BBAC.c`](https://github.com/pret/pmd-sky/blob/0952645cc9ef21b19945f9c1fd36499704dabd81/src/overlay_29_0230BBAC.c)
    (L200-L210): a non-leader at 0 belly.
  - [`src/overlay_29_023047B8.c`](https://github.com/pret/pmd-sky/blob/0952645cc9ef21b19945f9c1fd36499704dabd81/src/overlay_29_023047B8.c):
    `ActivateEndOfTurnEffects` after each action (L541).
- **How "no other cost" was checked:** every store to the belly field
  (`monster` + 0x146) in pmd-sky's `asm/overlay_29_*.s`, plus every
  `->belly =` in `src/`, was listed. They are: the drain and the in-wall
  drain above, the equip-time ribbon effect, Pass Scarf, `TryIncreaseBelly`
  / `TryDecreaseBelly` (callers: food, Famish, the Hunger Seed, which
  shrinks the leader's max belly), Belly Drum, a full-restore move effect
  (`DoMoveTag0x1A7`), and team or recruit initialization. None is on a
  walk, throw or wall-smash path.
