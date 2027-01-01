# 07 — Status Effects & Move Secondary Effects

<!-- doc-followups-baseline: 1 -->

_Provenance: **written by the owner** (2026-07-05, `ade57a0`). Automated jobs have since edited it in place as each part shipped._

Today only poison exists (`tickStatusEffects()` in the turn store; the store's
`StatusEffect.type` is literally `'poison'`). Moves deal damage only — no
secondary procs, no stat-stage moves, no pure status moves. This doc makes
status a first-class system.

## §1 Status condition set (launch)

PMD semantics (turn-based durations, not battle-based):

| Status | Effect per turn | Duration | Cure |
|---|---|---|---|
| Sleep | Skip turn; wake early if hit (50%) | 3–6 turns; no timer on a wild Pokémon asleep since the floor began, which wakes when approached or hurt (doc 02 §5.2) | Chesto Berry, Heal Seed, Lum Berry, wake |
| Poison | −2 HP at the end of the next turn, then every 20 turns (EoS); no natural regen | until cured/floor end | Pecha Berry, Heal Seed, Lum Berry |
| Bad Poison | −6 HP at the end of the next turn, then every 5 turns (EoS), flat, never escalates; no natural regen | until cured | Pecha Berry, Heal Seed, Lum Berry |
| Burn | −6 HP at the end of the next turn, then every 50 turns (EoS); every hit it lands, physical or special, ×204/256 (about ×0.8, EoS), except a Guts holder's | until cured | Rawst Berry, Heal Seed, Lum Berry |
| Paralysis | 50% chance to skip acting; movement unaffected (PMD) | 4–7 turns | Cheri Berry, Heal Seed, Lum Berry |
| Freeze | Cannot act | 3–5 turns or until hit by fire | Aspear Berry, Heal Seed, Lum Berry, fire hit |
| Confusion | 50% move in random direction / attack random adjacent | 4–7 turns | walk it off, Heal Seed, Lum Berry |
| Yawn | Falls asleep in 3 turns | — | Chesto Berry, Heal Seed or Lum Berry before it lands |
| Flinch/Cringe | Skip next turn only | 1 turn | — |
| Petrified | Cannot act until hit or 10 turns (Petrify Orb — exists) | 10 turns | hit |

_Poison rows set to Explorers of Sky's numbers 2026-12-04 (#5509), from the
ROM: pret/pmd-sky's `ActivateEndOfTurnEffects` reads pmdsky-debug's
`POISON_DAMAGE` (2), `POISON_DAMAGE_COOLDOWN` (20),
`BAD_POISON_DAMAGE_COOLDOWN` (5) and `BAD_POISON_DAMAGE_TABLE`, whose 30
entries are all 6, so bad poison has an escalation counter that never changes
the damage. The first beat at the end of the next turn and the halted natural
regen are Bulbapedia's ("Status condition (Mystery Dungeon)"). That page gives
bad poison "every 2 turns"; the ROM's 5 wins. Burn keeps our own numbers
(the ROM says 6 HP every 50 turns, Bulbapedia every 20): not this change's.
`BALANCE.statusDot` carries the citations._

