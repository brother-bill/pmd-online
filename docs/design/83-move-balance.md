# 83. Move balance: one path per move category, and rules for the moves EoS never had

**Design, docs only** (automated job 7883, 2026-12-03, parent #5461). Nothing
in this document is an owner decision. The planning run's choices are marked
**Behavior (decided)**. Choices only the owner can make are in §6, each with
a recommended default. Until the owner answers, a child ticket builds the
default and keeps it in `balance.config.ts`, so changing the answer later
means changing one number.

**The problem, in one paragraph.** The dungeon has two kinds of move.
Explorers of Sky (EoS) moves carry some EoS facts: exact PP, sure-hit
accuracy, a range from the wiki tables, and the variable-damage tables.
Every other number comes from the gen-9 mainline dex: power, accuracy,
priority, hit count, effect chance and target. Moves EoS never had (gen 5
onward) are mainline only. Combat reads those mainline fields in five
scattered places. On top of that, about thirty moves take a by-name branch
in `combat-resolver.ts` before range resolution, and a dozen hand tables in
`move-support.ts` sort moves into effects. So there is no one place that
says what a move does in a dungeon. A mainline number also lands in the
dungeon unchanged, even where it means something else there: priority means
nothing in a turn order where everyone acts once, Population Bomb is ten
hits that each check accuracy, and field-wide moves currently reach the
whole floor through walls. This document gives each category of move one
path, one resolution order and one rule file. It also defines the balance
layer that turns a mainline number into a dungeon number for moves EoS has
no row for.

## 1. Sources

What a worker can actually read, and what it cannot:

- **Bulbapedia's Mystery Dungeon tables.** Each move page has a
  "Pokémon Mystery Dungeon series" section with the Explorers row (range,
  PP, accuracy bars, power bars, and the effect in prose). "List of moves by
  range" is where `pmd-canon-ranges.ts` was transcribed from. The variable
  damage tables in `PMD_VARIABLE_DAMAGE` (`pmd-move-overrides.ts`) cite the
  same pages (Low Kick, Flail, Crush Grip, Gyro Ball, Trump Card, Spit Up,
  Magnitude, Return, Frustration). This is the source for any new EoS fact.
- **pmdsky-debug, `symbols/overlay29.yml`**
  (<https://github.com/UsernameFodder/pmdsky-debug>). It names EoS's combat
  functions (`CalcDamage`, `DealDamage`, `PerformDamageSequence` and the
  per-effect move handlers), so it is the source when a question is about
  when something is checked, not what the number is. Doc 16's multi-hit
  section already relies on it for per-strike accuracy and crit rolls.
- **`docs/faq/` is not in the checkout.** The folder is gitignored except
  its `README.md`, so the EoS move reference
  (`pmd-eos-moves.raw.txt`) and `movelist.txt` exist only on the owner's
  machine. A worker cannot regenerate from them, so a new EoS fact is
  transcribed from Bulbapedia by hand, with the page cited in a comment.
- **The committed EoS data is PP and sure-hit only.**
  `pmd-move-data.generated.ts` holds 465 moves. Every one has `pmdPp`, and
  118 have `pmdAccuracy: 0` (the game's "Always Hit"). `scripts/generate-move-data.ts`
  says why nothing else was imported. EoS power is bar notation on a
  different scale from the `@smogon/calc` engine our damage is tuned
  against, so importing it "would detune combat". EoS accuracy bars are a
  lossy abstraction, so mainline accuracy is kept wherever the game does not
  say "Always Hit". Description paragraphs are the game's own text and are
  never imported.

Two consequences:

- "EoS row" in this document means the committed EoS facts:
  `PMD_MOVE_DATA` (PP, sure hit), `CANON_MOVE_RANGES` (range, target,
  corner cutting) and `PMD_VARIABLE_DAMAGE` (the fixed and variable damage
  tables). It also covers one new hand-transcribed table, `EOS_MOVE_FACTS`
  (§2), for the few per-move EoS facts that change behavior (a hit count,
  an effect chance, a cringe or immobilize that EoS adds or drops).
- EoS power is not on that list. §6(a) asks the owner whether it should be.

## 2. Resolution order

Every field of a move is resolved in the same order, by one pure function,
`resolveMoveRule(moveId)` in `move-rules/index.ts`. Its result is memoized
per move and contains no RNG:

1. **Override row.** `PMD_MOVE_OVERRIDES[id]` (`pmd-move-overrides.ts`),
   this game's deliberate deviations, each one commented with its reason.
   It extends to the new fields (`hits`, `effectChance`, `rule`), so the one
   escape hatch (§4.7) is the table that already exists, not a second one.
2. **EoS row.** The committed EoS facts listed in §1, plus `EOS_MOVE_FACTS`.
3. **Category rule.** The move's category file (§3) derives the field from
   the dex value under §4's balance rules (a priority move's range, a capped
   flinch chance, a capped hit count).
4. **Dex fallback.** The gen-9 `@pkmn/dex` value as it is today
   (`getPMDMove`, which walks back through generations for a move gen 9
   marks unobtainable). Range uses `classifyMove`'s heuristics here, which is
   what `adaptMove` already does.

**Behavior (decided): step 3's balance rules (§4.1 to §4.4) apply only to a
move EoS never had**, meaning one with no `PMD_MOVE_DATA` row (465 moves do
have one). An EoS move whose field has no transcribed EoS fact skips step 3
and keeps its dex value, as it does today. Air Slash is an EoS move, so it
keeps its 30% flinch until somebody transcribes its EoS chance. This keeps
every EoS move exactly as it plays now, and confines §4 to the gen-5-onward
moves it was written for. §4.5 is the exception: it is a rule about the run,
not a translated mainline number, so it reaches every move.

Per field:

| Field | 1. Override | 2. EoS row | 3. Category rule | 4. Dex fallback |
|---|---|---|---|---|
| Power | `pmdPower` | none, §6(a) | the fixed, level, HP and OHKO rules give `fixedDamage` or a scalar (`resolveMovePower`) | `basePower` |
| Accuracy | `pmdAccuracy` | `pmdAccuracy: 0` (sure hit) | OHKO floor and cap (§4.5); multi-hit is one check per strike | `accuracy`; `true` is a sure hit for a move EoS never had (§4.6) |
| PP | `pmdPp` | `pmdPp` (all 465) | none | `pp` |
| Hit count | `hits` (new) | `EOS_MOVE_FACTS.hits` | the hit cap (§4.4) | `multihit` |
| Effect chance | `effectChance` (new) | `EOS_MOVE_FACTS.effects` | flinch and status caps (§4.1) | `secondaries[].chance` |
| Range, target, corners | `range` / `target` / `cutsCorners` | the owner's hand choices (`CHOSEN_MOVE_RANGES`, reported as `override`), then `CANON_MOVE_RANGES` | priority to dash (§4.2), field-wide to room or floor (§4.3) | `classifyMove` |
| Category (path) | `rule` (new), `damageRule`, `pmdCategory` | `EOS_MOVE_FACTS.rule` | the classifier in §3 | dex flags |

The resolved rule records where each field came from (`source: 'override'
| 'eos' | 'category' | 'dex'`). The wiki's damage calculator (#2135) and the
move-info panel can then say "power: mainline" or "flinch chance: capped
from 30%" without working it out again.

**Behavior (decided): the layer changes where a number comes from, never
when a draw is made.** For a move whose resolved values are the same as
today's, the seeded stream is consumed exactly as now. The order is: one
count draw for a ranged multi-hit, then accuracy, crit, variance and effects
per strike, and `applySecondaryEffects` draws one roll per secondary even
when Shield Dust refuses it. `combat-replay.golden.spec.ts` stays identical
through every migration child. A child that deliberately changes a move's
numbers (a cap, a hit count) changes that move only, and adds a scripted
spec pinning its new draw count.

**As built (MR-0, 2026-12-04).** The resolver above landed under other
names, and changed no behavior:

- `getMoveMechanics(moveIdOrName)` in `pokemon-data/pmd-move-mechanics.ts`
  is `resolveMoveRule`. It returns a frozen, memoized `MoveMechanics`:
  `categories`, the adapter's `accuracy` and `range`, `hits`, `effects`
  (one per dex secondary, each with its dungeon `chance` and `source`),
  `boosts`, `selfBoosts`, `status`, `volatileStatus`, `recoil`, `drain`,
  `priority`, `damageRule`, `selfKo`, `charge`, `recharge`, and `sources`
  (the layer each field came from, `rule` where this doc says `category`).
- The rule files are `pokemon-data/move-rules/`, one per category: `multi-hit`,
  `flinch`, `status-chance`, `stat-stages`, `recoil-drain`, `fixed-damage`
  (§3.2 to §3.4), `range` (§3.5, §3.13), `deferred` (§3.8, §3.17),
  `trapping`, `protection`, `counter` and `self-ko`. Each exports its
  field resolvers and a `MoveCategoryRule` (`matches` only; the fields are
  the resolvers').
- The override layer is `PMD_MOVE_OVERRIDES[id].mechanics` (hits, recoil,
  drain, priority, stages, self-KO, charge, recharge) plus the existing
  `pmdEffectChance`, `pmdAccuracy`, `range` and `damageRule`. There is no
  `EOS_MOVE_FACTS`: each rule file holds its own EoS table, so a category
  ticket edits one file (`EOS_CRINGE_PERCENT` moved into `flinch.ts`).
- Combat, the ally AI and the wiki calculator read the record for the hit
  count, drain, recoil, effects and their chances, a status move's
  stages, status and volatile, and the self-KO, charge and recharge flags.
  `typeCost` (§3.16, doc 98) joined later: override, then the category rule.
  `move-branch-budget.spec.ts` counts the by-name branches left in
  `combat-resolver.ts` (47) and fails when the count changes, so a child
  that removes one lowers the number.

**As built (stat moves, 2026-12-05).** `move-rules/stat-stages.ts` holds
`EOS_STAT_STAGES`, every EoS stat move's count and side-effect chance read
from pret's decompilation of the ROM (`DoMove…` and `ExecuteMoveEffect`'s
jump table) and pmdsky-debug's chance constants, and `EOS_NOT_STAGES`, the
EoS moves the dex gives stages whose EoS effect is something else. The
profile's `boosts`, `selfBoosts` and each effect's stages are steps
(`StageSteps`), and combat applies them through `applyStageSteps`. The
by-name tables in `move-support.ts` (`MOVE_BOOSTS`, Acupressure, Defog,
Venom Drench, Strength Sap, non-Ghost Curse) count in steps too; only an
ability's stage change still goes through the ×2 conversion. The profile's
`selfBoosts` (Close Combat's, Draco Meteor's) is still read by nothing in
combat.

**As built (status ticket, 2026-12-05).** §3.11, §4.1's status cap and
§5.1 for sleep and paralysis:

- `move-rules/status-chance.ts` holds three EoS tables.
  `EOS_STATUS_MOVE_ACCURACY` is a status move's accuracy, from Bulbapedia's
  Explorers rows (Thunder Wave 65, Spore 88, Sleep Powder 80, Attract 75).
  The adapter reads it under an override and over the dex.
  `EOS_STATUS_PERCENT` is a damaging move's status chance, from the ROM
  constants pmdsky-debug names in `overlay10.yml` (Thunderbolt 15, Body Slam
  15, Ice Beam 15, Volt Tackle 0). `RANDOM_STATUS_EFFECTS` covers the
  secondaries the dex leaves to an `onHit` (Tri Attack, Dire Claw); these lay
  one status of a list, with one more draw once the chance lands.
- A turn-costing status (sleep, paralysis, freeze, confusion) on a move EoS
  never had is held to `BALANCE.nonEosStatusChanceCap`, 30%. Burn and poison
  are not capped. Serene Grace's second cap is not built.
- The EoS durations are sleep 3 to 6, confusion 7 to 12, freeze 1 to 3 and
  infatuation 5 to 6. Paralysis keeps 4 to 7 turns of a coin flip, which
  costs about as many turns as EoS's flat 2 to 3.
- §5.1's guard is `RECOVERY_GUARDS` in `status-engine.ts`. When a sleep,
  nap, nightmare or paralysis comes off a body, `EntityStats.statusRecovery`
  refuses its return (and Yawn, after a sleep) until `canAct` starts that
  body's next turn. A paralysis never skips two turns running, and the roll
  is still drawn. EoS has no such rule to follow, so this is the doc's.
  Immobilize's half of §5.1 is the trapping ticket's.

**The audit table** is [83a, the move balance audit](83-move-balance-audit.md):
every move the game can use (learnsets, egg moves, TMs, every enemy, boss and
dojo kit, and the starters and partners by level 20), its categories, the
source of each field, who uses it, its risk flags (chain-disable, one-shot,
reach past walls), and, for the moves enemies or starters use plus every
risk-flagged one, where it differs from Bulbapedia's Mystery Dungeon data or
the rules below and which category ticket owns the fix. It is generated:
`pnpm run audit:move-mechanics -- --write` rewrites it, and `-- --check`
fails when a change to a move, a kit or a spawn table has left it stale
(`validate:content` runs that check). A
Bulbapedia verdict for a move is added to
`scripts/audit-move-mechanics.reference.ts`, with the page read.

**As built (the unchecked moves, #6320, 2026-12-13).** The audit's 31
"unchecked" moves each have an `MD_REFERENCE` row now, read off Bulbapedia
(only Stored Power has a Mystery Dungeon section; the rest are in no Mystery
Dungeon game, so each row holds the main series' effect to this doc's rules).
The audit's unchecked count is 0.

- **Plain damage is the move** for eight: Astral Barrage, Glacial Lance and
  Overdrive (no effect beyond their spread), Multi-Attack (no Memory items),
  Order Up (no Commander), Tera Starstorm (no Terastal, and Terapagos is the
  Normal Form here), Ivy Cudgel (Grass, or its mask's type: doc 109 §11) and Plasma
  Fists (its Ion Deluge lasts the rest of a turn, which a dungeon turn does
  not have, §4.2).
- **Given a rule** (thirteen): Dragon Energy takes Eruption's
  falloff (`user-hp-falloff`). Bolt Beak and Fishious Rend double when the
  user's travel speed is above the target's (`moves-first`, Electro Ball's
  reading of moving first). Until now the calc's own case doubled them off
  the species' Speed. Stored Power and Power Trip add 20 power a raised stage
  (`raised-user`, each stat to +6, travel speed left out). Until now the calc,
  built with no stages, held them at 20. Revelation Dance takes the user's
  primary type (`user-type`). Jaw Lock lays Anchor Shot's Shadow Hold. Syrup
  Bomb lowers one speed level (`DEX_VOLATILE_STAGES`). Moongeist Beam,
  Sunsteel Strike and Photon Geyser take the Mold Breaker path
  (`moveIgnoresAbilities`). Terrain Pulse takes the terrain's type and ×2 under
  a grounded user, and Expanding Force ×1.5 on Psychic Terrain
  (`floor-conditions.ts`, `BALANCE.terrainPulseScale`,
  `BALANCE.expandingForceScale`). Ice Spinner ends the terrain on the
  cast-level floor path, so a miss ends it too, and since 2027-01-01 so does
  Steel Roller (§3.18).
- **Given a floor reach** (two, #7114, 2026-12-19): Expanding Force reaches
  every foe in the room on Psychic Terrain, and Grassy Glide is the
  two-tile dash on Grassy Terrain, each under a grounded user
  (`floorMoveReach`, §3.13). Both were recorded as range differences on
  2026-12-13 and read `same` now.
- **Recorded as a difference**, owned by the self-KO category: Double Shock
  (keeps its Electric type). Doc 83a's Open items tracks it.
- **Fixed since** (#7114, 2026-12-19): Blood Moon and Gigaton Hammer, once
  usable every turn, now shut themselves the turn after a use that did not
  fail (§3.8, "Repeat lockout"). Psychic Fangs, which did not break screens,
  now takes Brick Break's rule (§3.14). Shell Trap, once plain damage with no
  trap, lays the trap that answers a physical hit with its Fire strike
  (§3.15). Glaive Rush, once plain damage, now leaves its
  user Wide Open until its next turn (§3.11, "Wide Open"). Core Enforcer,
  once plain damage, now lays Gastro Acid on a target that has already moved
  this turn (§3.11). Spectral Thief, which stole no stages, now takes the
  target's raised ones (§3.10). Raging Fury, once one strike with no
  confusion, now takes Outrage's rampage (§3.1).

**As built (stat riders, #7114, 2026-12-19).** The audit's last three stat
moves differences are built, and the stat moves category has none left.
Clear Smog, Spectral Thief and Fell Stinger keep their stage effect in a
dex hook, not a `boosts` field, so each was plain damage. Each is now a
`STAGE_RIDER_MOVES` row in `move-rules/stat-stages.ts`, read through the
profile's `stageRider` field, never a by-name branch in the resolver. The
rows sit in the stat-stages category. §3.10 says how each one plays.

The check also found two EoS moves that play plain damage against their
Explorers rows, which the audit cannot flag because their names appear in
the range table: Brick Break shatters the target's Reflect and Light Screen
in EoS, and Outrage and Petal Dance strike 2 to 5 times (Thrash three
times) and then confuse their user. Open items tracks both, and both are
built (§3.14, §3.1, #7114).

**Behavior (decided): a main-series rule that counts "during the battle"
counts on the floor** (Rage Fist, #7114, 2026-12-19). This is §4.2's own
conversion, where "first turn only" became "the user's first use on this
floor". The run was the other reading. It was not chosen because a count
that never resets would let one long run hold Rage Fist at 350 from the
second floor on. So the stairs clear the count, a leader switch (the same
floor) keeps it, and a new spar game clears it. Rage Fist is no longer one
of the audit's differences (§3.4).

**As built (Smack Down and Core Enforcer, #7114, 2026-12-19).** Two of the
status category's differences in doc 83a are closed. §3.11 has the rules.

- **Smack Down grounds its target.** The dex's top-level `smackdown` volatile,
  which the resolver already lays on every landed hit, maps to a new
  `grounded` status (`mapDexStatus`). **Thousand Arrows carries the same
  volatile, so it grounds too.** Its own rule, that a Flying type takes it at
  ×1, is unchanged.
- **Core Enforcer suppresses an ability.** A landed hit lays the existing
  `gastroAcid` on a target that has already used a move this turn. A new
  profile field, `movedTargetStatus`, carries the rule (`MOVED_TARGET_STATUS`
  in `status-chance.ts`, the rule layer), and the resolver reads that field,
  never the move's name. "Already moved" is a per-turn record in the turn
  engine (`noteActed`, `hasActedThisTurn`), modeled on Dancer's
  `dancedThisTurn`.

## 3. The categories

Each move has **one damage path** and **zero or more riders**. The damage
path decides how many strikes there are and how each is computed. Riders are
what a landed strike or a finished use adds. This split is how Fake Out
(priority + flinch), Brave Bird (recoil), Fire Fang (status + flinch) and
Hyper Beam (recharge) each get one path without multiplying the categories.

- Damage paths: plain, multi-hit, fixed/level damage, OHKO, HP-based,
  charge/two-turn, protection, counters, self-KO/HP cost, delayed, and
  status (no damage).
- Delivery (which tiles): priority/dash, room/floor range.
- Riders: flinch, recoil/drain, recharge, trapping, stat moves, status, and
  weather/field.

The classifier in `move-rules/index.ts` assigns the path from the override's
`rule`, then from `EOS_MOVE_FACTS`, then from dex signals (`multihit`,
`ohko`, `damageRule`, `selfdestruct`, `flags.charge`, `flags.futuremove`,
`self.volatileStatus`, `drain`, `recoil`, `secondaries`). Every rule file
exports the same shape:

```ts
export interface MoveCategoryRule {
    /** Does this rule own the move (path) or ride on it (rider)? */
    matches(move: Move, eos: EosMoveFacts | undefined): boolean;
    /** Fill the fields this category derives (§2 step 3). Pure, no draws. */
    derive(move: Move, partial: ResolvedMoveRule): Partial<ResolvedMoveRule>;
}
```

The resolver still executes the move. It reads `ResolvedMoveRule`, not the
dex and not a by-name table. `calculatePMDDamage` keeps its signature: power
reaches it through `getPMDMove`'s `basePower` (which already applies
`pmdPower`) and `resolveMovePower`. The per-category context fields listed
below are the only arguments each path adds.

A category's line called "Replaces" names the current code that its child
ticket deletes. When a child lands, the file no longer contains the line it
names.

### 3.1 Multi-hit (path)

- **Members:** dex `multihit` (Fury Attack, Double Kick, Bonemerang, Bullet
  Seed, Triple Axel, Population Bomb), unless an override says otherwise.
- **Power:** per strike, the move's power. A rising move's nth strike deals
  n times its damage (`MoveHitCount.rising`, `strikeDamageFactor`), on the
  same per-use damage factor Me First's boost rides, so no draw is added:
  Triple Kick by its EoS row (Bulbapedia: "2× and 3× damage multipliers for
  the second and third hits"), Triple Axel by §4.4.
- **Accuracy:** one check per strike, and a miss does not end the sequence
  (doc 16). The dex's `multiaccuracy` changes nothing, because every
  multi-hit move already checks each strike.
- **Hit count:** override, then EoS, then the dex count under §4.4's cap. A
  `[2, 5]` count keeps `BALANCE.multihitDistribution` (35/35/15/15). Any
  other range draws uniformly, as `rollMultihitCount` does now.
- **Effect chance:** riders roll per landed strike, as now.
- **Range:** the canon range, otherwise `front-1`. Targets are locked at the
  first strike.
- **Calc:** `calculatePMDDamage(…, { hitsOverride: 1, … })` once per strike.
  The calc never multiplies hits itself: `pmd-damage.ts` puts the 1 in the
  move's overrides as its `multihit`, because the calc ignores its own `hits`
  option for a fixed count (see "Each strike counted once" below).
- **Replaces:** the dex read in `strikes()` (`combat-resolver.ts` ~481), the
  `hitsOverride: dexMove?.multihit ? 1 : undefined` at ~2131 (the rule's
  `hits.max > 1` is the test), and `rollMultihitCount` (~4010) moves into
  the rule file.
- **File:** `move-rules/multi-hit.ts`.

**As built (MR-1, 2026-12-05).** `EOS_HITS` holds all 17 moves EoS has
that strike more than once, each read off its Bulbapedia page's Explorers
rows: Arm Thrust, Barrage, Bone Rush, Bullet Seed, Comet Punch, Double
Slap, Fury Attack, Fury Swipes, Icicle Spear, Pin Missile, Rock Blast and
Spike Cannon 2 to 5; Bonemerang, Double Hit, Double Kick and Twineedle 2;
Triple Kick 3, rising. Every count matches the dex, so Triple Kick's rising
kicks are the only EoS change. None of those pages gives a split for "2 to
5", so `BALANCE.multihitDistribution` stays. The non-EoS rows go through
`cappedHitCount` (§4.4). `multi-hit-moves.spec.ts` drives both through the
real `CombatResolver` on a pinned stream.

**Fury Cutter (2026-12-19).** MR-1 read only the moves the dex already
strikes more than once, so it missed Fury Cutter: one strike in the dex,
whose power doubles on each consecutive use, and twice in every Mystery
Dungeon game from Rescue Team to Explorers (Bulbapedia). Its description
said twice and it hit once (Discord report, 2026-12-10). `EOS_HITS` now
gives it 2, making 18 rows (21 since the rampages below), and it is the one count there that is not the
dex's. Each strike is 20 power (`pmdPower`), half the dex's 40, so one use
deals what its single strike did. Explorers' own power bars agree: Fury
Cutter is 2 a strike against Double Kick's and Twineedle's 6, which here
strike at 30 and 25. A hand `pmdPower` on a row with no `damageRule` now
reaches the calc (`pmd-damage.ts`), as a rank's power already did. Before,
only a row with a rule handed its power over, and there was no row
without one.

**Each strike counted once, and one scale for the family (2026-12-25, owner
w329 and w330).** `@smogon/calc` ignores a request for one strike when the
dex gives a fixed strike count, so each strike of a two-strike move dealt the
damage of both, and each of three the damage of all three. A use dealt double
or triple. Thirteen moves had it: Bonemerang, Double Hit, Double Iron Bash,
Double Kick, Dragon Darts, Dual Chop, Dual Wingbeat, Gear Grind, Surging
Strikes, Tachyon Cutter, Triple Dive, Twin Beam and Twineedle. A move that
strikes 2 to 5 times, or that checks accuracy on each strike in the dex
(Triple Kick, Triple Axel, Population Bomb), never did. The partner's move
scoring and the wiki's damage calculator read the same number, so both moved
with it. A partner's sure-knockout check (`sureDamage`, `enemy-ai.ts`) asked
for no strike count at all: it took a 2 to 5 strike move for three strikes,
Population Bomb for ten and Fury Cutter or a rampage for one. It now counts
the fewest strikes the move makes (`fewestHitCount`).

HP per average use, misses included: a Lv 30 Sandshrew on a Lv 30 Meowth (68
HP), no types or abilities, where Slash deals 38.4. 2,000 uses a move through
the combat resolver; the last column is the spec's exact figure.

| Move | Before | After | Times a plain hit of its PP |
|---|---|---|---|
| Bonemerang | 93.0 | 46.1 | 1.29 |
| Double Hit | 65.8 | 32.4 | 0.91 |
| Double Iron Bash | 123.7 | 61.3 | 1.21 |
| Double Kick | 64.7 | 31.9 | 0.89 |
| Dragon Darts | 103.2 | 51.1 | 1.26 |
| Dual Chop | 76.2 | 37.5 | 1.05 |
| Dual Wingbeat | 76.2 | 37.5 | 0.93 |
| Gear Grind | 87.9 | 43.5 | 1.21 |
| Surging Strikes | 169.5 | 55.5 | 1.09 |
| Tachyon Cutter | 103.2 | 51.1 | 1.26 |
| Triple Dive | 138.5 | 45.2 | 1.12 |
| Twin Beam | 84.6 | 41.6 | 1.03 |
| Twineedle | 52.0 | 25.5 | 0.63 |

**The rule** every multi-hit move is held to, worked out exactly in
`multi-hit-family.spec.ts`:

1. An average use deals 0.5 to 1.3 times a plain hit of the same PP (the
   median of the adjacent moves that strike once, in PP bands 1 to 7, 8 to
   11, 12 to 15 and 16 up).
2. A move that confuses its user may reach 1.7 times.
3. No more than one use in twenty deals over 150% of a same-level target's
   HP.

Two moves are over it on purpose. The owner took the rule "as long as it makes
sense and is fair/similar to mainline", and both already have the main games'
numbers: **Scale Shot** (25 power a strike, 1.40 times, about one Slash a
use) and **Triple Axel** (20, 40 and 60, 1.49 times). The rampages fit as they
are.

**The rampages in the original games (read 2026-12-21).** Bulbapedia's
move pages, read through the Internet Archive because the live site refuses
a script: [Outrage](https://bulbapedia.bulbagarden.net/wiki/Outrage_(move)),
[Thrash](https://bulbapedia.bulbagarden.net/wiki/Thrash_(move)) and
[Petal Dance](https://bulbapedia.bulbagarden.net/wiki/Petal_Dance_(move)),
each page's "Effect" section and its Mystery Dungeon table.

- **Main series.** Each is one use that locks the user into the move for 2
  to 3 turns (Thrash and Petal Dance 3 to 4 in Generation I), every turn at
  the move's full power (120 for Outrage since Generation IV, 120 for Thrash
  and Petal Dance since Generation V), and the user is confused when the
  rampage ends. Until Generation V a disrupted rampage confused nobody;
  since then, one disrupted on its last turn still confuses.
- **Explorers of Sky.** Outrage strikes the target 2 to 5 times in one use
  and Petal Dance the same, and the user is confused after the move ends
  (2 to 3 times since Gates to Infinity). Thrash strikes three times, each
  facing a random direction and hitting whoever stands there, ally or foe,
  then confuses the user (Gates to Infinity made it 2 to 3 strikes at the
  front). No Mystery Dungeon game locks the user into the move.
- **Each strike's power in Sky.** The listed power, every strike: 18 for
  Outrage, 18 for Thrash, 7 for Petal Dance. On Sky's own scale a single
  strong hit of the same mainline power is larger: Close Combat 43, Wood
  Hammer 36, Flare Blitz 32, Dragon Rush 40 (Double-Edge is 20, Dragon Pulse
  18). So a Sky strike is about half of one strong hit, and a use of Outrage
  (about 3.1 strikes on the [2, 5] spread) adds up to about 1.3 to 1.7 of
  them. Sky's real multi-hit moves strike near their mainline per-strike
  power on the same scale (Double Kick and Twineedle 6, Tackle 6).

**As built (the rampages, #7114, 2026-12-19).** Outrage and Petal Dance are
two more `EOS_HITS` rows at 2 to 5, on `BALANCE.multihitDistribution`, and
Thrash one at 3 (Sky's count, corrected 2026-12-21: the first build gave it
2 to 5). Its random direction is still `front-1`, as `pmd-canon-ranges.ts`
already approximates it. Raging Fury, which no Mystery Dungeon game has,
takes Outrage's count as a rule row (`RAMPAGE_NON_EOS`). The dex
gives each one strike and a 2 or 3 turn `lockedmove`. A profile field,
`confusesUser` (EoS for the three, the rule for Raging Fury, an override can
take it away), says the user is confused once the use is over:
`CombatResolver.strikes` applies it once, after the strike loop and beside
`applyUseSelfBoosts`, through `applyStatusToEntity`. A party member's own
confusion rides back to its owner as any self status does. The ally scorer
subtracts `BALANCE.allySelfConfusionCost` (half a foe) times the best odds a
strike lands, for a partner that can be confused and is not yet.
Thrash's description says three strikes at the target (the random
direction is not played), and Raging Fury's line is its override's
`pmdDescription`. The fights this reaches: the dojo's `marowak-last`
(Thrash) and the Enamorus and Eternatus boss kits (Outrage).

**As built (weaker strikes, owner 2026-12-21).** The owner's answer: "2 to 5
weaker hits", as long as it is faithful to the original games. Each strike
of the four rampages is the dex's power times
`BALANCE.rampageStrikePowerFactor`, 0.32, the inverse of the [2, 5] spread's
mean of 3.1 strikes, so a use adds up, on average, to about one hit of the
move's listed power: 120 becomes 38 a strike, about 118 a use (114 for
Thrash's three). `rampageStrikePower` (`move-rules/multi-hit.ts`) applies it
in the move adapter, so the move card shows the strike's power and the damage
calc strikes with it, for every user: a partner, an enemy, a boss, a spar.
**Where it differs from Sky:** a Sky strike is about half of one strong hit
and a use 1.3 to 1.7 of them, so this split is weaker than Sky's by the
owner's choice. Sky's Petal Dance is also far weaker than its Outrage (7
against 18); here both start from the dex's 120. With a use worth about one
hit, a partner that can be confused now prices a rampage
(`allySelfConfusionCost`) above its worth against a foe it cannot finish,
and drops it there. The Colosseum fingerprint does not move (its probe uses
none of the four), and the bank `bank.v9cee13ff.json` was not regenerated:
its rows with Thrash, Petal Dance or Outrage fighters were measured on the
single strike `main` had.

Behavior (decided):

- **Only when a strike landed damage**, a knockout included, the rule
  `applyUseSelfBoosts` already holds Close Combat's price to. A use whose
  every strike missed or did nothing (Wonder Guard), or that found nobody to
  strike, confuses nobody. A user knocked out mid-use (Rough Skin, Rocky
  Helmet) is spared.
- **Own Tempo blocks it**, as it does in the main series: the confusion goes
  through the status engine's refusal like any other, so the log says the
  user is unaffected. A user already confused keeps the count it has, with
  no second line.
- **Confusion's own length**, Explorers' 7 to 12 turns from the status table
  (one draw, after the last strike), halved for a boss. No length of its own.
- **No multi-turn lock.** EoS has none: the next turn is the user's to
  choose, confused.

**As built (Rollout and Ice Ball, 2026-12-25).** The dex gives each one
strike whose power doubles over five turns, so MR-1 missed them, and here
they were one plain 30-power hit. Explorers' handler
(`DoMoveDamageMultihitUntilMiss`) strikes up to five times in one use and
stops at the first strike that deals nothing. Its factors are the first five
of `ROLLOUT_DAMAGE_MULT_TABLE`: about ×1, ×1.1, ×1.2, ×1.3 and ×1.4. Both are
`EOS_HITS` rows now, with two fields of their own: `factors` (each strike's)
and `untilMiss`. Every other multi-hit move still strikes on after a miss.
The partner scorer prices the odds of getting that far
(`expectedHitCount(hits, hitChance)`).

- **20 power a strike** (`pmdPower`, owner 2026-12-25), not the dex's 30.
  Measured through the real resolver, a Lv 30 Sandshrew on a Lv 30 Meowth
  (68 HP), a use averages 47 HP, where it was 14 as one hit, Rock Slide does
  34 and Slash 38. At 30 it was 68. That is 1.29 times a plain hit of the
  same PP, inside the family's 1.3 above. `multi-hit-family.spec.ts` counts
  it as it is played: a miss ends the use.
- **Against the main series:** there a Rollout is five turns, 30 power
  doubling to 480, over at a miss. In the same setup its five hits deal about
  16, 31, 60, 119 and 238. Misses counted, that is 14 on the first turn
  against 47 here, and about 300 over the 4.1 turns a lock lasts on average
  against 193 for as many uses here.

### 3.2 Fixed and level damage (path)

- **Members:** `damageRule` `fixed`, `magnitude`, `iq`, `punishment`,
  `stockpile`, `present`, `pp`, `target-weight`, `half-speed`,
  `hidden-power`, `natural-gift` and `hits-taken`: Sonic Boom, Dragon Rage,
  Seismic Toss, Night Shade, Psywave, Magnitude, Return, Frustration, Spit
  Up, Present, Trump Card, Low Kick, Grass Knot, Gyro Ball, Hidden Power,
  Natural Gift and Rage Fist.
- **Power:** the `PMD_VARIABLE_DAMAGE` row (an EoS row). A new move of this
  kind without an EoS row takes the nearest EoS sibling's rule through an
  override, as Nature's Madness takes Super Fang's.
- **Accuracy:** the usual order.
- **Hit count:** 1.
- **Range:** canon.
- **Calc:** `resolveMovePower` returns `fixedDamage` / `scalar` /
  `fixedIgnoresType`: the number reads no type at all, so Seismic Toss and
  Sonic Boom hit a Ghost in full and Night Shade a Normal type, as in
  Explorers of Sky (owner 2026-12-06, #5647). The resolver passes `attackerHp`, `defenderHp`,
  `attackerLevel`, `attackerIq`, `movePpFraction`, `magnitudeLevel`,
  `stockpileCount`, `presentPower`, `psywavePercent` and
  `attackerHitsTaken`. Every draw
  (Magnitude, Present, Psywave) happens once per use on the floor host,
  before the targets are iterated (doc 55).
- **Replaces:** nothing in the resolver; this category is already one path.
  Its rows move from `pmd-move-overrides.ts` to the rule file's table, and
  the `damageRule` sorting in `pmd-move-power.ts` reads the rule.
- **File:** `move-rules/fixed-damage.ts`.

### 3.3 OHKO (path)

- **Members:** `damageRule: 'ohko'` (Fissure, Guillotine, Sheer Cold, Horn
  Drill).
- **Power:** the defender's real HP (`fixedDamage = defenderHp`,
  `fixedImmunityOnly`).
- **Accuracy:** the dex's 30. §4.5 adds a level rule and a boss rule.
- **Hit count:** 1.
- **Range:** canon (`front-1`).
- **Calc:** as §3.2, except that a main-series 0× match-up still stops it
  (`fixedImmunityOnly`: Fissure on a Flying type, Horn Drill on a Ghost).
- **Replaces:** the `'ohko'` case in `resolveMovePower` stays. The
  `enemy-ai.ts` ~444 `Infinity` score reads the rule's expected damage
  (accuracy times HP), so the AI stops valuing a 30% move above everything.
- **File:** `move-rules/ohko.ts`.

### 3.4 HP-based (path)

- **Members:** `damageRule` `user-hp` and `target-hp` (Flail, Reversal,
  Crush Grip, Wring Out), and dex power that depends on HP (Eruption, Water
  Spout, Super Fang, Endeavor, Final Gambit).
- **Power:** an EoS tier table when there is one (`userHpScalars`,
  `targetHpScalars`, `halveHpFraction`). A move with no EoS row keeps
  `@smogon/calc`'s HP formula, fed real HP through `attackerHp` /
  `defenderHp`, never species HP.
- **Hit count:** 1.
- **Range:** canon.
- **Calc:** as §3.2. Final Gambit is also a self-KO (§3.16).
- **Replaces:** `FIXED_NEEDS_DEFENDER_HP` in `pmd-move-power.ts` becomes the
  rule's own member list.
- **File:** `move-rules/hp-based.ts`.

**As built (the fixed, OHKO and HP-based ticket, 2026-12-05).** Every move
in §3.2 to §3.4 was read against its Bulbapedia "Mystery Dungeon series"
section. Already EoS's, and unchanged: Sonic Boom 20, Dragon Rage 30,
Seismic Toss and Night Shade the user's level, Endeavor, and the Flail,
Reversal, Crush Grip and Wring Out tiers. Changed:

- **The power the tiers multiply.** Flail, Reversal, Wring Out, Crush Grip,
  Low Kick, Grass Knot, Gyro Ball, Trump Card and Punishment carried EoS's
  power bars (2, 1, 15, 7 …) as `pmdPower`. EoS adds a bar to Attack, so fed
  to the calc as base power they dealt 1 to 3 damage where Tackle dealt 11
  to 15. Each now multiplies the main series' own power at the point where
  EoS's multiplier is ×1 (§6(a)'s calc scale): Flail and Reversal 40, Crush
  Grip and Wring Out 120, Low Kick and Grass Knot 80, Gyro Ball 26, Trump
  Card 40, Punishment 60.
- **Eruption and Water Spout** take EoS's falloff on the user's HP (×1, ×1/2,
  ×51/256, ×25/256 by quarters, rule `user-hp-falloff`) on the dex's 150.
- **Psywave** is EoS's: the level times 128/256 to 383/256 (one draw of 256),
  at least 1, and it takes type matchup and STAB, as Magnitude does.
- **Super Fang** halves the real HP rounded down, so a target on 1 HP takes 0
  and the move fails: EoS's Super Fang cannot knock out.
- **One-hit KOs** roll EoS's 20% (`pmdAccuracy`), and §4.5's limits are built
  in `move-rules/ohko.ts`: no effect on a boss (boss floor or raid) or a
  higher-level target, said before the accuracy roll and drawing nothing,
  then +1% a level above, 50% at most (`BALANCE.ohkoAccuracyPerLevel`,
  `ohkoAccuracyMax`). The ally scorer, the enemy picker and the wiki
  calculator read the same gate. EoS itself names no level rule; this is
  §4.5's run rule. The Colosseum's champions are not bosses to it yet.
- **The moves EoS never had** take the nearest EoS sibling's rule shape,
  with the move's own main-series power at the sibling's ×1 point, and the
  later Mystery Dungeon games' reading where they have the move. No row is
  `'mainline'` any more, and the rule is gone. Electro Ball: 60, ×1.5 when
  the user's travel speed is above the target's (`faster-user`, Gyro Ball's
  rule turned round; Gates to Infinity and Super Mystery Dungeon give it
  ×1.5). Heavy Slam and Heat Crash: 40 over the main series' weight-ratio
  classes, both weights read (`weight-ratio`, as those games read them).
  Acrobatics: the dex's 55, ×2 only when the user holds no item
  (`empty-hand`, read off the dungeon body's `heldItem`; Super Mystery
  Dungeon doubles it, Gates to Infinity gave +50%). The rule renames the
  move for @smogon/calc, so its own Acrobatics case never runs and no dungeon
  item name reaches the calc's item checks.
  Hard Press: Wring Out's tiers on 100. Nature's Madness and Ruination:
  Super Fang's rule, so they fail on 1 HP too. Guardian of Alola: three
  quarters by the same rule, which never knocks out. Final Gambit: the
  user's real HP; its faint is §3.16's.
- **Stomping Tantrum** keeps the dex's 75 and doubles it when the user's
  last move failed (rule `last-move-failed`,
  `BALANCE.stompingTantrumFailedScalar`). Rescue Team DX boosts it then but
  gives no number, so the factor is the main series' ×2. Every use of a
  move records on its user whether it failed (`EntityStats.lastMoveFailed`,
  `turn-system/move-outcome.ts`): it missed or was blocked on every target,
  hit nothing in range, failed outright, or landed only to do nothing and
  say so (no effect, HP already full, a stage at its cap). The regular
  attack and a charge turn leave the record alone. On a shared floor the
  owner's combat sheet carries it to the host, and the strike's `self`
  carries the new value back.
- **Temper Flare** (in no Mystery Dungeon game) takes the same rule: the
  main series doubles its 75 after a failed move, as it does Stomping
  Tantrum's (doc 06 §3.11's check, 2026-12-13).
- **Rage Fist** (in no Mystery Dungeon game, #7114, 2026-12-19) takes the
  main series' rule on the floor (§2's decision): the dex's 50, plus 50 for
  each hit its user has taken on this floor, 350 at most after six (rule
  `hits-taken`, `PMD_VARIABLE_DAMAGE.hitsTakenPowerPerHit` and
  `hitsTakenMaxHits`). The count is `EntityStats.hitsTaken`, written by
  `noteDamageTaken`, the one place a hit is recorded. So it counts each
  strike of a multi-hit move that took HP, and a flat hit (Fling,
  Comeuppance, Bide's release) too. It does not count a hit that took no HP,
  recoil, weather, a status or a trap, because none of those is a move's hit
  on the body. Confusion here turns its victim and never makes it hit
  itself, so the main series' self-hit exception has nothing to exclude.
  Before this change Rage Fist was plain 50-power damage. On a shared floor
  the owner's combat sheet carries the count to the host, clamped there to
  the six the power reads. The host puts back a bystander's count after a
  teammate's strike, as it does that bystander's HP. The wiki calculator
  shows a fresh body: 50.

The audit's one-shot flags after this: `KO one-hit` stays on the four OHKO
moves (bounded now by the gate and the 50% cap), `KO fixed` stays on the
flat, level, Psywave, Endeavor, Final Gambit and Guardian of Alola rules,
and the halving moves lost it. Crush Grip and Wring Out at full HP now show
`KO 53% HP`, the calc-scale power they lacked.

### 3.5 Priority and dash (delivery)

- **Members:** dex `priority > 0` on a damaging move. The EoS ones (Quick
  Attack, Extreme Speed, Mach Punch, Fake Out, Volt Tackle and the rest of
  that `pmd-canon-ranges.ts` group) already have a canon range. The rule
  is for the gen-5-onward ones (Accelerock, Jet Punch, Water Shuriken,
  First Impression).
- **Power, accuracy, hits:** the usual order. Priority itself has no effect
  in the dungeon (§4.2).
- **Range:** canon. Without a canon row, `front-2`, the dash (§4.2, §6(d)).
- **Calc:** plain.
- **Replaces:** the `(move.priority ?? 0) > 0` branch in `classifyMove`
  (`pmd-move-adapter.ts` ~93), which today dashes physical priority moves
  only. §4.2 extends it to special ones (Water Shuriken).
- **File:** `move-rules/dash.ts`.

### 3.6 Flinch (rider)

- **Members:** a `secondaries` entry with `volatileStatus: 'flinch'` (mapped
  to `cringe` by `mapDexStatus`), or a `MOVE_INFLICTED_STATUSES` cringe
  (Quash).
- **Chance:** override, then EoS, then, for a non-EoS move, the dex chance
  capped by §4.1. Fake Out is an EoS move, so its 100 stands.
- **Calc:** none. It rolls after the strike's damage, inside the
  secondaries roll.
- **Rule:** chain-disable (§5.1) applies.
- **Replaces:** the flinch branch of `applySecondaryEffects`
  (`combat-resolver.ts` ~3391), which reads `gen.moves.get(moveName).secondaries`.
- **File:** `move-rules/flinch.ts`.

### 3.7 Recoil, drain and crash (rider)

- **Members:** dex `recoil` (Take Down, Double-Edge, Brave Bird, Wood
  Hammer, Head Smash), `drain` (Absorb, Giga Drain, Drain Punch, Horn Leech),
  `mindBlownRecoil` / `struggleRecoil`, and `crash` (Jump Kick, High Jump
  Kick, and the dex's `hasCrashDamage` moves EoS never had: Axe Kick,
  Supercell Slam).
- **Amount:** drain is a share of the damage dealt, at least 1: EoS's
  share (`EOS_DRAIN_SHARE`), then §4.8's cap, then the dex. Recoil is a
  share of the USER'S max HP, at least 1, as EoS charges it (see "EoS
  facts" below): EoS's own (`EOS_RECOIL_MAX_HP_SHARE`), then §4.8's rule
  (`resolveRecoil`, charged by `recoilDamage`).
- **Recoil (#6484, 2026-12-14).** Behavior (decided):
  - Each hit that took HP from a target charges the move's share of the
    user's max HP (held to 999, rounded down, at least 1), whatever the hit
    rolled. An overkill costs no more than a scratch, and a hit that took
    no HP (a miss, a Protect, an immunity) costs nothing.
  - The owner's 2026-12-10 ruling capped recoil at the move's share of the
    HP the target lost, because a share of the DAMAGE made an overkill
    expensive. On the max-HP basis that cap is gone: a Brave Bird that
    finishes a 2 HP foe costs its user the same eighth as any other.
  - Rock Head refuses it and Magic Guard holds it off, as before. Destiny
    Bond counts it, it can faint the user, and the defeat screen names
    recoil.
  - The partner's move scorer (`ally-move-scoring.ts`) weighs the same
    number: the move's max-HP share once for each foe it is expected to
    land on, so a partner may now refuse Take Down on a foe it barely
    scratches.
- **Order:** both apply even on a KO. Recoil can faint the user, and the
  dead-sweep handles the body. Liquid Ooze reverses drain.
- **Crash (#6485, 2026-12-14):** a crash move that MISSES (the accuracy
  roll) hurts its user by **half** the damage the strike would have dealt,
  at least 1 (`EOS_CRASH_SHARE`, then `BALANCE.nonEosCrashShare` for a
  move EoS never had; `resolveCrash`). Behavior (decided):
  - The would-be strike is this move on this target with no crit, no Huge
    Power and the MIDDLE damage roll, through every layer a landed hit goes
    through (burn, enemy tuning, screens, floor conditions). None of that is
    drawn, so a miss still costs the seeded stream the accuracy draw alone
    and co-op replays are unchanged.
  - It is never more than the target had to lose (the owner's 2026-12-10
    ruling, made for recoil when recoil was a share of the damage): a kick
    that would have overkilled a 10 HP foe crashes for 5.
  - Magic Guard holds it off; Rock Head does not (a crash is not recoil).
    Destiny Bond counts it. It can faint the user, and the defeat screen
    names "crash damage" (`DEFEAT_SOURCE.crash`).
  - Only the accuracy miss crashes. A Protect, an ability that blocks the
    move or a type immunity (a kick that reaches a Ghost) is not a miss
    here, and costs nothing.
  - The combat log says so: `dungeon.log.combat.crashed`.
  Spec: `crash-damage-moves.spec.ts`.
- **Replaces:** the drain/recoil block that reads `dexMove.drain` /
  `dexMove.recoil` (`combat-resolver.ts` ~2545 to ~2610).
- **File:** `move-rules/recoil-drain.ts`.
- **EoS facts (2026-12-05).** Read from the ROM's move handlers in the
  pret/pmd-sky decompilation (`asm/overlay_29_*.s`, under the names
  pmdsky-debug gives them). Bulbapedia's pages were not reachable from the
  job.
  - Every EoS drain heals **half** the damage dealt, at least 1:
    `DoMoveDamageDrain` (Mega Drain, Giga Drain, Leech Life, Drain Punch),
    `DoMoveAbsorb` and `DoMoveDreamEater`. That is the dex's share for all
    six, so no EoS drain changed. Liquid Ooze (ability 0x3a) turns the share
    into damage to the user, as combat already does.
  - EoS recoil is **not a share of the damage**. Each handler reads the
    user's own max HP (capped at 999) and charges an **eighth** of it, at
    least 1, through `CalcRecoilDamageFixed`: `DoMoveDamageWithRecoil`
    (Take Down, Submission, Volt Tackle, Wood Hammer, Brave Bird),
    `DoMoveDoubleEdge` and `DoMoveFlareBlitz`. `DoMoveHeadSmash` charges a
    **quarter**. Rock Head (ability 7) skips it, and nothing is charged
    when no damage was dealt. `EOS_RECOIL_MAX_HP_SHARE` and
    `resolveRecoil` record this, and combat and the ally scorer charge it
    (the Recoil bullet above, #6484).
  - Crash damage on a miss (Jump Kick, High Jump Kick) exists in EoS:
    `DoMoveJumpKick` and `DoMoveHiJumpKick` compute the damage the strike
    would have dealt and hurt the user by **half** of it, at least 1. Combat
    applies it (the Crash bullet above, #6485).

### 3.8 Charge, two-turn and recharge (path, with recharge as a rider)

- **Members:** dex `flags.charge` (Solar Beam, Fly, Dig, Skull Bash, Sky
  Attack, Razor Wind, Dive, Bounce, Shadow Force, Phantom Force, Meteor
  Beam, Electro Shot, Sky Drop, Geomancy, Freeze Shock, Ice Burn) plus
  Focus Punch, a two-turn move in EoS that the dex does not flag (an `eos`
  fact), and `self.volatileStatus: 'mustrecharge'` (Hyper Beam, Giga Impact,
  Blast Burn, Frenzy Plant, Hydro Cannon, Roar of Time, Rock Wrecker,
  Prismatic Laser, Eternabeam, Meteor Assault). Also the dex's
  `flags.cantusetwice` (Blood Moon, Gigaton Hammer), the repeat lockout
  below.
- **Charge turn:** stores `stats.charging`. The release fires next turn with
  `chargedRelease`, PP-free. The skips: the weather table
  (`weatherSkipsCharge`: Solar Beam and Solar Blade in sun, Electro Shot in
  rain) and No-Charger IQ (extra PP). The charge rides the combat sheet
  (`charging`), so the floor host holds it for every body it resolves
  against (doc 55).
- **Out of view:** Fly, Bounce and Sky Drop put the user in the sky, Dig
  underground, Dive underwater, and Shadow Force and Phantom Force nowhere
  for the charge turn (`hiddenPlaceOf`). `RangeResolver` leaves such a body
  out of every move but the ones that name its place, so a line passes its
  tile and an area skips it: Gust, Twister, Thunder and Sky Uppercut reach
  the sky (with the mainline's Hurricane, Smack Down and Thousand Arrows),
  Earthquake and Magnitude underground (not Fissure, in EoS), Surf and
  Whirlpool underwater, and nothing reaches Shadow Force. Gust, Twister,
  Earthquake, Magnitude, Surf and Whirlpool hit it twice as hard, as their
  descriptions say (`PMD_VARIABLE_DAMAGE.hiddenBodyScalar`). Struggle cannot
  reach it either.
- **Recharge:** a landed damaging hit sets `recharging`. Truant's pause
  stays the ability engine's. A one-turn lost state (`'lostOnce'`: cringe,
  recharging) is spent by `canAct` on the holder's next turn and never by
  the status clock. The clock runs at the end of the turn that laid it, so
  until 2026-12-05 a Hyper Beam's recharge was gone before the turn it was
  meant to cost.
- **Repeat lockout** (#7114): Blood Moon and Gigaton Hammer are in no
  Mystery Dungeon game, and the main series forbids either twice in a row
  unless the first use failed. Recharge's family, paid in choice rather
  than in a turn: the profile's `repeatLockout` (override, then the dex's
  `cantusetwice`) and `repeatLockoutBlocksMove` (`status-engine.ts`, beside
  Torment's gate) shut the move while it is `stats.lastMoveUsed` and
  `stats.lastMoveFailed` is not set. It is a `MoveLockReason`
  (`'repeatLockout'`), so the menus, the wheel and the move cards gray the
  slot and say "Used last", the leader's cast is refused with its own log
  line, the AI skips it through `canEntityUseMove`, Encore and a linked
  chain meet the same gate, and the Colosseum's own gate (`colosseum-sim.ts`
  `canUseMove`) asks it too. Each owner checks its own casts: on a shared
  floor the owner records its own `lastMoveUsed` when its strike goes to
  the host (the host's mirror keeps its copy), so no field crosses the
  wire. Decided (2026-12-19):
  - **The regular attack does not free it.** The lock reads `lastMoveUsed`,
    which the regular attack never writes (it is not a move: Encore's and
    Torment's rule). Nor does a turn spent walking, waiting or using an
    item. Another move frees it, as it does in the main series, and a
    called move (Metronome landing on Gigaton Hammer) records its caller,
    so it shuts nothing.
  - **A floor change frees it.** The stairs are a new fight, as a switch-out
    is in the main series, so the move is open on arrival:
    `clearFloorScopedPartyState` forgets a party body's last move when that
    move is a lockout move (and only then, so Encore, Torment and Copycat
    still read any other last move across the stairs). A leader switch on
    the same floor keeps it, like the seal and the Grudge.
- **Not taken:** EoS doubles a two-turn move's damage at the end of the
  calc. That doubling is priced against EoS's own low powers, and this game
  reads the mainline's base power, which already pays for the charge turn
  (Solar Beam 120, Fly 90), so nothing doubles here. Meteor Beam's and
  Electro Shot's Sp. Atk (mainline) are not built yet: the stage has to
  cross the wire with the charge.
- **Skull Bash's Defense (2026-12-25):** one more step of Defense against
  every hit on its user while it charges, and only then, as Explorers'
  `CalcDamage` adds it. It is read off the charge itself
  (`chargeDefenseSteps`, `chargingStages`), never written to a stage, so it
  ends with the charge and needs nothing new on the wire: the combat sheet
  already carries `charging`.
- **The aim is held (owner, 2026-12-30).** From the charging turn until the
  release, a two-turn move keeps the aim it was charged with: for the leader,
  a partner, a wild Pokémon, a boss and a guest's leader, on every screen of a
  party. "Two-turn moves: what each one does" below is the audit. How:
  - Every range is worked out from the body's facing (`RangeResolver`), so the
    aim is held by holding the body. `held-aim.ts` is the rule:
    `stats.charging.direction` is the aim, and `takeChargedRelease` turns the
    body back to it before the release strikes. Until then only a body that
    faces the way it acts (`EnemyEntity`) released along its aim. The leader
    released along its live facing, so a leader who turned fired the new way
    alone and as a floor host, while a guest's strike, which names its
    direction, went the old way.
  - **The player cannot turn the leader meanwhile** (`DungeonPlayer.aimHeldBy`):
    not with Face in place (the keys, pad Ⓨ, the touch deck, the HUD toggle),
    the stick or the arrows, the pointer, a step or a click walk's step. The
    highlighted tile stays on the aim. The refused press is answered once a
    charge: "{{name}} can't turn while charging {{move}}!"
    (`dungeon.log.combat.charge-held`), or Bide's own wait line
    (`bide-storing`).
  - **What turns a body without its player:**

    | Cause | Turns a charging body? |
    |---|---|
    | Confusion | No. The release takes no confusion roll. A foe's used to be rolled, and could turn it for a moment, for the action the release replaces: it is not asked now |
    | Being hit, a level up, a blow-away, a warp | No, and never did: none of them writes the facing |
    | Follow Me, a lure | No. They choose the target of a new action, and a charging body has none |
    | The leader's place-swap with a partner | It did. The partner is walked to its tile facing its aim (`EnemyEntity`) |
    | A swap two players agreed on, ordered by the host | It did. The leader is carried facing its aim (`displaceWalkTo`) |
    | A leader switch | No. The charge and the facing both cross it (`BoardCarry`) |
    | Talking to a client or a keeper | No. It needs an open prompt, which a charging leader never has |
    | A strike out of its own turn (Snore's answer, a Dancer's copy) | Yes, for that strike, which has an aim of its own. The body then turns back |
    | A cutscene | It may, for its staging. The release turns the body back |

  - **A body that cannot act loses the charge** (owner, 2026-12-30: as in
    Explorers of Sky). When its turn comes and a status takes it
    (`StatusEngine.canAct` says no), nothing goes off then or later
    (`TurnEngine.canTakeTurn`, `dropCharge`). One rule for the leader, a
    partner, a guest's leader, a wild Pokémon and a boss. "A charge whose
    user cannot act" below has the list. For a few hours before the owner's
    answer every body kept the charge until it could act.
    - The body is back in reach at that moment, since where it hides is read
      off the charge (`hiddenPlaceOf`), and Skull Bash's Defense goes with it.
    - The PP the charge cost stays spent. Bide, Revenge and Avalanche drop
      what they stored.
    - The log says why the turn is lost, then
      `dungeon.log.party.strike-lost` ("{{name}}'s move didn't go through!").
    - A guest's turn is its own game's, so the wait it sends says so
      (`chargeLost`, on the `wait` intent and on `peerWaited`), and the floor
      host's copy of that body lets go too (`DungeonScene.takePeerChargeLoss`).
      A plain wait does not: a slow guest's off turn keeps the charge. Without
      it a flinching guest stayed in the air on the host's floor, and its next
      Fly went off uncharged.
    - The Colosseum has the same rule for every bout sealed since 2026-12-31
      (doc 64 §11.7). One sealed before keeps the charge until it can act.
  - **A state that shuts the move takes the charge with it** (2026-12-30).
    When the release comes and the move is sealed, or shut by Terrified,
    Taunt, Torment or Disable (`moveLockReason`), nothing goes off: the log
    says why, the charge is spent and so is the turn. It was the
    leader's rule alone, and a partner's, a wild Pokémon's and a boss's move
    went off anyway. `TurnEngine.castRefusal` is the one question now, for
    the leader, a guest and everybody's release. "A release whose move is
    shut" below has Explorers' rule. Encore does not refuse a release, nor
    does a move switched off for a partner's AI. Throat Chop and Heal Block
    cannot: no two-turn move is a sound move or a heal move. A guest's refused release also clears the
    charge the floor host kept on its mirror (`DungeonScene.takePeerAttack`),
    where it would have left a flying guest out of reach and let its next
    Solar Beam go off uncharged. The Colosseum has the same
    rule for every bout sealed since 2026-12-31 (doc 64 §11.7).
  - **The leader swings when it goes off** (2026-12-30). A prompt is what
    starts the leader's swing, and a release has none, so the move went off
    with the leader standing in its idle pose, alone and as a guest. The
    engine starts it now (`beginChainedAttack`). Everybody else's swing was
    always drawn.
  - **So does every other swing no prompt starts** (2026-12-30). The second
    swing of Quick Striker, Extra Striker, a weather ability or Parental Bond
    was a number and a flash over a leader standing still, and so was every
    strike after the first of a move that hits more than once, and a Dancer's
    copy. Each plays its animation now (`swingAgain`, `startSwing`), at a
    partner's length: its hit frame, then the rest of the animation. Doc 07
    §3.5 already asked one swing per strike. A guest's were always drawn, from
    the floor host's answer.
  - **A parked run** keeps the charge and its aim on the member's row
    (`PmdRunPartyMember.charge`, beside the berry guards). The row's members
    are opaque objects in the schema, so it needed no version. The resumed
    member faces its aim and releases on its first turn. A rescued team
    fainted, and has none. Not kept: what a Bide had stored, and a story
    guest's charge (Open items).
  - **One use that strikes several times holds the leader too**
    (`TurnEngine.holdingAim`). A Rollout, an Outrage, a linked chain and a
    second swing are one turn, but the leader stood free between two of the
    swings: turned there, the rest of a chain went the new way. A Face press
    in that time is honored once the use is over.
- **File:** `move-rules/deferred.ts`; the aim is `turn-system/held-aim.ts`.

#### Two-turn moves: what each one does

Checked on 2026-12-30 against the code and against Explorers of Sky, read from
pret's decompilation (pret/pmd-sky). What Explorers does is the same for all
ten of its two-turn moves, so the table says "held" for it:

- **The leader:** `RunLeaderTurn` asks `HasStatusThatPreventsLeaderActing`
  (`src/status_checks.c`) before it reads any button. With a two-turn status up
  that function sets the action to the charged move and leaves the direction
  alone, so the player is never asked: no step and no turn between the two.
- **Everyone else:** `ChooseAiMove` (`src/dungeon_ai_itcm.c`) picks the charged
  move with `SetActionUseMoveAi(..., action.direction)`, the way the body
  already faces.
- **The ten:** `TWO_TURN_MOVES_AND_STATUSES` (Solar Beam, Sky Attack, Razor
  Wind, Focus Punch, Skull Bash, Fly, Bounce, Dive, Dig, Shadow Force).

So the original never lets the user move or turn while it charges, and the
owner's rule is Explorers' rule. It differs around the charge, and none of this
was copied: a confused leader loses the charge there (`EndTwoTurnMove`), a
warp's spin leaves the body facing another way, and walking into a charging
partner offers no place-swap.

| Move | Explorers of Sky | Here before | Rule now | Changed |
|---|---|---|---|---|
| Solar Beam, Sky Attack, Razor Wind, Focus Punch, Skull Bash | Held | The leader's release went the way it faced by then; everyone else's was held | Held | Yes |
| Fly, Bounce, Dive, Dig, Shadow Force | Held, out of reach | The same | Held | Yes |
| Solar Blade, Phantom Force, Sky Drop, Freeze Shock, Meteor Beam, Electro Shot | Not in the game | The same | Held | Yes |
| Ice Burn, Geomancy | Not in the game | The same, but a room move reaches the same bodies either way | Held | The body and the order its targets are hit in |
| Bide | Held, and the user cannot act (`BIDE_MESSAGE`) | The same charge, so the same fault | Held | Yes |
| Revenge, Avalanche | Bide's status (§3.15) | As Bide | Held | Yes |
| Rollout, Ice Ball | One use, several strikes (`ROLLOUT_DAMAGE_MULT_TABLE`) | One turn. The targets are locked at the first strike, but the leader could turn between two | The leader is held for the use | The body and the effects |
| Outrage, Thrash, Petal Dance | One use, several strikes, then confusion (§3.1) | As Rollout | The leader is held for the use | The body and the effects |
| Raging Fury | Not in the game | As Rollout | The leader is held for the use | The body and the effects |
| Uproar | One turn: Sleepless, no damage (`DoMoveUproar`) | One turn | Nothing to hold | No |
| Shell Trap | Not in the game | One turn lays the trap; its blast is all around the user | Nothing to hold | No |
| Beak Blast | Not in the game | One turn, a plain hit | Nothing to hold | No |
| Hyper Beam, Giga Impact, Blast Burn, Frenzy Plant, Hydro Cannon, Rock Wrecker, Roar of Time | The strike, then a Paused turn (`IsHyperBeamVariant`) | The strike, then a lost turn | The strike has gone off, so the aim is free: the leader may turn in place on the lost turn | No |
| Prismatic Laser, Eternabeam, Meteor Assault | Not in the game | As Hyper Beam | As Hyper Beam | No |

#### A charge whose user cannot act

Read on 2026-12-30 from the same decompilation (pret/pmd-sky). **Explorers of
Sky takes the charge away**, and since the owner's decision that day so does
this game. Every Pokémon's turn, the leader's included, goes
through `ExecuteMonsterAction` (`asm/overlay_29_022FE4BC.s`), and the first
thing it does is this: when `MonsterCannotAttack(entity, FALSE)`
(`src/dungeon_capabilities_3.c`) says yes and the Pokémon is in the middle of
one of the ten two-turn moves (`IsChargingAnyTwoTurnMove`), it calls
`EndTwoTurnMove`, and nothing goes off. The check is made as the turn comes,
not when the condition lands, so a condition that is over by then costs
nothing.

| The user is | Explorers of Sky | Here, for everybody |
|---|---|---|
| Asleep, napping or in a nightmare | Loses the charge | The same |
| Frozen | Loses it | The same |
| Petrified | Loses it | The same |
| Flinching (cringe) | Loses it | The same |
| Paused, and resting after a Hyper Beam (Paused there) | Loses it | The same, `recharging` included |
| Paralyzed | Loses it: paralysis there stops every attack while it lasts | Loses it on a turn paralysis takes. It goes off on a turn it spares |
| Infatuated | Loses it, for the same reason | As paralysis |
| Held by Wrap (the user or the target) | Loses it | It goes off: a hold stops walking only |
| Terrified | Loses it | The move is refused and the charge goes with it (next section) |
| Running away: Run Away under half HP, "Get away from here", "Avoid trouble" at half HP (`ShouldMonsterRunAway`) | Loses it, unless it leads the team | It goes off |
| Confused | The leader loses it, in another function (`HasStatusThatPreventsLeaderActing`) | It goes off, the way it was aimed |
| Charging Bide, Revenge or Avalanche | `EndTwoTurnMove` leaves Bide alone and its turns go on counting (`src/overlay_29_02311010.c`). If the user cannot attack on the turn they run out, nothing is paid back | Loses it on the first turn it cannot act, and what it stored (owner) |

One question decides it on both sides: can this body attack on the turn that
has come? The rows that still differ are states that stop an attack there and
not here. Paralysis takes only some turns here (§5.1) and Wrap holds only its
target (doc 110), both decided before this, and a partner that runs away still
fights when it is cornered. Confusion is not in `MonsterCannotAttack`: the
leader's loss is a check of its own, so it was reported and not copied.

#### A release whose move is shut

Read on 2026-12-30 from the same decompilation (pret/pmd-sky). **Explorers of
Sky turns the release away for every Pokémon, and takes the charge.** So the
leader's rule here, which everybody now has, is the original's.

- `ov29_02322374` (`asm/overlay_29_0232145C.s`), which runs one move for
  whoever uses it, asks `ov29_02324BE8` (`asm/overlay_29_02324BE8.s`) when the
  move is the one being charged and `CanMonsterUseMove` otherwise. The two
  refuse the same things, PP aside. Refused, it prints the "unleashed" line,
  then "But the move couldn't be used!", and does nothing else.
- `ExecuteMonsterAction` (`asm/overlay_29_022FE4BC.s`) clears the
  "using a charged move" byte (0x154) as the action starts and calls
  `EndTwoTurnMove` at the end of it unless the byte was set again. A refused
  release never sets it, so the charge is gone.

| The move is shut by | Explorers of Sky, for everybody | Here, for everybody |
|---|---|---|
| Torment | Refused, charge lost (`DoMoveTorment` sets `MOVE_FLAG_DISABLED` on the last move used) | The same |
| A seal | Refused, charge lost (`MOVE_FLAG_SEALED`) | The same |
| Taunt | Refused, charge lost (`IsUsableWhileTaunted`) | The same |
| Encore on another move | Refused, charge lost | It goes off. Not copied |
| Terrified | The charge is lost before the move is tried (`MonsterCannotAttack`, above) | Refused, charge lost |
| Disable | Paralyzes instead of shutting a move | Shuts the move: refused, charge lost |
| Heal Block | Stops the healing, not the move | Never meets a charge: no two-turn move is a heal move |
| Throat Chop | Not in the game | Never meets a charge: no two-turn move is a sound move |

### 3.9 Trapping (rider)

- **Members:** dex `volatileStatus: 'partiallytrapped'` (Bind, Wrap, Fire
  Spin, Whirlpool, Sand Tomb, Clamp, Magma Storm, Infestation, Snap Trap,
  Thunder Cage), mapped to `immobilized` with its damage tick. Also the
  `SOURCELESS_INFLICTED` immobilize (`move-support.ts` ~203).
- **Chance:** EoS immobilize odds where Bulbapedia gives them, otherwise
  the move's own trap (100) under §4.1's status cap for non-EoS moves.
- **Rule:** chain-disable (§5.1).
- **Replaces:** the trapping arm of `mapDexStatus` (`status-engine.ts`
  ~2158) as the classifier. The status engine keeps the state itself.
- **File:** `move-rules/trapping.ts`.
- **As built (2026-12-05).** Each move's hold is the profile's `trap`
  (`MoveTrap`: kind, chance, turns), and combat lays it from there
  (`CombatResolver.layTrap`), no longer from the dex's `partiallytrapped`
  on every hit. EoS's facts come from the ROM's move handlers in pret's
  decompilation, under pmdsky-debug's names:
  - Bind, Clamp, Fire Spin, Sand Tomb and Magma Storm
    (`DoMoveDamageConstrict10`) and Whirlpool (`DoMoveWhirlpool`) deal
    their damage, then constrict at `WHIRLPOOL_CONSTRICTION_CHANCE`, **10%**,
    for `CONSTRICTION_TURN_RANGE`, **3 to 5** turns. Each is a `'bind'`: the
    binder squeezes it and walking off frees the victim, as before.
  - Wrap (`DoMoveWrap`) always wraps, for `WRAP_TURN_RANGE`, **2 to 4**.
    EoS's Wrap deals no damage of its own and holds the user too; this game
    keeps the dex's power and holds only the target (owner, 2026-12-25: keep
    it so).
  - Mean Look and Spider Web (`DoMoveShadowHold`) and Block (`DoMoveBlock`)
    always lay a Shadow Hold, `'hold'` (no author), for the range
    `TryInflictShadowHoldStatus` reads, **2 to 4**.
  - Accuracy is the dex's for all of them. None is a sure hit in EoS (no
    `pmdAccuracy: 0` row), and EoS's bars are not imported (§1).
  - The moves EoS never had take EoS's shapes. Infestation, Snap Trap and
    Thunder Cage bind like Constriction, and Spirit Shackle and Anchor Shot
    (whose dex trap is an `onHit`) lay a Shadow Hold. Each lands at
    `BALANCE.nonEosStatusChanceCap`, §4.1's **30%** (the status ticket's
    cap), not the dex's 100.
    Fairy Lock is a status move, so its hold lands whenever the move does.
  - Serene Grace multiplies the chance. A sure trap (Wrap, the status
    moves) draws nothing for it, as the 100% trap always did. A chance
    under 1 is one draw after the secondaries, so Bind and the other five
    draw once more per landed hit than before.
- **Chain-disable (§5.1), as built.** EoS never lays a hold over one that
  still holds: each `TryInflict…Status` logs "already …" instead, and
  `TryInflictWrappedStatus` fails when either body is already wrapping or
  wrapped. Here, too, `statusRefused` refuses the same state already up, so
  a re-use never refreshes the length. Nothing in EoS refuses a body that
  was just freed, though. A sure trap from a user that acts before its
  target (the leader binding an enemy) therefore lands again before the
  target moves, and holds it for good. So the hold is a row of the status
  ticket's guard, `RECOVERY_GUARDS` (`immobilized: ['immobilized']`): once
  an `immobilized` comes off a body (it ran out, the binder walked off, a
  cure), nothing immobilizes it again until that body starts a turn of its
  own (`EntityStats.statusRecovery`, cleared by `StatusEngine.canAct`), so
  the freed body always gets one turn to walk away. Every source obeys it
  (a move, Arena Trap, an EoS move), and the partner AI reads the same
  refusal. A floor change clears it. (Until the merge with the status
  ticket this branch kept its own one-turn grace beside it; one rule now
  has one guard.)
  `trapping-moves.spec.ts` pins all of it through the real resolver.
- **Rapid Spin, as built (#7910, 2026-12-25).** `freesUser` in the same
  file: a hit that dealt damage, a knockout included, takes Leech Seed, a
  hold or squeeze and Ingrain off its user (EoS's `DoMoveRapidSpin`).

### 3.10 Stat moves (path for status moves, rider for damaging ones)

- **Members:** dex `boosts` (Swords Dance, Growl, Screech), `self.boosts`
  and secondaries' `boosts` / `self.boosts` (Close Combat, Overheat, Psycho
  Boost, Ancient Power, Metal Claw), and the hand tables `MOVE_BOOSTS`,
  `PLUS_MINUS_MOVES`, `ACUPRESSURE_*`, `POWER_TRICK_MOVE`,
  `BELLY_DRUM_MOVE`, `STAGE_SWAP_MOVES`, `PSYCH_UP_*`, `HAZE_MOVE`,
  `TOPSY_TURVY_MOVE`, `POISONED_ONLY_BOOSTS`, `TYPE_GATED_BOOSTS` and
  `NON_GHOST_CURSE_BOOSTS`.
- **Stages:** in steps on EoS's stage scale (`neutralStatStage` 10,
  `maxStatStage` 20), which combat applies as they stand. EoS adds a move's
  count straight onto that scale (pret's decompilation: `BoostOffensiveStat(…,
  n)` adds `n`), so an EoS move takes EoS's own count: Swords Dance +2,
  Growl −1, Calm Mind +1 and +1, Metal Sound −3. A move EoS never had takes
  §4.9. An EoS move with no transcribed count keeps the dex's stages
  doubled, the conversion every stat move played under before; today that is
  only the moves whose EoS effect is not a stage (Screech, Charm, Memento and
  Aurora Beam are stat MULTIPLIERS in EoS, which no body here carries).
- **Chance:** the usual order: EoS's constant for an EoS move (Crunch 20%,
  Psychic 20%, Ancient Power 20%, Octazooka 60%), the dex's otherwise. A
  stage change is not capped (a self-boost is the user's own effect, and a
  drop costs its target no turn).
- **Range:** a status move by canon range, `self` without one. A team boost
  is `room` + `party`.
- **Replaces:** the boost arm of `applySecondaryEffects` (~3391) and the
  by-name stage tables above (they become rows in this file). `Haze`'s
  by-name branch (~620) becomes the rule's room-plus-user target.
- **File:** `move-rules/stat-change.ts`.

**Behavior (decided, #7114, 2026-12-19).** Three damaging moves carry a
stage effect that is not a count laid on a hit: the profile's `stageRider`,
from `STAGE_RIDER_MOVES`. None of them is in Explorers of Sky.

- **Clear Smog** (Gates to Infinity and Super Mystery Dungeon: the enemy's
  stat changes are reset). A target the hit leaves standing goes back to
  neutral on all six stages, as Haze resets each body it reaches
  (`neutralizeStages`), after the move's other effects. Travel speed is a
  level, not a stage, so it stays. The reset line prints only when a stage
  moved, and the deltas ride the result's `boostDeltas`.
- **Spectral Thief** (no Mystery Dungeon game; the main series: before the
  damage, the user takes every raised stage). Once the strike passes the
  accuracy roll and Intimidator, and before the damage is worked out, the
  user takes each of the target's six stages that is above neutral. The
  target's go back to neutral, and the user's rise by the same amount, held
  to 20. Lowered stages stay where they are. The stolen stages count in the
  same hit. As with Psych Up's copy, the stages change hands rather than
  being raised or lowered, so Clear Body, Mist, Simple and Contrary have no
  say. A hit that a shield or an absorber turns away after the theft still
  carries the theft on its result.
- **Fell Stinger** (Super Mystery Dungeon: the user's Attack rises two
  stages when it makes its target faint). §4.9's count for a move EoS never
  had: one step a stage, a lone stat at most 2, so **+2 Attack steps** on a
  knockout. The dex's gen-7 +3 comes out the same under that cap. It goes
  through the move stage path, beside the knockout's self secondaries, so
  Simple and Contrary have their say. Nothing happens on a hit the target
  survives.
- **Replication.** What a target loses (Clear Smog, Spectral Thief) rides
  the result's `boostDeltas`, so a foe's copies and a party member's owner
  apply the same numbers. A party member's own gain (the theft, the
  knockout rise) is its mirror's, so it returns in the strike's `self`. A
  wild user's gain goes out through `reportEnemyBoosts`, as Moxie's does.

### 3.11 Status (path for status moves, rider for damaging ones)

- **Members:** dex `status` / `volatileStatus` (Thunder Wave, Will-O-Wisp,
  Spore, Confuse Ray, Yawn, Leech Seed, Taunt, Encore, Torment, Disable),
  secondaries' `status` (Thunderbolt's paralysis, Scald's burn), and
  `MOVE_INFLICTED_STATUSES` (`move-support.ts` ~161), `TEAM_CURE_MOVES`,
  `MOVE_HEALS`, `HEALING_WISH_MOVE`, `PURIFY_MOVE`, `PSYCHO_SHIFT_MOVE`,
  `PAIN_SPLIT_MOVE`, `STRENGTH_SAP_MOVE`, `SPITE_MOVE`, `GRUDGE_MOVE`,
  `NAPPING_MOVE`, `INGRAIN_MOVE` and `UPROAR_MOVE`.
- **Chance:** a status move's own effect is its accuracy. A damaging move's
  secondary status is the usual order, under §4.1's cap for non-EoS moves.
- **Rule:** chain-disable (§5.1) for sleep and paralysis.
- **Throat Chop (#7114).** The dex writes its secondary as a bare
  `{ chance: 100 }`, because its `onHit` adds the `throatchop` volatile, so
  until now nothing was laid. `FIXED_STATUS_EFFECTS` (`move-rules/
  status-chance.ts`) names the state such a secondary lays, and the profile
  carries it as the effect's `lays` with no dex `status` or `volatileStatus`
  beside it. `RANDOM_STATUS_EFFECTS` is not used: its `pick()` would add a
  draw. The resolver lays it on each landed hit, through
  `applyStatusToEntity`, after the effect's one chance draw, so Shield Dust
  refuses it and Sheer Force drops it as it does any secondary. The new
  `throatChop` status shuts every move the dex flags as `sound`
  (`isSoundMove`, `move-support.ts`, the flag Soundproof reads), damaging
  or not: `moveLockReason` returns `throatChop` after Heal Block, so
  `canEntityUseMove` refuses the cast with its own line
  (`dungeon.log.move.throat-chopped`), the menus gray the slot ("Throat
  Chop"), and the AI and Encore read the same gate. The Colosseum's copy of
  the gate (`ColosseumSim.canUseMove`) refuses the same moves.
  - **Behavior (decided): it lasts 2 turns** (`BALANCE.throatChopTurns`).
    No Explorers game has the move, and Bulbapedia's Rescue Team DX row
    names no length, so the main series' 2 turns are taken one to one, as
    §4.9 takes a stage for a move EoS never had. The status clock runs at
    the end of each round, so a target struck before it acts loses its
    sound moves for that action and its next one, which is what the main
    series' "this turn and the next" costs a target that moves second.
    Landing it spends one draw more than the plain hit did, the status
    engine's duration roll, which every status spends whatever its length.
    A boss takes it halved, to 1, as it takes any timed affliction.
  - **Behavior (decided): it is an affliction.** `beneficial` is unset, so
    a Wonder Tile (it is timed), a Heal Seed or a team cure takes it off.
- **Grounded (Smack Down, Thousand Arrows, #7114).** The dex's top-level
  `smackdown` volatile is the `grounded` status. It lands only on a body that
  flies or floats: a Flying type, a Levitate holder (not under Gastro Acid
  or another body's Neutralizing Gas), or a Magnet Rise floater (`isAloft`,
  `floor-conditions.ts`). On any other
  body the resolver skips it without a word, because the main series says
  nothing there either. The status engine refuses it the same way, and
  refuses Magnet Rise on a Grounded body. Landing it ends a Magnet Rise
  (`supersededBy`). While it holds, the body is on the ground:
  - `isGrounded` reads it, for terrains and Terrain Pulse.
  - `floatsOverGround` reads it, so Magnet Rise turns no Ground move away.
  - The damage calc takes `defenderGrounded` (`strike-inputs.ts`). Levitate
    stops no Ground move, and a Flying type takes one at the chart's neutral,
    as under Gravity. Nothing else Gravity changes (Grav Apple) moves.
  - The partner scorer (`ally-move-scoring.ts`) reads the same two.
  - The wiki's damage calculator has a "The defender is grounded" box (link
    flag `g`).

  **Behavior (decided):** it lasts `BALANCE.groundedTurns`, 10 turns, which
  is Magnet Rise's own length. The main series holds it until the target
  switches out, and a dungeon has no switch. A boss takes it halved, as it
  takes any timed affliction. It is an affliction: a Wonder Tile, a Heal Seed
  or a team cure takes it off. **Behavior (decided):** where a body may walk
  does not change (`terrain-traversal.ts`'s `isAirborne` is untouched), so a
  flier over water or a chasm is never stranded there. A floater's feet
  still miss a ground trap. Grounded is a combat state, not a change of
  footing. Under Gravity the state still lands on a flier, which changes
  nothing until Gravity ends.
- **Core Enforcer (#7114).** A landed hit lays Gastro Acid's `gastroAcid` on
  a target that has already moved this turn. The profile field is
  `movedTargetStatus`. A target that has not moved, or whose ability is
  already suppressed, is left as it is, in silence. **Behavior (decided):
  "already moved this turn" means the target has used a move or the regular
  attack in this round**, whatever came of it (a miss, a status move or a
  charge turn all count), before the Core Enforcer strike resolves. A step
  or an item is not a move. Walking happens all at once with the leader's
  step, so it has no order to be "before" in, while strikes resolve one at a
  time. The round runs from the leader's action to the world phase, so a
  speed sub-round's strike counts. In practice a foe's Core Enforcer catches
  a leader or partner that attacked this round, and the leader's catches
  only a foe that struck first (a faster foe's sub-round, or a counter). The
  turn engine keeps the record (`TurnEngine.actedThisTurn`, cleared with the
  Dancer record). The Colosseum keeps its own per turn, and a context with
  no turn records nothing, so the move lays nothing there.
- **Replaces:** the status arm of `applySecondaryEffects` (~3391), the
  by-name status tables above, and the Healing Wish / Shed Tail / Teleport
  branches (~709 to ~721), which become `self-cost.ts` and a `teleport` row
  here.
- **File:** `move-rules/status.ts`.
- **Self status** (#7114): the state a damaging move's landed hit lays on
  its own user, the profile's `selfStatus`. `resolveSelfStatus`
  (`move-rules/status-chance.ts`) reads the dex's `self.volatileStatus`
  through a whitelist, `DEX_SELF_STATUS`, under an override. Its rows are
  Glaive Rush's `glaiverush` and Roost's `roost` (doc 98), which is laid when
  the heal lands instead of a hit. The dex's other self volatiles are not states
  here: `mustrecharge` is the recharge (§3.8), and Outrage's `lockedmove`,
  Rage and Uproar map to nothing. `CombatResolver.applyUseSelfStatus`
  lays it once per use, beside the move's own stages, when a strike of it
  landed damage and the user still stands. It goes through
  `applyStatusToEntity`, so a party member's mirror sends it to its owner
  (`self.status`).
- **Wide Open** (#7114): Glaive Rush is in no Mystery Dungeon game. In the
  main series a successful use leaves the user open until its next turn:
  every move against it hits and deals double damage. Here that is the
  `wideOpen` status:
  - **Every strike on the holder hits.** `strikeIsSureHit` takes the target
    now, and a Wide Open target skips the accuracy roll, as a sure-hit move
    does: no draw. So the seeded stream moves only when a Wide Open body is
    struck, and every other strike keeps its draws. That covers the
    regular attack, a status move and a one-hit KO that passed its level
    and boss rule. The holder's own strikes are unchanged. The partner AI
    reads the same chance (`strikeHitChance`), so it sees the sure hit.
  - **Every strike on it deals double.** `landedDamage`'s `wideOpenScalar`
    (`BALANCE.wideOpenDamageScalar`, read through `wideOpenScalarFor`),
    one product with the screen and the floor factor, floored once. A
    fixed number (Dragon Rage, Seismic Toss, a one-hit KO) is the effect
    and stays as it is, as it does under a screen. The partner AI's
    estimate and the wiki's damage calculator (a "Wide Open" box, link flag
    `o`, and a line of its own in the steps) take the same layer.
  - **Behavior (decided): it ends as the holder's own next turn starts.**
    That is "until its next turn" read as the dungeon's turn order has it:
    `STATUS_META.endsAtOwnTurn`, in `StatusEngine.canAct`, with its line,
    whether or not the turn is then taken (a sleep that takes it still ends
    Wide Open). A timer alone would be wrong both ways: one turn of the
    floor's clock ends a foe's state at the close of the round it was laid
    in, before the team's next move, and a longer one outlasts a
    fast holder's next action. The clock still bounds it, at
    `BALANCE.wideOpenTurns` (2), for a holder that never gets a turn, and a
    boss keeps the whole bound (`bossFullDuration`). A speed-boosted holder
    is open only until its own next action, that same round.
  - **Behavior (decided): it is an affliction, not a boon.** `beneficial`
    is unset: the state is a price the holder pays, as a recharge is. So
    it is on the Wonder Tile's cured list (it is timed), a Heal Seed or a
    team cure takes it off, and Hex, Guts and Marvel Scale read it as any
    affliction, as they read a recharge or a confusion here.
  - **The Colosseum** lays and reads it the same way, through the same
    resolver and `canAct`. No move in `simVersion`'s probe lays it, so the
    fingerprint does not move.

**As built (Alluring Voice and Burning Jealousy, #7114, 2026-12-19).** In
the main series each move lays its status (confusion, burn) only on a
target whose stats rose earlier that turn. The dex writes that as a bare
100% secondary with an `onHit` that combat never runs, so both played as
plain damage. Now:

- `STATS_ROSE_STATUS_EFFECTS` (`move-rules/status-chance.ts`) names each
  move's status. The mechanics read the bare secondary as that status's
  secondary, marked `whenStatsRose`, so its chance follows this section's
  rules: Alluring Voice's confusion is held to §4.1's 30% cap (EoS never
  had the move), and Burning Jealousy's burn keeps the dex's 100%.
- `applySecondaryEffects` still draws the chance on every landed hit, then
  lays the status only when `TurnEngineContext.statsRoseThisTurn` says the
  target rose. The seeded stream is the same whether it rose or not.
  Shield Dust says nothing for a target that did not rise.
- Every stage writer that raises reports it through `noteStageRaises`
  (`turn-system/stats-rose.ts`): moves, abilities (Defiant, Opportunist,
  Moxie and the rest), Anger Point, Belly Drum, Motor Drive, Retaliate,
  replicated stages, stat seeds and speed items, and traps. A raise counts
  only if it landed (one clamped at +6 moved nothing).
- Burning Jealousy's dex target, `allAdjacentFoes`, already resolves to
  the around-1 burst at foes (`classifyMove`). Alluring Voice is a sound
  move, so it is the same burst (the Bug Buzz family).

Behavior (decided):

- **"This turn" is one round of the turn loop**, the store's turn
  counter: the leader's action, the partners', the foes' (speed sub-rounds
  included), then the world phase. A raise counts from when it lands until
  the counter moves on, and never the turn after. A raise in the world
  phase (Speed Boost) lands after every move of its turn, so nothing reads
  it. The leader acts first in a round, as a faster Pokémon would in the
  main series, so the leader's own Alluring Voice confuses a foe only if
  the foe rose earlier that round (a Swagger from the leader, a Defiant
  answer). A foe's Burning Jealousy burns a teammate that raised its stats
  in the same round.
- **Setting a stage is not raising it.** Psych Up, Power Swap, Guard Swap,
  Heart Swap, Topsy-Turvy and Haze write stages directly, as they always
  have here, and do not count, which matches the main series. Spectral
  Thief's stolen stages change hands the same way (§3.10), so they do not
  count either. Trick Room's
  random speed step is a field effect, not a raise. Unburden and Quick Feet
  change speed without a stage, as in the main series. Steadfast's speed
  level lands with a cringe that costs its holder the rest of that turn, and
  it is not reported.
- **A party floor** (doc 55). The floor host resolves a party member's
  strikes, so a raise from one is recorded on the host's engine against the
  member's mirror. A raise on the member's own game (an item, a trap) rides
  the member's next strike in the same round as `CombatSheet.statsRose`, and
  the host records it as it folds the sheet (`resolveHostedStrike`). A host
  built before this ignores the field. A raise from the member's own strike
  is the host's to note on the mirror as it resolves, and it says so in
  `PeerSelfEffect.statsRose`. The member records the raise on its own engine
  from that flag, never from `self.boosts`: a Psych Up copy or a Spectral
  Thief steal moves stages up too, and on one screen neither counts
  (#7114's party half, 2026-12-21). A host built before the flag sends
  only `boosts`, so the member records nothing, and the host's own record
  still has the raise.
- **The Colosseum's pit** keeps the same record, by its own turn counter
  (`ColosseumSim`), so both moves work the same in a bout.

### 3.12 Weather and field (rider on the floor)

- **Members:** `WEATHER_SETTING_MOVES` (`move-support.ts` ~13),
  `FLOOR_CONDITION_MOVES` (~492, terrains, Gravity, Mud Sport, Water Sport,
  Wonder Room, Magic Room), `TOGGLED_CONDITIONS`, `TRICK_ROOM_MOVE`,
  `DEFOG_MOVE`, `AURORA_VEIL_MOVE`, and hazards (Spikes, Toxic Spikes,
  Stealth Rock, Sticky Web) as traps laid on tiles.
- **Range:** `floor` for a weather or a floor condition (it is one floor
  state, shared by every screen through `checkWeatherMove`). Hazards lay
  traps in the user's room (§4.3).
- **Replaces:** the weather/floor-condition branch (`combat-resolver.ts`
  ~640) and the by-name Trick Room branch (~628). They become the rule's
  `effect: 'floor-state'`.
- **File:** `move-rules/field.ts`.

### 3.13 Room and floor range (delivery)

- **Members:** every move whose resolved range is `room`, `floor` or
  `around-2`. From the dex fallback that is `target` `all`, `foeSide`,
  `allySide`, `allyTeam`, `allAdjacent` / `allAdjacentFoes` status moves,
  and sound status moves (`classifyMove` ~60 to ~75).
- **Range:** canon, otherwise §4.3's mapping.
- **Rule:** §5.2. Nothing reaches a body through a wall: `room` is the
  user's room (or, when the user is in a corridor, the tiles within 2
  steps of it over open ground, room tiles at the corridor's mouth
  included: EoS's in-sight rule, doc 07 §3.5), and `floor` is the floor
  state (§3.12) plus, for a move that touches bodies, the user's room
  only. As built, Perish Song keeps EoS's whole floor (§5.2, #2229).
- **Replaces:** `classifyMove`'s field-wide guesses and `RangeResolver`'s
  `'floor'` case (`range-resolver.ts` ~100), which returns "all entities".
  Perish Song's `getAllCombatants()` (`combat-resolver.ts` ~1330) takes the
  room too.
- **File:** `move-rules/area.ts`.
- **A reach the floor changes (#7114, 2026-12-19).** A move's range used
  to be its row alone, so two moves whose main-series reach turns on the
  terrain could not follow it. `floorMoveReach` (`floor-conditions.ts`,
  beside `floorMoveType`) answers first, and `liveMoveReach`
  (`range-resolver.ts`) is the one door every reader of a range on a live
  floor goes through: the strike and the AI's target search
  (`RangeResolver.resolveTargets`, so the ally scorer and the strike
  prediction too), the AI's ranged rung, its corner checks, the guards,
  the enemy tuning's melee test, Intimidator and the HUD's move card. No
  wire change: each client lays the floor conditions itself.

**Behavior (decided)** (#7114, 2026-12-19):

- **Expanding Force on Psychic Terrain reaches every foe in the user's
  room** (`ROOM_FOES_REACH`), not the tiles around the user. The main
  series spreads it to every foe in the battle, and §4.3 gives a body-
  touching "every foe" the room; Explorers of Sky gave the room to the
  main series' other spread special moves too (Heat Wave and Blizzard are
  `ROOM_ENEMIES` rows). Teammates are never caught (target `enemy`), and
  being an area, a Wide Guard turns it.
- **Grassy Glide on Grassy Terrain is the dash** (`DASH_REACH`): §4.2's
  reading of its +1 priority, two tiles, a row that does not cut corners.
  Off the terrain it is its row's front-1 hit. Being a dash, Intimidator
  no longer stops it, and the enemy tuning counts it as ranged, as every
  other two-tile move.
- **Both need a grounded user**, as in the main series (`isGrounded`: not
  Flying, not Levitate, not on Magnet Rise, unless Gravity is on). A bird
  on the terrain uses each move by its row.
- **The HUD's move card shows the live range.** The card's range word
  (and its accessible name) reads the leader's reach on this floor
  (`liveDetails` in `dungeon-move-cards.component.ts`), so the card says
  what the press will do; the move details panel off the floor still
  shows the row.

### 3.14 Protection (path)

- **Members:** the protecting rows of `DEFENSIVE_STATUS_MOVES`
  (`move-support.ts` ~38: Protect, Detect, Spiky Shield, Baneful Bunker,
  Obstruct, Silk Trap, Burning Bulwark, Max Guard, Reflect, Light Screen,
  Safeguard, Mist), `DECOY_MOVE` (Substitute) and `SHED_TAIL_MOVE`. The
  same table's Counter, Mirror Coat and Metal Burst rows are §3.15's. MR-5
  adds Endure (it shares EoS's guard chain) and the four team guards
  (Wide Guard, Quick Guard, Crafty Shield, Mat Block).
- **Duration:** the status engine's table. The rule says which state and on
  whom (Safeguard per entity: doc 10 §2's replication rule, as now).
- **Replaces:** the defensive-state branch (`combat-resolver.ts` ~655) and
  the Substitute branch (~684). Both become one `effect: 'self-state'`
  dispatch.
- **File:** `move-rules/protection.ts`.

**As built (MR-5 protection, 2026-12-05).** The guards are a profile
field, `getMoveMechanics(move).guard` (`MoveGuard`: the state laid, `self`
or `team` reach, `chain` or `first` odds, and a contact punishment), with
the usual override, EoS and rule layers. The resolver dispatches on that
field, never on a name, so `move-branch-budget.spec.ts` holds at 47. The
turn system's `DEFENSIVE_STATUS_MOVES` is now built from this file's two
tables (the guards' states and `PROTECTION_STATES` for Reflect, Light
Screen, Safeguard and Mist) plus §3.15's reactive rows.

- **EoS guards.** Protect and Detect give Protect, and Endure gives
  Enduring. Protect's length is the ROM's `PROTECT_TURN_RANGE` ([1, 3) in
  pmdsky-debug's overlay10), 1 or 2 turns, which is what the game already
  had. Bulbapedia's prose says 3 to 6 and cites nothing, so the ROM
  constant wins. Endure keeps Bulbapedia's 4 to 5 (pmdsky-debug names no
  constant for it).
- **Odds.** Bulbapedia's Explorers rows give Protect, Detect and Endure 75%
  accuracy, where a sure-hit self move (Swords Dance) reads "—". Each page
  says failure rises "if the user's most recently used move was Protect or
  a move that evades enemies' attacks". So a guard that starts a chain
  lands at `BALANCE.protectBaseChance` (0.75), and each guard in a row
  before it multiplies that by `protectConsecutiveDecay` (0.5, Diamond and
  Pearl's halving, since neither source gives EoS's factor). Any other move
  cast in between breaks the chain (EoS). Two turns without a guard
  attempt break it too (this game's existing rule). One draw per use,
  whatever the odds, as before.
- **What a guard holds.** Protect holds every move, as EoS's text says;
  items, traps and explosions still reach the holder. The check is one
  function, `guardAgainst`, at every place the resolver used to ask
  `isMoveProof` (a strike, a blow-away, a throw, Bide's release).
- **Non-EoS shields** (King's Shield, Spiky Shield, Baneful Bunker,
  Obstruct, Silk Trap, Burning Bulwark, Max Guard) are EoS's Protect, at
  its length and on its chain. Each keeps its mainline contact punishment
  through a state or a stage the game already has: King's Shield Attack −1
  (gen 8 onward), Spiky Shield an eighth of the attacker's max HP (dealt
  the way Rough Skin's recoil is), Baneful Bunker poison, Obstruct Defense
  −2, Silk Trap Speed −1 (a travel-speed step) and Burning Bulwark a burn.
  The punishment lands only when the turned-away move has the dex's
  contact flag. Its stage drops are in steps by §4.9's rule for a move EoS
  never had (one step per mainline stage), so King's Shield is one step
  of Attack and Obstruct two of Defense. The Protect status carries the move that laid it
  (`data.moveName`), which is how the punishment is found.
- **Team guards** (Wide Guard, Quick Guard, Crafty Shield, Mat Block) were
  withheld ("a dungeon has no sides"). They now play as Gates to Infinity
  plays Wide Guard and Quick Guard: the user and its team in the room
  (their canon `room` and `party` range) take a state for Protect's length,
  on Protect's chain. Wide Guard turns away a move whose range reaches more
  than one body (anything but `front-1`, `front-2`, `front-10` and
  `front-endlessly`). Quick Guard turns away a move used from more than a
  tile away. Crafty Shield turns away status moves, and Mat Block damaging
  ones. Four new statuses (`wideGuard`, `quickGuard`, `craftyShield`,
  `matBlock`) carry them, so they cross the co-op wire by name as every
  state does.
- **Behavior (decided): Mat Block works only as the first guard of a
  chain.** Mainline's "first turn only" becomes the first guard, as §4.2
  turns a first-turn rule into a first use. Inside a chain its odds are 0
  (still one draw).
- **Behavior (decided): the shields hold every move, as Protect does**,
  not mainline's damaging-moves-only for King's Shield, Obstruct and Silk
  Trap. One Protect status means one rule for what it holds.
- **Known limit.** A shield's punishment is read off the holder's status
  data, and a co-op body's statuses cross the wire as names only. A
  guest's own shield therefore still blocks on the host, but does not
  punish there. Every other case (the host's bodies, enemies, solo) does.
- **Tests.** `protection.spec.ts` pins the table and `guardHolds`.
  `defensive-statuses.spec.ts` drives an EoS guard (the 75% first guard,
  the shared chain, the chain broken by another move) and the non-EoS
  shields and team guards through the real `CombatResolver`.

**As built (the screen breakers, #7114, 2026-12-19).** Brick Break
shatters the target's Reflect and Light Screen, as its Explorers row says,
and Psychic Fangs and Raging Bull take its rule (the main series gives
both Brick Break's effect; the dungeon has no Aurora Veil). It is a
profile field, `getMoveMechanics(move).breaksScreens`, resolved in
`move-rules/protection.ts` with the usual layers: an override, then EoS's
`brickbreak`, then doc 83's rule for `psychicfangs` and `ragingbull`. The
resolver dispatches on the field, never on a name
(`move-branch-budget.spec.ts` is unchanged).

- **When.** In `resolveSingleTargetUnbroken`, after the accuracy roll and
  the damage roll, before `landOn` reads the screens, so the breaker's own
  hit lands unscreened. The screens come off through
  `cureStatusOnEntity`, as Defog's do, and the hit's `cured` carries them
  to every copy (`ReplicatedHit.cured`, no protocol change). No draw, so
  the seeded stream is unchanged.
- **Behavior (decided): only a hit that reaches the target breaks
  anything.** A miss, a guard (Protect and the team guards, which return
  before the roll), an absorbing ability, Magnet Rise's float and Wonder
  Guard each turn the move away and leave the screens standing (mainline:
  a move that cannot affect its target breaks nothing). A Disguise or Ice
  Face that takes the hit still loses its screens, because the move landed.
- **Behavior (decided): a Ghost loses its screens.** Mainline's Brick Break
  breaks nothing on a Ghost, because Fighting cannot touch it. Here types
  grant no immunity (owner 2026-12-10), so the halved hit lands and breaks
  them. Only a 0× match-up (`typeEffectiveness === 0`) would count as an
  immunity, and none of the three moves can have one.
- **Behavior (decided): one log line for the break,**
  `dungeon.log.combat.screens-broken` ("Brick Break shattered Rattata's
  barrier!"), whether one screen was up or both. Each screen's own
  "faded" line follows it, as after Defog, and names which screens went.
  Nothing up, nothing said.
- **Estimates.** The partner's move scoring (`ally-move-scoring.ts`) and
  the wiki's damage calculator read a breaker's hit as unscreened (screen
  factor 1).
- **Tests.** `protection.spec.ts` pins the three rows and their layers.
  `defensive-statuses.spec.ts` drives the break through the real
  `CombatResolver`: both screens off and the hit unscreened, a lone
  Reflect, Psychic Fangs and Raging Bull, nothing on a miss, through a
  Protect or against Wonder Guard, and a Ghost that loses its screens.

**As built (the guard breakers, #7910, 2026-12-25).** Feint and Shadow Force
go straight through a guard and take it off (`breaksGuard`, EoS's
`DoMoveFeint` and `DoMoveShadowForce`, which call `EndProtectStatus` after
the damage). `guardOn` lets them by, so a shield punishes neither. The guard
comes off a target the hit leaves standing, and rides the hit's `cured`, as a
broken screen does. No draw. **Behavior (decided):** they pass the team
guards too, which EoS does not have, as the main series lets them.

### 3.15 Counters (path)

- **Members:** Counter, Mirror Coat, Metal Burst and Shell Trap (reactive
  states in `DEFENSIVE_STATUS_MOVES` ~56), Bide, Comeuppance, Beat Up and Fling (all
  `damageRule: 'resolver'`), Payback, Revenge, Avalanche, Assurance, and the
  callers in `MOVE_CALLERS` (Metronome, Assist, Copycat, Me First).
- **Power:** what was taken (Counter's reflected damage), the stored damage
  (Bide), the roster (Beat Up), the held item (Fling).
- **Calc:** the reactive damage is a `fixedDamage` with `fixedImmunityOnly`.
  Beat Up calls the calc once per member, as a multi-hit strike.
- **Replaces:** the four by-name branches (`combat-resolver.ts` ~604 to
  ~615) and the caller branch (~620). They become one table from move to
  handler in this file. The handlers stay where they are; only the dispatch
  moves.
- **File:** `move-rules/counter.ts`.

**As built (the counter-moves ticket, 2026-12-05).** Each move was read
against its Bulbapedia "Mystery Dungeon series" section (the Explorers
rows). `move-rules/counter.ts` now holds the table from move to effect
(`COUNTER_EFFECTS`) and each move's numbers (`REACTIVE_STATE_RULES`,
`BIDE_RELEASE_MULTIPLIER`, Comeuppance's scalar), which used to sit in
`BALANCE` by state name. The resolver reads `counterEffect`, and
`DEFENSIVE_STATUS_MOVES` takes its reactive rows from the same table.
`combat-resolver.ts` lost three by-name branches (budget 47 → 44).

- **Counter:** EoS's whole hit back, from a physical move AND the regular
  attack (it answered moves only), at an adjacent attacker only (it reached
  any distance), for 7 to 12 turns (6 was a pick: EoS's text names no
  number, Bulbapedia's row does).
- **Payback** "gives the user the Counter status" in EoS. It was a plain
  50-power hit; it is now Counter, by the same row.
- **Mirror Coat:** unchanged (the whole special hit, adjacent only), 7 to 12
  turns.
- **Metal Burst:** unchanged (half, adjacent, any hit), 8 to 11 turns. Its
  description said "every foe around it"; the attacker is the one hit, and
  the line says so now.
- **Bide:** unchanged at ×2 at the foe in front.
- **Revenge and Avalanche** give "the Bide status" in EoS. They were plain
  hits; they are now the Bide wait, by the same row.
- **Assurance** "deals double damage if the target's HP is at half or below"
  in EoS. The calc only doubled it against Parental Bond's second hit, so it
  never doubled here. It takes the `target-half-hp` rule now (×2 at half HP
  or less, read off the real body).
- **Comeuppance:** no Mystery Dungeon row; the main series' 1.5× of the last
  hit stays.
- **Lash Out** (in no Mystery Dungeon game) takes Gyro Ball's ×2 on a slowed
  user, read off the stages: ×2 while any of the user's stages (all but
  travel speed) is below neutral (`lowered-user`). The calc is built with no
  boosts, so its own Lash Out rule never fired.
- **Retaliate** (Gates to Infinity and Super Mystery Dungeon: a knower's
  Attack rises two stages when a teammate faints) and **Stomping Tantrum**
  (Rescue Team DX: more damage after a failed move) still play as plain
  hits. Each needs a memory the engine does not keep (a teammate's faint, a
  failed use), so each is a ticket of its own; the audit already lists both
  under "no category ticket".
- **Bide's wait** is the engine's two-turn charge, so it stores until the
  user's next turn. EoS holds it four turns. Holding it longer means a
  turn count on `charging` that crosses the party wire, so that is its own
  ticket too.

**The one-shot risk.** A reflection is flat: no calc, no enemy tuning layer.
It is bounded by what the holder survived, so a holder with HP to spare and
little Defense sends back more than its attacker's whole HP. Measured
through the real resolver (`counter-moves.spec.ts`): a Lv 20 Machop's Cross
Chop on a Lv 25 Chansey holding Counter deals 115, and the reflection knocks
out the 61 HP Machop. A higher-level holder of ordinary bulk takes less
(Wobbuffet at Lv 30 took 39 of a Lv 20 Pinsir's 59 HP), because its
defenses rise with its level. Bide doubles what it stored. A boss holds a
reactive state two turns at most (`defensiveStatusBossMaxTurns`). The audit
flags every move that sends back at least the whole hit `KO reflected`
(Counter, Payback, Mirror Coat, the Bide wait, Comeuppance). Whether to cap
it is §6(g).

**As built (Shell Trap, #7114, 2026-12-19).** No Mystery Dungeon game has
Shell Trap. The main series' trap ("if a foe's physical move hits it that
turn, it blasts every adjacent foe, and otherwise it fails") is the fourth
reactive state, `shellTrap`, read to this family's rules. Its row in
`REACTIVE_STATE_RULES` answers with `reply: 'strike'` where the other three
`reflect`, and the resolver, the AI and the partner scorer branch on that
field (`answersWithStrike`), never on the move's name (budget 42 holds).

- **Behavior (decided): the trap holds until the user's next turn.** The
  cast lays it, and it ends as the holder's own next turn starts
  (`STATUS_META.endsAtOwnTurn`, in `StatusEngine.canAct`), saying it never
  went off. That is the main series' "that turn" in a dungeon's turn order,
  where every foe acts between two of the holder's turns. Two turns of the
  floor's clock (`turns: [2, 2]`) bound it for a holder that never gets a
  turn: a foe's trap is laid in the foes' phase, and the round ticks once
  before the leader's next turn can spring it. Not an EoS-style 7 to 12
  turns: a trap that waited that long would be a Counter that hits harder.
- **Behavior (decided): one physical hit springs it,** a physical move or the
  regular attack, from a hostile foe next to the holder that the holder
  survives: the same gate as Counter's (`reflectDamage`). A special hit, a
  hit from range and friendly fire leave it standing. One hit spends it.
- **Behavior (decided): the answer is a calc strike, not flat damage.** The
  holder uses Shell Trap itself once the strike that sprang it has resolved
  (`TurnEngine.springTrap`, `answerTraps`, after Dancer's answer): Fire, 150
  power, through the damage calc, with its flashes, faints and EXP. The cast
  paid the PP, so the answer pays none. It is the move's own use, not a called
  one, so it fights at the team's rank and earns its rank point. A holder the
  hit left unable to act (asleep, frozen, cringing: `losesTurnOutright`, as
  Dancer reads it) does not answer. The KO-reflected flag does not apply.
- **Behavior (decided): its reach is the move's own `around-1`,** every foe
  around the holder, the attacker among them.
- **Behavior (decided): a party floor lays no trap.** Its strikes are
  resolved on the floor host and told to the other players as they
  happened, and the wire has no out-of-turn strike to tell. So on a party
  floor, and in the Colosseum (whose sim has no engine to spring one, which
  keeps `simVersion` where it was), Shell Trap is the plain strike on its own
  turn, as before: `TurnEngineContext.trapsSpring` is true only on a solo
  floor's engine. The enemy AI and the partner scorer read the same answer,
  so they weigh it as the trap where it is one (an adjacent foe is worth the
  setup) and as a strike where it is not.
- **Tests.** `counter-moves.spec.ts` drives it through the real resolver
  (the cast, a physical hit and the regular attack springing it, a special
  hit and a hit from range not, the sprung strike at two foes, the plain
  strike where traps do not spring, its end at the next turn and on the
  clock) and through a real `TurnEngine` (a foe's Tackle sprung into the
  leader's answer, Ember not, a party floor laying none).

**As built (Pursuit, Vital Throw and Rage, 2026-12-25).** Three more
Explorers states, read from the ROM (pret/pmd-sky). Pursuit and Rage did
nothing at all here (both are used on the user, and nothing was laid), and
Vital Throw was a plain 70-power hit.

- **Pursuit** is Counter: `DoMoveCounter` is the one handler of Counter,
  Payback and Pursuit.
- **Vital Throw** (`vitalThrow`) stands for 15 to 19 turns
  (`VITAL_THROW_TURN_RANGE`). A physical hit from a foe next to the holder,
  the regular attack included, that the holder survives is answered by
  throwing that foe, by Fling's own rule (`TryHurl` is both moves'): into the
  nearest other foe, `BALANCE.flingDamage` to each. With nobody to throw it
  at, the attacker lands on a random free tile of the room, unhurt. The state
  is not spent. It answers before Counter, and a thrown attacker is not
  countered as well, nor does it finish a multi-hit move.
- **Behavior (decided):** what a Fling refuses is not thrown (a boss, a calm
  shopkeeper, a decoy, Suction Cups, Guard Dog, Ingrain), and the hit then
  goes to the next state, a Counter if one is up. On a party floor a
  player's own Pokémon is not thrown either: its tile is its owner's, and
  the wire has no throw to tell that owner. A foe is thrown on every floor.
  In the Colosseum the two are hurt and nobody moves, as with a Fling there.
- **Rage** (`enraged`) stands for 4 to 9 turns. Any damage its holder survives
  raises its Attack one step: a hit from any distance, a reflection, recoil,
  a poison, the weather, a trap (`CombatResolver.enrage`). It is not an
  answer to an attacker, so it is a `counterEffect` kind of its own.
- **How much stronger:** Pursuit most of all. In the partner sim's
  `buff-kit` fight the team clears 200 of 200 against a Lv 10 Spearow without
  Pursuit and 99 of 200 against one that has it, because the sim's leader
  keeps hitting into it.
- **Tests.** `sky-conditions.spec.ts` drives all three.

### 3.16 Self-KO and HP cost (rider after the use)

- **Members:** dex `selfdestruct: 'always'` (Explosion, Self-Destruct,
  Misty Explosion), `selfdestruct: 'ifHit'` (Memento, Final Gambit, Healing
  Wish, Lunar Dance), HP costs (Belly Drum, Curse for a Ghost, Substitute,
  Shed Tail, Clangorous Soul, Fillet Away), and `mindBlownRecoil` (Mind
  Blown and Steel Beam: half the user's max HP).
- **Rule:** §4.5's self-KO limits. Damp still stops an explosion.
- **Replaces:** the `selfdestruct === 'always'` read (`combat-resolver.ts`
  ~843) and the by-name `BELLY_DRUM_MOVE` / `CURSE_MOVE` costs.
- **File:** `move-rules/self-ko.ts` (built under that name, not `self-cost.ts`).
- **Type cost (decided, owner 2026-12-22, #7114).** Double Shock is paid for
  with the user's Electric type, the main series' rule (no Mystery Dungeon
  game has the move). The profile's `typeCost` (`DEX_TYPE_COSTS`, an override
  over it) names the type the user must have right now and the state that
  takes it away, `discharged`. A user without the type fails before it aims,
  and no AI picks the move then. A use that lands damage lays the state
  (`CombatResolver.payTypeCost`), which lasts the floor. Doc 98 has the
  whole of live type changes, Roost's and Soak's with it.
- **EoS facts (2026-12-05).** Read from the ROM as the pret/pmd-sky
  decompilation has it (`DoMoveExplosion`, `DoMoveSelfdestruct`,
  `TryExplosion`, `CalcExplosionDamage`, `EXPLOSION_FIXED_DAMAGES`,
  `DoMoveMemento`, `DoMoveHealingWish`, `DoMoveLunarDance`,
  `ExecuteMoveEffect`'s `IsHealingWishOrLunarDance` step,
  `TryInflictCurseStatus` and `DoMoveBellyDrum`), and checked against
  Bulbapedia's Explorers rows for Explosion, Memento, Healing Wish and
  Curse, which say the same.
  - **No EoS move faints its own user outright.** Explosion and
    Self-Destruct are one explosion centered on the user, radius 2 (5×5) and
    1 (3×3). Every body in the square takes it and the user takes it last:
    a team member loses half its current HP (at least 1), anyone else a
    flat 80 (radius 2) or 40 (radius 1), and a Fire type half of either.
    The bite reads no type matchup, so a Ghost is hit too. So an enemy
    Explosion can never one-shot a teammate above 1 HP, which answers the
    one-shot flag the audit raised (`KO 109% HP` on Explosion, `KO 89% HP`
    on Self-Destruct). An enemy that explodes takes the flat bite itself,
    and a teammate on 1 HP still loses 1, so `KO self` stays on these two.
  - Damp on any Pokémon on the floor, or rain, stops the whole explosion:
    nobody is hurt, the user included. Before this, Damp only spared the
    user and the hits still landed.
  - The blast also breaks the breakable walls and destroys the ground
    items in its square. **As built (2026-12-10, owner-approved Discord
    sync, epic #84):** both now happen, through the paths a party floor
    already shares: each wall through `breakWallAt` (Rock Smash's, the
    `breakWall` intent), the items through the consumed-item claim
    (`FLOOR_ITEMS_CONSUMED`, cause `blast`). Items go first, so an item
    buried in a broken wall is dug out onto the new ground, as every
    teammate's copy of the break has it. Two kinds of item are spared, by
    this game's rule: a Kecleon shop's priced stock and a find-item
    mission's item (`TurnEngine.destroyFloorItemsAround`).
  - **AI and drawing (2026-12-10).** The blast is drawn once on its user
    (`vfxAnchor: 'user'`), with nobody in range too, never on each body it
    catches: a playtest read the old per-target bursts as a move aimed at
    its target. No AI casts an explosion that Damp or rain would stop
    (`explosionFizzles`, `explosion-blast.ts`), which had left a wild
    Pokémon trying one into the rain turn after turn, and a wild one casts
    it only when its target stands in the square. `explosion-blast.spec.ts`
    pins all of it.
  - Memento sets its user's HP to 1 and warps it once the move is done,
    when it reached a target. Healing Wish and Lunar Dance leave the user
    at 1 HP after the move whatever it reached (the user is in its own
    target list and skipped), so a wish with nobody to heal now costs it
    too. Lunar Dance stays withheld (its teammate PP refill).
  - A Ghost's Curse halves its user's current HP, rounded down and never
    below 1, and costs nothing when Safeguard or a status guard turns it
    away or nobody stands in front. It was a quarter of max HP, paid on
    every attempt.
  - Belly Drum costs Belly, not HP (a body with no Belly still pays half
    its max HP here, this game's own rule). Substitute is EoS's Decoy Maker
    and costs nothing. Both were already so.
- **As built (2026-12-05).** The profile has two new fields beside the
  dex's `selfKo` flag (still the ally AI's refusal): `explosion` (radius
  and flat bite) and `hpCost` (`to-one-hp`, `current-hp` or `max-hp`, with
  `when`: `always`, `if-hit` or `up-front`). EoS's rows are
  `EOS_EXPLOSIONS` and `EOS_HP_COSTS`, the transcribed mainline prices
  `DEX_HP_COSTS`. Combat reads them: the explosion's bite is a `fixed`
  damage rule over the real bodies (`defenderOnTeam`, `defenderTypes`), and
  the user's own share, the after-use price and the up-front price are
  `catchUserInBlast`, `payAfterUse` and `payUpFront` in
  `combat-resolver.ts`. Shed Tail's price moved off its by-name branch, so
  `move-branch-budget.spec.ts` is at 46. `self-ko-moves.spec.ts` pins every
  kind through the real resolver.

### 3.17 Delayed (path)

- **Members:** dex `flags.futuremove` (Future Sight, Doom Desire), Wish and
  Yawn.
- **EoS has no delayed hit.** In the Rescue Team and Explorers games Future
  Sight and Doom Desire are status moves on the user: each gives it Set
  Damage for 3-4 turns, under which every attack it lands deals 30 HP
  (35 in Rescue Team), typeless, whatever else applies (Bulbapedia's
  "Pokémon Mystery Dungeon series" row of each move, and its Mystery Dungeon
  status table). The charge-then-hit version is Gates to Infinity's and
  Super Mystery Dungeon's. This section first read "EoS: Bulbapedia's Future
  Sight row" as a delay, which that row does not say.
- **Built (2026-12-05):** the `setDamage` status (`MOVE_INFLICTED_STATUSES`,
  `BALANCE.setDamageTurns` and `setDamageAmount`), both moves corrected to
  Status in `PMD_MOVE_OVERRIDES`, and the resolver's `setDamageOf`, which
  gives every landed strike the set number on the fixed-damage path: no
  type, no STAB, no critical, no screen, no tuning layer. Before it, both
  moves were self-range Special moves that did nothing at all.
- **Wish** is already EoS's: a raised natural recovery for 11-12 turns, not
  the mainline's heal a turn later. Yawn's delay is the status engine's.
- **File:** `move-rules/deferred.ts`.

**Behavior (decided): the by-name branches go, the handlers stay.** Each
`if (moveName === X)` at `combat-resolver.ts` ~604 to ~721 becomes a lookup
on `ResolvedMoveRule.effect`, and `move-support.ts` keeps only what is not a
move rule (`isCallableMove`, `metronomeMoves`, `WITHHELD_MOVE_REASONS`,
`isMoveImplemented`, which reads `resolveMoveRule` instead of its own table
list). The resolver's handlers (`resolveCurse`, `resolveBide`, …) keep their
code, so a migration child is a dispatch change that is safe to make
mechanically.

**As built (range and field, 2026-12-05).** §3.5 and §3.13 are one file,
`move-rules/range.ts`, not `dash.ts` and `area.ts`:

- `priorityReach` is §4.2 (a damaging move with priority above zero is
  `DASH_REACH`, physical and special alike) and `fieldReach` is §4.3 (a
  weather, terrain or room is `floor` aimed at no body; anything else
  field-wide or side-wide is the user's `room`). `classifyMove` asks
  `ruleReach` first, and `resolveRange` reports `rule` as the source.
  Thunderclap is now the dash, not a ten-tile line; Teatime and Court Change
  reach the room, not the floor.
- Every Explorers of Sky move has a `CANON_MOVE_RANGES` row, so the rules
  and the classifier only ever answer for a move EoS never had. The wiki's
  range list leaves out EoS's default, "enemy in front, no corners", and the
  179 EoS moves it did not name fell to the classifier (Psychic and Thunder
  as lines, Leer and Tail Whip room-wide). Each was read off its Bulbapedia
  Explorers row on 2026-12-05: 177 are the default (`EOS_FRONT_DEFAULT`),
  Dream Eater cut corners there, and Vital Throw is used on the user (its row
  since 2026-12-25, §3.15). On 2026-12-30 every row was checked against the
  games' own move tables: the default is right for all of them, Dream Eater
  too, whose corners are the wiki's mistake
  ([the check](../audit/move-ranges-against-the-games.md)).
- **Behavior (decided, owner 2026-12-30):** Hyper Voice hits every foe on the
  8 tiles around the user, as in Gates to Infinity and Super Mystery Dungeon.
  Explorers and Rescue Team hit the tile in front, so it is a
  `CHOSEN_MOVE_RANGES` row, over its Explorers row.
- **Behavior (decided, owner 2026-12-31):** everything that check proposed.
  Snore and Eruption hit all around too, over their Explorers rows. Forest's
  Curse reaches a foe and not a teammate, and Topsy-Turvy anyone in front.
  Baby-Doll Eyes, Clear Smog, Draining Kiss, Final Gambit, Hex, Icicle Crash,
  Infestation, Leaf Tornado, Play Nice, Quash, Smack Down, Stored Power,
  Tearful Look and Venoshock no longer cut corners. These are
  `CHOSEN_MOVE_RANGES` rows. Five `CANON_MOVE_RANGES` rows were wrong and are
  corrected: Dream Eater and Thrash cut no corners, Mimic and Ice Shard do
  (Ice Shard's only changes where the AI aims it), and Geomancy helps its user
  too.
- **Behavior (decided, owner 2026-12-24):** 40 moves EoS never had do not
  take the rules' range. `CHOSEN_MOVE_RANGES`
  (`pokemon-data/pmd-chosen-ranges.ts`) holds each one with its reason, and
  the [move range report](../audit/move-ranges-without-md.md) is where they
  come from. It is read before `CANON_MOVE_RANGES` and the rules.
  Expanding Force's row is the tile in front, and Psychic Terrain still
  makes it fill the room (`floorMoveReach`). Decorate and Purify go to the
  teammate in front; the AI turns to a teammate who gains from one
  (`mateFacing` in `enemy-ai.ts`, Coaching too) and otherwise leaves it
  unused.
- **Behavior (decided):** the range overrides were checked against the same
  rows, and none is kept. Rock Slide was room-wide on the claim that it
  "isn't in the wiki tables"; it is an EoS move, Front, and a room-wide 30%
  cringe stops a whole room (§5.1). Thunder Wave, Will-O-Wisp, Toxic and
  Confuse Ray were ten-tile lines on the claim that canon had no row; all
  four are Front in Explorers, and a ten-tile paralysis or confusion is a
  turn cost from out of reach. Solar Beam's line stood in for a charge turn
  that `deferred.ts` now plays. Roar and Whirlwind's rows only repeated the
  default and were dropped. Imprison's is kept (its canon row is Gates to
  Infinity's floor; Explorers is Front).
- Not changed here: 22 canon rows came from the Gates to Infinity and Super
  Mystery Dungeon lists for moves EoS has (Surf, Muddy Water, Sacred Fire,
  Water Spout, Psycho Boost, Vine Whip and others). Explorers has most of
  them in front, against the table's own precedence. That is a gameplay
  change of its own (Surf would stop being a room move) and is left for its
  own ticket.

### 3.18 Conditions on the user or the target (rider)

Built 2026-12-25. Eight moves whose condition was never checked, so
each was a plain hit whatever its description said. The damage half of each
is a `damageRule`, the rest is `move-rules/conditional.ts`, and the turn
system asks both through `turn-system/move-conditions.ts`. The facts are the
ROM's own handlers (pret/pmd-sky, pmdsky-debug's names).
Captivate joined them on 2026-12-29: a status move, so it has no damage half,
and its gender test is `needsOppositeGender`.
On 2027-01-01 the four main-series moves below joined, which no Explorers game
has. Each dealt 1 and logged a plain hit where it should fail.

| Move | Rule (EoS) | Source |
|---|---|---|
| Dream Eater | full power on a sleeping target, half of it healed; no effect on one that is awake | `DoMoveDreamEater` |
| Facade | ×2 while the user is burned, poisoned, badly poisoned or paralyzed | `DoMoveFacade` |
| Wake-Up Slap | ×2 on a sleeping target, then wakes it | `DoMoveWakeUpSlap` |
| Smelling Salts | ×2 on a paralyzed target, then cures it | `DoMoveSmellingSalt` |
| False Swipe | leaves the target at 1 HP | `ApplyDamage`'s flag |
| Last Resort | the main series': fails until each other move has been used on this floor; its own 140 power | owner 2026-12-25 |
| Snore | used by a sleeper, by itself, when a foe strikes it; hits every foe beside it (owner 2026-12-31; Explorers: only the one that struck); fails awake | `DoMoveSnore` |
| Skull Bash | one Defense step on the charge turn | §3.8 |
| Steel Roller (2027-01-01) | fails with no terrain on the floor; ends the terrain it is used on, as Ice Spinner does | main series |
| Poltergeist (2027-01-01) | fails on a target that holds no item | main series |
| Synchronoise (2027-01-01) | fails on each target that shares no type with the user, by the types both have now (doc 98) | main series |
| Sky Drop (2027-01-01) | fails on a Flying type, on a body of 200 kg and up (Heavy Metal and Light Metal counted), and under Gravity | main series |
| Captivate (2026-12-29) | Sp. Atk down two steps, only on the opposite gender: no effect on the same gender, with a genderless Pokémon on either side, or on a target with Oblivious | `DoMoveCaptivate` |

- **Asleep** is any of the three sleeps, and Comatose, which this game treats
  as a sleeper wherever something is done to one.
- **Facade and a burn:** the burn still cuts the hit (×204/256), as in EoS, so
  a burned Facade is about ×1.6 the plain one.
- **Behavior (decided): Facade counts paralysis**, because EoS doubles for
  its whole burn class. The move's description names only the burn and the
  two poisons, and it stays as it is until the owner rewords it.
- **Last Resort follows the main series** (owner 2026-12-25). Explorers'
  (`DoMoveLastResort`) asks for another move at 0 PP and grows with each, so
  most kits would never use it.
  - **The record** is `EntityStats.movesUsed`, the names of the moves the body
    has cast, written by `noteMoveUsed` as each cast starts. A miss, a
    failure and a charge turn count. The regular attack, a move another one
    called and Last Resort itself do not. One learned on the floor has to be
    used too, and a user that knows no other move always fails.
  - **It lasts the floor**, §2's reading of "during the battle", as Rage
    Fist's hits do. The stairs clear it (`statsAfterRebuild`), and so does a
    new spar game. A leader switch keeps it. A Colosseum bout starts empty. A
    parked run that is taken up again starts its floor's record again.
  - **On a party floor** the owner keeps it, and the strike's combat sheet
    tells the host what was used before that strike (`CombatSheet.movesUsed`).
- **Behavior (decided): a refusal comes before the accuracy roll**, like a
  one-hit KO's, so it draws nothing. Explorers asks after the roll.
- **Behavior (decided): no AI picks Captivate where it would fail.** Explorers'
  AI skips only the same gender (`src/move_checks.c`), and wastes the turn on a
  genderless target.
- **The four of 2027-01-01** say "...but it failed!" and spend their PP, like
  every other failed move. Steel Roller and a Sky Drop under Gravity fail
  before they aim (`castFails`); the rest fail target by target
  (`moveFailsOn`), so a Synchronoise hits the foe beside its user that shares a
  type and fails on the next one.
  - **The damage calculator's own copy of these conditions is switched off**
    (`conditionIsTheTurnSystems`). It knows no floor, item or changed type, and
    its 0 became the hit of 1.
  - **No other move does this.** Every damaging move (589) was struck through
    the real resolver on 2027-01-01: 220,286 strikes over 14 targets, 15
    floors, ten states on either body, with and without items, and at low HP.
    The other 1s were weak moves on sturdy targets and the HP moves on a
    target with 2 HP left.
    `every-move-damage.spec.ts` fails on a move of 60 power or more that deals 1.
  - **Behavior (decided): Sky Drop's target is judged as it comes down.** The
    charge turn aims at nobody here, so a use that will fail still charges.
  - **Behavior (decided): in a party** the host settles the strike, and its log
    is what every screen prints. An older client prints the same line, which it
    already has. For a foe's move it prints "missed", because the wire says
    only that the hit did nothing; a client from this build works out that it
    failed. An older client does not end the terrain under a Steel Roller on
    its own screen, and keeps it there until it runs out. With an older host
    the move still hits for 1.
  - A Colosseum bout sealed by rules 1 or 2 keeps the 1 (doc 64 §11.7).
- **The cure rides the hit** (`ReplicatedHit.cured`), so a teammate's own
  game wakes it too. A nap ended by a Wake-Up Slap pays no heal.
- **Snore strikes out of turn**, on Shell Trap's path
  (`TurnEngine.answerTraps`): once the strike that hurt the sleeper has
  resolved, if it is still asleep and the foe is beside it, for one PP. It
  turns to that foe and hits every foe beside it.
  **Behavior (decided):** where nothing can strike out of turn (a party
  floor, the Colosseum: `trapsSpring`), Snore stays the plain strike on its
  user's own turn, as Shell Trap does there (§3.15).
- **The AIs ask the same questions.** No enemy or partner chooses a move that
  would fail (`castFails`) or do nothing to its target (`wastedOn`), and
  False Swipe is never scored as a knockout.
- **Growth is unchanged.** Explorers raises Sp. Atk alone; the owner chose +1
  Attack and Sp. Atk, doubled in sun, on 2026-12-10, and the description
  says that.
- **Tests.** `sky-conditions.spec.ts`, one group a move, through the real
  resolver, and a real `TurnEngine` for Snore. `failing-moves.spec.ts` for the
  four of 2027-01-01.

### 3.19 Items moved by a move (rider)

Built 2026-12-25 (#7910, owner 2026-12-24: each move does what Explorers of
Sky does; owner 2026-12-25: Knock Off keeps the main games' hit as well). The
facts are pret's decompilation of the move handlers, under
pmdsky-debug's names.

- **What each does** is the profile's `heldItem` (`move-rules/held-item.ts`):

  | Move | EoS handler | Here |
  |---|---|---|
  | Thief, Covet | `DoMoveDamageStealItem` | damage, then the target's item moves into the user's empty hands |
  | Knock Off | `DoMoveKnockOff` | damage, then the item lands past the target; with nothing held, only the hit |
  | Bug Bite, Pluck | `DoMoveDamageEatItem` | damage, then the user eats the helpful food the target carries |

- **One door.** `TurnEngine.moveHeldItem` moves every one of them, on the
  rules in `held-item-take.ts` that Magician and Pickpocket use. Sticky Hold
  and a Sticky Trap keep the item. Shield Dust keeps it from a theft. Nothing
  is taken from the user's own side. The item is in exactly one place before
  and after, and a refusal leaves it where it was.
- **The leader carries the bag** (EoS's `TryEatItem` reads it), so Bug Bite
  and Pluck eat one food out of it when the leader's own hand holds none.
  `isHelpfulFood` says which: the foods that do their eater good. Reviver
  Seeds, Joy Seeds and Golden Seeds are never eaten.
- **A wild that took something drops it where it leaves the board**, whatever
  took it off (`removeEntity`). On a boss floor, which ends as its last foe
  falls, what a foe took from the team or knocked out of its hands comes back
  to the bag instead.
- **On a party floor** the host resolves the strike, and no item moves on two
  games at once:
  - What a teammate player's strike takes off a wild is laid on the host's
    board and ordered behind the strike (`HostStrikeOutcome.drops`, Pay Day's
    path). A theft names its catcher, as a thrown item does, so it goes into
    that player's bag, or lies at its feet when the bag is full. A food it
    eats is applied by its own game (`fed`).
  - A foe's Knock Off on a teammate player is let go by that player's own
    game, as the hit reaches it, through the drop the leader's bag uses.
  - A foe's Thief, Covet, Bug Bite and Pluck deal their damage to a teammate
    player and take nothing.
- **Knock Off is not EoS's.** `DoMoveKnockOff` deals no damage and fails on
  empty hands. The owner kept the hit, so it works like Thief: the item comes
  loose from a target the hit hurt and left standing. A wild the hit knocks
  out drops its item where it falls.
- **Strength is not EoS's either.** There it is Fling (both run
  `DoMoveHurl`). The owner kept the main games' hit (2026-12-25), so only
  Fling throws.
- **Tests.** `eos-item-and-hold-moves.spec.ts` drives all ten moves through
  the real resolver and turn engine, the party hand-offs included.

### 3.20 One type a strike

A strike has one type, and `strikeMoveType` settles it: the damage
calculator rolls it, the type chart and the "super effective" line read it, and
so do the absorbing abilities, a thaw and the move card. The calculator works a
few moves' types out again by their name, so pmd-damage holds its move to the
settled type (`StrikeMove`). Until 2027-01-01 these were rolled as one type and
read as another (found by sweeping every damaging move):

| Move | Rolled as | Read as | Now |
|---|---|---|---|
| Raging Bull, by a Paldean Tauros | the breed's type | Normal | the breed's |
| Revelation Dance | the user's first type | Normal on the chart | the user's |
| Terrain Pulse on a terrain | Normal | the terrain's | the terrain's |
| Weather Ball in snow | Normal | Ice | Ice |
| Aura Wheel, by a Morpeko stored as its Hangry Mode | Dark | Electric | Dark |
| A Normal move with a power rule (Facade, Flail, Crush Grip, Wring Out, Present, Spit Up, Smelling Salts, Trump Card, a clear-sky Weather Ball, a berryless Natural Gift, a Normal type's Revelation Dance) under Ion Deluge | Normal | Electric by abilities, Normal on the chart | Electric |
| Any move with a power rule, by a Normalize holder | its own type | Normal by abilities, its own on the chart | Normal |
| A sound move, by a Liquid Voice holder | Water | its own | Water |
| A Normal move, by a Galvanize holder | Electric | Normal | Electric |

- Normalize turns Hidden Power, Weather Ball and Natural Gift Normal too. The
  main series changed its mind on those after generation 4; the game already
  took Explorers of Sky's "every move", and only the roll disagreed.
- A Galvanize holder's regular attack is typeless, as Refrigerate's is. The
  calculator had turned it Electric.
- Flying Press still hits with two types, which is its own rule.
- Tera Starstorm by a Stellar Terapagos is Normal throughout: no player has
  that form, and there is no Tera type here for Stellar to mean anything.
- A Colosseum bout sealed before keeps both types (doc 64 §11.7, rules 3).

### 3.21 A move the damage calculator has no data for

The calculator looks a move up in the dex's generation 9 list. Cut, Hold Back,
Burn Up and V-create are not in it (the dex calls them unobtainable there), so
until 2027-01-01 it rolled them at power 0 and every hit dealt 1. Now a move
that list lacks is handed the dex's own row, with this game's power, category
and type (`unlistedMoveRow`, `pmd-damage.ts`), at the one place the calculator
is given a move. `every-move-damage.spec.ts` strikes five ordinary targets with
every damaging move and fails on one that deals 1 to all of them.

Level 50 Mew, each target at level 50 (every one dealt 1 before):

| Move | Golem | Mew | Gengar | Snorlax |
|---|---|---|---|---|
| Cut (50) | 10-13 | 19-24 | 14-18 | 27-34 |
| Hold Back (40), as Tackle | 7-10 | 15-19 | 11-14 | 21-27 |
| Burn Up (130), as Overheat | 47-61 | 47-61 | 60-77 | 43-55 |
| V-create (180) | 36-46 | 65-83 | 101-129 | 94-121 |
| Flare Blitz (120), to compare | 23-30 | 43-55 | 67-87 | 63-81 |

- **Nobody can have them today.** `isMoveImplemented` asks the same list, so no
  level-up list, egg, TM, wild Pokémon, boss or dojo team has one. No fight
  gets harder.
- **Let's Go's partner moves, the five Torques and Nihil Light** are in none of
  the lists this game reads. Asked for by name they read as Tackle and dealt 1;
  now they are themselves (`dexMove`). Pika Papow and Veevee Volley are 102,
  their power at full friendship. Nothing teaches one.
- **Poltergeist and Steel Roller** dealt 1 always: the calculator gives them
  no damage without an item or a terrain, and it was told of neither. They
  deal their power now, and fail where their condition is not met (§3.18).
- A Colosseum bout sealed by rules 1 or 2 keeps the 1 (doc 64 §11.7).

## 4. The balance system for moves EoS never had

These rules apply only when §2 reaches step 3 for that field. An EoS row
always wins, so no EoS move changes. Every number below lives in
`balance.config.ts` under `BALANCE.moveRules`, not in a rule file.

### 4.1 Effect chance caps

- **Flinch (cringe):** a non-EoS move's flinch chance is
  `min(dex chance, BALANCE.moveRules.flinchChanceCap)`. Default **20%**
  (§6(c)). In the mainline games, a flinch only matters when the user moves
  first. In a dungeon it always costs the target a turn, so it is worth more
  per percent. Icicle Crash, Zing Zap and Heart Stamp (30% in the dex)
  become 20%. Air Slash and Iron Head are EoS moves and keep 30%.
- **Major status on a damaging move:** sleep, paralysis, freeze, confusion
  and immobilize are capped at `statusChanceCap`, default **30%** (§6(c)).
  Burn and poison are not capped (they do not cost turns). A non-EoS 100%
  secondary (Nuzzle's paralysis) keeps 100% only through an override with a
  reason. Otherwise the cap applies, because a sure paralysis on every hit
  chains (§5.1).
- **Serene Grace multiplies after the cap**, and the result is capped again
  at `sereneGraceCap` (default 50%), so the ability still counts but cannot
  make a flinch move a lock.

### 4.2 Priority

The dungeon has no in-turn order to move up, so priority becomes reach.
Every damaging move with `priority > 0` and no canon range is `front-2`,
the dash (the user closes one empty tile and strikes). This applies to
physical and special moves alike, and its row does not cut corners, as
the EoS dash group's in `pmd-canon-ranges.ts` does not. Used, a dash still
passes a wall corner (every 2-tile move does in EoS, doc 07 §3.5); the row
only keeps the AI from aiming it past one. Default: **+1 and +2 both
map to `front-2`** (§6(d)), and +3 or more maps the same way. A mainline
"first turn only" condition (First Impression) becomes "the user's first
use on this floor". A negative priority means nothing and is dropped.

### 4.3 Field-wide to room or floor

| Dex target | Dungeon range | Bodies touched |
|---|---|---|
| `all` (weather, terrain, rooms, Gravity) | `floor` | none; one floor state |
| `foeSide` (Spikes, Sticky Web, Stealth Rock) | `room` | traps on tiles in the user's room |
| `allySide` / `allyTeam` (Reflect, Tailwind, Lucky Chant, Life Dew) | `room` + `party` | teammates in the user's room |
| `all` on a damaging move (Earthquake, Surf, Discharge) | `room` (canon where a row exists) | everyone in the room, allies included (doc 07 §3.5) |
| a status move that harms bodies (Haze, Teeter Dance, and Perish Song by override, §5.2) | `room` | everyone in the room |

Default: **room** for anything that touches a body, **floor** only for a
floor state (§6(e)). This is §5.2's rule in data form. EoS's floor-wide
team moves (`FLOOR_PARTY`: Milk Drink, Moonlight, Morning Sun, Beat Up)
keep their canon reach, because §5.2 is about harming a body, and these
help the user's own team.

### 4.4 Hit count caps

- A non-EoS fixed count above `hitCap` (default **5**) is capped at 5, with
  power unchanged. Today that is Population Bomb (10) alone. §6(f) offers
  keeping 10 at reduced power instead.
- `[2, 5]` keeps the 35/35/15/15 distribution (Scale Shot, Water Shuriken,
  Tail Slap). Skill Link's "always 5" is `hitCap`.
- Dragon Darts' two strikes both land on its one target (a dungeon move
  has no second foe beside the first to split them over), and Surging
  Strikes keeps its three. Its always-a-critical-hit is the crit roll's
  ticket, not this one.
- **Behavior (decided, MR-1): Triple Axel rises the way EoS's Triple Kick
  does**, its second and third strikes 2× and 3× (mainline's 20/40/60 in
  damage), rather than flat. Triple Kick is an EoS fact (§3.1), and a move
  that plays like it should read like it. Like every multi-hit here, a miss
  does not end it (doc 16).

### 4.5 OHKO and self-KO limits

- **OHKO:** it fails against a target of higher level (mainline's rule;
  the child checks Bulbapedia's Explorers rows for Fissure and Sheer Cold
  before shipping it). Bosses (`isBoss`, and the Colosseum's champions) are
  immune and get the "unaffected" line. Accuracy is
  `30 + (user level − target level)` clamped to [30, 50], so a level gap
  cannot make it a sure kill.
- **Self-KO:** a self-KO move is never chosen by the ally AI unless the
  tactic allows it (today's tactic gate), and a user knocked out by its own
  move counts as a faint for the run's revive and defeat rules, never as a
  free sacrifice.
- **Behavior (decided, self-KO ticket, 2026-12-05): no move's price faints
  its user.** This section first said Explosion and friends keep "the user
  faints, hit or miss". The ROM says otherwise (§3.16): no EoS move faints
  its own user outright, so the moves EoS never had take EoS's shapes:
  - a dex self-KO that blows up (Misty Explosion) is an EoS explosion as
    wide as its dex reach: all adjacent, so Self-Destruct's radius 1 and 40;
  - a dex self-KO that faints when it works (Final Gambit) leaves the user
    at 1 HP instead, as Memento does. Its damage is still the user's HP;
  - a mainline HP price keeps its share of max HP (Mind Blown, Steel Beam
    and Chloroblast half, Shed Tail and Fillet Away half, Clangorous Soul a
    third), rounded down, at least 1, and never takes the user below 1 HP,
    as a Ghost's Curse never does. Mind Blown and Steel Beam pay hit or
    miss, Chloroblast only when it dealt damage, as in the main series.
  - Shed Tail, Clangorous Soul and Fillet Away pay before they act and fail
    at no cost when the user's HP is at or below the price (mainline's
    rule). Belly Drum costs Belly in EoS, so it is not one of them.
  The only way a user still faints from its own move is an explosion's
  share: an enemy takes the flat bite, and a teammate on 1 HP loses 1.
  Recoil is §3.7's and can knock its user out, as EoS's recoil can.

### 4.6 Power and accuracy

A non-EoS move keeps its dex power and accuracy (doc 16's decision, the
generator's, and §6(a)'s default). The one rewrite is accuracy over 100 or
`true` (sure hit), which stays a sure hit, the same as `pmdAccuracy: 0`
(`dexMoveAccuracy` in `pmd-move-adapter.ts`). Until 2026-12-26 the adapter
stored `true` as 100, which still rolls against evasion and accuracy stages.
An EoS move the dex marks `true` keeps 100 unless its EoS row says "Always
Hit": Roar and Mean Look can miss in Explorers.

### 4.7 The per-move override escape hatch

Any field of any move can be pinned in `PMD_MOVE_OVERRIDES` with a comment
saying why: `hits`, `effectChance`, `rule`, and the existing `pmdPower`,
`pmdAccuracy`, `range`, `target` and `damageRule`. An override beats the
EoS row too, so it is also how this game deliberately differs from EoS. A
spec (`move-rules/overrides.spec.ts`) fails if an override sets a field to
the value it already resolves to without it, so the table only holds real
deviations.

### 4.8 Recoil, drain and crash

These are EoS's own shapes, applied to the moves it never had.

- **Drain:** a non-EoS drain heals at most
  `BALANCE.nonEosDrainShareCap`, **half** the damage dealt, which is what
  every EoS drain heals. Draining Kiss and Oblivion Wing (three quarters in
  the dex) heal half. Parabolic Charge, Horn Leech, Bitter Blade and Matcha
  Gotcha already heal half and keep it. Combat applies this now.
- **Recoil:** a non-EoS recoil is charged the way EoS charges recoil, as a
  share of the user's max HP (`BALANCE.nonEosRecoilMaxHpShare`). It is a
  **quarter** when the dex share of the damage is half or more (Head
  Smash's tier: Light of Ruin), and an **eighth** otherwise (Wave Crash,
  Head Charge, Wild Charge). `resolveRecoil` resolves it. Combat applies
  this now (§3.7).
- **Crash:** a non-EoS crash move (Axe Kick, Supercell Slam) crashes the
  way EoS's do, for `BALANCE.nonEosCrashShare` (**half**) of the damage the
  missed strike would have dealt, at least 1, not the main series' half of
  the user's max HP. Combat applies this now (§3.7).
- Rock Head and Liquid Ooze apply as they do to EoS moves.

### 4.9 Stat stage counts

**Behavior (decided, stat-moves ticket, 2026-12-05).** Doc 83 had no number
for this; the ticket asked for "doc 83's cap" on Shell Smash, Quiver Dance,
No Retreat, Clangorous Soul, Fillet Away, Coil, Shift Gear, Victory Dance and
Tidy Up, so the rule is EoS's own shape, in `BALANCE.nonEosStages`:

- **One step per mainline stage** (`stepsPerMainlineStage` 1), EoS's own rate
  for the moves it shares with the main series.
- **A lone stat moves at most 2 steps** (`singleStatCap`), as EoS's Swords
  Dance, Nasty Plot, Iron Defense and Feather Dance do. Cotton Guard is +2.
- **Each of several stats moves at most 1 step** (`multiStatCap`), as EoS's
  Bulk Up, Calm Mind, Dragon Dance, Tickle and Ancient Power do. Fillet Away
  and Geomancy are +1 to each stat they raise.
- **Shell Smash is the exception** (`perStatCapMoves`; Behavior (decided),
  move-effects ticket, 2026-12-08, after player reports that it raised each
  stat by one). Each of its raises is held to the single-stat cap instead:
  +2 Attack, +2 Sp. Atk and one speed level, for its −1 Defense and Sp. Def.
- Raises and drops on a target are counted apart. A drop on the user itself
  is the move's price (Shell Smash's defenses, Make It Rain's Sp. Atk): it is
  converted but never capped.
- Speed is a travel level and moves one level per use, as every speed change
  does.
- Tidy Up's +1 Attack and Speed live in the dex's `onHit`, so the rule file
  reads them out by hand (`DEX_ONHIT_BOOSTS`). The move stays withheld.

A side effect of a non-EoS damaging move (Lumina Crash, Power-Up Punch)
takes the same counts at the dex's chance.

## 5. Two cross-cutting rules

### 5.1 Chain-disable

No body can be held out of action indefinitely by one foe repeating one
move. The turn-costing states are **cringe, sleep, paralysis's skipped turn,
immobilize and Perish Song's count**:

- **Cringe:** after a cringe ends, the body is immune to cringe for
  `BALANCE.moveRules.cringeImmunityTurns` of its own turns (default 1,
  §6(b)). Today a cringe is spent in one turn (`status-engine.ts` ~936,
  `turn: 'lostOnce'`) and can land again on the very next strike, so a fast
  flinch user locks its target.
- **Sleep and immobilize:** a body that just woke or broke free cannot be
  put back into the same state for one turn.
- **Paralysis:** its skipped turns are rolled as now, but never two in a
  row.
- **Perish Song:** a body already counting down is not reset by a second
  song (the count never restarts), and the song reaches the room, not the
  floor (§4.3).

The guard lives in the status engine's apply step, so every source (a
move, an ability, a trap, an orb) obeys it. The rule files only declare
which states are turn-costing.

### 5.2 Nothing hits through walls or floors

A move touches a body only if it has a path to it: a line not broken by a
wall tile, a burst whose tiles are reachable from the user (`around-1` and
`around-2` skip tiles behind a wall), or a room the user is in. `floor`
range never means "every body on the floor". It means the floor's state,
plus the user's room for any body effect. No move reaches another floor
(a party member on a different floor in co-op is never a target). One
spec per range in `range-resolver.spec.ts` puts a target behind a wall and
asserts it is untouched.

This was to override one EoS canon row on purpose: Perish Song's
`FLOOR_ENEMIES` row ("all enemies on the floor") was to become a
`PMD_MOVE_OVERRIDES` row with `range: 'room'`. **As built:** the Perish Song
ticket (#2229) kept Explorers' floor instead, with EoS's accuracy of 15 rolled
for each foe as the balance, and read the floor's foes through
`RangeResolver`, which leaves out any body inside a wall the singer could not
stand in. The range and field ticket keeps that, and the audit no longer
flags an EoS floor row. The floor-wide team moves stay canon (§4.3).

## 6. Questions for the owner

Each has a recommended default. The children build the default, and every
number is a `BALANCE.moveRules` entry.

- **(a) Power scale for EoS moves.** Keep `@smogon` base power (doc 16's
  and the generator's decision, and what damage and enemy tuning are built
  on), or move to EoS power, which needs a formula change (EoS power is on
  a different scale, so the whole damage formula and every enemy would need
  retuning). **Recommend: keep `@smogon` base power.**
- **(b) A cringe immunity after a cringe.** If EoS has none (pmdsky-debug
  names no such check, and Bulbapedia's Cringe status page describes none),
  do we add one anyway? **Recommend: yes, one turn**, as this game's
  deliberate difference, because flinch moves are capped but EoS's own 100%
  ones (Fake Out) and Serene Grace are not.
- **(c) Flinch and status chance caps for non-EoS moves.** **Recommend:
  flinch 20%, turn-costing status 30%, Serene Grace's result 50%.**
  Alternative: no caps, with mainline chances as-is.
- **(d) Priority mapping.** Do +1 and +2 both become the `front-2` dash?
  **Recommend: yes, both.** Alternative: +1 is `front-2` and +2 also
  ignores the dungeon's speed tiers (one free extra action), which is
  stronger and harder to read.
- **(e) Field-wide moves.** Room or floor? **Recommend: room for anything
  that touches a body, floor only for a floor state (weather, terrain,
  rooms).**
- **(f) Very long hit counts (Population Bomb's 10).** **Recommend: cap at
  5 with power unchanged.** Alternative: keep 10 at half power, or keep 10
  as-is (200 total power at 20 each).
- **(g) Reflected damage at enemy level.** A Counter, Mirror Coat or Bide
  holder with HP to spare and little Defense can send back more than its
  attacker's whole HP (§3.15, as built). Cap it? **Recommend: no cap**, as
  Explorers of Sky has none, with the `KO reflected` flag keeping such
  holders visible when spawn tables are tuned. Alternative: an enemy's
  reflection or release at the player's side capped at half the target's
  max HP.

## 7. Children

The tickets under #5461. The parent issue's tracker was not readable from
this job (the repository's token has no issue access), so numbers are left
to the filer. This is the split the children follow, in landing order:

1. **MR-0, rule resolver and table.** `move-rules/index.ts`,
   `ResolvedMoveRule` with field sources, `EOS_MOVE_FACTS` (empty), and the
   `BALANCE.moveRules` block. No behavior change, and the golden is
   identical.
2. **MR-1, multi-hit and hit cap** (§3.1, §4.4).
3. **MR-2, secondaries:** flinch, status, stat and trapping riders out of
   `applySecondaryEffects` (§3.6, §3.9 to §3.11), with the caps (§4.1).
4. **MR-3, recoil, drain, charge and recharge** (§3.7, §3.8).
5. **MR-4, self-KO, HP cost and OHKO limits** (§3.3, §3.16, §4.5).
6. **MR-5, by-name dispatch:** protection, counters, field and the
   remaining `move-support.ts` tables become rule rows (§3.12, §3.14,
   §3.15).
7. **MR-6, area and walls:** priority to dash, field-wide to room or floor,
   and §5.2's specs (§3.5, §3.13, §4.2, §4.3).
8. **MR-7, delayed moves:** Future Sight and Doom Desire (§3.17), which are
   EoS's Set Damage rather than a delayed hit.
9. **MR-8, the wiki and move-info panel** show each field's source.

Two fixes are named in the brief as part of this work. Neither has a
commit or branch in this checkout on 2026-12-03, so both are **in flight**:

- **The cringe fix** (§5.1): the post-cringe immunity in the status
  engine's apply step. Today a cringe is spent in one turn and can land
  again on the very next strike.
- **The Perish Song fix** (§5.1, §5.2): the song reaches the user's room,
  not every hostile body on the floor through walls
  (`resolvePerishSong`'s `getAllCombatants()`), and a second song does not
  restart a count.

## Open items

- none (new on 2027-01-01, no ticket yet: Sky Drop's move card says "User and
  foe fly up turn 1. Damages on turn 2.", the dex's line. Only the user goes up
  here, and the card does not say when it fails. Move descriptions have no es or
  ja rows, so a new line waits for them. §3.18)
- none (new on 2027-01-01, no ticket yet: the turn system reads a move's
  contact flag, secondary effects and critical ratio from the generation 9 list
  alone, so V-create lowers no stats, Burn Up does not spend the Fire type, and
  Hold Back can knock out. It matters once something teaches one. §3.21)
- none (new on 2026-12-30, no ticket yet: a lost charge borrows the line of a
  strike lost on the wire. Its own words are proposed: "{{name}} lost its
  charged {{move}}!" §3.8)
- none (new on 2026-12-30, no ticket yet: a leader's weather or Parental Bond
  repeat asks the locks a second time, so Torment refuses it as the same move
  twice in a row. A partner's repeat does not ask. Played with Swift Swim's
  second Pound in the rain. §3.8)
- none (new on 2026-12-30, no ticket yet: a story guest's charge is not kept
  when a run is parked. Its saved record is a closed schema, so it needs a
  save version of its own. What a member's Bide had stored is not kept
  either. §3.8)
- #7910: thirteen of its 24 moves are built (§3.1, §3.8, §3.15, §3.18), and
  Growth was checked and kept (§3.18). The owner settled Rollout, Ice Ball
  and Last Resort on 2026-12-25.

Checked against the code on 2026-12-12. The combat work §3.7 records as
unbuilt is listed here, and (2026-12-13) the two EoS gaps the unchecked-moves
check found.

- #5461 done: the parent of this plan's children (§7). It closed with the
  two gaps below unbuilt. Both have since been built under #7114.
- #7114 done **Brick Break's screen break** (§3.14). EoS's Explorers row: it
  shatters the target's Reflect or Light Screen. Brick Break does since
  2026-12-19 (`breaksScreens`), and Psychic Fangs and Raging Bull (doc 83a)
  take the same rule.
- #7114 done **Outrage, Thrash and Petal Dance** (§3.1). EoS's rows: 2 to 5
  strikes in one use (Thrash three), then the user is confused. Each now
  plays that way (`EOS_HITS`, `confusesUser`), each strike a share of the
  move's power by the owner's call (`rampageStrikePower`), and Raging Fury
  (doc 83a) takes the same rule.

- #7114 done **Double Shock's Electric type** (§3.16, doc 98): spent on a
  landed hit for the rest of the floor, and the move fails without it.
- #6484 done **Recoil on the user's max HP** (§3.7, §4.8). The recoil
  block in `combat-resolver.ts` and the ally scorer's estimate in
  `ally-move-scoring.ts` charge `resolveRecoil`'s share of the user's max
  HP (`EOS_RECOIL_MAX_HP_SHARE`, then `BALANCE.nonEosRecoilMaxHpShare` for
  a move EoS never had) through `recoilDamage`, keeping Rock Head and no
  recoil when no damage was dealt.
- #6485 done **Crash damage on a miss** (§3.7). A missed Jump Kick or
  High Jump Kick hurts the user by half the damage the strike would have
  dealt, at least 1, as EoS's `DoMoveJumpKick` and `DoMoveHiJumpKick` do;
  Axe Kick and Supercell Slam take the same half (§4.8).
- #7910 done **Moves that ignored items, holds and positions** (§3.9, §3.14,
  §3.19): Knock Off, Thief, Covet, Bug Bite, Pluck, Rapid Spin, Feint and
  Shadow Force. Wrap and Strength keep the main games' hit by the owner's
  call.
