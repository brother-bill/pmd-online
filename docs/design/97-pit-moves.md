# 97. Pit moves: rest floors with a relearner, and a move picker at the gate

_Provenance: **a proposal waiting for the owner's approval; nothing built**
(fleet job 11047, 2026-12-21, parent #7238). The owner wrote on 2026-12-19
(decision page, on #7060): "a re-learner on a rest floor sounds like an
interesting idea. maybe it costs some poke. a move picker at the gate too
would be interesting. would have to watch out for coop". Each question in §7
carries one recommendation, and nothing is built before the owner answers.
The code was read at pmd-online `e491c950f` on 2026-12-21, and the counts and
levels in §4 and §6 were measured on it that day._

## §0 In one screen

- **The problem:** everyone enters the Pit of 104 Trials as a level-5 copy.
  A copy that levels past a move, or turns one down, has no way back to it
  for the rest of the run.
- **Rest floors:** floors 10, 20, 30, 40, 60, 70 and so on: every 10th floor
  except the trial floors (50, 100, ...). A rest floor is a real, numbered
  floor with one small safe room: no enemies, items, traps, weather or wind.
- **The keeper:** Electivire stands in it and teaches the run's copy a
  level-up move it could already know, for **500 Poké a move**, the town's
  price. The roster's own moves never change.
- **The gate picker:** before the Pit, choose up to four moves for each team
  member from what its species can know by level 5. It is **free**.
- **Co-op:** no new message, and nobody waits. A purchase is the buyer's
  own. Gate picks are remembered on each device and also apply when
  following a teammate in.
- **The cost:** four floors in every 50 stop being fights, so EXP falls a
  little behind and is re-measured in the build (§6).
- **Unchanged:** the trials every 50 floors, pmd-contracts, the save schema,
  the party's messages and the seeded runs (doc 87).

## §1 Where rest floors are

- **The rule:** a Pit floor is a rest floor when it is a multiple of 10 and
  not a multiple of 50. It is one pure function beside `isPitBossFloor` in
  `pit-config.ts` (`isPitRestFloor`), with its interval there as
  `PIT_REST_INTERVAL`.
- **It depends on the floor number alone**, never on the seed, the client or
  the save. Every client, every resume and every late joiner gives the same
  answer for the same floor.
- **The trial wins.** Floors 50, 100 and so on stay boss arenas.
  `PIT_BOSS_INTERVAL` is in pmd-contracts because the server checks trial
  prizes against it, and it does not change. The rest interval is the
  client's alone, because a rest floor gives nothing the server checks.
- **The Pit only.** The Daily Descent and the Weekly Trial borrow the Pit's
  shape (doc 87 §4.1), but they never ask the Pit's boss rule and will never
  ask this one. Their floors, and the weekly's pinned contents, stay as they
  are.
- **One side effect:** the Pit wears a new dungeon every 5 floors, so a rest
  floor is always the last floor of its segment. That segment shows its
  first four floors of wild Pokémon and not its deepest group. Wild Pokémon
  cannot be recruited in the Pit, so none is lost to the player.

## §2 What a rest floor is

### §2.1 The room

- One small room with the entrance on one side, Electivire in it and the
  stairs down on the other. It wears the tileset of the segment it is in.
- It has none of these: enemies, reinforcements, items, Poké piles, traps, a
  Wonder Tile, weather, darkness, a Kecleon stall, hidden stairs or sealed
  stairs.
- **No wind.** The floor has no turn limit (`setFloorTurnLimit(0)`, as a
  boss arena has). The Pit's 500-turn limit applies to today's hidden rooms,
  so the build has to turn it off here.
- **It does not heal.** HP comes back by walking, as it does everywhere, and
  Belly pays for it. PP does not come back. Belly is what stops a team from
  waiting there for free.
- Save & leave, the ground menu and the bag work as on any floor. A Dough
  Seed eaten earlier stays armed for the next ordinary floor.
- The floor banner and one log line say it is a rest floor. The Pit's panel
  on Set Out names the rule, so a player can plan Poké for it.

### §2.2 Why it is a floor of its own and not a hidden-stairs room

The hidden staircase's treasure room, the Secret Bazaar and the sealed
chamber are **detours**: extra rooms between floor N and floor N+1 that keep
floor N's number (`advanceFloor`). That is wrong for a rest stop:

- **A reload loses it.** The quicksave holds the floor number and nothing
  about the detour. A save made in the room resumes on the ordinary floor N,
  rebuilt with its items rolled again.
- **A late teammate builds the wrong floor.** Someone who joins or rejoins
  is told the floor number and builds ordinary floor N, while the party
  stands in the room.

A rest floor has its own number, so the number alone is enough to rebuild
it. The build reuses the detours' parts (the hand-built room, and a keeper
that is a sprite and a tile, never an entity, so it takes no turn and cannot
be attacked), but not their latch or their stair-vote code.

## §3 The keeper

- **Who:** Electivire, who runs the same counter on the Guild Grounds and is
  Explorers of Sky's relearner.
- **What it teaches:** the level-up moves the copy could already know at its
  **current** level, which is the town counter's first page
  (`relearnableMoves`). No egg moves and no TM moves: those are the town's
  other two pages, and a TM found in the Pit already works there.
- **Price:** `BALANCE.relearnCost` (500 Poké) a move, at every depth. It is
  paid the way a Kecleon stall is (`spendCarriedMoney`): Poké picked up on
  this run first, then the wallet.
- **Who can be taught:** any member of the team still standing on the floor.
  In a party that is the player's own leader, because a party run brings
  leaders only (doc 10 §1).
- **A full set of four** asks which move to forget, with the prompt the game
  already has. Backing out of either question costs nothing.
- **The new move** takes the forgotten one's slot at full PP. Links follow
  the TM rule: they stay on their gaps.
- **The run's copy only, never the roster.** This differs from a TM used in
  the Pit, which also teaches the roster member, because a TM is spent for
  good. The counter says "for this run" before the player pays, so nobody
  expects to keep the move at home.
- **Saved at once.** The run is quicksaved right after a purchase, as it is
  after a TM. A reload must never bring back the Poké without the move, or
  the move without the Poké.

## §4 The move picker at the gate

- **Where:** the Pit's panel on Set Out. One row per team member shows the
  moves it will enter with, and opening the row lists the moves to choose
  from.
- **The rule:** pick one to four moves from what the species can know by
  level 5 (`relearnableMoves` at `PIT_ENTRY_LEVEL`), at no cost.
- **Free, because it grants nothing new.** Since 2026-12-19 a copy already
  enters with the roster's own four moves when the species could know every
  one of them by level 5 (`keptPitMoves`). The picker reaches the same sets
  without a trip to the town's relearner.
- **Not picked:** today's rule stands. The copy keeps the roster's moves if
  they are all possible by level 5, and takes the level-5 default otherwise.
- **Four or fewer moves to know:** there is nothing to choose, so the row
  shows the moves and has no picker. This is the common case for a base
  form:

| Species with a sprite (2026-12-21) | Total | More than four moves by level 5 |
|---|---|---|
| All, base formes | 987 | 362 (37%) |
| First stage of their line, or with no line | 522 | 53 (10%) |

  Bulbasaur knows three and has no choice. Pikachu has 10 to choose from,
  Charizard 7 and Raichu 21, because an evolved Pokémon's list also counts
  the moves learned on evolving.
- **Remembered on the device,** per Pokémon, like the gate's other
  preferences (`gate-prefs.ts`), and never in the save. A remembered move
  the species can no longer know (it evolved, or the list changed) drops the
  whole pick, and today's rule applies.
- **A resumed Pit run ignores the picks.** Its copies come back exactly as
  they were saved.
- **Controls:** the picker is built from ngx-ui's and the gate's own lists,
  and works by keyboard, pad, mouse and touch, as every dialog here must.

## §5 Co-op

| Situation | What happens |
|---|---|
| The party reaches a rest floor | Every client builds the same room from the floor number |
| Someone joins late or rejoins on a rest floor | They are told the floor number, as today, and build the same room |
| Someone buys a move | It is resolved on the buyer's client alone: their Poké, their copy. The others can walk, shop or stand at the stairs |
| A teammate learns about the new move | No message is needed. In combat a player's strike already carries its own moves and stats to the host (`CombatSheet`) |
| Two players at the counter | Electivire has no stock to run out of and no line, so both can shop at once |
| Someone takes the stairs while another shops | The ordinary stairs vote. If the party leaves with the counter open, the counter closes and nothing is charged |
| Someone follows a teammate into the Pit | Their own remembered picks apply (§4). Nobody is asked, so nobody waits |
| Someone follows with no remembered pick | Today's rule applies |

- **No new message and no protocol change.** Gate picks are not sent to the
  others.
- **One short-lived risk:** a player whose tab is still on the build from
  before this change builds an ordinary floor 10 while the rest of the party
  stands in the rest room. Reloading fixes it. Any change to how a floor is
  built has this risk in the hours after a deploy.

## §6 What else moves

- **EXP.** Of every 50 floors, 45 are still fights, where 49 were. A run of
  `pit-exp.spec.ts`'s own model (four foes defeated a floor) with rest
  floors skipped gives:

| | Floor 30 | Floor 49 | Floor 99 | Floor 124 | Furthest behind, floor 30 on |
|---|---|---|---|---|---|
| The floor's foes | 26 | 41 | 81 | 100 | |
| Team level today | 22 | 35 | 75 | 96 | 8 levels |
| Team level with rest floors | 21 | 35 | 75 | 95 | 9 levels |

  The catch-up pay closes most of the gap by itself. The spec promises at
  most 8 levels behind, so the build **re-measures and re-tunes
  `BALANCE.pitExp`** to keep that promise, and does not loosen the spec.
- **Loot:** the same four floors in 50 hold no items or Poké.
- **Runs already parked:** a Pit run saved on floor 10, 20 and so on before
  the change resumes in the rest room. Its bag, copies and Poké are as
  saved.
- **Generator version:** no bump is expected. The Pit mints no rescue codes
  and the seeded runs do not change. `floor-purity.spec.ts` is the check.
- **Player text** is keyed in en, es and ja, and the wiki's Pit and
  relearner pages gain the rest floors.

## §7 Questions for the owner

Approving the doc as it stands takes the recommendation on all seven.

1. **Where are rest floors?** **Recommended: every 10th floor except the
   trials** (10, 20, 30, 40, 60, ...). Alternatives: every 5th floor, which
   turns nine floors in 50 into rests; or only the floor before a trial (49,
   99), which puts the first one 48 fighting floors down.
2. **What is a rest floor?** **Recommended: a real, numbered floor with one
   safe room and one keeper.** The alternative is a hidden-stairs room,
   which a reload or a late teammate gets wrong (§2.2).
3. **What does a move cost?** **Recommended: 500 Poké, the town's price, at
   every depth**, from carried Poké. The alternative is a price that rises
   with depth, as Kecleon's does.
4. **What does the keeper teach?** **Recommended: level-up moves the copy
   could know at its current level, for this run only.** The alternative
   adds the town's egg and TM pages, which would make the rest floor better
   than the TMs found on the way down.
5. **Who is the keeper?** **Recommended: Electivire**, as in town. The
   alternative is a new face for the Pit, who would need lines and an
   introduction of their own.
6. **Is there a move picker at the gate, and is it free?** **Recommended:
   yes, and free**, up to four moves from what the species can know by level
   5. The alternatives are to charge for it, or to build the rest floors
   only.
7. **How does it work in co-op?** **Recommended: purchases are the buyer's
   own and gate picks are remembered on each device**, so nobody waits and
   no message is added. The alternative is a ready screen where the party
   picks together, which makes everyone wait for the slowest player.

## §8 Build tickets

None starts before the owner approves this doc. Where a ticket's brief and
this doc disagree, this doc wins.

| # | Ticket | Where | After |
|---|---|---|---|
| PM-1 | The rest floor: `isPitRestFloor`, the room, no wind, the banner and log line, resume and late join by floor number, the gate panel's and the wiki's line, `BALANCE.pitExp` re-measured | `shared/config/pit-config.ts`, `features/dungeon` | approval |
| PM-2 | The keeper: Electivire's counter on the rest floor, paid from carried Poké, the run's copy only, the quicksave after a purchase | `features/dungeon` | PM-1 |
| PM-3 | The gate picker: the picker on the Pit's panel, picks remembered per device, applied on a fresh entry and on a follow | `features/dungeon`, `features/town` | approval |

## Open items

- #7238: the owner's approval of §7. Nothing below starts before it.
- #7238: PM-1, the rest floor (§8), with the EXP re-measure of §6.
- #7238: PM-2, Electivire's counter on it (§8).
- #7238: PM-3, the move picker at the gate (§8).
