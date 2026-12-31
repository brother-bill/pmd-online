# 30 — PMD mechanics still missing, and the assets that unlock them

_Provenance: written by the owner (PR #72, 2026-09-14 — a real owner
description, no job-runner footer), then extended by many automated jobs as
each row shipped._

_Audited 2026-09-14 against the code, not the docs. Supersedes the "Current
state (verified 2026-07-04)" block in [README.md](README.md), which had gone
stale: statuses (12), items (~110 defs), IQ skills (54/63), recruitment,
evolution, mega, raids and the dojo all shipped after it was written._

> **Re-audited 2026-09-21** (docs passthrough (`records/audit/2026-09-21-docs-passthrough.md`)).
> The 2026-09-14 framing sentence — "traps and weather are genuinely still at
> 5 each. Doc 17 is the only doc that is accurate about its own subject:
> 'NOT IMPLEMENTED'" — is **no longer true in either half**: traps are 21 of
> ~25 plus the Wonder Tile (§1.2), weather is **seven** types with overlays
> shipped, and doc 17 now opens with "WEATHER OVERLAYS SHIPPED 2026-09-14".
> Corrected rows this pass: weather types, weather in the calc, weather
> visuals in §1.7, egg/relearn/link moves, §1.6's missing list, and the A1/A2
> and G2/G5/G6/G7/G8 bullets in §5, which had shipped but were never struck.
>
> **Amended 2026-09-22**, after PRs #216 and #241 landed on `main` under this
> branch: §1.1's heading and four of its rows (22 → **34** of ~39), §1.4's
> three new items, and §5's G4c/G4d bullets. `GENERATOR_VERSION` is **4**
> now, not 3.

This doc is the ledger for the **dungeon-fidelity** pass that runs before the
story/decorating/base-building work deepens. Each row names the evidence so
the next audit can diff against it rather than re-read the tree.

## 1. Audit

Status key: **done** · **partial** · **missing**. Evidence is a file, and a
line where it helps.

### 1.1 Status conditions (37 of ~39; the other two deliberately omitted)

