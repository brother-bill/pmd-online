# Wild move variance audit

Phase 1 of the "wild Pokémon movesets" player request: a report only, no
code change. Players reported on Discord (2026-12-08) that dungeon Pokémon
all know the same moves. One proposal was 1-2 support moves, 1-2 strong (not
strongest) moves and 1 random learnable move. A second report said Phanpy
gets only Tackle, Growl, Defense Curl and Flail up to Lv 10, with no STAB.

The owner's call (2026-12-09): the complaint is that the same Pokémon on the
same floor have exactly the same moves and use them the same way (all of
them spamming the area move, say). Explain why Explorers of Sky (EoS) feels
like it has more variance, compare it with what this game does, measure it,
and recommend, EoS-faithful first. #6106 (enemy AI move choice) waited on
this report, and phase 2 built its enemy half (§7, Open items).

Every claim about EoS below cites its source. [P] is pmdsky-debug's symbol
notes and [D] is the pret/pmd-sky decompilation, both pinned to the commits
listed under [Sources](#sources). Claims about this game cite files in this
repository as of `f3776df24`.

Phase 2 (#6278, the owner's approval of §6, the same day) shipped both
halves; §7 says what changed and what it measured. §8 is the measured
retune it also approved (#6025, 2026-12-13), and §8.5 the owner's
2026-12-20 change to its last row.

## Summary

The complaint is accurate, and EoS really does have more variance. It comes
from two places, and neither of them is the level spread:

1. **EoS randomizes the moveset itself.** At spawn it walks the species'
   level-up list in order. Once all four slots are full, each newer move
   overwrites a RANDOM slot, so a wild Pokémon always knows its latest move,
   and the other three are a random draw from what it learned before
   ([P] `GetMonsterMoves`). This game keeps the last four moves, every time.
   Measured on Lush Prairie (DL 40): every species on every floor has exactly
   one moveset today. The EoS rule gives a median of 76 distinct movesets per
   species and floor in 1,000 spawns, and the commonest one turns up only
   about 10% of the time.
2. **EoS's AI throws its regular attack into the same weighted draw as the
   moves, and draws BEFORE it checks range.** The regular attack's weight is
   100, 20, 30, 40 or 50 for 0 to 4 usable moves ([D] `AI_REGULAR_ATTACK_WEIGHTS`).
   A drawn move that cannot reach anyone is not swapped for one that can:
   the turn falls back to the regular attack, or to no attack at all
   ([D] `ChooseAiMove`). This game's enemies never use a regular attack. At
   range they fire the FIRST ranged move in slot order that reaches, every
   turn. Measured: the commonest move takes 71% (Tiny Woods), 61% (Lush
   Prairie) and 93% (Deep Limestone Cavern) of enemy attack turns. In the
   late dungeon a room or line move with 90-120 BP takes 84-100% of its
   user's turns.

Two smaller findings:

- **The level spread is not where EoS's variance comes from.** EoS gives
  each spawn-list entry one level ([P] `monster_spawn_entry`). This game
  also gives a floor one level, so the two agree here.
- **Enemies DO pay PP here.** The brief assumed they did not. They pay PP
  and Struggle when they run dry, as in EoS. What is free is the `Tackle`
  this game's AI falls back to when the base-power cap hides every move, a
  move the enemy does not know. It took 13% of enemy turns on Lush Prairie.

The recommendation (end of this document): port EoS's moveset rule as-is,
and give enemies EoS's move draw: the regular attack in the draw, draw
before the range check, and no ranged first-match. The Phanpy report is
EoS-faithful: EoS's own table teaches it no Ground move by level-up, so it
is a learnset question and stays out of this work.

## 1. How EoS fills a spawned wild Pokémon's moves

- **The rule.** `GetMonsterMoves` "Determines the moveset of a newly spawned
  monster given its species and level. The function loops the monster's
  learnset, adding moves to the list in level-up order. Once all four slots
  are filled up, a random existing move gets replaced to make room for the
  new one. This means that the monster will always have the latest move it
  can learn given its level." ([P] overlay29 `GetMonsterMoves`.) It is
  called from `InitEnemyStatsAndMoves`, which "Initializes the HP, Atk, Sp.
  Atk, Def, Sp. Def and moveset of a newly spawned enemy" ([P] overlay29).
- **So the moveset is random**, but not uniform. The latest move is always
  there. A move learned shortly before it has survived fewer overwrites, so
  it is more likely to stay than an early one. A Pokémon whose level has
  taught it four moves or fewer has no randomness at all.
- **Not documented:** whether a move the list already holds (EoS relists
  some, such as Charmeleon's Ember) takes a slot again. The emulation in §4
  skips the repeat, as this game's `defaultMovesetFrom` does.
- **Level spread.** A floor's spawn list is made of `monster_spawn_entry`
  records, each with ONE level (`level_mult_512: Spawn level << 9`) beside
  its species and weights ([P] `headers/types/dungeon_mode/dungeon_mode.h`;
  read by `GetMonsterLevelFromSpawnEntry`, [P] arm9). pmdsky-debug documents
  no random roll on top of it. So one species on one floor is one level
  unless the list carries it twice, and EoS's variance has to come from
  somewhere else.
- **Wild IQ skills.** Not established for EoS by these sources (see
  Weak-Type Picker in §2). The Rescue Team notes say Rescue Team's wild
  Pokémon always have Item Catcher, PP Checker and Status Checker
  ([RT]: an earlier game, so a hint only).

## 2. How EoS's enemy AI picks a move each turn

All of this is `ChooseAiMove` ([D] `src/dungeon_ai_itcm.c`) and
`AiConsiderMove` ([D] `src/dungeon_ai_attack.c`). Both are the decomp's
NONMATCHING C, a reconstruction that behaves like the original but does not
match it byte for byte. The tables cited are matched data.

1. **No attack at all** in a fixed room without moves, while running away,
   under Keep Your Distance, or on a confused turn
   (`AI_CONFUSED_NO_ATTACK_CHANCE`, [P] overlay10).
2. **PP and Struggle.** The function adds up the PP of every move. At 0 it
   considers Struggle and uses it if it has a target (`total_pp == 0`), so
   an enemy's PP is real in EoS too. A single dry move is not removed at
   this step for a monster without Exclusive Move-User:
   `CanAiUseMove(monster, i, has_exclusive_move_user)` passes that flag as
   `extra_checks`, and only `extra_checks` checks PP ([P] `CanMonsterUseMove`,
   `CanAiUseMove`). What the use path does with a dry move is not in the
   matched code, so this report does not say. It does not bear on
   variance.
3. **One weight per move.** A usable move (enabled for the AI, which
   `InitMove` sets on every move, [P] arm9) weighs `GetMoveAiWeight(move)`,
   the move data's `ai_weight` byte ([P] `GetMoveAiWeight`; the field is
   "Possibly. Weight for AI's random move selection" in [P]
   `headers/types/common/common.h`). **The per-move values are ROM data and
   are not in either source.** The Rescue Team notes give "default weights
   from 10-30" there ([RT]). §7.1 sources EoS's own from [S].
4. **The regular attack is a candidate too.** Without Exclusive Move-User it
   weighs `AI_REGULAR_ATTACK_WEIGHTS[num_usable_moves]` =
   `{ 100, 20, 30, 40, 50 }` ([D] `src/dungeon_ai_parameters.c`, [P]
   overlay10). The Rescue Team notes give the same table ([RT]).
5. **One draw, before any range check:** `DungeonRandInt(total_weight)` over
   the moves and the regular attack. Only then does `AiConsiderMove` ask
   whether the DRAWN move has a target in range and pick its direction. If
   it has none, the loop `break`s. The turn becomes the regular attack when
   one can be aimed (`TargetRegularAttack`), and otherwise no attack is set.
   The AI does not go back and pick another move.
6. **Target checks per move** (`IsAiTargetEligible`). These are the move's
   AI target and range (enemies, party, user and so on) and its AI
   condition. An `AI_CONDITION_RANDOM` move passes only on a roll against
   its own chance (`DungeonRandInt(100) >= use_chance` fails it). Other
   conditions ask for a target at 25% HP, a target with a status, a sleeping
   target or a Ghost.
7. **No "most targets" preference.** Among the targets a move can reach,
   `AiConsiderMove` keeps the directions with the highest weight and draws
   among them. The weight is 1 unless the user is an ally with Exp.
   Go-Getter, Efficiency Expert or Weak-Type Picker ([D]
   `WeightMoveWithIqSkills`). An area move is not scored by how many it
   catches.
8. **Weak-Type Picker is the one deterministic case.** With it, only the
   move or moves with the highest weight can be drawn, and the regular
   attack weighs 2. The decomp says this "has the side effect of making the
   AI use a STAB ranged move consistently when at a distance". That is EoS's
   own version of spamming, and it needs the IQ skill.

**What that means per turn.** Take an adjacent target that every move can
reach, and give the moves equal weights W (a guess: the true per-move
values are unknown). Each move's share of turns is then
W / (n·W + R[n]), and the regular attack takes the rest:

| Usable moves (n) | R[n] | W = 10 | W = 20 | W = 30 |
|---|---|---|---|---|
| 1 | 20 | move 33%, regular 67% | 50%, 50% | 60%, 40% |
| 2 | 30 | each 20%, regular 60% | 29%, 43% | 33%, 33% |
| 3 | 40 | each 14%, regular 57% | 20%, 40% | 23%, 31% |
| 4 | 50 | each 11%, regular 56% | 15%, 38% | 18%, 29% |

At range it varies even more. A ranged move that is one of four fires only
on the turns its draw comes up, and a drawn melee move gives no attack at
all. With its moves and the regular attack sharing the draw, and with no
first-match step, no single move takes most of an EoS enemy's turns unless
its moveset is one move or its move weights are very uneven.

## 3. What this game does today

**Movesets.** `EnemySpawner` gives every spawn
`getDefaultMoveset(species, level)`
([enemy-spawner.ts:354](../../src/app/features/dungeon/lib/turn-system/enemy-spawner.ts),
also :513 and :684 for later and reinforcement spawns). For a species in
the EoS table that is `pmdDefaultMoveset`: the last four DISTINCT level-up
moves at or below the level
([pmd-learnset.ts:48](../../src/app/shared/lib/pokemon-data/pmd-learnset.ts)).
Generation 5+ species take the last four implemented @pkmn level-up moves
([entity-stats-factory.ts:236-284](../../src/app/features/dungeon/lib/turn-system/entity-stats-factory.ts)).
(That was this audit's date. Since #6785 every species reads its modern
level-up list through `defaultMovesetFrom`, the same walk, and the EoS table
is deleted.)
No draw is made. So the moveset is a pure function of species and level,
and NOT the highest base power, as the player assumed.

**Levels.** A run passes one level per floor, with `levelMin === levelMax`
([dungeon.scene.ts:3511](../../src/app/features/dungeon/scenes/dungeon.scene.ts)).
That is `enemyLevelFor`: DL to DL + `dungeonFloorLevelSpan` (4) across the
floors, less the opening ease (`enemyLevelForFloor`, `dungeonEnemyLevel` in
`shared/config/dungeon-registry.ts`). An explicit EoS level is clamped to
±`SPAWN_LEVEL_VARIANCE` (2) of the floor, but to one fixed value
(`clampSpawnLevel`). `rollLevel` can roll a range, and no run asks it to.
So **one species on one floor has one level, so one moveset**, as in EoS,
except that EoS then randomizes the moveset.

**Move choice** (`EnemyAI`,
[enemy-ai.ts](../../src/app/features/dungeon/lib/turn-system/enemy-ai.ts);
its header, lines 99-105, says this table "is part of a dungeon's
difficulty and of every combat golden"):

- **At range: first match, every turn.** `tryRangedAttack` (line 2242) walks
  the moves in slot order, skipping melee, self and status moves, and moves
  above the base-power cap. It FIRES the first one whose range reaches the
  target. There is no draw outside the Colosseum's `neutralSides`. A room
  move such as Silver Wind, Blizzard or Earth Power reaches a target
  anywhere in the room, so it fires on every turn the target is in view and
  not adjacent. That is the "all spam the area move" behavior.
- **Adjacent: one weighted draw over the moves** (`pickBestMove`, line
  2455). A damaging move weighs its base power (40 when it has none) ×1.5
  per super-effective target or ×0.5 per resisted one. A status move weighs
  a share of the best damaging weight: `BALANCE.aiStatusMoveScore` (0.5) or
  its own situational row. **The regular attack is never a candidate.** When
  nothing is left the answer is `'Tackle'` (lines 2463 and 2536).
- **The base-power cap is this game's own rule.** `enemyMoveBpCapByDL`
  (40 to DL 10, 60 to DL 25, 80 to DL 50, then none,
  `balance.config.ts:2248`) hides the stronger moves. An enemy whose every
  damaging move is capped falls back to that `'Tackle'`. EoS has no such
  cap.
- **"Reach the most targets"** (`areaMultiplier` / `areaValue`, lines
  2023-2346) applies only on `neutralSides` boards (the Colosseum, the
  Pit). In a regular dungeon nothing scores an area move by the bodies it
  catches. The spam comes from the first-match rule above.
- **PP.** Enemies spend PP. The tracker is initialized for every spawn
  (`turn-engine.ts:1430`, `:3106`), the enemy turn checks and deducts it
  (`:2115-2116`), dry moves are left out of the AI's choice
  (`canEntityUseMove`), and an enemy with nothing left Struggles
  (`mustStruggle`). The fallback `'Tackle'` is free: the tracker allows a
  move the enemy does not hold (`pp-tracker.ts:47`, "Unknown move, allow").

## 4. Measured

Method: an uncommitted probe on the scoped vitest config, run on
2026-12-09 at `f3776df24`. It read three dungeons from the shipped spawn
tables:

- **Tiny Woods**, the first dungeon: DL 3, 3 floors.
- **Lush Prairie**, mid game: index 40, DL 40, 20 floors.
- **Deep Limestone Cavern**, late game: index 97, DL 94, 68 floors.

For each species and floor the probe took the shipped level and
`getDefaultMoveset`. It then drew 1,000 spawns under the EoS rule of §1 over
the same level-up list (EoS table or @pkmn), filtered by
`filterImplementedMoves`, and counted distinct movesets. For turns it played
40 seeded runs of each dungeon through `OpeningRunSim`, which runs the
shipped `EnemyAI`, `CombatResolver` and `PPTracker` in an open room against
a Mew and Celebi team at DL + 6. It counted every enemy attack turn, bosses
excluded.

**Distinct movesets per species and floor**

| Dungeon | Species-floor pairs (EoS table / @pkmn) | Pairs with more than one moveset, today | Pairs with more than one, EoS rule | Median distinct movesets, EoS rule | Median share of the commonest, EoS rule |
|---|---|---|---|---|---|
| Tiny Woods | 60 (12 / 48) | 0 | 0 | 1 | 100% |
| Lush Prairie | 220 (160 / 60) | 0 | 180 | 76 | 10% |
| Deep Limestone Cavern | 884 (612 / 272) | 0 | 884 | 135 | 10% |

Tiny Woods' Pokémon are level 1-2 and know one to three moves, so EoS's
rule has nothing to shuffle there. The 40 pairs on Lush Prairie that stay
at one moveset are Silcoon and Cascoon, which only know Harden.

Some examples under the EoS rule (floor 1):

| Species, Lv | Today, every spawn | Three commonest under the EoS rule |
|---|---|---|
| Beautifly 38 | Whirlwind, Attract, Silver Wind, Giga Drain | the same (11%); Attract, Giga Drain, Mega Drain, Silver Wind (8%); Attract, Giga Drain, Silver Wind, Stun Spore (6%) |
| Kirlia 40 | Calm Mind, Psychic, Imprison, Future Sight | the same (10%); Future Sight, Imprison, Magical Leaf, Psychic (7%); Future Sight, Imprison, Lucky Chant, Psychic (6%) |
| Probopass 94 | Stone Edge, Zap Cannon, Lock-On, Earth Power | Discharge, Earth Power, Lock-On, Zap Cannon (10%); today's (9%); Earth Power, Lock-On, Power Gem, Zap Cannon (5%) |
| Houndoom 94 | Embargo, Flamethrower, Crunch, Nasty Plot | the same (10%); Crunch, Feint Attack, Flamethrower, Nasty Plot (9%); Crunch, Fire Fang, Flamethrower, Nasty Plot (6%) |

**Share of enemy attack turns on the top move (today)**

| Dungeon | Enemy attack turns | Top move's share | Turns on the fallback `Tackle` |
|---|---|---|---|
| Tiny Woods | 324 | 71% | 0% |
| Lush Prairie | 1,975 | 61% | 13% |
| Deep Limestone Cavern (floor 1 only: the team reached floor 1.1 on average) | 373 | 93% | 0% |

The busiest cases:

- **Tiny Woods** is all melee. The top move is the only damaging move,
  50-100% of its user's turns (Applin: Astonish 100%; Wingull: Water Gun
  52%, Growl 48%).
- **Lush Prairie**: Beautifly used Silver Wind (a room move) on 64-77% of
  its turns. Kirlia's Psychic is over the DL 40 cap (90 > 80 BP), so it
  attacked with Tackle, which it does not know, on 67% of its turns.
- **Deep Limestone Cavern**: Nidoking Earth Power 100%, Aurorus Blizzard
  100%, Houndoom Flamethrower 100%, Exeggutor Leaf Storm 100%, Tentacruel
  Hydro Pump 99%, Palossand Shadow Ball 96%, Probopass Zap Cannon 84%.

Caveats: the sim is an open room, not corridors, and a run against a
strong team ends fights early. Read the turn shares as a comparison, not
as a promise. The late dungeon's sample is its first floor.

## 5. Differences, side by side

| | EoS | This game |
|---|---|---|
| Moveset at spawn | Latest move, plus three random survivors of the level-up list | The last four distinct moves, always |
| Same species, same floor | One level, many movesets | One level, one moveset |
| Choice when adjacent | One weighted draw: per-move `ai_weight` plus the regular attack (20-50) | One weighted draw by base power × type, status moves as a share; no regular attack |
| Choice at range | The same draw; a drawn move that cannot reach gives no attack | The first ranged move in slot order that reaches, every turn |
| Area moves | No bonus for catching more targets | No bonus in a dungeon (only on `neutralSides`); room moves win by first-match |
| Status moves | `ai_weight` plus the move's AI condition (a random chance, HP, status, sleep) | 0.5 × the best damaging weight, or a situational row |
| Strong moves early | No cap | Base-power cap by DL; the fallback is a free `Tackle` |
| PP | Real; Struggle at 0 total | Real; Struggle at 0 total; the fallback `Tackle` costs nothing |

## 6. Recommendation (EoS-faithful first)

1. **Port `GetMonsterMoves`.** Same table, same order, a random overwrite
   once four slots are full, latest move always kept. A seeded draw per
   spawn on the spawner's stream belongs with the shiny and level draws
   ([enemy-spawner.ts:63](../../src/app/features/dungeon/lib/turn-system/enemy-spawner.ts)
   explains why that order is load-bearing). It changes what a given seed
   spawns, so rescue and resume floors built from a seed would differ from
   ones built before the change. Multiplayer needs one addition. A follower
   builds a host's enemy from species and level
   (`multiplayer/lib/enemy-roster.ts`) and re-derives its moves. Enemy
   combat is resolved on the host, but the follower's copy (its animation
   set, its move display) would disagree, so the moves, or the spawn's draw,
   have to travel in the shared roster. This
   answers the player's "1 random learnable move" in EoS's own terms, and it
   applies to the @pkmn species too. Leave bosses (`getBossMoveset`, held
   kits) out of it.
2. **Give enemies EoS's move draw (#6106).** The regular attack becomes a
   candidate at `{ 100, 20, 30, 40, 50 }`. Draw first, then check the
   drawn move's reach, and fall back to the regular attack or no attack, as
   `ChooseAiMove` does. `tryRangedAttack`'s first-match goes, and the
   fallback `'Tackle'` becomes the typeless regular attack the team already
   has. The open input is **per-move weights**, since EoS's `ai_weight` is
   not in this repository. Either read them from a ROM's move data (as the
   PP figures came from an EoS reference, `scripts/generate-move-data.ts`),
   or start from a flat weight and say so. The scoring we have today
   (type effectiveness, the status rows) could stay as a multiplier on top,
   but that is not EoS, so it should be a decision rather than a default.
   This changes `combat-replay.golden.spec.ts`'s outputs on purpose, so the
   golden is regenerated in the same PR.
3. **Then re-tune, measured.** The regular attack is weaker than the moves
   it replaces, so enemies will hit less often with moves. Before touching
   `enemyDamageScalar`, run `pnpm sim:opening` before and after. Whether the
   base-power cap stays (EoS has none) is part of that retune, not of this
   change.
4. **Not recommended:** the player's "1-2 support, 1-2 strong, 1 random"
   template. It is not how EoS builds a moveset, and rule 1 already gives
   the variety it asks for.
5. **Phanpy** stays out of this: its EoS table has no Ground move by
   level-up (Tackle, Growl, Defense Curl, Odor Sleuth, Flail, Take Down
   …), so the report is about the starter's learnset, not wild movesets.

## 7. Phase 2: what shipped (owner 2026-12-09, #6278)

The owner approved §6 as proposed: Explorers of Sky's random wild movesets,
and its per-turn draw between the moves and the regular attack for wild
Pokémon, with a flat per-move weight until EoS's own are sourced, then a
measured retune. That absorbs the enemy half of #6106; the partner half is
#6042.

**Movesets.** `rollEosMoveset` (`shared/lib/pokemon-data/pmd-learnset.ts`)
is `GetMonsterMoves`: fill four slots in level-up order, then let each
newer move overwrite a random slot. `getWildMoveset`
(`entity-stats-factory.ts`) runs it over the species' implemented level-up
moves, EoS table or @pkmn. Every wild spawn path asks `spawnMovesetFor`
(`enemy-spawner.ts`): the opening roster, Monster House waves,
reinforcements, trap summons and a party follower's roster repair.

- **Peers stay deterministic.** The draws come from a stream per body, the
  floor's layout seed mixed with a salt and then with a hash of the body's
  id (`features/dungeon/lib/wild-moveset.ts`). Every client knows the floor
  seed and the shared id, so a host and its followers roll the same moves
  for a body whichever order they build bodies in, and nothing goes on the
  wire. Nothing is drawn from the gameplay stream, so the roster, the items
  and every golden keep their draws. The contents salt plays no part: a
  rescue or a resume meets the same Pokémon with the same moves
  (`floor-contents.ts`).
- **`GENERATOR_VERSION` 15.** The moves are part of the floor a rescue
  code promises. `floor-fingerprint.ts` gained a `wildMovesets` field that
  rolls a fixed probe learnset on each opening body's stream, which pins
  both the seed derivation and the roll. All three pinned floors moved in
  that field only: with it left out, every hash is v14's.
- **Unchanged:** bosses (`getBossMoveset`, held kits), mission bodies,
  Kecleon, the tutorial's authored floor, and anything built outside a run.
  With no floor seed, `spawnMovesetFor` is the level kit.

**The move draw.** `EnemyAI.eosMoveDraw` is `ChooseAiMove` for a wild
Pokémon: not the team, not a boss, and not on a `neutralSides` board.

- **One draw** over the moves it can use now, each at
  `BALANCE.enemyMoveAiWeight` (20, the middle of the Rescue Team notes'
  10-30; since §7.1 each move's own EoS weight), plus the regular attack at
  `BALANCE.enemyRegularAttackWeights[n]` (EoS's `{ 100, 20, 30, 40, 50 }`).
- **Only then the reach check.** A drawn move that cannot reach becomes the
  regular attack beside the target, and no attack (a step) further off.
- **A drawn status move** is cast when the tuned picker's situation row says
  it is worth it (the AI condition's role in EoS).
- **What it replaces:** the ranged first-match and the base-power-scored
  melee draw.

The base-power cap still applies; a capped move is not drawable, so it is
left to the retune. The engine resolves a nameless enemy attack as the
regular attack: no PP, no weather, announced with no move name. A puppet
used to replay a nameless attack as the enemy's first move, and now
replays it as the regular attack (`enemy-regular-attack.spec.ts`).

**PP.** Enemies already spend PP and Struggle at none, as EoS's does:
`ChooseAiMove` goes to Struggle when the PP of every move adds up to 0
(`total_pp == 0`, [D] `src/dungeon_ai_itcm.c` L95), and the Rescue Team
notes filter out moves with no PP ([RT]). Kept as it was.

**Measured after** (same probe and runs as §4, 2026-12-09):

| Dungeon | Species-floor pairs with more than one moveset (before → after) | Top move's share of enemy attack turns (before → after) | Regular attack | Mean floor reached by the probe team (before → after) |
|---|---|---|---|---|
| Tiny Woods | 0 of 60 → 0 of 60 | 71% → 44% | 43% | 3.0 → 3.0 |
| Lush Prairie | 0 of 220 → 180 of 220 (median 78 movesets) | 61% → 14% | 53% | 6.3 → 19.8 |
| Deep Limestone Cavern | 0 of 884 → 884 of 884 (median 134) | 93% → 19% | 40% | 1.1 → 2.6 |

"Top move" counts named moves only; the regular attack is its own column.
No enemy with 20 or more attack turns spent more than 24% of them on one
move in the mid and late dungeons. Before, Beautifly spent 64-77% of its
turns on Silver Wind, and six late-game species spent 96-100% on one move
(§4).

**The retune comes next, and it is needed past the opening dungeons.**
`pnpm sim:opening` (4 runs per pair, every sixth partner) barely moves:

- **Tiny Woods** clears 94-100% before and after, condition by condition.
- **Frosty Forest** clears 27-28% solo with the tutorial and 75-78% in a
  party, as before. Fewer runs end on its regular floors, and the guardian,
  unchanged, decides.

Deeper in, wild Pokémon are much weaker. The probe team, at the dungeon's
level plus 6, now nearly clears all 20 floors of Lush Prairie where it
used to fall on the sixth. The regular attack takes 40-53% of their turns
and is weaker than the moves it replaces. That retune (enemy damage and
the base-power cap) is the owner's next step and is not in this change.
The per-move weights it was also waiting on are EoS's own since §7.1.

### 7.1 EoS's per-move AI weights (2026-12-12)

The owner's flat 20 was to stand "until EoS's real weights are sourced".
They are now, from a public table; no ROM was read.

**The source.** [S], the PMD Info Spreadsheet, is the one pmdsky-debug's
`struct move_data` cites for the move data's two accuracy bytes
([P] `common.h`). Its "[EoX] Move List" tab has one row per entry of the
move data table, each with its EoS move id. Column R, "Weight", is the
`ai_weight` byte: the header's note reads "Weighting is how likely the AI,
enemy or ally, is to use a move." The tab covers Explorers of Time,
Darkness and Sky in one list. EoS reads the byte for every candidate move
in `ChooseAiMove` ([D] L177 and L184, `GetMoveAiWeight`).

**What it holds.** Every move of Generations I-IV (467) has a weight, and
each is 10, 15, 20, 25 or 30. That is 55 moves at 10, 187 at 15, 79 at 20,
33 at 25 and 113 at 30. Tackle, Scratch, Pound and Quick Attack weigh 25,
Silver Wind 30, Growl and Hyper Beam 10. The sheet's other rows are left
out:

- the regular attack, which `ChooseAiMove` weighs from
  `AI_REGULAR_ATTACK_WEIGHTS` and not from its byte;
- Vacuum-Cut and Wide Slash, which have no mainline move;
- the placeholder rows;
- the rows with no range. These are the orbs' effects (EoS move ids
  356-412, one of them named Pounce) and the charged second halves of
  Bide, Revenge and Avalanche, which share their move's name.

**What changed.**

- `scripts/generate-move-ai-weights.ts` reads the tab's CSV export, or a
  saved copy of it. It writes
  `shared/lib/pokemon-data/pmd-move-ai-weight.generated.ts`: @pkmn move
  ids and numbers, nothing else. A Google Sheet has no commit to pin, so
  the file's header records the URL, the day it was read and the SHA-256
  of the CSV. A rerun against a changed sheet shows as a new hash.
- `EnemyAI.eosMoveDraw` weighs each usable move by its row
  (`eosMoveAiWeight`). A move with no row weighs
  `BALANCE.enemyMoveAiWeight`, still 20. That is every move after
  Generation IV, since EoS has none of them.
- `wild-move-draw.spec.ts` checks that two moves with different weights
  (Slash 30, Meteor Mash 10) share turns 3 : 1 : 3 with the regular
  attack. It also checks that the table has a row for every implemented
  move of Generations I-IV, and that only later moves use the fallback.

**Not changed.**

- Damage, the base-power cap and `GENERATOR_VERSION`. Weights are not part
  of a floor.
- IQ skills' changes to a move's weight (`WeightMoveWithIqSkills`, [D]).
- The §7 measurements, which were taken with the flat weight.

The retune measures again.

## 8. The measured retune (#6025, 2026-12-13)

The owner's target: bring each measured dungeon back to its difficulty
before the move draw by `pnpm sim:wild-moves` (the probe team's mean floor), keep
`pnpm sim:opening`'s clear rates within noise, and keep the move variety
(no named move above about 25% of a species' attack turns in the mid and
late dungeons). The knobs, in order: the enemy damage scalar (or a stand-in
that scales with depth), the base-power cap, and the fallback move weight.
Bosses' scalars and the draw itself are not touched.

**What changed.** `BALANCE.enemyDamageScalar` (0.9) became
`enemyDamageScalarByLevel`, read off the attacking wild Pokémon's level
(`enemyDamageScalarFor`, `applyEnemyDamageTuning`):

| Attacker level | Scalar | Was | What the sims asked for |
|---|---|---|---|
| up to 15 | 0.9 | 0.9 | 0.9 |
| 16-35 | 1.2 | 0.9 | 1.2 |
| 36-50 | 1.5 | 0.9 | 1.5 |
| 51 and up | 1.4 (owner 2026-12-20) | 0.9 | 2 |

**The 51-and-up row is 1.4** (owner 2026-12-20). On 2026-12-13 the owner
kept it at 0.9 until a playtest (option B), while the sweep below fitted ×2
there. No playtest ran, and on 2026-12-20 the owner met the sims halfway at
×1.4 instead; §8.5 measures it. §8.1 to §8.4 are the 2026-12-13 record,
measured with ×0.9 at 51 and up; the "×2 at 51 and up" column of §8.2 is
the option that was not taken then.

The ranged penalty (×0.85), the boss and raid scalars, the base-power cap
and every move weight are as they were.

- **Why the attacker's level and not the dungeon level.** A floor's level
  runs from its DL to DL + 4, so the two pick nearly the same row, and the
  level is on every hit: the combat resolver and the wiki's damage
  calculator (which has no dungeon) work a hit out the same way, and the
  wiki quotes the rows from `BALANCE`.
- **Why not one flat number.** Lush Prairie needed about ×2.2 flat to get
  back. That much took Frosty Forest's solo clear rate with the tutorial
  from 66% to 43%, and its party rate from 96% to 87% (`sim:opening`, 4 runs
  per pair, every sixth partner). ×1.3 flat left it at 63% and 95%.
- **The base-power cap stays.** Taking it off moved Lush Prairie from 19.9
  to 19.6 (120 runs, ×0.9) and cannot touch Deep Limestone Cavern, whose
  DL is past the cap already. It is not the lever, so there was no
  checkpoint to post.
- **The fallback weight stays at 20.** Since §7.1 it weighs only moves
  after Generation IV, which EoS has no weight for.
- **No golden moved.** `combat-replay.golden.spec.ts` and
  `party-strike.golden.spec.ts` pass unchanged, and the Colosseum tunes
  nothing on its `neutralSides` board, so its fingerprint and bank stand.

**How the target was measured.** `WILD_MOVE_SIM_RULE=level-kit` plays the
rule from before the move draw on today's tree: every spawn knows its last four
level-up moves, and the tuned picker chooses (`OpeningRunSim`'s
`wildRule`). That is the reference below, at ×0.9. §4's 6.3 for Lush
Prairie was taken at `f3776df24`; today's tree, with the old rule, reads
10.6 there, so the target is the same-tree number and the difference is
not the move draw's.

### 8.1 `pnpm sim:wild-moves`, the three dungeons

Defaults: 40 runs of Mew and Celebi at the dungeon's level plus 6, run seed
1, 1,000 spawns per species and floor. Deep Limestone Cavern's wild Pokémon
are all above Lv 50, so its row is unchanged and so is its report.

| Dungeon | Reference: before the move draw | Before this change | After |
|---|---|---|---|
| Tiny Woods (DL 3), mean floor / clears | 3.0 / 100% | 3.0 / 100% | 3.0 / 100% |
| Lush Prairie (DL 40), mean floor / clears | 10.6 / 0% | 19.9 / 73% | 16.1 / 15% |
| Deep Limestone Cavern (DL 94), mean floor / clears | 1.1 / 0% | 2.3 / 0% | 2.3 / 0% |
| Tiny Woods: top move's share / regular attack | 74% / 0% | 40% / 43% | 40% / 43% |
| Lush Prairie: top move's share / regular attack | 59% / 0% | 17% / 52% | 17% / 53% |
| Deep Limestone Cavern: top move's share / regular attack | 92% / 0% | 22% / 41% | 22% / 41% |

With ×2 at 51 and up, Deep Limestone Cavern read a mean floor of 1.6 (0% clears),
and its top move 26% and regular attack 40% of turns.

The moveset columns of the table (§7's "pairs with more than one moveset")
do not move: 0 of 60, 184 of 226 (median 77 movesets) and 884 of 884
(median 133), before and after.

### 8.2 The sweep the rows were fitted to

Mean floor reached, 60 runs each, the same team. The rows from Treeshroud
Forest on were rerun with the table as shipped; the dungeons above it have
no wild Pokémon past Lv 50, so their two After columns are one run. A
row's scalar is about the median of what each sampled dungeon in it needed
to match its own reference. They do not agree with each other: at almost the same depth
Lush Prairie needed about ×2.1 and Treeshroud Forest ×0.9 or less, because
the reference itself depended on which species carried a room move that
the old first-match rule fired every turn.

| Dungeon | DL | Reference | Before | After, as shipped | After with ×2 at 51 and up (not taken) |
|---|---|---|---|---|---|
| Tiny Woods | 3 | 3.0 | 3.0 | 3.0 | 3.0 |
| Frosty Forest | 4 | 4.0 | 4.0 | 4.0 | 4.0 |
| Western Cave | 7 | 5.0 | 5.0 | 5.0 | 5.0 |
| Northwind Field | 11 | 8.3 | 9.0 | 9.0 | 9.0 |
| Stormy Sea | 19 | 16.0 | 17.0 | 17.0 | 17.0 |
| Meteor Cave | 23 | 6.3 | 13.2 | 10.2 | 10.2 |
| Crystal Crossing | 26 | 10.3 | 11.9 | 10.0 | 10.0 |
| Concealed Ruins | 30 | 9.5 | 12.0 | 9.2 | 9.2 |
| Dark Crater | 34 | 9.2 | 13.4 | 8.2 | 8.2 |
| Great Canyon | 39 | 9.6 | 16.4 | 8.2 | 8.2 |
| Lush Prairie | 40 | 10.2 | 19.9 | 15.7 | 15.7 |
| Northern Desert | 45 | 12.6 | 17.4 | 11.4 | 11.4 |
| Treeshroud Forest | 50 | 17.3 | 16.9 | 9.2 | 8.8 |
| Steam Cave | 54 | 3.4 | 9.8 | 9.8 | 4.0 |
| Sky Peak 7th Pass | 59 | 1.8 | 3.8 | 3.8 | 1.9 |
| Thunderwave Cave | 66 | 1.3 | 2.1 | 2.1 | 1.3 |
| Murky Cave | 69 | 1.1 | 2.3 | 2.3 | 1.4 |
| Howling Forest Depths | 80 | 1.3 | 2.1 | 2.1 | 1.3 |
| Snow Path | 87 | 1.1 | 1.6 | 1.6 | 1.1 |
| Golden Chamber | 93 | 1.1 | 1.3 | 1.3 | 1.1 |
| Deep Limestone Cavern | 94 | 1.2 | 2.4 | 2.4 | 1.6 |

**Where it misses.**

- **Lush Prairie stays easier than it was** (16.1 against 10.6). Fitting it
  would take ×2.1 at Lv 36-50. A flat sweep put Great Canyon at 5.3 and
  Treeshroud Forest at 5.9 at that number, against 9.6 and 17.3.
- **Treeshroud Forest is now harder than it was** (9.2 against 17.3), the
  same row's other end.
- **Meteor Cave stays easier** (10.2 against 6.3).
- **Every dungeon from Steam Cave on was as easy as before this change**,
  by the owner's 2026-12-13 call (above): Steam Cave 9.8 against 3.4, Sky
  Peak 7th Pass 3.8 against 1.8, Deep Limestone Cavern 2.4 against 1.2.
  §8.5 is the ×1.4 that replaced it. With ×2
  they came back to within 0.6 of the reference, apart from Deep
  Limestone Cavern and Murky Cave, which could not reach theirs at any
  scalar: the measure bottoms out (a team that falls on floor 1 reads 1.0;
  ×4.0 flat still read 1.3 on Deep Limestone Cavern, 120 runs), and the
  team here is level 100, so it cannot be raised to make the late rows say
  more.

Flat scalars on the two measured dungeons, for scale (120 runs each):

| Scalar | 0.9 | 1.0 | 1.2 | 1.5 | 1.8 | 2.0 | 2.4 | 2.8 | 4.0 |
|---|---|---|---|---|---|---|---|---|---|
| Lush Prairie | 19.8 | 19.5 | 18.5 | 15.8 | 14.0 | 11.7 | 9.1 | 7.1 | 5.1 |
| Deep Limestone Cavern | 2.3 | 2.1 | 2.0 | 1.8 | 1.6 | 1.6 | 1.5 | 1.5 | 1.3 |

### 8.3 `pnpm sim:opening`

The opening dungeons' wild Pokémon are all below Lv 15, so their row is
×0.9 as before, and their bosses keep their own scalar. The tables are
identical before and after, byte for byte (4 runs per pair, every sixth
partner):

| Condition | Tiny Woods clear | Frosty Forest clear |
|---|---|---|
| solo, tutorial played | 100% | 66% |
| solo, tutorial skipped | 100% | 6% |
| solo, skipped, no items used | 99% | 2% |
| party of 2, tutorial played | 100% | 96% |
| party of 2, tutorial skipped | 100% | 19% |

### 8.4 Move variety

The scalar does not enter the draw, so the shares move only with the
sample: harder fights end runs sooner and on earlier floors.

- **Lush Prairie:** no species with 100 or more attack turns spends more
  than 23% of them on one move (200 runs). With the default 40, Kirlia
  reads 25% on 40 turns.
- **Deep Limestone Cavern:** its row did not change, so neither did its
  shares. Probopass spends 28% of its turns on Earth Power (579 turns, 200
  runs) and Nidoking 24% (361); with ×2 at 51 and up the shorter fights
  sampled them at 41% and 26%. That is EoS's rule, not the scalar: the
  latest level-up move is in every moveset, Earth Power's EoS weight is 30
  (the top of the table), and it is the move that reaches from across the
  room, where a drawn melee move gives no attack. Every other species with
  100 or more turns is at 22% or less.

### 8.5 ×1.4 at 51 and up (owner 2026-12-20)

The owner's call: halfway between the ×0.9 kept on 2026-12-13 and the sims'
×2, now, rather than wait for a playtest. `BALANCE.enemyDamageScalarByLevel`'s
last row went from 0.9 to 1.4; no other row moved. The wiki quotes the rows
from `BALANCE` (`ENEMY_DAMAGE_SCALAR_WORDS`, and the damage calculator's
tuning step through `enemyDamageScalarFor`), and `wiki.content.spec.ts` and
`damage-calculator.spec.ts` fail when either stops following the table.

`pnpm sim:wild-moves` on today's tree (`f75d71475` plus this change), 60
runs as in §8.2, the same team (Mew and Celebi at the dungeon's level plus
6), run seed 1. All three columns are measured the same day, because the
tree has moved since 2026-12-13: at ×0.9 the two dungeons read 17.6 and
11.3 today, against §8.2's 9.8 and 3.8. The reference is
`WILD_MOVE_SIM_RULE=level-kit` at ×0.9, as in §8.

| Dungeon | DL | Reference: before the move draw | ×0.9 (2026-12-13 to 2026-12-20) | ×1.4 (now) |
|---|---|---|---|---|
| Steam Cave, mean floor / clears | 54 | 6.3 / 0% | 17.6 / 8% | 11.8 / 0% |
| Sky Peak 7th Pass, mean floor / clears | 59 | 4.2 / 0% | 11.3 / 0% | 5.4 / 0% |
| Steam Cave: top move's share / regular attack | 54 | 51% / 0% | 18% / 44% | 20% / 41% |
| Sky Peak 7th Pass: top move's share / regular attack | 59 | 55% / 0% | 15% / 49% | 16% / 49% |

Sky Peak 7th Pass comes back to within about a floor of its reference.
Steam Cave stays easier than it was before the move draw (11.8 against 6.3),
about halfway back, as the halfway scalar suggests. The other late dungeons
were not rerun; §8.2's ×0.9 and ×2 columns bound them.

## Open items

Checked against the code on 2026-12-20. Phase 2's movesets, move draw and
per-move weights are built (§7, §7.1), and the retune is done (§8); this is
what the work still leaves undone.

- #6025 done: **the measured retune** (§8, 2026-12-13). Wild Pokémon at
  Lv 16-50 hit harder (`enemyDamageScalarByLevel`); the cap and the draw
  are unchanged. Lush Prairie and Meteor Cave stay easier than before
  phase 2, and Treeshroud Forest is harder (§8.2).
- #6025 done: **the Lv 51-and-up row** is ×1.4 (owner 2026-12-20, §8.5),
  halfway between the ×0.9 it kept on 2026-12-13 and the sims' ×2, chosen
  without the playtest option B waited on. Steam Cave stays easier than
  before the move draw (11.8 against 6.3); Sky Peak 7th Pass is within
  about a floor of its reference (5.4 against 4.2).
- #6025 **Probopass's Earth Power on Deep Limestone Cavern** takes 28% of
  its attack turns (§8.4), over the ~25% the retune was to keep. EoS's
  rule produces it (latest move always known, weight 30, reaches at
  range), so a fix is a change to the draw, which the owner kept out of
  the retune.
- #6106 superseded by #6025: **enemy move choice.** Its enemy half is built:
  `EnemyAI.eosMoveDraw` (§7) shipped with phase 2 in `d8190dfad` (squashed
  as `64e8d04f1`), and `84e2894d1` moved the ally-status-moves spec onto
  it. Bosses keep the tuned picker by the owner's approval, and the partner
  half is #6042, outside this report.

## Sources

- [P] pmdsky-debug, commit `5ab2adc61b3eacbece68a0df9ab41a1eabbac262`:
  - [`symbols/overlay29.yml`](https://github.com/UsernameFodder/pmdsky-debug/blob/5ab2adc61b3eacbece68a0df9ab41a1eabbac262/symbols/overlay29.yml):
    `InitEnemyStatsAndMoves` (L4097), `GetMonsterMoves` (L5191), `AiConsiderMove` (L7656),
    `IsAiTargetEligible` (L7688), `WeightMoveWithIqSkills` (L7702), `TargetRegularAttack` (L7715),
    `CanAiUseMove` (L8466), `CanMonsterUseMove` (L8480), `UpdateMovePp` (L8493).
  - [`symbols/arm9.yml`](https://github.com/UsernameFodder/pmdsky-debug/blob/5ab2adc61b3eacbece68a0df9ab41a1eabbac262/symbols/arm9.yml):
    `GetMoveAiWeight` (L3901), `GetMonsterLevelFromSpawnEntry` (L11808), `InitMove`.
  - [`symbols/overlay10.yml`](https://github.com/UsernameFodder/pmdsky-debug/blob/5ab2adc61b3eacbece68a0df9ab41a1eabbac262/symbols/overlay10.yml):
    `AI_CONFUSED_NO_ATTACK_CHANCE` (L1320), `AI_REGULAR_ATTACK_WEIGHTS` (L3157).
  - [`headers/types/dungeon_mode/dungeon_mode.h`](https://github.com/UsernameFodder/pmdsky-debug/blob/5ab2adc61b3eacbece68a0df9ab41a1eabbac262/headers/types/dungeon_mode/dungeon_mode.h):
    `struct monster_spawn_entry` (L1271).
  - [`headers/types/common/common.h`](https://github.com/UsernameFodder/pmdsky-debug/blob/5ab2adc61b3eacbece68a0df9ab41a1eabbac262/headers/types/common/common.h):
    move data `ai_weight` (L197).
- [D] pret/pmd-sky decompilation, commit `0952645cc9ef21b19945f9c1fd36499704dabd81`:
  - [`src/dungeon_ai_itcm.c`](https://github.com/pret/pmd-sky/blob/0952645cc9ef21b19945f9c1fd36499704dabd81/src/dungeon_ai_itcm.c):
    `ChooseAiMove` (L42-L299; the Struggle path L95, the regular attack weight L200, the draw L233).
  - [`src/dungeon_ai_attack.c`](https://github.com/pret/pmd-sky/blob/0952645cc9ef21b19945f9c1fd36499704dabd81/src/dungeon_ai_attack.c):
    `AiConsiderMove` (L48), `IsAiTargetEligible` (L799; random condition L855), `WeightMoveWithIqSkills` (L906).
  - [`src/dungeon_ai_parameters.c`](https://github.com/pret/pmd-sky/blob/0952645cc9ef21b19945f9c1fd36499704dabd81/src/dungeon_ai_parameters.c):
    `AI_REGULAR_ATTACK_WEIGHTS = { 100, 20, 30, 40, 50 }`.
- [S] ShinxHijinx and contributors, the PMD Info Spreadsheet,
  ["[EoX] Move List"](https://docs.google.com/spreadsheets/d/18utO_lCpWQ7iXY9wpbtxXpgmzebEI2IRjADp6IrUKZ0/htmlview?gid=329121180),
  column R "Weight". Read 2026-12-12; the CSV export's SHA-256 is in the
  header of `pmd-move-ai-weight.generated.ts`.
- [RT] AnonymousRandomPerson, ["Rescue Team AI raw notes"](https://gist.github.com/a2656f25ab0e0d06268e64f215be5187)
  (Rescue Team, not Explorers of Sky: used only where noted, as a hint for
  what EoS's ROM data likely holds).