_Cure column corrected 2026-12-03 (item effects audit, #5448): the Heal Seed
and the Lum Berry cure every status (`statuses: 'all'`), the Pecha Berry
cures bad poison as well as poison, and the Chesto Berry cures yawning as
well as sleep (`item-registry.ts`). A Wonder Tile also ends every timed row
(§5)._

Stat stages already exist (0–20 PMD scale in `pmd-damage.ts`) — this doc adds
*sources* (moves, seeds, bands) and per-floor reset.

## §2 Architecture

- Widen the turn-store status model to
  `{ type: StatusType; turnsLeft: number; data?: {...} }[]` per entity
  (player, allies, enemies all use the same shape — enemies can sleep too;
  the AI must skip statused turns).
- New `features/dungeon/lib/turn-system/status-engine.ts`:
  - `applyStatus(entity, status, source)` — immunity checks first: type-based
    (Electric can't be paralyzed, Fire can't burn, Ice can't freeze),
    held-item (Pecha Scarf, Sleepless — doc 06), `isBoss` caps (doc 03),
    already-statused rules (one *major* status at a time, PMD-style).
  - `tickStatuses(entity)` — called in the World phase (where belly already
    ticks): apply per-turn damage, decrement, expire with message.
  - `canAct(entity)` / `actionOverride(entity)` — consulted by the turn
    engine before executing player input or AI action (sleep skip, paralysis
    roll, confusion redirect).
- Floor transition clears all statuses and stat stages (PMD rule).

### Refused statuses and spent orbs (2026-09-17)

Every refusal in `StatusEngine.apply` logs the translated
`story.dungeon.status.unaffected` ("{{name}} is unaffected!"): type, boss,
held-item, ability, IQ, Safeguard, duplicate/major-status conflict, missing
source and incompatible gender. Move-only Protect and Encore gates use the
same line. Refusals do not draw duration RNG or change the target's statuses.

A status orb remains consumed when every target refuses it (or there are no
targets), with a separate keyed line explaining that it was spent without
an effect. This keeps the single-use item cost: the EoS FAQ's One-Room Orb
entry says "once one is used, it's gone!" (`docs/faq/iq skill.txt`, line
4238). Keeping that cost on failed applications is our design choice; the
FAQ does not specifically document an entirely immune room.

The reported Kecleon case was **not boss immunity**: `EnemyEntity.isBoss`
defaults to false and `spawnShopkeeper` only sets `isPassive`. Using a
Petrify Orb can petrify him. Throwing an orb has no `applyEffectOnHit`, so
it never attempts a status; previously that silently consumed the orb.
It now explains the spent orb and that its effect requires Use. EoS also
distinguishes giving an enemy an orb by throwing it from the enemy then
using it (`docs/faq/dungeon.txt`, lines 32855–32858). Catching and generic
thrown-orb damage remain outside this feedback change.

## §3 Move secondary effects

Wire the data that `@pkmn/dex` already gives us (`move.secondaries`,
`move.status`, `move.boosts`, `move.target`):

1. **Secondary procs** (`combat-resolver.ts` post-damage): roll
   `secondary.chance` → `applyStatus` / stat-stage change. Thunderbolt gets
   its 10% paralysis for free from dex data.
2. **Pure status moves**: currently unusable. Route non-damaging moves
   through a status-move executor: status infliction (Thunder Wave, Spore),
   stat stages (Growl, Swords Dance — map mainline ±boosts onto the 0–20 PMD
   scale, ±2 PMD stages per mainline stage; since 2026-12-05 a move's stages
   are Explorers of Sky's own count instead, doc 83 §3.10 and §4.9),
   healing (Recover = 50% max HP),
   weather moves (weather system exists — Rain Dance etc. just set it).
3. **PMD overrides**: `pmd-move-overrides.ts` already exists for range data —
   extend entries with effect overrides where mainline semantics don't
   translate (e.g. protect/counter family: out of scope at launch, moves
   flagged `unsupported` fall back to Tackle-equivalent, which is the
   existing unknown-move behavior).
4. **Enemy AI**: `enemy-ai.ts` move scoring learns status value — cheap
   heuristic: status moves score as `0.5 × best damage move` when the target
   is un-statused, 0 otherwise. (The old roadmap deferred "status move AI";
   this heuristic is the launch version.)

## §3.5 Move ranges & targeting (implemented 2026-07-12)

Every move resolves to a PMD range/target/corner triple, in this order:

1. **`PMD_MOVE_OVERRIDES`** (`pmd-move-overrides.ts`) — this game's explicit
   tuning. Mostly particle keys and balance numbers; range/target set here
   only for *deliberate* deviations from canon, each with a comment (Solar
   Beam is a line because we have no charge mechanic; Thunder Wave/Toxic/
   Confuse Ray stay aimed projectiles).
2. **`CHOSEN_MOVE_RANGES`** (`pmd-chosen-ranges.ts`) — the owner's hand
   choices, 59 moves: Hyper Voice (2026-12-30), Snore and Eruption
   (2026-12-31) at a later game's reach instead of Explorers', and 56 moves
   the classifier or the wiki's list got wrong (40 on 2026-12-24, 16 on
   2026-12-31).
3. **`CANON_MOVE_RANGES`** (`pmd-canon-ranges.ts`) — ~370 moves transcribed
   from the mainline games' range tables (Bulbapedia "List of moves by
   range"). Era precedence: Explorers > Rescue Team > GtI > Super. This is
   why Thunderbolt/Dark Pulse are around-1 bursts, Ember/Water Gun are
   corner-cutting front spits, and Flamethrower/Ice Beam are 10-tile lines.
   Unrepresentable mechanics are approximated and documented in the module
   (charge moves → release shape; move-callers → self; walls → front-1).
4. **`classifyMove()`** (`pmd-move-adapter.ts`) — dex-signal classifier for
   moves PMD never shipped (gen 7+). Rules: contact physical → front-1;
   priority physical → front-2 dash; non-contact physical → front-1 with
   corner cutting; special ≥ 70 BP → front-10 line; weaker special →
   front-1 corner-cutting spit; damaging sound/allAdjacentFoes → around-1;
   self/team status → self / room-party; field status → floor. New-gen
   moves therefore get sane PMD shapes with zero data entry; promote any
   that feel wrong into the canon table or an override.

Range vocabulary (`PMDMoveRange`): `front-1`, `front-1-wide`, `front-2`,
`front-area`, `front-10`, `front-10-piercing`, `front-endlessly`,
`around-1`, `around-2`, `room`, `floor`, `self`.

Target vocabulary (`PMDMoveTarget`): `enemy`, `ally` (one teammate),
`party` (whole side INCLUDING the user — Agility), `allies-only`
(EXCLUDING the user — Helping Hand), `all` (everyone except the user —
Earthquake), `self`. The resolver adds the user itself for `party`.

Board rules implemented in `RangeResolver`:
- **Corner cutting** (`passesWallCorner`, matched to Explorers of Sky on
  2026-12-10): the regular attack and a front move fail diagonally against a
  wall corner (a wall on either side of the diagonal) unless the move cuts
  corners. A 2-tile move (`front-2`, Quick Attack and the dashes) always
  passes one when used, and only a wall ON its path stops it: EoS reads its
  two tiles with no corner test. Lines (`front-10*`, `front-endlessly`) and
  thrown items always pass one too. The AI is the one exception: like EoS's
  `AiConsiderMove`, it aims a 2-tile move whose row does not cut corners
  only where the corner rule allows (`RangeResolver.findAiTargetsInRange`),
  so a wild Pokémon never dashes round a corner unless the move cuts
  corners (Vine Whip). Spec: `range-resolver-corners.spec.ts`.
- **Lines** stop at the first body, a teammate included (2026-12-20,
  #3144); `-piercing` continues through. The line of a Pokémon with the Gap
  Prober IQ skill (owner 2026-12-24) or Slip Scarf's effect passes its
  teammates, confused or not, and they take nothing from it.
- **2-tile moves** (`front-2`) aimed at a foe pass their user's own side and
  hit the first foe within the two tiles, as in the original games (owner
  2026-12-24). A teammate on the way takes nothing. A confused user hits the
  first body instead. The rule is the same for the leader, a partner and a
  wild Pokémon, and the AI aims by it. A calm shopkeeper is on no one's
  side, so he still stops the move.
- **A foe with a Destiny Bond on the team** is left alone by a partner while
  the damage passed back could knock a teammate out (a player's idea, owner
  2027-01-01). The partner's highest possible hit on it, over every move it
  may use and its regular attack, is held against the HP of whoever the foe
  has linked: the leader, a partner, an escort or the striker itself. At or
  above it, the partner picks another foe, aims no area move that would
  catch this one, or keeps to the leader. Below it, it fights as always. The
  question is asked again as each swing comes, so two partners cannot add up
  to a knockout. The player's own attacks never change. On a party floor the
  floor host decides for the escorts, so every member sees one answer. Code:
  `spare-bonded-foe.ts`.
- **Room moves in hallways** reach only a 2-tile pocket around the user
  (canon), instead of flooding the corridor. The pocket is every tile
  within 2 steps over open ground, room tiles included: Explorers of Sky
  counts a body in sight from a hallway when it is within the floor's
  visibility range (2) of the user, so a foe standing just inside a room's
  mouth hears a Growl from the corridor (2026-12-07). The steps are walked,
  so a body two tiles away through rock is still out (doc 83 §5.2).
- **Room moves from a room** take the room and the one-tile ring around
  it, so a foe standing in a corridor's mouth beside the room is hit, and
  one a step further down the corridor is not (2026-12-09, a player
  report: "it is immune even though it is right in front of you"). This is
  Explorers of Sky's own rule: a room move picks its bodies with
  `IsValidTargetEntity` → `IsPositionActuallyInSight` (pmdsky-debug
  overlay29; pret/pmd-sky `src/dungeon_range.c`), which from a room tests
  the room's rectangle grown by one tile on every side, and from a hallway
  the visibility range above. So the user's neighbors are never out of a
  room move, either way. The room is taken whole, whatever its size
  (owner 2026-12-24): until then the search stopped after 100 tiles, so in
  a larger room the tiles farthest from the user were missed, for the
  player and the AI alike. Orbs follow it too: an orb is a move in EoS
  (`MOVE_TOTTER`, `MOVE_PETRIFY`, ...) and shares the resolver here.

### Where a move that hits nobody is drawn (owner, 2026-12-30)

A shot, a beam or a swing that reaches nobody ends where the rule stopped
it, on every screen. `RangeResolver.findStrikeReach` returns that tile with
the target search (`ShotEnd`), the result carries it (`CombatResult.shotEnd`),
and the wire takes it to the other players (`PeerVfxHit.end`,
`enemyActed.end`). The drawing never works out an end of its own.

| What stopped it | Where the drawing ends |
|---|---|
| A wall, or the wall's corner for a move the corner rule stops | The face of that wall, half a tile past the last tile it entered |
| A body that takes nothing from it (a partner, a calm shopkeeper) | That body |
| Nothing, within its range | The last tile of its range |

These really pass a wall or a body in the rules, and are drawn passing it:

- **Walls:** the room moves and the floor moves; the areas around the user
  and the wide arcs, for a body inside a wall they cover; a lobbed item
  (`arc`: Gravelerock, Geo Pebble, Gone Pebble); and, for the first tile
  only, a Ghost that attacks from or into the rock. No line passes a wall,
  piercing or not, whoever fires it.
- **Bodies:** a piercing line (Bonemerang, Oblivion Wing); a piercing throw
  (Iron Thorn, Silver Spike, Golden Thorn, any throw with Pierce Hurler or a
  Pierce Band); teammates, for a line or a throw with Gap Prober or the
  Slip Scarf's and Virtual Bow's effect, and for a 2-tile move aimed at a
  foe; and a body out of view (mid-Fly, mid-Dig), for every move that does
  not reach its place.

Spec: `shot-end.spec.ts`.

### Area moves resolve one target at a time (2026-10-30, #3268)

An area move (Powder Snow, Surf, Earthquake, every `around-*`, `room`,
`front-1-wide` and `front-area` move, and a `front-10-piercing` line holding
several bodies) hits its targets one by one. Each target's procs land before
the next target is hit.

- **The order.** `RangeResolver.findTargetsInRange` returns area targets in
  ONE stable order: Chebyshev distance from the attacker, nearest first.
  Bodies at the same distance go clockwise round that ring, starting from
  the tile the attacker faces (`DIR_ORDER`). The sort (`sortAreaTargets`)
  is integer-only, so every client agrees. `party` keeps the user first.
  Line ranges are unchanged: they stop at the first body, nearest first
  (a 2-tile move at the first foe, above).
- **The per-target unit.** `CombatResolver.resolveStrike` runs each target
  as one unit: its announce line ("used X on Y", the ranged form, or the
  regular attack's line), then `resolveSingleTarget` (damage, secondaries,
  contact abilities, drain and recoil), then the next target. A Flame Body
  burn caught on target 1 therefore weakens the hit on target 2.
  What a use settles once (Magnitude's level, Spit Up's stocks, Present's
  gift, Psywave's share) is still settled once, before the first target.
  Magnitude's level line follows the first announce. The epilogue (Hyper
  Beam's recharge, Truant, Explosion and Self-Destruct) runs after the loop.
- **The attacker-faint stop.** A user at 0 HP after a target (Rough Skin,
  Liquid Ooze, recoil, Counter IQ) skips the targets left. A status landing
  on the user mid-move (Static, Flame Body) does not stop it. Explosion and
  Self-Destruct still hit everyone in range, then knock out the user.
- **The presentation contract.** Playback consumes three things:
  - `CombatResult.hitIndex`, the target's 0-based place in its strike;
  - `TurnEngineContext.beginTargetHit?(index, target)`, called before each
    target's announce, and `endTargetHit?(index, target, result)`, after it
    resolves. Both are for tagging the log lines and events of one hit, and
    never change combat or RNG. The Colosseum sim also holds its Focus Sash
    in `endTargetHit` (doc 64 §11.2), so it is checked per hit;
  - `BALANCE.aoeHitStaggerMs` (80 ms, kept well under 150 so a room-wide
    move still reads as one move) and the pure `aoeHitStaggerMs(index,
    scale = 1)` in `attack-timeline.ts`.

  The dungeon's local playback uses them (next bullet), and so does every
  other screen of a party floor: a strike the floor host resolved lands its
  hits in the same order and stagger there, each with its own log lines
  (doc 55 §4.2 `logTo`, §4.5).
- **The playback (2026-10-31).** Every strike this client resolves (its
  own, its allies', and the enemies' on a solo floor or on the floor host)
  shows target `i` at hit frame + flight + `aoeHitStaggerMs(i)`.
  `AreaHitPlayback` (`area-hit-playback.ts`) holds a later target's output
  from its `beginTargetHit` until it lands: its log lines, status beams,
  status icons and stat-stage arrows, and the HP, statuses and stat stages
  the HUD and the badge row's persistent arrows read, which stay as they
  stood when that hit began (so a Growl's Attack drop shows on each foe as
  its own hit lands). The resolver pops arrows through the context's
  `showStatStageChange`, and the engine freezes a held body's persistent
  arrows with `DungeonEntity.showStatStages` until then. The attacker's
  reaction to the hit (a recoil number, a Static icon, a self-boost) lands
  with it, and the epilogue lands with the last target. The scene's own
  line for a faint (an escort fallen, an outlaw defeated) goes through
  `TurnEngine.addLocalMessage`: it prints after that hit's lines, held with
  them, and stays off the strike's wire copy. A replicated hit's stage
  change (`applyReplicatedHit` → `applyStatStageDeltas` with the context)
  is held the same way. The damage number and the flash are not held but
  delayed: the resolver adds `hitStaggerMs()` to `ENTITY_DAMAGED.visualDelayMs`, and
  `playDamageFlashes` waits the same. The turn awaits the last target, so
  an n-target move costs at most (n-1) × 80 ms more, and its faints still
  play after every hit, in `handleDefeatedEntities` order. **The foes one
  strike fells faint together (owner, 2026-12-29)**: each faint starts the
  same 80 ms after the one before it (`StrikeFaints`, `strike-faints.ts`), so
  eight take about 0.8 s and not 2 s. Only the pictures overlap. Each foe is
  still settled in order, after its own faint: experience, Aftermath, removal,
  recruit question, drops, so the seeded draws are the ones they always were.
  A fallen partner still faints on its own, since a Reviver Seed may stand it
  back up. `house-strike-length.spec.ts` pins the times. Target 0 shows
  exactly as a single-target strike, which is unchanged to the
  millisecond, and a multi-hit move keeps one swing per strike. The sim
  is untouched: state is applied when it resolves, there are no new RNG
  draws, and the wire (`resolveMirrored`'s bracket, its log included)
  carries everything at the hit frame as before. The dungeon has no battle
  speed setting, so the stagger is `BALANCE.aoeHitStaggerMs`, shortened only
  late in a long partner phase (next bullet).
  `area-hit-playback.spec.ts` pins it with a 3-target Powder Snow, a
  3-target Growl for the arrows, and an outlaw's line.
- **A long partner phase plays its last hits faster (owner, 2026-12-29).**
  Partners strike one after another, so linked and multi-hit moves add up
  while the leader waits. Once a phase has run
  `BALANCE.partnerPhasePace.fullSpeedMs` (2 s), every swing, shot, flash,
  damage number and faint that starts after that plays `rate` (2) times as
  fast until the phase ends. `PartnerPhasePace` (`partner-pace.ts`) is the one clock:
  - A phase is one run of partner attacks: the normal round's, each speed
    sub-round's, and the late swings of Stall and Mycelium Might. Each starts
    its own two seconds. A foe's own turn is never sped up; its answer to a
    partner's hit (Shell Trap, Dancer) is part of the phase.
  - Time the game waits on the player (`waitsOnPlayer`: a dialog, a scene,
    the coach) is not counted.
  - Hits still land one at a time and none is skipped. The flash has fewer
    blinks at the same interval, never quicker ones, and a swing is never cut
    shorter than a running party's.
  - Pictures and waits only: the resolver, the order and the RNG draws do
    not read it, and nothing of it is on the wire, so each screen of a party
    times its own partners. `partner-pace.spec.ts` plays one phase paced and
    unpaced and compares HP, PP, draws, order and log.
    One fight filmed before and after took 4.8 s and 3.7 s.
- **Specs.** `aoe-sequential.spec.ts` pins the order (around-1, around-2,
  room and front-area from all eight facings), the per-target unit, both
  faint rules, the log's shape and Magnitude's single roll.

## §4 Surfacing to the player (explicit requirement)

Every status application, tick, and expiry must be visible:

- **Message log** (exists in HUD): "Zubat fell asleep!", "The poison hurt
  you! (−1 HP)", "You woke up!" — i18n keys per status × event.
- **Entity indicator**: floating status glyph above the sprite (Phaser
  sprite/animated emoji per status — check CDN + the 665 particle effects
  for canon status VFX like sleep "Z" bubbles; fall back to a small
  bitmap-font badge).
- **HUD**: leader's active statuses as chips next to the HP bar.
- **AI chat/log stream**: the message log doubles as the "chat bot" surface
  the spec mentions — statuses are guaranteed to be textual there even
  before VFX polish lands.

## §5 What clears a status — and the Wonder Tile ruleset (2026-09-20)

Three things end a status, and they are deliberately not interchangeable:

| Clearer | Reach | Where |
|---|---|---|
| **Floor change / faint** | everything, boons included | `StatusEngine.clearAll` |
| **An item** (berry, Heal Seed, orb) | the one status it names | `StatusEngine.cure` |
| **A Wonder Tile** | the timed afflictions only — the table below | `StatusEngine.clearWonderTileCurable` |

**The two `'all'` items (owner, 2026-12-19).** A Heal Seed or a Lum Berry
names every AFFLICTION, not every status: it keeps the eater's own boons
(Protect, Reflect, Safeguard, Slip, Invisible and every other `beneficial`
row), as the team cures (`StatusEngine.cureAfflictions`), a nap's payout and
the Colosseum's Heal Seed always did; the items and the team cures read
`isAffliction`. Until then the two items took off every status present
(the item effects audit's question of 2026-12-03, doc 06 §3.12 "Cures
leave boons").

Until 2026-09-20 the Wonder Tile was **stat-only**: it reset stat stages and
travel speed and left every status condition exactly where it was. You could
step onto one asleep, confused and badly poisoned and walk off it asleep,
confused and badly poisoned. That is the gap this section closes.

### The rule

A Wonder Tile cures a status **unless** one of these is true:

1. **It is a boon the holder put on itself** (`beneficial`). A tile that
   stripped your own Reflect would be a hazard wearing a boon's sprite.
2. **It has no timer** (`duration === null`). In EoS that is exactly the
   class that lasts until an *item* clears it or the floor ends — which is
   the exception as stated: poison, and anything else that cannot be cured
   without an item.

Both facts are already in `STATUS_META`, so the partition is **derived**
(`curableByWonderTile`) rather than hand-kept, and both halves are
enumerated and locked in `status-engine.spec.ts` — a new status lands on one
of the two lists on purpose, or that spec goes red.

### Cured by a Wonder Tile

| Status | Why a tile may end it |
|---|---|
| Sleep | Timed. Chesto Berry is the fast way out; waiting is the slow one, and the tile is the shortcut. |
| Paralysis | Timed (Cheri Berry). The jolt wears off on its own. |
| Freeze | Timed, and already broken early by any fire hit. |
| Confusion | Timed. No berry here cures it alone (there is no Persim Berry; the Persim Band blocks it), and a Heal Seed or Lum Berry clears it. The doc's own cure line for it is literally "walk it off". |
| Yawn | Timed; the drowsiness passes before it becomes sleep. |
| Cringe | One turn. It would be gone next turn anyway. |
| Recharging | One turn. Same. |
| Petrified | Timed, and any hit already breaks it — a tile plainly can. |
| Immobilized | Timed, and positional: standing on the tile shrugs the grip. |
| Infatuation | Timed; the charm breaks. |
| Taunt | Timed; the jeer is forgotten. |
| Encore | Timed; the move lock is released. |
| Curse | Timed bleed; it runs out on its own. |

### NOT cured by a Wonder Tile

| Status | Why not |
|---|---|
| Poison | Needs an item (Pecha Berry, Heal Seed). Untimed. **The exception as stated by the owner.** |
| Bad Poison | Same, and worse. |
| Burn | Needs an item (Rawst Berry). Untimed — same class as poison. |
| Leech Seed | Untimed *and* sourced: it belongs to whoever planted it, and comes off with a Heal Seed or by leaving the floor, not by standing somewhere. |
| Protect | A boon the holder cast on itself. |
| Reflect | Ditto. |
| Light Screen | Ditto. |
| Safeguard | Ditto — and stripping it would make the tile a way to *open* someone up to a status. |
| Mist | Ditto. |
| The cure berries' guards | Ditto (§6). |

### Notes

- The tile fires for **whoever stands on it**, every time — it is
  `kind: 'tile'` in `trap-table.ts`: permanent scenery, drawn from floor
  build, never consumed. An enemy can walk its own paralysis off one too.
- It draws **no RNG**. It is not a roll, which is what keeps it out of the
  seeded-stream ordering the combat golden pins (doc 10 §2).
- It says nothing about statuses when it cured none — no phantom
  "recovered!" line on a stepper that only had poison.
- `BALANCE.wonderTileMaxStatusesCured` caps how many one tile may shake off
  (99 = all of them, EoS behavior). A future "one at a time" ruling is a
  number there, not a rewrite.

## §6 The cure berries' guards (owner, 2026-12-23)

A Heal Seed cured everything a Pecha, Cheri, Chesto, Rawst or Aspear Berry
did, so the berries had no use of their own (a player, on Discord). Each now
cures as before and then guards its eater:

| Berry | Guard | Cannot land while it is up |
|---|---|---|
| Pecha | Poison Guard | poison, bad poison |
| Cheri | Paralysis Guard | paralysis |
| Chesto | Sleep Guard | sleep, yawning, Nightmare (Rest still works: the holder lays that itself) |
| Rawst | Burn Guard | burn |
| Aspear | Freeze Guard | freeze |
| Lum | Lum Guard | all of the above, and confusion |

- **Length:** `BALANCE.berryGuardTurns` (100) turns or the end of the floor,
  whichever comes first. The first proposal was the whole floor; the owner
  shortened it. Eating a second one starts the count again and never adds.
- **What ends it early:** nothing that cures. The guards are `beneficial`
  statuses, so a Heal Seed, a Wonder Tile and the team cures leave them, and
  Shed Skin, which sheds the holder's other boons too, skips them. Fainting
  ends them with everything else (§5), a Reviver Seed's faint included.
- **Who gets it:** whoever the berry's cure reaches: the eater, a teammate it
  was fed or thrown to, every ally a Nature Gifter leader shares it with, and
  a foe it was thrown at. With nothing to cure the berry still guards, so the
  bag no longer refuses a healthy Pokémon.
- **Party:** each guard is a status, so it rides presence (`st`) to every
  screen and the floor host reads it off the mirror before a condition lands.
- **Parked runs:** the turns left are saved with each member's vitals
  (`PmdRunPartyMember.guards`, `PmdRunStoryGuest.guards`) and put back on the
  same floor. A rejoin on a later floor drops them, and so does a rescue,
  whose team had fainted.
- **The Colosseum's Lum Berry** is a draft pick with its own rule
  (`LUM_STATUSES` in `colosseum-sim.ts`), which this does not touch.
- One table: `BERRY_GUARDS` (`shared/lib/berry-guards/berry-guards.ts`).

**Is 100 fair?** Measured 2026-12-23 with the run simulator
(`OpeningRunSim`): three seeded runs of all 104 dungeons, 10,233 regular
floors, four teams three levels over the dungeon, four foes met a floor. The
clock leaves out turns spent standing still to heal. The middle floor took
168 turns, and a quarter took 331 or more.

| Guard lasts | Stops the same condition landing again after a cure | Stops it landing when eaten on arrival |
|---|---|---|
| 25 turns | 34% | 0% |
| 50 turns | 51% | 16% |
| 75 turns | 62% | 34% |
| **100 turns** | **64%** | **40%** |
| 150 turns | 80% | 59% |
| 200 turns | 91% | 68% |
| The whole floor | 100% | 100% |

So 100 turns covers more than half of an ordinary floor and stops about two
of three repeats, while one berry never makes a floor safe. Repeats are rare
(179 of them), so read the middle column as a rough size. The simulator walks
a set 30 turns between fights and has no traps.

## Definition of done (M1)

_Checked 2026-09-21 (docs passthrough): every box below shipped in M0–M9 and had been sitting unticked ever since — STATUS.md has claimed "M0–M9 fully implemented" since 2026-07-05. Exceptions are called out inline._

- [x] Status engine with the 10 launch conditions, immunities, boss caps
- [x] Turn engine consults canAct/actionOverride for all entity classes
- [x] Secondary procs from dex data; pure status moves executable (status/stages/heal/weather)
- [x] Berry/seed/scarf cure+immunity hooks (lands fully with doc 06, stubs now)
- [x] Message log + sprite glyphs + HUD chips for every status event
- [x] Unit tests: immunity matrix, tick math, duration ranges, proc rates (seeded RNG)

## Open items

- none (owner's call, raised by the 2026-12-03 item effects audit) §5's
  open question: a Heal Seed or a Lum Berry strips the eater's own boons
  (Protect, Reflect, Safeguard) while the team cures, a nap's payout and the
  Colosseum's Heal Seed keep them. `item-effects-claims.spec.ts` pins
  today's behavior until the owner picks a reading; doc 06's #6643 bullet on
  Slip waits on the same answer.