_The count is `StatusType` rows: the 12 the launch engine had, plus G4a's
five defensive states, G4b's five utility ones, **G4c's four (#216) and
G4d's eight (#241)**. Recounted 2026-09-22 against
`entity-types.ts` — `StatusType` has 34 members. The heading read "22 of
~35" until then, which was two whole passes out of date. **2026-09-28:** 37,
with Whiffer, Sleepless and Embargo (row below)._

_The denominator moved too, and upward: G4d's audit of the shipped move
descriptions named **three EoS conditions nobody had listed** — Whiffer
(Smokescreen), Embargo (Embargo) and Sleepless (Uproar, Worry Seed) — all
genuinely absent. It also corrected two entries this table had wrong:
Smokescreen causes Whiffer, not Blinker, and Embargo is its own condition,
not Muzzled, so neither move was pressed into service for a state it does
not cause. Still missing, then: **Cross-Eyed, Transformed, Whiffer, Embargo,
Sleepless** — five, two of which (Cross-Eyed, Transformed) G4d withheld
rather than half-build because it could not find them a producer. The other
three landed 2026-09-28, so two remain._

> Owner decision (2026-09-28): Cross-Eyed and Transformed **stay unbuilt** —
> no move or item in this game produces them, so they are deliberately
> omitted, not missing. Stability first.

| Condition | Status | Evidence |
|---|---|---|
| Sleep, Yawning, Burn, Poison, Bad Poison, Paralysis, Frozen, Confusion, Cringe, Petrified, Recharging | done | `turn-system/status-engine.ts:31-148`; `entity-types.ts:12-25` |
| Wrap / Bound (`immobilized`) | done | G4b, 2026-09-14: the top-level volatile now carries its BINDER (`EntityStatus.data.sourceId`), so `StatusEngine.tick` squeezes for a share of the victim's max HP (`BALANCE.bindMaxHpFraction`, at least `bindMinDamage`; #7048, 2026-12-20) while it stays adjacent and frees the victim the moment it walks off. A source-less `immobilized` is still the ability version (Arena Trap) and still just times out |
| Counter / Mirror Coat | done | `entity-types.ts:141` `lastDamageTaken`; resolver 2× |
| Stat stages 0–20, speed stages (extra turns) | done | `pmd-types.ts`; `turn-engine.ts:505,740` sub-rounds |
| Belly: deplete, warnings, starvation | done | `turn-engine.ts:1063-1100` |
| Mega | done | `entity-types.ts:170`; 47 stones |
| Protect, Reflect, Light Screen, Safeguard, Mist | done | G4a, 2026-09-14: `STATUS_META` rows + `DEFENSIVE_STATUS_MOVES` (`move-support.ts`) as the one source of truth; guard/halving hooks in `combat-resolver.ts`, Safeguard gate in `StatusEngine.apply`, Mist in `applyStatStages`; boss caps + `beneficial` flag; `defensive-statuses.spec.ts` |
| Leech Seed, Curse, Infatuation, Decoy/Substitute, Taunt, Encore | done | G4b, 2026-09-14: four of the six unhid themselves through `mapDexStatus` (the volatile map IS the whitelist); Curse and Substitute are branched in `combat-resolver.ts` because the dex can't describe them (`CURSE_MOVE` / `DECOY_MOVE` in `move-support.ts`). Drains/bleeds in `StatusEngine.tick` behind a `StatusTickEnv`, Taunt through the ONE `canEntityUseMove` gate, Encore through `applyEncore` + `mustStruggle`, gender in `turn-system/gender.ts`, the decoy body in `decoy-entity.ts`; `utility-statuses.spec.ts`, `utility-moves-offered.spec.ts` |
| Ingrain, Perish Song | done (corrected 2026-09-22 — **#216**, G4c; Perish Song to EoS's data 2026-12-03, #5461) | `move-support.ts` unhid them and `move-support.spec.ts` now pins them the other way; `'ingrain'` / `'perishSong'` are `StatusType` rows. Perish Song rides the ordinary status path (`MOVE_INFLICTED_STATUSES`): every foe on the floor that `RangeResolver` reaches (one inside a wall only when the singer could stand in that wall too, `reachFor`, 2026-12-04), one 15% accuracy roll each, Protect and Soundproof hold, and the count is 3 (`perish-song.spec.ts`) |
| Torment, Disable | done (corrected 2026-09-22 — **#216**, G4c) | `'torment'` / `'disable'` are `StatusType` rows. The whitelist reasoning below still stands and is why they needed a pass of their own: their dex volatiles look exactly like Taunt's and Encore's, which is why `mapDexStatus` is a whitelist and not a passthrough |
| Nightmare, Napping, Blinker, Terrified, Invisible, Exposed, Muzzled, Magnet Rise | done (**#241**, G4d, 2026-09-21) | Eight `StatusType` rows, each shipped **with the producer it was missing** — the shipped PMD move descriptions turned out to be the specification (Rest → Napping, Nightmare → Nightmare, Foresight/Odor Sleuth → Exposed, Magnet Rise → Magnet Rise), and where no move caused the state a new item does: the **Blinker Seed** and its answer the **Eyedrop Seed**, and the **Invisify Orb** (§1.4). Knobs in `balance.config.ts` (`nappingTurns`, `nightmareTurns`/`nightmareDamage`, `blinkerTurns`/`blinkerSightTiles`, `terrifiedTurns`, `muzzledTurns`, `invisibleTurns`, `magnetRiseTurns`, `stenchTerrifyChance`, `runAwayHpFraction`) + AI weights; `exotic-statuses.spec.ts` |
| Whiffer, Sleepless, Embargo | done (2026-09-28) | Three `StatusType` rows, each off a MOVE. Embargo rides its dex volatile (`mapDexStatus('embargo')`); the other two come from `MOVE_INFLICTED_STATUSES` (`move-support.ts`), which REPLACES the dex entry: Smokescreen → Whiffer (no longer an accuracy-stage drop), Worry Seed → Sleepless (not an ability swap; Truant is refused, per its description), Uproar → Sleepless on the user and its room team — Uproar's category is corrected to Status in `PMD_MOVE_OVERRIDES` (`pmdCategory`), because as the dex's 90-power Special attack with its canon party range it had been hitting the caster's own team. **Whiffer** is `accuracyStages: -10` on its `STATUS_META` row, added at `checkAccuracy` beside Compound Eyes (sure-hit moves stay sure). **Sleepless** refuses the sleep family plus Yawn (`SLEEPLESS_BLOCKS`) and, laid on a sleeper, wakes it — EoS keeps all of these in one slot. **Embargo** refuses use, throw and a peer revive by the afflicted in `ItemUseHandler`; held items keep working. Durations are table rows (10 turns each), boss-capped like the exotic eight; the enemy AI does not cast Uproar. `exotic-statuses.spec.ts` |
| Enduring, Focus Energy, Aqua Ring, Wish, Sure Shot, Lucky Chant, Decoy (Follow Me) | done (dungeon moves 1/2, 2026-11-18) | Seven `StatusType` rows for the self and team status moves, each the EoS status its move gives, at the EoS durations (Bulbapedia's "Pokémon Mystery Dungeon series" sections; `BALANCE.enduringTurns` and friends). Endure, Focus Energy, Laser Focus, Aqua Ring, Follow Me and Rage Powder ride their dex volatiles (`mapDexStatus`); Lock-On, Mind Reader, Lucky Chant and Wish come from `MOVE_INFLICTED_STATUSES`. Beside them, `move-support.ts` tables the effects the dex hides in hooks (`MOVE_BOOSTS`, `TEAM_CURE_MOVES`, `MOVE_HEALS` and named moves: Belly Drum, Power Trick, Acupressure, Healing Wish, Aurora Veil, Shed Tail, Grudge, Teleport), and `WITHHELD_MOVE_REASONS` names every self or team move still withheld and why. `self-team-moves.spec.ts` |
| Paused, Heal Block, Gastro Acid, Destiny Bond; floor conditions; move callers | done (dungeon moves 2/2, 2026-11-18) | Four foe `StatusType` rows at EoS durations (Imprison's Paused, Heal Block, Gastro Acid, Destiny Bond); Block, Mean Look, Spider Web and Fairy Lock lay a sourceless `immobilized` (Shadow Hold), Quash a Cringe. Stage moves (Psych Up, the swaps, Haze, Topsy-Turvy, Defog, Venom Drench), HP/PP/status trades (Pain Split, Strength Sap, Psycho Shift, Spite, Purify), Trick Room's EoS speed coin, Roar/Whirlwind's blow-back, Flower Shield/Rototiller, ten floor conditions beside the weather (`floor-conditions.ts`: the sports, Gravity, the rooms, the terrains, Ion Deluge) and the move callers (Metronome, Assist, Copycat, Mimic, Me First). Every status move still withheld has a row in `WITHHELD_MOVE_REASONS`; the menus gray a slot a status shuts (`MoveSlotSnapshot.lockedBy`). `foe-floor-moves.spec.ts` |
| Cross-Eyed, Transformed | **deliberately omitted** (owner decision, 2026-09-28) | the two G4d **withheld** rather than half-build: no producer was found for either, and a state nothing can cause is a badge with no path to it |
| **Visual indicator** | done | A2, 2026-09-14: one `StatusBadgeRig` per entity (`features/dungeon/lib/badges/`) replaces both emoji-text blocks — a row of animated `icon/` badges above the head at 8 fps, a full-size one-shot flash at 12 on application, a fade on expiry, stat-stage arrows, aggro markers; HUD chips draw frame 0 of the same strip. Keys live in `STATUS_META.icon`, held against the shipped manifest by `status-badge-icons.spec.ts`. **2026-09-20:** a stat away from neutral now also keeps a PERSISTENT arrow in the same row for as long as it is away — the rising arrow says "this just changed", the badge says "this is still true", and PMD shows both. Aggregated to at most one arrow per DIRECTION (shape is the signal, WCAG 1.4.1; the color then names the stat that has moved furthest), because four simultaneous debuffs would be wider than the head. It is polled off the entity's live `stats` on `postupdate` (`persistentStatArrows`), not pushed, so it clears on whatever put the stat back — turns expiring, the Wonder Tile, the stairs — without each of those writers having to announce itself |

`move-support.ts` enforces the gaps that remain by making the unmodeled
status moves unlearnable rather than broken — species defined by those moves
play wrong until the mechanic lands, at which point the move is unhidden in
the same change. G4a did that for the five defensive states above (the whole
Protect family collapses onto one `protect` state, as it does in PMD);
`defensive-moves-offered.spec.ts` is the guard that they are genuinely back
in learnsets. G4b did the same for the utility half — Leech Seed, Taunt,
Encore, Curse, Infatuation, Decoy — with `utility-moves-offered.spec.ts` as
its guard. Bulbasaur gets Leech Seed back, Absol gets Taunt, Clefairy gets
Encore, Dusclops gets Curse.

**What G4b deliberately did not do.**

- ~~**Allies still do not tick statuses.**~~ **Done 2026-09-21.** The gap
  was real for the reason G4b named: `processSharedWorldPhase` ticked the
  leader and the enemies and nothing ticked the party, so an ally's poison
  never hurt it, an enemy's Leech Seed on your partner drained nothing, and
  a timed status on an ally never ran out. Sleep/paralysis/confusion only
  looked right because those gate the ACTION, which the ally phase already
  asked about. `TurnEngine.tickAllyStatuses` now walks the party through the
  same `StatusEngine.tick` and the same `StatusTickEnv` the leader and the
  enemies use — in `processPersonalWorldPhase`, NOT the shared one: an ally
  belongs to the body it follows, so it ages when its owner acts (doc 10
  §3), and ticking it on the floor's round clock would age a free-roamer's
  partner off a teammate's fight across the map. A faint goes through the
  existing `defeatEntity` pipeline (Reviver Seed prompt, faint animation,
  removal, annihilation check) rather than a second death path. Owner-
  authoritative in MP by construction — `getAllAllies()` drops `isRemotePeer`
  mirrors, so exactly one client rolls a given ally's poison and presence
  carries the resulting HP to everyone else. The balance change G4b did not
  want to make unilaterally is behind `BALANCE.allyStatusTickScale`, which
  ships at `1` (PMD parity) and is applied INSIDE the tick, so the log line,
  the HP that leaves the ally and the HP a Leech Seed hands its seeder are
  one number. `ally-status-tick.spec.ts`.
- **Rivalry is still `kind: 'none'`.** Entities carry a gender now, but the
  damage path has no gender term to thread it into (@smogon/calc defaults
  both sides genderless, and our explicit PMD modifiers don't ask).
- **A decoy replicates in MP (2026-11-18, doc 55 §4.12).** On a
  host-combat floor the floor host's engine stands up every decoy, whoever
  cast it, and sends the list of decoys standing on its board on the events
  that can change it; every other client makes its board match, so every
  screen has the same decoy on the same tile until it falls. On a sparring
  or legacy floor it is still spawned locally by whoever cast it.
- **The move menu does not gray a Taunted status move.** The engine refuses
  it with a message; `MoveSlotSnapshot.sealed` means "Seal Trap", and
  overloading it would lie about which rule shut the move.

### 1.2 Traps (21 of ~25, plus the Wonder Tile)

_G1 landed 2026-09-14: the rows below are the state AFTER it; the audit it
replaced read "5 of ~25, one invented". Grudge closed 2026-09-21, which
empties the "still missing" column._

| Trap | Status | Evidence |
|---|---|---|
| Trip, Warp, Spin, Poison | done | `trap-effect-handler.ts` |
| Hunger | **removed** (non-canon) | replaced by Grimy, per EoS |
| Mud, Grimy, Summon, Pitfall, Gust, Slumber, Slow, Seal, Self-Destruct, Explosion, PP-Zero, Chestnut, Pokémon, Random, Trigger, Sticky | done | `trap-table.ts` (20 traps + the tile); effects in `trap-effect-handler.ts`, damage/count knobs in `balance.config.ts` |
| Grudge | done (2026-09-21) | `trap-table.ts` row + `EntityStats.grudge`, laid by `turn-engine.ts` `layGrudge` and collected by `collectGrudge` inside `defeatEntity`. Marks a SIDE of the floor; the bill is the KO'ing move's whole PP slot, and only a cast move can be billed — the regular attack, a thrown rock and trap damage have no slot and are free. Floor-scoped like `sealedMoves`. Who it marks when an ENEMY springs it is `BALANCE.grudgeTrapRelativeToStepper` (default: the hostile side, whoever stepped) |
| Wonder Tile | done | `kind: 'tile'` in the table — always visible, never consumed, wipes stat stages **and every status a tile may cure** (2026-09-20; the cure/no-cure list and the reason per status are doc 07 §5, derived from `STATUS_META` by `curableByWonderTile`). It was stat-only before that: you stepped on one asleep and walked off it asleep. **How many (2026-12-04):** EoS lays them only as trap tiles, one entry in each floor's trap weights, so none on a floor with trap density 0 and no guarantee anywhere; ours does the same through the trap pool, and on top of it a seeded `BALANCE.wonderTileFloorChance` (15%) share of floors lays one extra on a plain room tile (`layBonusWonderTile`, floor-dressing.ts; owner: more of them, never one on every floor) |
| Hidden until stepped on; salted deterministic identity (MP-safe) | done | `dungeon-state.ts` `trapIdentityAt`; the pool is now DL-weighted by repetition, so the hash stays the only roll |
| Trap-Seer reveal draws the sprite | done | `TRAP_REVEALED` → `dungeon.scene.ts` `drawTrap` |
| A regular attack finds a hidden trap in front | done (2026-12-23) | Owner, 2026-12-22. The leader's regular attack (no move name) looks at the one tile it reaches (`RangeResolver.regularAttackTile`, so a wall corner that stops the attack hides the trap), hit, miss or empty tile. `TileInteractionHandler.findTrapByAttack` reveals it through the Trap Seer path: `TRAP_REVEALED`, so the sprite, the minimap, partner routing and the party's report follow. Not sprung, no use spent, no random number drawn. Moves, Struggle, throws, partners and foes find nothing, nor does a terrified leader. Explorers of Sky has the same rule (`TryRevealAttackedTrap`, pmdsky-debug overlay 29) and also uses it on the tile a thrown item lands on, which here finds nothing (owner). A co-op guest finds it when the floor host's answer lands, in the direction the host swung it (`HostStrikeTicket.swungTo`). Like every found trap but a Summon Trap, it is not in the quicksave: a resumed floor has it hidden again. Spec: `attack-reveals-trap.spec.ts` |
| Enemies trigger traps | done | `tile-interaction-handler.ts` `checkTrapTile` runs for every stepper; airborne skip ground traps, Trap Avoider/Seer reveal instead; except Summon, Pokémon and Trigger since 2026-12-02 (below) |
| Sticky items | done | ONE seeded `randInt` over "candidate slots": every clean bag slot, plus the stepper's own clean held item at `BALANCE.stickyTrapHeldItemWeight` (1 = just another slot; 0 = bag-only). Only the leader carries the bag, so an ally risks its held item and nothing else, and an enemy's held item is out of scope. G5 + G5b own what the flags MEAN — see §1.4 |
| Seen traps on the minimap | done (2026-09-21) | `turn-engine.ts` `syncMinimapPois` emits `minimapTraps` for every REVEALED `kind: 'trap'` tile; the canvas draws an orange cross gated on `exploredTiles` alone. Derived per peer from replicated floor state, never synced. No item widens it — X-Ray Specs deliberately included, per the owner's ruling |
| A sprung trap stays armed | done (2026-09-22) | `checkTrapTile` no longer returns early on `revealed`: a trap fires for whoever steps on it, every time, and what being revealed buys you is the CHOICE to walk around it. Before this the first spring was the only one — the Slow Trap you had just set off was safe to stand on, and an ally following the leader over the party's own path was untouched by anything already sprung (the owner's "allies stepping on traps appear unaffected"). Trap Buster was then the only thing that empties a trap tile (since 2026-12-02 a spent Summon Trap leaves too, two rows down) (`dungeonState.clearTrap` + `TRAP_DESTROYED` → the scene removes the sprite); it used to lean on `revealed` for that, which stopped meaning anything here. The reveal LINES ("sensed", "floated over") stay edge-triggered, so a floater crossing the same tile all floor says it once |
| Traps are shared, not per-screen | done (2026-09-22) | `resolveTrap` was local-only and said so: a trap revealed, sprang or was smashed on exactly one client, so half a party routed around a trap the other half could not see and a Trap Buster's smash left an armed trap on every floor but the smasher's. One intent and one event now carry it — `trapSprung` → `trapResolved` (`protocol.ts`), with `FloorSimState.traps` as the ledger (the item ledger's twin: only tiles the floor has HAD to agree on, since identity is bucket 1). Every outcome travels, the fail-to-trigger ones included (`revealed`, `smashed`). Reliability per doc 39 rather than fire-and-forget: springing a trap is **not** idempotent (see the row above), so the report carries a per-sender `reportId` and the host dedupes on a watermark in SHARED state (`trapReports` — a migrated host inherits it with no handshake, doc 39 §2.6), re-asserted on the sweep tick and bounded at `TRAP_REASSERT_MAX_TRIES`. The resolved status/stage effect rides the event for a SHARED target and is applied, never re-rolled; HP stays out, because trap damage already reaches the floor through `enemyHpSet`/`damageEnemy` and a second path would take the bite twice |
| Slow Trap slows the LEADER | done (2026-09-22) | `travelSpeed` 0.5 means "acts every other turn" for everyone now: `turn-engine.ts` `actsThisTurn` is the one predicate, read by the leader's own action branch (forced wait + `dungeon.log.combat.too-slow`), the enemy filter and the ally loop. The leader had no `< 1` branch at all, so the one trap whose whole effect is "you act half as often" did nothing to the player who sprang it. The MP wire reports the raw level too (`dungeon.scene.ts` no longer pre-clamps `spd` to `[1,2]`); the host still budgets ONE action per round for a slowed peer — see `clampAllowance`, and note an allowance of 0 would be a round nobody could complete |
| The Summon Trap is spent after two uses | done (2026-12-02) | Owner, launch day: "The summon trap keeps getting activated by pokemon who are walking around stuck in a corridor. ideally a summon trap only works 1 or twice and that's it." The one exception to "a sprung trap stays armed": `BALANCE.trapSummonUses` (2; 0 turns the limit off), read through `trapUseLimit` (`shared/config/trap-rules.ts`). The engine counts each spring after the effect resolves (`TurnEngine.resolveTrap` → `spendTrapUse` → `DungeonStateManager.useTrap`); the last one takes the trap off the tile state, logs `dungeon.log.trap.spent` and emits `TRAP_SPENT`, on which the scene removes the sprite. It disappears; there is no broken-trap sprite. A Random Trap that fires a summon is not counted: the tile's own trap is. **Party:** the count is `FloorTrapState.uses`, added up by the reducer from the ordinary `sprung` reports in the host's order, and the report that reaches the limit sets `gone` (no new wire value, so a mixed-build party still parses every frame; the hash mixes `uses` only when set). Every other client takes the trap off its floor from that ledger entry (`ReplicatedTrap.ledger`), the reporter included when a teammate's spring was ordered first, and a late joiner inherits it in the snapshot. Two players who spring it in the same instant each run their own spring, so it can fire once more than the limit before the ledger reaches both; it cannot fire again after that. **Reload:** the quicksave carries `trapUses` ("x,y" → times sprung, `pmdRunState` v15), and a resumed floor, rebuilt from its seed with every trap unsprung, gets it back through `restoreTrapUses`: a spent trap stays off the floor, one sprung once comes back seen with one use left. Like looted tiles, it rides the quicksave only, not the two awaiting-rescue freezes. Specs: `summon-trap.spec.ts`, `floor-sim.spec.ts`, `trap-draw.spec.ts` |
| Wild Pokémon do not spring Summon, Pokémon or Trigger traps | done (2026-12-02) | Same report. The three traps whose effect lands on the FLOOR rather than on the stepper are sprung by the player's side only (leader and allies), as in the original games: `BALANCE.trapSummonEnemiesSpring`, `trapPokemonEnemiesSpring`, `trapTriggerEnemiesSpring`, all `false`, read through `enemySpringsTrap`. `checkTrapTile` returns `none` for a wild stepper before any reveal, log line, roll or use, and a Random Trap sprung by a wild Pokémon picks only from the traps it may spring (still one seeded draw). Before it, in the sim in `summon-trap.spec.ts` (two rooms, one corridor, one wanderer, the leader out of sight), the trap fired 11 times in 50 turns and the floor went from 1 enemy to the cap of 8 by turn 13; 7 seeds of 8 reached the cap inside 22 turns. The other enemy-sprung traps were reviewed and left as they are: Warp, Gust, Spin, Poison, Slumber, Trip, Mud, Slow, Seal, PP-Zero, Chestnut and Pitfall land on the wild Pokémon itself; Grimy and Sticky do nothing to it; Self-Destruct and Explosion hurt whoever is beside it, the party only when it is; Grudge already has its own ruling (`grudgeTrapRelativeToStepper`). What a summon calls is held to `BALANCE.maxEnemiesAfterReinforcements` and never placed on a trap tile (`summonFromTrap`) |

All 30 `Trap_*.None.png` tiles are on the CDN under `objects/` (the Trigger
trap borrows `Tile_Signal.None`, the one name the dump has no `Trap_` for),
and the scene now queues them from the table rather than a literal list.

### 1.3 Dungeon features

| Feature | Status | Evidence |
|---|---|---|
| Weather: 5 types, per-floor roll, chip damage, ability setters | done | `dungeon.scene.ts:2261-2297`; `turn-engine.ts:1150-1180` |
| Weather in the damage calc | done (corrected 2026-09-21) | `pmd-damage.ts` — fog IS mapped: it scales Electric moves by `BALANCE.fogElectricScalar` (`:315`) and cuts HOSTILE sight range by `BALANCE.fogSightScalar` (`weather-rules.ts:59`). Fog and cloudy have no mainline counterpart, so they are EoS rules rather than calc multipliers, which is what the old "unmapped" row was reading |
| Weather: Cloudy, Snow | done (corrected 2026-09-21) | Both are in `WeatherType` (`dungeon-turn.store.ts:77-85`), and Snow is in `DAMAGING_WEATHER` alongside sandstorm/hail (`weather-rules.ts:25`) — deliberately NOT folded into Hail; `weather-rules.ts` says why. Cloudy is the one type with no numeric effect (EoS: it suppresses type boosts), so **seven** types ship, not five |
| Weather visuals | done | A3 + A7, 2026-09-14: seven skies from `bg/` through `SheetLoaderService`, doc 17 |
| Monster Houses | done | generated, armed, sprung, MP-safe (`monster-house.spec.ts`) |
| Monster House presentation | done | ambush BGM + white flash + HUD banner + the wave falls in from above — see §1.7.1 |
| Kecleon shop *in* dungeons, thievery | done | G3, 2026-09-14: `dungeon-state.ts` reads `f_in_kecleon_shop`; stock/prices/placement from the floor seed (`kecleon-shop.config.ts`); held-for-purchase → pay/put-back/steal (`kecleon-shop.ts`, `kecleon-counter-dialog`); shopkeeper + hostile posse in `dungeon.scene.ts`; `kecleon-shop.spec.ts`. The rules against the originals, and what turns him: §1.3.5 |
| Hidden stairs, secret room | done | G2, 2026-09-14: seeded per-floor roll (`floorHasHiddenStairs`), adjacency reveal, treasure-room detour (`secret-room/`) |
| Secret Bazaar | done | G9, 2026-09-21: the hidden-stairs roll now leads to the bazaar OR the room on a seeded coin flip (`BALANCE.secretBazaarChance`, `hiddenStairsDestination`). Five EoS keepers as data (`secret-bazaar.config.ts`), the hall as a builder beside the room's (`secret-bazaar-builder.ts`), the rules as pure logic (`lib/dungeon/secret-bazaar.ts`), the counter as G3's dialog with new copy (`secret-bazaar-dialog/`, importing `COUNTER_STYLES`). `secret-bazaar.spec.ts`. See §1.3.2 |
| Secondary terrain (water/lava/chasm) generated | done | G2, 2026-09-14: `f_secondary_terrain_generation: true`, density by DL, kind by theme (`secondary-terrain.config.ts`; by tileset since 2026-12-19, the art's own kind, `docs/audit/probe-secondary-terrain-art.mjs`); chasm added to `terrain-traversal.ts` |
| Darkness / visibility radius | built, OFF | 2026-09-21: `features/dungeon/lib/visibility/` — one pure `visibleTiles` (EoS: 2-tile hall radius on a `dark` floor, the room you stand in lit whole), a render-texture mask over the field, the minimap remembering only what it showed, Z-targeting gated on it, Luminous Orb lifting it. Per-dungeon `DungeonDef.darkness`, and **every one of the 104 rows ships undarkened** (§5 parks the call with the owner) — `records/handoffs/2026-09-21-darkness-floors.md` proposes which 22 to turn on |
| Floor turn limit + wind | done | G6, 2026-09-14: `BALANCE.floorTurnLimit` 1000 (EoS), `pitFloorTurnLimit` 500, **0 = no clock** for boss arenas and dojo mats; three warnings at 250/150/50 turns left (`balance.config.ts` `floorWindWarnings`, keys `story.dungeon.wind.*`), log + HUD banner (`dungeon-floor-banner.component.ts`); the eject ends the run through the EXISTING collapse (`setEndReason('defeat')`), host-authoritative in MP (`windEjected`); `floor-turn-limit.spec.ts` |
| Reinforcements every 55 turns | done | `balance.config.ts:246`. The round waits for the newcomer's sprite, at most `BALANCE.spawnSpriteHoldMs` in all: a failed load is asked for up to three times, then the Pokémon stands as the Substitute doll with its own stats and moves (owner, 2026-12-24). The same for trap summons and a boss's waves (`enemy-spawner.ts`, `spawn-stalled-sprite.spec.ts`) |
| Sealed chambers / keys | done | G9, 2026-09-21: a visible padlocked second staircase (`Locked_Stairs.None`) on `BALANCE.sealedChamberChance` of floors, opened by the Key item, chamber behind it from the secret-room builder at its own footprint. `sealed-chamber.spec.ts`. See §1.3.3 |
| Mystery Part / Secret Slab | **missing** | still enum only, and deliberately: both are EoS story keys to a place this game's story does not have. A sealed chamber here holds a deposit box |
| Treasure chests / deposit boxes | done | G9, 2026-09-21: eight boxes in three tiers as a new item CATEGORY (`deposit-box.config.ts`; the `chest` furniture prop is untouched), carried out and opened at Xatu's new counter in the square (`appraisal-dialog/`). `deposit-box.spec.ts`. See §1.3.4 |
| Job/outlaw missions on floors, Escape Orb, rescue replay seed | done / done / done | `tile-interaction-handler.ts:133-190`; rescue codes land the replay seed end to end (`features/dungeon/lib/rescue-code/`, doc 16 tier 3) |

#### 1.3.1 What the 2026-09-14 terrain pass did and did not do

**Done.** Rivers and lakes generate again; the terrain kind is derived from
the registry's theme tags (fire → lava, sky/space → chasm, else water; since
2026-12-19 from the tileset, `secondary-terrain.config.ts`) rather
than a 105th registry column. Chasm joined the traversal rules as a *hole*,
and falling is not modeled — a chasm is simply impassable to anyone who
cannot cross it. It was airborne only until 2026-12-20; since then Ghost
types cross it too (owner, #7048 (c)), as in Explorers of Sky, where a
Ghost's `MOBILITY_INTANGIBLE` stands on every terrain, `TERRAIN_CHASM`
included (overlay 29's `CannotStandOnTileNoMonsterCheck`, pret/pmd-sky
`asm/overlay_29_022FF958.s`; the header of `terrain-traversal.ts` cites
it). Exposed takes a Ghost's walls away, not its chasms. Enemy spawns use
the shoreline (a secondary tile a walkable tile touches; the rest is out in
dead rock), and a secondary tile only draws from species that can LIVE on
it — water holds Water types, fliers and Ghosts, lava holds Fire types and
nothing else, a chasm holds whatever flies and every Ghost type (generator
21, `generator-version.ts`). Hidden stairs spawn on a ~5%/floor seeded roll,
are invisible until you are adjacent (or Stair Sensor / Map Surveyor senses
them), and offer a one-floor **secret room** that keeps the floor number, so
its exit makes the ordinary N → N+1 step.

**Deliberately not done.**

- ~~**The Secret Bazaar.**~~ **Done (G9, 2026-09-21)** — §1.3.2. The four
  features it was waiting on turned out to be three: G3's counter dialog was
  the fourth, and it was reused rather than rewritten.
- **Falling into a chasm.** Out of scope by the brief. A chasm is a wall you
  can see the bottom of.
- **Weather/terrain interaction** (rain filling chasms, lava cooling) — not
  in EoS either.
- **A run parked inside a detour room** (the treasure room, a sealed
  chamber, the Secret Bazaar) resumes onto the ordinary floor N, whose stairs
  lead there again; a chamber costs another Key. What was taken in the room
  stays taken (owner, 2026-12-23): the parked row's `lootedTiles` names it
  beside the floor's own tiles (`floor-taken.ts`), and the rest of the room
  is laid out and re-rolled as a resumed floor's items are. Ursaring's shelf
  comes back short by as many rows as the player bought.

#### 1.3.2 The Secret Bazaar (G9, 2026-09-21)

EoS hidden stairs lead to one of two places; G2 shipped the room and §1.3.1
listed the bazaar as four features. Three of them are new and the fourth was
already written:

- **the stall cast, as data** — `config/secret-bazaar.config.ts`. Five rows:
  Kirlia (the team back to full HP and full PP), Mime Jr. (fill the Belly),
  Shedinja (leave the dungeon keeping everything), Ursaring (a short seeded
  shelf), Swalot (feed him an item and see what comes up). Each row carries its species and its
  place along the counter as a SHARE of the counter's span, so the row
  re-spaces itself if the hall is ever widened rather than stranding five
  hand-placed coordinates.
- **a price model per service** — the three fixed prices are
  `BALANCE.secretBazaarPrices`, marked up by depth with
  `dungeonShopDepthMarkup`: the same knob Kecleon's stall uses, on purpose, so
  the two money sinks scale together instead of diverging by a rounding rule.
  Ursaring's shelf IS Kecleon's `dungeonShopStock` at a shorter count — a
  trader in a dungeon is a stall, and G3 already decided what one of those
  stocks.
- **a money SOURCE** — not in the brief, and it turned out to be load-bearing.
  EoS's bazaar is free; ours charges Poké, and a party that walks in broke
  could otherwise look at five counters it cannot use. So Swalot buys as well
  as trades, at Kecleon's own sell share. Flagged for the owner.
- **the dialog** — G3's, unchanged. `secret-bazaar-dialog/` is a title, a line
  in the keeper's voice, priced rows and a way out, which is exactly what the
  in-dungeon counter already was: it imports `COUNTER_STYLES` from
  `kecleon-counter-dialog.component.ts` rather than growing a second copy of
  it. One component serves all five keepers.

**The hall.** `secret-room/secret-bazaar-builder.ts`, beside the treasure
room's and the same shape out (`SecretRoom`), so the scene's detour machinery
did not have to learn a third thing. The keepers stand in a row TWO tiles off
the aisle rather than one: they hail you from chebyshev 1, and a row beside
the walk would have opened all five counters on the way to the stairs whether
you wanted them or not. At two, crossing the hall is quiet and stepping UP to
a keeper is what starts a conversation.

**A keeper is solid**, held in tile state exactly as a mission client is
(`TileState.hasBazaarStall`), and refused by `TurnEngine.canMoveTo` in the
same line. The LEADER's own walk needed one more thing —
`PlayerEntityAdapter.wireEntityGrid` takes a `solidTile` predicate now,
because a keeper is a sprite and not a grid entity, and without it the player
would have walked through Ursaring while every AI on the floor went round
him. Deliberately NOT extended to mission clients, who spawn in corridors and
could wall off the stairs. The leader walks over a client, and since
2026-12-30 his partners, escorts and guests step past one onto the tile
beyond, in one turn (`EnemyAI.stepPastClient`): before, a client in a
corridor left them behind for the floor. Wild Pokémon still go round.

**MP.** Authority bucket 1 (doc 10 §2.1), like the Kecleon shop: the
destination roll, the keeper row, the prices and Ursaring's shelf are all
hashes of the floor seed, so every peer walks into one bazaar with nothing
replicated. A PURCHASE resolves on the buyer's own client, and that is not a
weaker guarantee than the shop's — the shop's host authority exists for the
theft WAVE (entities), and nothing in a bazaar spawns anything. What is
replicated is one number: the stair vote's destination code
(`DETOUR_WIRE_CODE`), because a peer who learns only "someone took stairs
that were not the exit" builds the wrong room.

**Deliberately not done.** No bazaar on a floor a party is not on together
(the stair vote already handles that); no repeat visit — the exit staircase is
the only way out, as it is for the treasure room; and Shedinja's escape is the
ordinary `escape` end reason, so it banks loot and rank exactly as an Escape
Orb does rather than inventing a second exit.

#### 1.3.3 Sealed chambers and their keys (G9, 2026-09-21)

The row the audit called "enum only". Now:

- **generation** — `floorHasSealedStairs(floorSeed)` on
  `BALANCE.sealedChamberChance` of floors, and `sealedStairsIndex` picks the
  tile out of the floor's own walkable candidates. Both are hashes of the
  floor seed rather than gameplay draws, for the reason
  `kecleon-shop.config.ts` gives: a client that rebuilds the floor mid-run
  has not drawn the same number of rolls and must still lock the same
  staircase. Never on a boss floor, a dojo mat or a detour floor, and never
  on a tile something else already owns (an item, a trap, the carpet, a
  Monster House room).
- **a second kind of secret.** `TileState.hasStairs.sealed` is orthogonal to
  `hidden`, and they are opposite: a hidden staircase is invisible and free,
  a sealed one is in plain sight and costs a Key. `Locked_Stairs.None` is the
  one staircase with its own art rather than a tint, because a padlock says
  "Key" and a color cannot.
- **the Key** — item id `key`, `Key_Brown.None`, in `FLOOR_LOOT_POOL` at the
  lowest weight the pool allows and `shopWeight: 0`. Its own item CATEGORY:
  `throwable` would have dropped keys in handfuls of three
  (`rollItemCount`) and `held` would have offered one to a team member as
  equipment.
- **interaction** — stepping on the seal without a Key is a line in the log
  and a spent step, like walking into any locked door. With one it OFFERS the
  detour, and the Key leaves the bag only on a yes: charging a player for
  walking over a door and saying no would be a shakedown, which is the same
  rule the hidden staircase's offer follows. If the Key vanished between the
  step and the answer (a Sticky trap, a full-bag swap) the seal stays shut
  rather than opening free.
- **the chamber** — `buildSecretRoom` at `sealedChamberShape()`. The builder
  took a `SecretRoomShape` parameter rather than gaining a second copy of
  itself, and returns a `treasure` tile the caller names an item on — the
  next tile its Fisher-Yates prefix would have dealt, so no extra draw and no
  tile holding two items.
- **the guaranteed ones** — on an expedition, a floor that holds a type Silk or
  a legend item always has its sealed staircase, whatever its seed rolls, and
  the item lies beside the box (doc 88 §5.1, §8 EX-3b and EX-5).

#### 1.3.4 Deposit boxes (G9, 2026-09-21)

"Chest is home furniture only" — and the furniture prop is still exactly
that. A deposit box is a new item category (`box`), eight rows in
`config/deposit-box.config.ts` across three tiers, on the eight real
`item/Box_*.None` sprites the CDN carries.

**The split is the feature.** The find is in the dungeon, the payoff is a
walk home: a box cannot be opened where you stand, and a run that ends in a
faint puts it through the same collapse cut as the rest of the bag (half of
each item, rounded down), so a lone box is lost and two of one kind keep
one. Xatu opens it at his new counter in the
square (`appraisal-dialog/`, station key `appraisal`) for nothing and keeps
nothing, which is what his EoS counter does.

**What "a random exclusive item" is here.** EoS boxes hold species-locked
held items, a category this game does not have. Rather than invent one, a box
holds one of the things you otherwise cannot find on a floor at all:
`VAULT_KEY_ITEM_IDS` minus its floor-loot rows for tier 1 (Max Reviver Seed,
the ribbons, the bow, the band; the four vitamins left it when they became
floor loot on 2026-12-07), evolution items for tier
2, mega stones for tier 3. Derived from the registry's own flags, so a stone
added later joins the top pool by existing.

**Rarity was measured, not guessed.** All eight boxes in `FLOOR_LOOT_POOL`
would be 3.4% of every item tile — a box every second floor — so only the
three TIER-1 boxes and the Pretty Box are floor loot (`onFloors`). The other
four come out of sealed chambers and nowhere else (`chamberTreasure`,
weighted 2/3/2 toward tiers 2 and 3), which is what a Key buys.

**Stones and vitamins against Golden Seeds** (Discord pass 2026-12-06, #5821:
"100+ boxes for a few stones", vitamins "far rarer than Golden Seeds"). Until
then every box a floor held was tier 1, which holds no evolution item, and a
vitamin was a third of a Golden Seed's odds per item tile and needed a walk
to Xatu. Now the four vitamins are floor rows at a Golden Seed's weight
(`BALANCE.vitaminSupply`, about 0.32% of item tiles each), and the Pretty
Box lies on floors at weight 1, so a common evolution item turns up per item
tile as often as a Golden Seed (each of the nine common items 1/9 of that).
The special and treasure bands stay behind a Key. The floor pool went
477 → 487 entries, which is `GENERATOR_VERSION` 13. Depth is deliberately not a term in that TIER weighting:
making the tier depend on WHERE the Key was spent would push players to carry
keys down instead of using them.

**One evolution band per tier-2 box, and depth picks the box** (owner,
2026-12-04, #5498 option 2). A Pretty Box holds a common evolution item, a
Shiny Box a special one and a Deluxe Box a special or treasure one
(`BALANCE.evolutionItems.tier2BoxBands`, drawn uniformly by
`depositBoxPrizesFor`), so a Water Stone is 1/9 of a Pretty Box and a
ribbon-type item 3/20 of a Deluxe Box and in no other box. When a chamber's
tier draw lands on tier 2, a second hash of the floor seed picks WHICH tier-2
box by the run's dungeon level: `tier2BoxWeightsAt` moves linearly from
70/25/5 (Pretty/Shiny/Deluxe) at DL 10 and shallower to 25/45/30 at DL 80 and
deeper (`tier2BoxByDepth`), so a ribbon-type item is about 0.75% of a tier-2
box at the shallow end and 4.7% at the deep one, and no box is ever ruled out.
Depth has to act at placement because a bagged box is `{itemKey, count,
sticky?}` and cannot remember its floor, and Xatu opens it in town with
`Math.random`. The tier odds, and tiers 1 and 3, do not move with depth.
`treasure-rates.ts` reports both ends of the ramp, and
`treasure-rates.spec.ts` checks every pool and the ramp exactly.

**The appraisal writes in the safe order**: `canAddToBag` first (a full bag
refuses the appraisal rather than eating the box), then the box out, then the
prize in. Deliberately not `ItemGrantService` — a grant is an exactly-once
debt keyed on the event that owes it, and an appraisal has no such key: it is
a transaction, and the consumed box IS its record.

#### 1.3.5 Kecleon by the originals' rules (owner, 2026-12-29)

A player walked up to Kecleon, pressed attack to talk, and got the fight
(in-game report). The owner asked for the originals' rules. Checked against
the decompiled games: pret/pmd-red (`dungeon_kecleon_shop.c`,
`dungeon_move_util.c`, `dungeon_wild_mon_spawn.c`, `move_orb_actions_4.c`,
`trawl_orb.c`) and pret/pmd-sky (`overlay_29`: `TriggerThiefAlert`,
`DoMoveEscape`, `TrySpawnMonsterAndTickSpawnCounter`, `CalcSpeedStage`).

| Rule | The originals | Before | Now |
|---|---|---|---|
| Attacking a calm Kecleon | No move, orb or thrown item can target him (`SetNewTarget`, `CanProjectileHitTarget`) | A hit hurt him and turned the shop | He is nobody's target. An attack or throw that would reach only him says one line and costs no turn, PP or item |
| An explosion or damaging trap that catches him | He is hurt and fights the side that set it off, alone. It is not a theft | A trap in plain sight turned the whole shop, a hidden one did not | Hurt, and he stays calm (question 1) |
| Walking off without paying | "No" to his price is the theft | The sheet's "Run for it!" | Same. "Put them back" stays, which the originals do not offer |
| Not enough money | Saying yes without the money is the theft | He will not take the payment; put back or run | Same |
| Trawl Orb | Pulls his goods to the user, and if that ends out of his room it is a theft | There is no Trawl Orb here, and the Trawl omen leaves his goods alone | No change: nothing can pull them |
| Out through a broken wall | He asks only while you are in his room. Out of it with goods is the theft at once | The ordinary sheet, or nothing once it had been asked | Stepping into the wall of his room with something unpaid is the theft, with no sheet. A Ghost walking into the rock counts |
| Escape Orb while holding goods | Not a theft. His goods are taken out of the bag | A theft | He takes them back, no penalty. Goods already used are still stolen |
| Escape Orb after a theft | "can't escape!" | Worked | Does nothing, says so, and stays in the bag |
| Kecleon after a theft | Speed up one stage, hostile | Double speed, hostile | Same |
| More Kecleon | One every 3 turns, up to the floor's 16 enemies | 3 to 6 at once, then none | 2 at once, then one every 3 turns up to 8 on the floor (`BALANCE.kecleonPursuit`) |
| Wild Pokémon after a theft | No new ones | One every 55 turns, as ever | No new ones. Those already there stay, and a Summon Trap still calls wild ones, as in the originals |

- **Stairs** always work, and leaving by them with goods is still a theft.
- **A saved run** keeps the rule: `shopHostile` is parked with it, and the
  Escape Orb and the spawner both read that. A run parked after a hit on him
  under the old rule stays hostile.
- **A party on two versions.** The floor host decides. A new host never lets
  an older guest's attack hit him. An older guest that turns its own copy (a
  trap blast there) sends `kecleonTheft` with cause `assault`; a new host
  still grants it, so every screen shows the same shop. An older host's
  `shopTurnedHostile` is obeyed by a new guest. The extra Kecleon travel as
  ordinary reinforcements under ids an older build knows.
- Floors and stock are untouched, so there is no new generator version.

Questions for the owner, asked in the pull request:

1. In the originals a blast that hurts him makes him alone fight the side that
   set it off. Built as the owner wrote it (only theft turns him).
2. Warped off the carpet with goods: a theft at once in the originals, the
   ordinary price sheet on the next step here. Left as it was.
3. "Put them back" on the price sheet, and the two who come at once, are not in
   the originals. Both kept (the wave was 3 to 6 until the owner made it 2 on
   2026-12-29).

Specs: `kecleon-originals.spec.ts`, `spare-shopkeeper.spec.ts`,
`kecleon-trap-blast.spec.ts`, `floor-kecleon-shop.spec.ts`.

### 1.4 Items

| Category | Status | Evidence |
|---|---|---|
| Food, gummis (+IQ), berries, seeds, drinks, orbs (13, the Tunnel Wand among them), held items, TMs (256, none retired: Heat Wave's came back as a Scarlet and Violet TM, doc 06 §3.11), throwables with arc | done, with behavior | `item-registry.ts`; `item-use-handler.ts` |
| Wands / Wonder Orbs family | missing — **parked** (owner decision, 2026-09-28) | no category. Still true after G4d added an *orb* (below): orbs have always existed (8 at launch), and this row is about the **wand** family, of which there is not one — `grep -i wand src/app/shared/config/item-registry.ts` returns nothing |
| Blinker Seed, Eyedrop Seed, Invisify Orb | done (**#241**, G4d, 2026-09-21) | The producers G4d's statuses needed (§1.1). All three carry `floorLoot: true`, which grew `FLOOR_LOOT_POOL` and therefore remapped every seeded loot draw — **that is why `GENERATOR_VERSION` is now 4** (`generator-version.ts`; `floor-purity.spec.ts` pins it, and `fingerprintDigest` confirmed only item names moved: tiles, stairs, spawn tiles, traps and the rng stream were untouched) |
| Boxes, keys | done | G9, 2026-09-21: two new item categories (`key`, `box`) — §1.3.3 and §1.3.4. Doc 06 §2's deferral is spent |
| **Stacking** | done (G5, 2026-09-14) | `shared/lib/items/item-stacking.ts` — 99/stack (`BALANCE.itemStackCap`), overflow opens a slot, non-stackables one per slot; the home bag's cap counts stacks |
| **Sticky items** | done (G5, 2026-09-14) | `sticky` per bag slot; unusable/unthrowable/ungivable/undroppable/unsellable/undepositable, survives a save (`pmdBag` v1 `stickyQty`) inside the run. Cleanse Orb ships. **Leaving the dungeon frees it** (owner, 2026-12-04: stickiness is a dungeon hazard, not a town one; the Discord request for a Cleanser NPC had mixed it up with grimy food, which stays spoiled): every exit, clear, escape, collapse, Rest, the tutorial's return and its skip, unsticks the returned rows (`unstickReturnedRows`) and then the whole save (`SaveService.unstickAll`: every bag row's `stickyQty`, every roster member's `heldItemSticky`, legacy stuck rows too). A frozen SOS run keeps its bag stuck in the run state until that run's own exit, so no town cleanser exists or is needed The Sticky Trap (§1.2) is the producer and is wired: the trap sticks one SLOT off the seeded stream (`stickableSlots()` + `makeInventorySlotSticky()`). A stuck Kecleon ware can't be put back either — it stays owed (`kecleon-shop.ts`) |
| Sticky HELD items | done (G5b, 2026-09-21) | `DungeonEntity.heldItemSticky` + `PmdRosterEntry.heldItemSticky` (`pmdRoster` v7, identity migration; `PmdRosterEntrySchema` declares it so sync cannot strip it). Producer: the Sticky Trap's roll (§1.2). Refused by: the in-dungeon give/swap (`turn-engine.giveHeldItem`), the give-target menu, the Trip Trap's `dropHeldItem`, and the team dialog — where the refusal speaks that dialog's own new idiom since #203: the row menu's Take goes soft-disabled with `story.register.menu.take_refused` under it, exactly as the leader's two impossible actions do, and `take()`/`give()` keep their own guards (`story.bag.sticky.heldBlocked`) for the give panel's swap-back. Cure: the Cleanse Orb, which now sweeps the team as well as the bag, or leaving the dungeon (`unstickAll`, row above). Persisted the instant it changes (`HELD_ITEM_STICKY` → `dungeon.scene`), which is what makes it survive a reload, a collapse and a cloud round-trip without a run-quicksave field. The legacy `types/pokemon.ts` `createDefaultPokemonData` / `DungeonPokemon` shape it once pointed at had zero callers and was deleted (2026-10-16) |

> Owner decision (2026-09-28): wands are **parked** — not now, stability
> first. The row stays open on purpose; do not build the family from it.

### 1.5 Character systems

| System | Status | Evidence |
|---|---|---|
| IQ skills | done 62/62 (2026-11-18) | `iq-skills.ts`; the "No-Charger — no charge system" note is gone (2026-09-21): charge moves shipped, so No-Charger is wired and fires the move the turn you pick it for a second PP. The last five inert skills do something since 2026-11-18, each as the closest effect on mechanics the game already has, and the wiki's IQ table says how each works here (`IQ_SKILLS_ADAPTED` in `wiki.content.ts`; `IQ_SKILLS_INERT` is empty): **Escapist** — at a quarter HP or less the holder takes the "Get away from here" retreat by itself (`iqEscapistFleeing`, `enemy-ai.ts`); **Item Catcher** — catches any throw it is the first body for, seeds and thorns included (`throwCatcher`, `item-use-handler.ts`), since nothing throws items AT the party; **Item Master** — an AI ally eats its own held berry or cure when it needs it, and a held Reviver Seed revives it with no prompt (`ItemUseHandler.useHeldItem`, `TurnEngine.reviveFromHeldSeed`), since held berries otherwise do nothing; **Collector** — a foe the holder KOs leaves a tier-1 deposit box 4% of the time (`TurnEngine.rollCollectorDrop`), since foes drop nothing otherwise and EoS's "4× box rate" has no base rate to multiply; **Nature Gifter** — a healing, curing or PP berry or seed the leader eats also reaches every local ally who needs it (`shareNatureGift`), harmful seeds excluded. Three more — Course Checker, Exclusive Move-User, Status Checker — unlock and change nothing because the ally AI already behaved that way, which is counted separately (`IQ_COUNTS.alreadyCovered`) |
| Recruitment (EoS rates, bands, Friend Bow, on-defeat) | done | `progression/recruitment.ts` |
| Evolution, level-up learning, keep-4 prompt | done | `progression/evolution.ts`, `move-learn.ts` |
| Egg moves, relearn NPC, link moves | done (2026-09-21, **#222**) | `progression/move-links.ts` (one boolean per GAP, rides the save as a `boolean[]` parallel to `moves`), `progression/move-learn.ts` `eggMovesFor` / `eggMoveBaseSpecies`, `move-relearner-dialog/`, the relearner NPC on the Guild Grounds (`guild-grounds-stations.ts`). `move-relearn.spec.ts`, `linked-moves.spec.ts`. The `isLinked: false` left in `pmd-move-adapter.ts` is the per-MOVE dex flag, which is not how linking is modeled — do not "fix" it |
| TM tutor (Electivire's third page) | done (2026-12-10, epic #84) | Any TM's move the species can learn, taught without the disc and paid in CRAFTED materials from the bag and storage (`BALANCE.tmSupply.tutorCost`, by the disc's tier: planks and nails, then ingots and cloth, then ingots, cloth and glass). `features/town/lib/tm-tutor.ts`, `ingredientSpendPlan` (the craft rule for which copies pay), the purchase in `move-relearner-dialog/` (one `spendItems`, the roster write as its record). `tm-tutor.spec.ts`, `move-relearner-dialog.component.spec.ts`. The disc's other sources are doc 06 §3.10 |
| Move reordering | done (2026-12-04) | Owner's design: no drag and drop. Moves → Reorder in the dungeon ground menu and a Reorder toggle on the team desk's Info panel draw `move-reorder/move-reorder-list.component.ts`: ▲ / ▼ on every row for a pointer, and pick up / move / put down for the keyboard (Enter, the arrows, Esc) and the pad (A, the d-pad, B). `moveSlot` (`progression/move-links.ts`) swaps whole chains, so a linked chain moves as one block and a single move jumps a chain in one step: no link is ever made or broken, and PP travels with its move. In a dungeon it is free and no turn (`TurnEngine.moveMoveSlot`, written to the roster with the links at once, `DungeonScene.arrangeMoves`); every party strike already carries the moveset, links and PP on its sheet and names its move, so the host resolves the new order. `move-links.spec.ts`, `linked-moves.spec.ts`, `party-strike-resolver.spec.ts`, `dungeon-ground-menu-reorder.spec.ts` |
| Links on every party member | done (2026-12-07) | Owner, 2026-12-06 (dec7 review): a link belongs to each Pokémon's moveset. The engine keeps one flag list per member (`TurnEngine.setMoveLinks` / `getMoveLinks(id)` / `toggleMoveLink(i, id)` / `moveMoveSlot(i, step, id)`), each member's floor carry holds its own (`PartyCarry.moveLinks`), so a leader switch trades the carries and nobody's chain moves to anyone else, and the run's end, the Pit snapshot, a TM and the tutorial skip write every member's back. A partner's linked chain fires as one action on its turn (`performLinkedEntityAttack`: the link accuracy tax on every cast, a link it may not use right now skipped). Party → a partner → Moves ends in Link moves and Reorder moves, the leader's pages pointed at the partner. A Pit copy whose moveset was rebuilt starts unlinked, partners included (`pitCopyOf`). `partner-move-links.spec.ts`, `dungeon-ground-menu-partner-links.spec.ts`, `leader-switch.spec.ts` |
| Ally tactics | done (7, per ally) | `ally-tactics.ts`; gates in `enemy-ai.ts`, orders in `dungeon-turn.store.ts`. Kept in the save between runs since 2026-12-04 (owner), per roster member like the switched-off moves: `profile.settings.allyTactics` (`ally-tactics-save.ts`, no schema bump), seeded and written back by `AllyOrdersSaveService`. A new leader keeps every order; a Pokemon that leaves the party loses its own |
| Leader switch mid-dungeon | done | `leader-switch.ts` + `dungeon.scene.ts` `leaderSwitchHost()` |
| Wonder Mail / rescue codes | done (our own format) | 2026-09-21: `features/dungeon/lib/rescue-code/` (20 glyphs, CRC-16, 11-bit dex) over `GENERATOR_VERSION` + `floor-purity.spec.ts`; offline SOS → all-clear loop in `rescue-code.service.ts`. The other half of doc 16 §SOS, the mission-type taxonomy for the board, is built too (2026-12-22, #7152): bodyguard, treasure hunt, thief, monster house and impostor jobs, doc 05 §1 |

### 1.6 Combat

Done and tested: accuracy/evasion, crits, PMD type chart, STAB, damage
formula (doc 01), min damage, ranges with corner-cutting, friendly fire,
multi-hit, charge/recharge, self-destruct, drain/recoil, dex secondaries,
PP, Struggle, determinism golden, **move linking** (2026-09-21, #222 —
`progression/move-links.ts`, `linked-moves.spec.ts`). Missing: OHKO
(intentional).

**A linked move with no PP does not go off** (2026-12-26). When the cast
starts, every later link at 0 PP is left out (`chainWithPp`): no swing, no
place in the chain's log line, and no share of the accuracy tax or the
Belly, which go by the moves really cast. One move left is an ordinary cast.
The link flags stay, so the chain is whole again once the PP is back. What
follows from it:

- The list is read before the cast pays, so a move whose last point this very
  cast spends is cast. A link emptied by the casts before it is skipped.
- A dry first move fires nothing behind it. The leader's is refused by name
  or is one Struggle; a partner's is one regular attack.
- Struggle is settled by the first move. An Encored move that spends its last
  point there does not turn the rest of its chain into Struggles.
- A weather or Parental Bond repeat is of the first move and asks for no PP,
  as before.
- On a shared floor the attacker's `strike` names the moves it paid for
  (`paidMoves`, doc 55 §4.4), and the floor host casts exactly those.

### 1.7 Presentation

| Surface | Status | Evidence |
|---|---|---|
| Move VFX | partial | 221 hand-authored `particleKey` rows; the rest infer `Move_Name` against the 665-sheet manifest. A miss no longer renders nothing — it renders the move's TYPE burst (`type-particle-fallback.ts`, G7). Measured by `pnpm run audit:move-vfx`: **219 authored / 213 inferred / 33 fallback / 0 invisible** of the 465 EoS moves (G7 left 69 / 219 / 177; the 2026-09-21 pass started from 76 / 213 / 176), i.e. 7% are still an approximation — §1.7.2 says which, and why each one stayed |
| Hit feedback, damage numbers, SFX by effectiveness | done | `dungeon.scene.ts:2313-2330` |
| Status icons | done | A2: `icon/` badges + arrows + aggro markers (see §1.1) |
| Floor-entry title card, impact feedback, Monster House ambush BGM | done (G7, 2026-09-14; shake removed 2026-09-17; the wave drops in 2026-09-20) | `screen-flash.ts` (explosion/ambush flashes, reduced-motion veto), `BattleSfxService` (super-effective and critical cues), `dungeon-floor-card.component.ts`, `MONSTER_HOUSE_BGM`, `monster-house-drop.ts` — full account in §1.7.1 |
| Weather visuals | done (corrected 2026-09-21 — this row contradicted §1.3's own "done" row for months) | A3 + A7, 2026-09-14: `features/dungeon/lib/weather/weather-overlay.ts`, seven skies from `bg/` through `SheetLoaderService`. Doc 17 A3/A7 |
| Combat log i18n | done (2026-09-21) | The store carries `{ key, params }` and the HUD resolves at RENDER time, so a language switch re-translates scrollback instead of freezing it — `log-line.ts`, `dungeon.log.*` in all three packs. Two guards: `log-i18n.spec.ts` greps `turn-system/` for a sentence and asserts every key has a row in en/es/ja, and `validate:story-keys` scans `dungeon.log.*` alongside `story.*`. Still English by design: the PARAM values — species, move and trap names come from the registries. Item names are written and sent in English and translated as the line is drawn (2026-12-22, `ITEM_PARAMS` in `log-line.ts`) |

#### 1.7.1 The Monster House ambush, end to end

A sprung house used to change the room without anything happening in it:
five more Pokémon simply *existed* on the frame after you stepped in, which
reads as a rendering glitch rather than an ambush. Four channels now fire
together, and no two of them share a failure mode.

**Music.** `beginMonsterHouseAmbush()` (`dungeon.scene.ts`) crossfades
`MONSTER_HOUSE_BGM` in over 300ms — EoS's own Monster House theme, already
on the CDN and already in `sound/manifest.json`; nothing new is uploaded.
That is `MusicService`, an HTMLAudio element outside Phaser, so a scene
transition's `sound.stopAll()` cannot touch it.

It switches back two ways, and they are separate on purpose:

- **Cleared** — `pollMonsterHouseCleared()` runs per frame *only while an
  ambush is live* and crossfades `bgmForDungeon(def)` back over 600ms once
  the house room is empty AND nothing alive is within
  `BALANCE.monsterHouseCalmRadius` of the leader. Room-emptiness alone would
  cut the music the instant the pack chased you into the corridor, which is
  the least calm point of the encounter. It also refuses to overwrite a
  track that is no longer the ambush's — a boss floor or a Kecleon hunt has
  taken the BGM for its own reasons and keeps it.
- **You left the floor** — `buildDungeon` replays the dungeon's own track on
  every floor build, and `announceFloorEntry()` clears the ambush flag on
  the same beat, so a staircase ends it whether the room was cleared or not.

**The poll cannot end an ambush before the wave has landed**, and until
2026-09-20 it did. `springMonsterHouseWave` awaits a sprite load per member
— measured at 1.8s on a warm CDN — and the poll runs every frame in between,
so a leader who met a house with nothing else alive within
`monsterHouseCalmRadius` had the room read as *cleared* on the first frame:
the Monster House theme played for one frame, and `dropInAmbusher` (which
refuses once the ambush is over) then dropped nobody. Two guards now: the
host holds `monsterHousePouring` across that await, and everyone gets a
`BALANCE.monsterHouseMinAmbushMs` floor — really the puppet's guard, since a
puppet pours nothing and its wave arrives over the wire. Ordinary floors hid
this, because some wild Pokémon is usually within eight tiles of you.

**The drop-in.** `monster-house-drop.ts`. Each wave member's sprite is
placed `BALANCE.monsterHouseDrop.heightPx` (48px = two tiles, ≈240 screen px
at `dungeonZoom.base`) above the tile the spawner put it on and falls onto
it in `fallMs` on `Quad.easeIn` — gravity, not a glide — while its shadow
*stays on the floor* and grows from `shadowStartScale` to full. The shadow
is the whole trick: it is the only thing on screen that says the sprite is
ABOVE its tile rather than beside it. One squash on landing, no bounce (a
bounce re-lifts a sprite off a tile it already occupies for collision, and
five at once turned the room into popcorn). Members stagger by `staggerMs`
in spawn order, and a member is invisible until its own fall begins — a
queued one hanging motionless in mid-air for 280ms reads as a bug, not a
queue. A wave of five finishes in ~670ms.

It blocks nothing: the engine has registered every spawn before the first
sprite moves, so no `await` and no turn waits on any of this.
`monsterHouseDropDurationMs()` exists for anything that wants to know when
the room has stopped changing, and is not a stall anyone sits on. An
ambusher that is given a turn mid-fall lands immediately
(`EnemyEntity.finishDropIn()`), so a drop tween can never drag against a
walk tween. Off-camera members skip the animation entirely.

The module is Phaser-free at the type level (the narrow-interface trick
`screen-flash.ts` uses), which is why `monster-house.spec.ts` can assert the
fall without booting Phaser under jsdom.

**Multiplayer.** The drop consumes no RNG — the order is the seeded
spawner's and the stagger is that order's index — so it cannot desync
anything. Host and solo drop the wave out of `springMonsterHouse()`; a
puppet's wave arrives through the ordinary `enemyReinforced` replication
path and is dropped from `spawnReplicatedReinforcement()`. Both go through
`dropInAmbusher()`, which gates on *the tile being a house tile* rather than
on an enemy-id prefix — the replication path carries ordinary 55-turn
reinforcements too, and an id prefix is exactly the check that silently
stops matching when a spawner is renamed.

**Perceivable without the animation and without the audio.** Three
independent signals, because each of the first two can be switched off by
the player or the browser:

| Channel | What switches it off |
|---|---|
| Ambush BGM | a muted tab, a blocked autoplay, the music slider at zero |
| White flash | `reduceMotion()` — `applyScreenFlash` vetoes it |
| The fall | `reduceMotion()` — but it degrades rather than vanishing: a staggered `reducedFadeMs` fade with no translation at all, so the arrival is still *seen* |
| HUD banner (`story.dungeon.monsterHouse.banner`) + the combat log line | nothing |

**Reaching it from a probe.** `__pmdTestApi.forceMonsterHouse(radius)` →
`DungeonScene.forceMonsterHouse` → `DungeonStateManager.markMonsterHouse`,
the counterpart of the existing `forceKecleonShop`. It marks the room around
the leader and then raises the *real* `MONSTER_HOUSE_TRIGGERED` event, so
everything after it is the shipped handler. It exists because the ambush was
otherwise unreachable: the generator rolls a house on about 5% of floors (~20% then) and
never on one with a Kecleon shop, and 35 floors were walked with a Trigger
trap underfoot (which rings the alarm and springs any armed house) without
meeting one. Measured through it, 2026-09-20: the floor track gives way to
`1-38-monster-house`, the banner reads its line, sprites start exactly
`heightPx` above their tiles and come down over a 580ms window, and clearing
the room hands the BGM back to `1-7-tiny-woods`.

The banner is the one that always fires, and it is i18n-keyed in all three
locales. `dungeon-floor-banner.component.ts` keeps its `aria-label` for the
wind warnings only: those are a named countdown, but the ambush line is a
whole sentence, and an `aria-label` on a live region is read *instead of*
its contents by several screen readers — labeled, the ambush would announce
itself as "Floor warning".

#### 1.7.2 Working the type burst down: 176 fallbacks → 33 (2026-09-21)

Four moves in ten used to play a burst chosen by TYPE rather than art drawn
for the move: 68 different Normal moves all showing `Hit_Neutral`, every
unauthored Psychic one the same pink wave. The pass that fixed most of it
added no renderer code and no new knob — 143 rows of one line each in
`pmd-move-overrides.ts`, taken worst-type-first off
`pnpm run audit:move-vfx --list`.

| | G7 (2026-09-14) | before the pass | after |
|---|---|---|---|
| authored | 69 | 76 | **219** |
| inferred | 219 | 213 | 213 |
| fallback | 177 | 176 | **33** |
| invisible | 0 | 0 | 0 |

Every row names a sheet on one of three grounds, so that none of them is a
guess about art nobody has looked at:

1. **The dump HAS this move's art** and the `Move_Name` inference only
   missed on punctuation or an older spelling — `Vice_Grip` for Vise Grip,
   `Wake_Up_Slap`, `X_Scissor`, `U_Turn_Hit`, `Twin_Needle`,
   `Bonemarang.Flip`, `Roar_Of_Time`, `Crab_Hammer_PMDO`, `Lock_On`,
   `Soft_Boiled`.
2. **Same family** — fangs for the fang moves, `Absorb` for every drain,
   `Spores_RSE_*` for the powders, `Bullet_Punch` for punches,
   `Close_Combat` for kicks, `Blast_Burn` for Overheat as for Heat Wave.
3. **The sheet's meaning IS the move's** — `Leer` for Glare, `Mean_Look`
   for Block, `Switcheroo` for Trick, `Foresight_Glass` for Odor Sleuth,
   `Screen_RSE_Blue`/`_Yellow` for Reflect/Light Screen, `Confuse_Ray` for
   Teeter Dance, and a `Stat_<Colour>_Ring` for a stat move, color-coded
   the way the `icon/` arrows already are (§3.1: Atk red, Def blue, SpA
   purple, SpD green, Acc/Eva white). A ring has no direction, so unlike a
   `Stat_*_Line` it cannot read as the wrong way round.

A key carries a `.Suffix` where the bare name would prefix-match a VARIANT
instead of a companion layer: `resolveAllParticleKeys` plays every sheet
whose name starts with the key, which is right for `Soft_Boiled` + its egg
or `Grudge`'s three, and wrong for `Mean_Look` + `Mean_Look_RSE` (two
versions of one effect, drawn on top of each other) or `Curse` +
`Curse_Nail`. Those two are authored as `Mean_Look.None` and `Curse.None`.

**What is deliberately still on the burst** — a guess that reads as the
wrong move is worse than an honest type burst:

- **The four Electric ones** (Thunder Punch, Thunder Shock, Volt Tackle,
  Zap Cannon) are not on a burst at all: the type table gives them the
  `Lightning` BEAM (§3.3, A5), and `beamFallbackKey` only fires while the
  move's own particle key resolves to nothing. Authoring a sheet for them
  would switch that bolt off, so the audit counts them as fallback while
  the game draws them a bolt. `pmd-beam-moves.spec.ts` holds the line —
  `PMD_MOVE_OVERRIDES['thunderpunch']` must stay undefined.
- **18 Normal abstractions** whose visual genuinely is a neutral hit, or
  which have no candidate at all: Bide, Endeavor, Facade, Flail,
  Frustration, Return, Secret Power, Slam, Stomp, Rapid Spin, Splash,
  Baton Pass, Camouflage, Conversion, Conversion 2, Nature Power, Recycle,
  Spit Up.
- **Eleven others** where the dump's nearest sheet belongs to a different
  element, or is a single static frame: Confusion, Extrasensory, Psybeam
  (which already casts `Beam_Pink`), Psywave, Bounce, Doom Desire, Dragon
  Breath, Dragon Rage, Mud Sport, Night Shade, Silver Wind.

Re-measure with `pnpm run audit:move-vfx`; it fails if an authored key
stops naming a real sheet, which is the one way this table can rot.

The audit also reads every sheet's pixels and fails on one that would draw
as a box (a frame with no transparency, a wrong frame size): none does
(2026-12-26). It lists the 25 strips wider than 4096 px as well, among them
four of Gust's five layers. Many phone GPUs refuse a texture that wide and
draw it as black squares, so the particle loader folds such a strip into
rows on those devices (`shared/lib/rendering/fold-sheet.ts`).

Pokémon sheets have the same problem and the same fix. 13 body sheets are
wider than 4096 px, each with a shadow sheet of its size (2026-12-26; none is
taller):

| Sheet | Coats | Size |
|---|---|---|
| Jirachi (0385) cutscene `Special2` | usual, shiny, alternate | 6192×96 |
| Zygarde (0718) Mega `SpAttack` | usual, shiny | 5544×1472 |
| Celebi (0251) cutscene `Special0` | usual, shiny | 5368×136 |
| Zygarde (0718) second Mega drawing `SpAttack` | usual, shiny | 4960×1600 |
| Palkia (0484) cutscene `Special1` | usual, shiny | 4920×1216 |
| Hoopa (0720) Unbound `Special0` | usual, shiny | 4320×152 |

Only Hoopa Unbound's is drawn in play: every dungeon body loads `Special0`,
and a teammate's plays it when they use an item that is not eaten. The other
eleven are seen in the Dev tools' sprite viewer. `PokemonSpriteManager` folds
a body's sheet before it builds the animations, which covers every Phaser
scene (its shadow sheet is read for its positions and never drawn), and
`PmdSpriteSheets` folds it for the 3D views, where three.js would otherwise
shrink the sheet and blur it. `pnpm run audit:sprite-atlases` lists every
sheet over 4096 px, so a new one shows up there.

## 2. Priority — by "feels like PMD" restored per hour

1. ~~Status visuals~~ **Done (A2, 2026-09-14)** — badges, application flash,
   stat arrows and aggro markers all read `icon/`. ~~**Weather visuals** from
   `bg/` (doc 17).~~ **Done (A3, 2026-09-14; A7 the same day moved them onto
   the shared sheet loader once `bg/manifest.json` was published.)**
2. ~~Traps 5 → ~20, enemies trip them, Wonder Tile, reveal draws the sprite.~~ **Done (G1, 2026-09-14).**
3. ~~In-dungeon Kecleon shops + thievery.~~ **Done (G3, 2026-09-14.)**
4. ~~Protect, the screens, Safeguard, Mist.~~ **Done (G4a, 2026-09-14.)**
   ~~The utility half (Leech Seed, Taunt/Encore, Infatuation, Curse, Decoy).~~
   **Done (G4b, 2026-09-14.)** The `curse` state it adds was the bookkeeping
   the Grudge trap in §1.2 was waiting on — that trap landed 2026-09-21, on
   a plain `EntityStats` flag rather than a `StatusType`, because nothing
   cures a grudge and nothing can act on it before the holder falls.
5. ~~Floor turn limit + wind.~~ **Done (G6, 2026-09-14.)** The counter rides
   the shared floor clock, so a party reaches the wind on the same round with
   nothing replicated but the host's verdict. Quicksave carries it (run-state
   schema v6) — resting at turn 990 no longer buys a fresh thousand.
6. ~~Hidden stairs / secret bazaar.~~ **Done (G2, 2026-09-14)** as hidden
   stairs + secret ROOM, and **(G9, 2026-09-21)** as the bazaar behind the
   same roll (§1.3.2) — plus the two rows beside it in the audit that were
   the same machinery: sealed chambers with keys (§1.3.3) and deposit boxes
   (§1.3.4). Three destinations, one detour latch.
7. ~~Secondary terrain generation on.~~ **Done (G2, 2026-09-14.)** The
   traversal system has something to act on in every dungeon now (§1.3.1).
8. ~~Ally tactics menu + mid-dungeon leader switch.~~ **Done (G8, 2026-09-14.)**
   Seven EoS orders per ally, gated onto the same scoring table rather than
   forked off it, plus the switch the hub dialog used to be the only door to.
9. ~~**Stacking cap + non-stackable + sticky items**~~ — done (G5, 2026-09-14).
   Bag pressure is on: 99 per stack, a slot per held item, and a stuck pile
   you cannot spend your way out of — and the Sticky **Trap** that sets the
   flag landed in the same pass (item 2), so the state has a producer and
   teeth on the same day. **G5b (2026-09-21)** finished the other half: a
   held item can be stuck ON a Pokémon now, and the Cleanse Orb frees both.
10. ~~**Move-VFX fallback** (type burst) so no swing is ever invisible.~~
    **Done (G7, 2026-09-14.)** ~~Still open: **beams** for the moves that are
    beams (the renderer landed in #76; nothing routes moves to it yet)~~ —
    done (A5, 2026-09-14, §3.3) — ~~and working the 177 fallback moves down
    by authoring real `particleKey`s~~ — 176 → **33** on 2026-09-21 (§1.7.2).
    `pnpm run audit:move-vfx --list` still prints what is left, worst type
    first; every remaining row has a reason in §1.7.2 rather than a queue
    position.

Cheap polish: ~~screen shake on crits and Monster Houses, floor-entry card,
ambush BGM~~ (G7), ~~draw Trap-Seer reveals~~ (G1), ~~i18n the combat log~~
(2026-09-21, §1.7's table row).
Screen shake was removed on 2026-09-17; critical hits now use `DUN_Slash`
through battle SFX, alongside the existing `DUN_Hit_Super_Effective` cue.
The Monster House got the rest of its presentation on 2026-09-20 — the wave
falls into the room and the ambush announces itself in the HUD as well as in
the score (§1.7.1).

## 3. New asset classes (uploaded 2026-09-14)

Generator: `~/pokemon-assets/scripts/sheet/sheet.py` (reuses `particle.py`'s
layout rules), wired into `pipeline/bin/ingest.sh` as categories `icon`,
`objects`, `beam`, `bg`. Flat PNGs are copied **byte-identical** (the icon and
object PNGs already on the CDN are unchanged); what is new is one atlas JSON
per sheet and a `manifest.json` per category. Test locally with
`pipeline/bin/serve-staging.sh` (port 8788, CORS) before `upload.sh --live`.

### 3.1 `icon/` — 109 strips, all `W % H == 0`, square frames

`icon/manifest.json` → `{version, category:"icon", count, frame_ms:null,
sheets:[{key:"Sleep.None", name, image, json, width, height, rows:1,
frames_per_row, frame_width, frame_height, row_directions:["down"], flip_hint,
notes}]}`. Frame keys in the atlas: `Sleep.None_000_007.png`. **No timing
exists in the dump**; the game picks a rate per use (badges ~8 fps).

| Family | Frames | Use |
|---|---|---|
| `Sleep` 32² ×10, `Burn` 16² ×7, `Freeze` 32² ×6, `Confuse` 32² ×4, `Yawn` 48² ×33 | animated | status badges above the afflicted sprite; stack horizontally |
| `Skull_<Color>` 16² ×15 | animated | Bad Poison (purple), Poison (green), Curse (dark) |
| `Arrow_Up_<Color>` / `Arrow_Down_<Color>` 16² ×11 | animated | stat-stage popups (Atk red, Def blue, SpA purple, SpD green, Spe yellow, Acc/Eva white) |
| `Shield_<Color>`, `Sword_<Color>`, `Sword_Shield_<Color>` 16² ×13 | animated | Protect / Reflect / Light Screen / Safeguard once implemented |
| `Exclaim_<Color>` ×9, `Question_<Color>` ×10, `Cycle_<Color>` ×9 | animated | aggro / noticed / confused-AI markers (doc 17 §"Status icons") |
| `Blind_<Color>` 8² ×14, `Sight_<Color>` 8² ×12, `Exposed_<Color>` 8² ×14 | animated | Blinker / Exposed / Trap-Seer once implemented |
| `Fist_<Color>` ×8, `X_<Color>` ×9 | animated | Taunt / sealed move / "no PP" |

### 3.2 `objects/` — 89 sheets, same rules as particles

Manifest as above with `category:"objects"`. **21** are animated strips
(`Flowers_Town_1..5` — 32² ×10 for 1–2, 24² ×4 for 3, 16² ×4 for 4–5 —
`Flowers_Tropical_1..5` ×4 at 24²/32²/40², `Portal.6` 64×96 ×6,
`Portal_Small` 64² ×6, `Sea_Cradle` 64² ×6, `Updraft` 64² ×25, `Tile_Signal`
24² ×8, `Assembly` / `Assembly_Snow` 32² ×4, four `Diary_*` 24² ×4). The rest
are single squares: the 30 traps, six `Tile_*`, stairs, furniture. The runtime
today hand-queues `Stairs_Down`, `Portal_Small` and five traps
(`dungeon.scene.ts:415-434`); the manifest replaces that with data.

_This section read "22" until A6 counted them against the shipped manifest:
the list above was always 21, and `Campfire` — which reads like it must
animate — is a single 32² square in the dump, so it stays a still prop.
`ANIMATED_OBJECTS` (`shared/config/animated-objects.config.ts`) now carries a
rate for each of the 21 and nothing else, and `animated-objects.config.spec.ts`
holds it against a frozen copy of the manifest
(`pnpm run emit:objects-manifest`) in both directions._

### 3.3 `beam/` — 15 beams, `Head` / `Body` / `Tail` split by `TotalFrames`

`beam/manifest.json` → `{version, category:"beam", count, frame_ms:null,
beams:[{key:"Lightning", total_frames, layers:{Head:{image:"Lightning/Head.png",
json, width, height, frames, frame_width, frame_height, frame_prefix:
"Lightning.Head.None_000_", stretch:false}, Body:{…, stretch:true when 1px
tall}, Tail:{…}}}]}`. A 1×1 layer means "absent" (the dump uses a 1px
placeholder). `BeamData.xml` holds only the frame count.

| Beam | Frames | Head / Body / Tail | Intended use |
|---|---|---|---|
| `Beam`, `Beam_Pink` | 2 | 32² / 32×1 stretch / 42² | Hyper Beam, Solar Beam, Ice Beam, Aurora Beam, Signal Beam, Psybeam, Flash Cannon, Dragon Pulse (any `-beam`/pulse move without its own sheet) |
| `Beam_2` | 2 | 64² / 64×1 / 64² | boss-scale beams (Kyogre Origin Pulse, raid finishers) |
| `Column_<10 colors>` | 14 | 32² / 32×1 / – | **arrival / departure columns**: entering a dungeon, leaving on the stairs, warp trap, Escape Orb, rescue arrival, evolution flash, recruit joining, Lugia/Mewtwo cutscene entrances. Color by type or by event |
| `Lightning` | 6 | 32² / 32×128 / – | Thunderbolt, Thunder, Thunder Shock, Discharge, Volt Tackle when no sheet matches; Body is a 128-tall vertical bolt, so it also works as a **strike from above** (Thunder) |
| `Lightning_RSE` | 5 | – / 32² / – | the GBA-style bolt: Thunder Wave, Spark, Charge, paralysis application |

Composition rule (PMDO): Tail at the source tile, Body tiled/stretched along
the line, Head at the impact tile; animate all three on the same clock.

_Wired in 2026-09-14 (A5). A fifth `PMDAnimationType`, `beam`, casts ONE
shaft from the attacker to the furthest tile the range resolver reached and
holds a Head on every nearer victim — three targets down a corridor is one
cast, not three — then plays the normal hit feedback on top, so a move with
both a sheet and a beam (Signal Beam, Flash Cannon) keeps its impact. Beams
are ADDED under a dedicated sheet, never instead of it; the two knobs are
`beamKey` (always draws) and `beamFallbackKey` (draws in place of the type
BURST when the move's own key resolves to nothing), and the second decision
is made at RENDER time inside `playParticleEvent` because "did this client's
manifest have that sheet" is a per-client question — the same rule §1.7's
burst fallback follows. `TYPE_BEAM_FALLBACK` (type-particle-fallback.ts)
carries the one type-level row: Electric = `Lightning`._

_`Column_*` runs through the same `PLAY_BEAM` channel rather than a second
event: `from`/`to` are now optional, a missing `to` anchors on the receiving
scene's own player and a missing `from` is the shaft above it
(`resolveBeamGeometry`, sheets/column-vfx.ts). `COLUMN_VFX`
(config/column-vfx.config.ts) is the whole color vocabulary — thirteen
events, no site names a `Column_*` key itself — and the sites are the floor
entry, the staircase, both ends of a warp, the Escape Orb, the rescue,
the spring's green-then-white, a recruit joining, Lugia and Mewtwo, and the
hub's plot portal and expedition return. Paralysis lands with `Lightning_RSE`
on it (`StatusMeta.beam`), emitted by the three callers that apply statuses
rather than by `StatusEngine` itself — that module must stay free of
`EventBus`, which drags in a Phaser bundle jsdom cannot boot. Reduced motion
(SC 2.3.3) shortens a column to one still frame held briefly
(`BeamOptions.flashFrame`) and snaps the sprite fade to its end state._

### 3.4 `bg/` — 25 weather/backdrop strips, the frame count in the key

Manifest as §3.1 with `category:"bg"`. The suffix a `bg` key carries is its
**frame count**, not a direction code: `Snow.16`, `Distortion.11`,
`Inverse.11`, `Psychic.11`, `Pre_Battle.4` are the five multi-frame strips
(one row, K columns, horizontal); the other 20 are single-frame backdrops.
Frame keys in the atlas follow the family: `Snow.16_000_007.png`.

_Published and consumed 2026-09-14 (A7). The 25 PNGs had been on the CDN
since 2026-07-16 with no manifest to hold them, which is why A3's weather
overlays (doc 17) shipped a second loading path — by filename, slicing the
strip at load time. That path is deleted: `bg/` is staged by
`preloadManifests` like the other three, `ensureWeatherTexture` is a call to
`SheetLoaderService.ensureLoaded` plus one to `frameNames`, and the debug
gallery's `bg` tab (§4) filled in with no change at all. `frameNames` is the
one addition the category needed — a `TileSprite` has no animation
component, so the overlay cycles the row's frames itself._

### 3.5 Local test before upload

```bash
cd ~/pokemon-assets
pipeline/bin/ingest.sh icon objects beam bg   # staging/ now has PNG + JSON + manifest
pipeline/bin/serve-staging.sh                 # http://localhost:8788, CORS *
# game: append ?assets=http://localhost:8788 (ticket A1 adds this override)
pipeline/bin/diff-cdn.sh icon objects beam bg # MISSING = the JSON/manifests, beam/*
# publish: the operator's step, in the private asset-publishing runbook
```

The live upload for this round is ~1.2 MB: 225 atlas JSON files, four
manifests, 45 beam PNGs.

## 4. The hub debug gallery

F3 → "Asset map" is a DOM table of `<img>` and cannot animate. The gallery
that lets the owner judge assets before wiring them is a **Phaser-backed
panel in the hub scene** (ticket A4): tabs for particles (665), items (287),
objects (89, animated ones playing), icons (109, playing at the chosen fps),
beams (15, composed head/body/tail along a 6-tile line with a fps slider),
bg overlays (25). Every entry shows its key, frame geometry, and a broken
flag on 404, plays on select, and can be pointed at any sprite in the hub so
badges and beams are judged at game scale. `__pmdTestApi` exposes
`gallery.play(kind, key)` so e2e can assert it painted.

_Shipped 2026-09-14 (A4). The panel is Angular — a `PmdDialogFrame` in the
F3 column, cursor lists per doc 29 so 665 particles get no scrollbar — over a
Phaser stage in the hub: a cleared patch two tiles right of the leader, a
Substitute dummy on its source tile, and the 6-tile beam line drawn faintly
so a Body's tiling can be judged against it. Particles and beams play by
emitting `PLAY_PARTICLE` / `PLAY_BEAM`, which the hub now subscribes to (it
had neither — `playMoveVfx` called the loader directly), so a preview
exercises the shipping path; icons, objects, bg and items are drawn by the
stage, because no event carries them. Counts on the tabs come off the live
manifests: today 665 / 415 items / 89 / 109 / 15, and 25 for `bg/` — that
tab was empty until `bg/manifest.json` was published and A7 staged the
category, and it needed no gallery change to light up. Verdicts (good /
wrong split / unused) persist under `pmd-debug-asset-verdicts` and ride both
exports. `asset-gallery.spec.ts` (unit) holds the row builders against the
frozen objects manifest and the verdict store against hand-edited storage;
`e2e/tests/asset-gallery.spec.ts` plays `Sleep.None` and `Lightning` and
asserts the frame index ADVANCES between two reads of the display list._

## 5. Ticket map

Asset track (A1 is the seam every other asset ticket needs):

- ~~**A1** asset-base runtime override (`?assets=` / localStorage) + one
  `SheetLoaderService` for `icon/`, `objects/`, `bg/`, `beam/` manifests
  (particle loader idiom, 404-tolerant) + `BeamRenderer` (head/body/tail
  along a line) + `audit-item-assets.ts` blocks for the new registries.~~
  Done 2026-09-14 — `features/dungeon/lib/sheets/` (`beam-renderer.service.ts`,
  `beam-layout.ts`); A2–A7 all shipped on top of it, so the unstruck bullet
  here was a leftover, corrected 2026-09-21.
- ~~**A2** status badges, stat-stage popups and aggro markers from `icon/`
  (replaces the emoji text; HUD chips use the same frames). Depends A1.~~
  Done 2026-09-14 (+ persistent stat arrows 2026-09-20) —
  `features/dungeon/lib/badges/status-badge-rig.ts`, see §1.1.
- ~~**A3** weather overlays from `bg/` per doc 17, fog mapped in the calc.~~
  Done 2026-09-14 — doc 17.
- ~~**A4** the hub debug gallery.~~ Done 2026-09-14 — see §4. **Left**: the
  gallery has no stage outside the hub (the panel says so rather than
  drawing nothing).
- ~~**A5** beams in play: `-beam`/pulse moves → `Beam*`, Electric fallbacks →
  `Lightning*`, `Column_*` on dungeon entry/exit, warp, Escape Orb, rescue,
  evolution, recruit.~~ Done 2026-09-14 — see §3.3.
- ~~**A6** animated objects in the hub and plot (flowers, campfire, updraft,
  sea cradle, tile signal, diary) via the furniture registry.~~ Done
  2026-09-14: `ANIMATED_OBJECTS` rates all 21 strips; ten flower rows are
  buyable `decor`-band decorations that draw from the sheet atlas with a
  per-instance phase offset (`interior-set.ts` `drawPiece`); the square gets
  eleven flower beds, the pond's `Sea_Cradle`, the gate's `Updraft` and the
  `Assembly` post (`hub-ambient-props.ts`, geometry held to the obstacle
  fixture by its spec). Campfire stays static — the dump gives it one frame.
  **Left**: the `Diary_*` journal prop that opens the Team Log (no furniture
  has a walk-up interaction yet — `interact` is still a declared verb with no
  handler, so that is a plumbing ticket, not an art one), and `Tile_Signal` /
  `Assembly_Snow`, which are rated but mounted nowhere.
  _Status 2026-11-18:_ the plumbing half is done. Furniture `interact` verbs
  are dispatched: `home-interact.ts` (doc 31 §2.3, ticket D2) picks the piece
  and its verb, and the plot scene has one dispatcher keyed on it.
  _Status 2026-12-21:_ **The diary is built**: two Kecleon wares rows,
  `diary_green` and `diary_purple`, each a `surface` piece on a table's top
  whose `read` verb opens the Team Log. Each draws its `Diary_*_Opening`
  strip, rated `onUse` in `ANIMATED_OBJECTS`: shut at rest, it plays forward
  as the log opens, holds open while the log is up, and plays backward as
  the log closes. The Closing strips are the Opening ones reversed (Purple
  pixel for pixel, Green's first two frames off by a few pixels), so neither
  view loads a second sheet. In 3D a diary LIES on the top (`liesFlat`, a
  floor decal laid there): a standing card of a book seen from above floated
  over the table's back corner in the operator's look at it. The room seats
  it on the host model's top, moved in until no edge hangs past it
  (`seatSurfaceModels`, `home3dWithin`). Every other surface row has a
  shipped model the room already seats on its host's top (a candle beside
  the diary on that table stands on the same top), so the diary, the one
  surface row without a model, was the fault and not the shared seat. The
  operator's room re-shot: `docs/art/diary-on-table-3d-2026-12-21.jpg`
  (tier 1, the table at 2,2 with the green diary at 2,2 and a candle at
  3,2). It plays the same runs: the plot
  scene lists an `opening` effect on the piece while the log is up and a
  `closing` one for the strip's span after (`WalkEffectKind`), and
  `Home3dStrips.step` reads them through `usedStripFrameAt`, the frame rule
  the 2D sprite follows too (`usedStripFrame`, `animated-prop.ts`). Under
  Reduce Motion both views show the open and the shut book at once.
  **`Assembly_Snow` stays unmounted**: as a yard piece it would have been
  the one outdoor object drawn as a flat picture beside modeled furniture,
  against the owner's 3D-first rule, so its piece waits on a model (§6).
  **`Tile_Signal` was already mounted** when the audit of 2026-12-19 called
  it unmounted: crafting v2 (2026-11-18) gave it the `tile_signal` row,
  beside the floor swatch and the Trigger trap that draw it.
- ~~**A7** `bg/` becomes a first-class category once its manifest is
  published: the weather overlays load through `SheetLoaderService` like
  everything else and A3's filename table + load-time slicer are deleted.~~
  Done 2026-09-14 — see §3.4 and doc 17.

Gap track (pure code, can run now):

- ~~**G1** traps 5 → ~20 incl. Wonder Tile and Sticky; enemies trigger; reveal draws.~~ Done 2026-09-14; sticky-item ENFORCEMENT landed with G5 (bag) and G5b (held). ~~Grudge~~ done 2026-09-21, with seen-trap minimap markers — the trap track is closed.
- ~~**G2** hidden stairs on + secondary terrain generation on (with the dojo's
  water-placement guard rails).~~ Done 2026-09-14 — §1.3, §1.3.1. (Unstruck
  here until 2026-09-21 even though §1.3 and §2 item 6/7 both said done.)
- ~~**G3** in-dungeon Kecleon shop: consume `f_in_kecleon_shop`, shopkeeper
  entity, pay-on-exit, thievery.~~ Done 2026-09-14. What it does NOT do yet,
  deliberately: the posse is floor-scoped (the stairs still lose them, and a
  robbed dungeon re-stocks on the next floor rather than closing its shops for
  the run), the wares are the green counter's catalog only (no TM stall
  in a dungeon), and a sold ware goes back on the shelf at his asking price
  rather than being carried off the floor by him.
- ~~**G4a** Protect / Reflect / Light Screen / Safeguard / Mist as entity
  state; unhide those moves.~~ Done 2026-09-14.
- ~~**G4b** Leech Seed, Curse, Taunt, Encore, Infatuation, Decoy, and the
  Bind/Wrap constriction.~~ Done 2026-09-14. What it does NOT do,
  deliberately: allies still tick no statuses at all (a pre-existing gap that
  predates Leech Seed — see §1.1), decoys did not replicate to peers (they
  do since 2026-11-18, doc 55 §4.12), Rivalry stays unmodeled, and the move
  menu does not gray a Taunted move.
- ~~**G5** stacking cap 99, non-stackable enforcement, sticky items + Cleanse Orb.~~
  Done 2026-09-14 — §1.4.
- ~~**G5b** sticky HELD items: the trap can glue a worn item on, nothing takes
  it off, the Cleanse Orb frees it, and it survives the save.~~ Done
  2026-09-21 — see §1.4. Enemies' held items stay out of scope.
- ~~**G6** floor turn limit with the three wind warnings and the eject.~~
  Done 2026-09-14 — §1.3, §2 item 5.
- ~~**G7** VFX fallback burst by type, screen shake, floor-entry card, Monster
  House ambush BGM.~~ Done 2026-09-14 — §1.7, §1.7.1. Screen shake was
  removed again on 2026-09-17 (see §2 "cheap polish").
- ~~**G8** ally tactics menu (~6) + mid-dungeon leader switch.~~ Done
  2026-09-14 — §1.5. Allies also tick their own statuses now (#212).

- ~~**G4c** Ingrain, Perish Song, Torment, Disable.~~ Done 2026-09-21
  (**#216**) — §1.1.
- ~~**G4d** the eight exotic statuses, each with a producer: Napping,
  Nightmare, Blinker, Terrified, Muzzled, Exposed, Invisible, Magnet
  Rise.~~ Done 2026-09-21 (**#241**) — §1.1. What it does NOT do,
  deliberately: Cross-Eyed and Transformed are withheld for want of a
  producer, and the three conditions its audit newly named (Whiffer,
  Embargo, Sleepless) are recorded in §1.1 but not built — since built,
  2026-09-28 (§1.1). It also bumped
  `GENERATOR_VERSION` to **4**, because its three new floor-loot items
  remapped the seeded loot draw (§1.4).
- **G9** the Secret Bazaar, sealed chambers + keys, deposit boxes. Done
  2026-09-21 — §1.3.2–§1.3.4. What it does NOT do, deliberately: a bazaar
  cannot be revisited (its exit staircase is the only way out, as the
  treasure room's is), the Mystery Part / Secret Slab stay enum-only because
  they are keys to a story beat this game does not have, and nothing in G9
  raised the rate a box turns up at. The Collector IQ skill does since
  2026-11-18, through a foe's KO rather than the floor tables (§1.5).

Parked with the owner: ~~Wonder Mail codes (doc 16 tier 3)~~ (shipped
2026-09-21 as our own rescue-code format, **#217** — §1.5), ~~link moves~~ and
~~egg moves/relearner~~ (both shipped 2026-09-21, **#222** — §1.5/§1.6).
**Still parked: wands / the Wonder Orb family** (§1.4 — no item category for
them), and the Mystery Part / Secret Slab, which stay enum-only on purpose.

> Owner decision (2026-09-28): wands stay **parked** — not now, stability
> first.

**Chests/keys came off this list on 2026-09-21** (G9) with the EoS defaults
behind `balance.config.ts` knobs, per the brief's "do not park on it" rule —
the choices made on the owner's behalf are in that PR's "Questions for the
owner".

Darkness left it the same day, in the only way a parked mechanic can without
an answer: it is built, it is switched off in the registry, and the decision
the owner was holding — which floors are dark — is now a one-line edit per
dungeon with a proposal attached (`records/handoffs/2026-09-21-darkness-floors.md`,
`__pmdTestApi.setFloorDarkness()` to see it first).

## 6. Open items

- none (built 2026-12-21, §5 A6) The `Diary_*` journal prop of A6: the `diary_green` and `diary_purple` rows open the Team Log, and their strip opens and shuts with it in 2D and in the 3D room.
- none (proposed as a fleet ticket by job 11013) `Assembly_Snow` as a yard piece (§5 A6): a 3D model of the snowy assembly post first, then its furniture row (`winter_assembly`, the sheet already rated in `ANIMATED_OBJECTS`), so it never stands as a flat picture beside modeled furniture.
- none (owner's call, parked in §5: which floors are dark) Darkness is built and off: every `DungeonDef` ships with no `darkness`, and the proposal of which 22 dungeons to darken waits on the owner (§1.3).
- none (owner decision 2026-09-28: parked, stability first) The wand / Wonder Orb item family (§1.4, §5).
- #7152 done: the mission-type taxonomy for the board, the other half of rescue codes (§1.5): bodyguard, treasure hunt, thief, monster house and impostor jobs. What each does is in doc 05 §1, and doc 16 has the closing note.
- none (accepted limit of A4, no request to widen it) The asset gallery's stage exists only in the hub; elsewhere the panel says so (§5, A4).
