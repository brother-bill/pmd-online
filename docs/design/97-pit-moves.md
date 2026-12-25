# 97. Pit moves: rest floors with a relearner, and a move picker at the gate

_Provenance: **a design approved by the owner on 2026-12-22 with two changes,
both written in below; built and on, the party's wait (§5) included** (fleet job
11047, 2026-12-21,
revised 2026-12-22, parent #7238). The owner wrote on 2026-12-19 (decision page, on
#7060): "a re-learner on a rest floor sounds like an interesting idea. maybe
it costs some poke. a move picker at the gate too would be interesting. would
have to watch out for coop". The answer on 2026-12-22: "Approve with changes:
rest floors every 20 to 25 floors, a little unpredictable; in co-op the party
cannot advance while a player has an open move decision, with a chat message
naming who is being waited on. Revise the doc first." The first draft had a
rest floor every 10 floors and nobody waiting in co-op. The code was read at
pmd-online `e491c950f`, and the counts and levels in §4 and §6 were measured
on it._

## §0 In one screen

- **The problem:** everyone enters the Pit of 104 Trials as a level-5 copy.
  A copy that levels past a move, or turns one down, has no way back to it
  for the rest of the run.
- **Rest floors:** one every 20 to 25 floors, at a depth the run's seed
  picks, so a player knows roughly when the next one comes but not exactly.
  Never a trial floor (50, 100, ...). A rest floor is a real, numbered floor
  with one small safe room: no enemies, items, traps, weather or wind.
- **The keeper:** Electivire stands in it and teaches the run's copy a
  level-up move it could already know, for **500 Poké a move**, the town's
  price: one move a run for each player, and no attack stronger than power 50
  (§3). The roster's own moves never change.
- **The gate picker:** before the Pit, choose up to four moves for each team
  member from what its species can know by level 5. It is **free**.
- **Co-op:** the party cannot leave a floor while one of its players has a
  move decision open. A line in the chat names who is being waited on.
- **The cost:** two floors in every 50 or so stop being fights. Their foes
  wait on the next floor, so EXP keeps up (§6).
- **Unchanged:** the trials every 50 floors, pmd-contracts, the save schema
  and the seeded runs (doc 87).

## §1 Where rest floors are

- **The rule:** the first rest floor is 20 to 25 floors down, and each later
  one is 20 to 25 floors below the one before it. The run's seed picks which,
  each possible floor as likely as the others.
- **The trial wins.** A trial floor is never one of the choices, so a pick
  that could have been floor 50 is one of the other five floors instead. The
  gap is always 20 to 25.
- **What that gives:** two rest floors before the first trial and four in
  the first 100 floors, in every run. Five sample seeds:

| Run | Rest floors down to floor 124 |
|---|---|
| 1 | 25, 46, 68, 91, 111 |
| 2 | 23, 46, 69, 94, 114 |
| 3 | 25, 47, 67, 91, 113 |
| 4 | 20, 42, 63, 86, 109 |
| 5 | 22, 43, 65, 89, 113 |

- **It depends on the run's seed and the floor number alone**, never on the
  client, the save or the dice the floor rolls. The seed is already in the
  quicksave and in what a teammate is sent to follow or rejoin, so every
  client, every resume and every late joiner gives the same answer.
- **In code:** one pure function beside `isPitBossFloor` in `pit-config.ts`,
  `isPitRestFloor(runSeed, floor)`, with the 20, the 25 and the on switch in
  `BALANCE.pitRest`. It draws from a stream of its own (`mixSeed`), so no
  other roll of the run moves.
- **The player is told the range, never the floor.** The gate and the wiki
  say "every 20 to 25 floors". Nothing names the next one ahead of time.
- **The trials stay as they are.** Floors 50, 100 and so on stay boss arenas.
  `PIT_BOSS_INTERVAL` is in pmd-contracts because the server checks trial
  prizes against it, and it does not change. The rest interval is the
  client's alone, because a rest floor gives nothing the server checks.
- **The Pit only.** The Daily Descent and the Weekly Trial borrow the Pit's
  shape (doc 87 §4.1), but they never ask the Pit's boss rule and will never
  ask this one. Their floors, and the weekly's pinned contents, stay as they
  are.
- **One side effect:** the Pit wears a new dungeon every 5 floors, so the
  segment a rest floor lands in has four floors of wild Pokémon, not five.
  Its groups of wild Pokémon are spread over those four (`pitSegmentSlot`),
  so each still turns up on one of them.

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
  on Set Out names the range, so a player can plan Poké for it.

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

A rest floor has its own number, so the run's seed and that number are enough
to rebuild it. The build reuses the detours' parts (the hand-built room, and a keeper
that is a sprite and a tile, never an entity, so it takes no turn and cannot
be attacked), but not their latch or their stair-vote code.

## §3 The keeper

- **Who:** Electivire, who runs the same counter on the Guild Grounds and is
  Explorers of Sky's relearner.
- **What it teaches:** the level-up moves the copy could already know at its
  **current** level, which is the town counter's first page
  (`relearnableMoves`). No egg moves and no TM moves: those are the town's
  other two pages, and a TM found in the Pit already works there.
- **The limit** (the owner chose a limit, 2026-12-22: "We need to make sure
  this is balanced and doesn't make the PIT too easy because it's supposed to
  be hard"): **one move in the whole run** for each player, whichever of their
  Pokémon learns it (`BALANCE.pitRest.movesPerRun`), and **no attack over
  power 50**, every hit of a use added up (`maxMovePower`, `tutorMovePower`).
  Status moves are always for sale. An attack with no power of its own (a
  one-hit KO, a fixed damage) never is. The limit is measured in §6. What is
  not for sale stays on the list, grayed, with the reason. How many the run
  has bought is parked on the leader's row of the Pit's copies
  (`PmdPitPartyMember.tutorMoves`), so a reload does not reset it.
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

### §5.1 The party waits for an open move decision

**The rule (owner, 2026-12-22):** the party cannot advance while a player has
an open move decision.

- **What counts as open:** Electivire's counter, from opening it to closing
  it, and the question of which move to forget, on any floor of the Pit. That
  includes the one a level-up or a TM asks on an ordinary floor.
- **What it holds:** every way the party leaves a floor together: the stairs,
  a hidden or sealed staircase, and a pitfall.
- **How it feels:** someone takes the stairs and the usual 10-second
  countdown runs. If a decision is still open when it ends, the party stays.
  The moment the last open decision is answered or closed, the party goes,
  with no second countdown. If every decision closes before the countdown
  ends, the stairs work exactly as today.
- **A player who is there has no time limit.** The countdown never overrules
  an open decision. The wait ends when the player answers, closes the counter,
  leaves the run or drops out of the party. Anyone who does not want to wait
  can still leave the run by themselves, as today.
- **A player who is away does (owner, 2026-12-22).** After 2 minutes with no
  input at all from them, their choice closes by itself. No Poké is spent and
  the old moves stay. The 2 minutes count only while the party is waiting, and
  any key, click, touch, mouse move or pad press starts them again. A second
  question of the same level-up closes with the first.
- **Backing out is always possible:** closing the counter or keeping the old
  moves is an answer, costs nothing and frees the party.

### §5.2 The chat line

- **When:** as soon as the party is ready to leave and somebody's decision is
  open, and again if somebody else opens one during the wait.
- **Then every 30 seconds (owner, 2026-12-22),** so nobody is left wondering.
  The owner asked for a timer everybody can see "when a decision starts taking
  too long, maybe after 30 seconds", in the dungeon log, updated every 30
  seconds, so that "players aren't confused". One line for each player waited
  on:
  - *nothing pressed since the last line:* who the party waits for and how
    long is left before the choice closes (90, 60, then 30 seconds);
  - *the player is there:* only that the party is waiting for them, since no
    time is running. If a time left was the last thing shown, this line comes
    the moment they press something, so a stopped count is never left standing;
  - *the choice closed by itself:* one line on both sides that says so, and
    that nothing was spent and no move changed.
- **What it says:** the others read "Waiting for {{name}} to choose a move."
  Two or more are named in one line. The player being waited on reads "Your
  party is waiting for you to choose a move."
- **Where:** in the chat panel, as a `dungeon.log.party.*` line, beside the
  stairs countdown's own lines. Each client writes it in its own language, so
  nothing is sent as chat text and it shows for a player who has Team Talk
  off.
- **For the player who is choosing, in their dialog too**
  (`app-move-wait-line`): the chat is behind it, and an open dialog hides the
  rest of the page from a screen reader.
- **Read aloud politely,** with each line and never each second: in the dialog
  for the player choosing, and for the others by the log's own reader unless
  "Read log aloud" is off.

### §5.3 How the clients agree

- **One new shared flag**, "this player has a move decision open". On a floor
  it goes through the host, in the floor's shared state, the way the "waiting
  on the stairs" flag does (`atStairs`). Every client then sees it switch at
  the same point, and a late joiner gets it with the floor.
- **The host's order settles a close call.** A decision opened in the
  countdown's last moment must hold the whole party or nobody, so in the Pit
  every client whose countdown ends asks the host, and the party leaves on
  the host's one ordered word (`PartyLeave`). The host gives it the moment
  nobody is deciding. A new host takes the flags and the wait over with the
  floor, and holds the party a few seconds so that a flag the old host never
  passed on can be said again. If the party had already left, the counter
  closes and nothing is charged, and a move to forget reads as the old moves
  kept. The word names the place it is for as well as the stairs taken: a
  detour room keeps its floor's number (§2.2), and the word that took the
  party into one must not take anybody out of it.
- **A player who drops** stops counting as soon as the party counts them
  gone, so a lost connection cannot hold a floor.
- **A host that stops answering** while nobody is deciding holds nobody for
  long: after `BALANCE.partyLeave.wordTimeoutMs` each client leaves by its own
  clock, as it did before. That never runs while a decision is open.
- **On the wire** both travel as optional fields of the stairs flag's own
  messages (`stairsWait`, `peerAtStairs`), not as kinds of their own: a build
  from before them reads such a message as "no change at the stairs" and keeps
  its place in the host's stream. They are left out of the state hash for the
  same reason, and they are sent and read beside the event queue, because an
  open prompt can hold that queue for as long as it is open.
- **The time away is counted by the choosing player's own client**
  (`MoveWaitClock`), the only one that sees their input. Each line is a short
  note from it (`MoveWaitNote`: the seconds left, waiting, or closed) that the
  host passes on, so every screen shows the same time.
- **In code:** `PitPartyWait` (`scenes/pit-party-wait.ts`) is the scene's half,
  `FloorSyncService.partyExit` the shared half, `FloorHost.releaseLeave` the
  one place that says go.

### §5.4 The gate

- **Picks are remembered on each device** and also apply when following a
  teammate in (§4), so nobody is asked anything at the door.
- **The same rule holds there.** If a teammate has the move picker open when
  someone sets out for the Pit, the party waits for them to close it, with
  the same line in the chat. Here the flag rides the presence the party
  already sends, because there is no floor yet (`md`: the picker is open, or
  "I set out and am waiting"). The town's chat shows the line beside what
  players say (`PitGateWaitService`).
- **Resuming a parked Pit run waits too:** the resumed copies ignore the
  picks, but a teammate who follows in fresh uses theirs.
- **A player who is away is treated as on a floor:** the same lines every 30
  seconds, in the town's chat and in the picker, and after 2 minutes the picker
  closes by itself. A pick they had not saved is not saved. The run starts at
  once and the town's chat goes with it, so the line that says the choice
  closed is repeated in the dungeon log.
- **Whoever set out can change their mind.** Opening the gate again, or
  leaving the square, gives the wait up and starts nothing.

### §5.5 Case by case

| Situation | What happens |
|---|---|
| The party reaches a rest floor | Every client builds the same room from the run's seed and the floor number |
| Someone joins late or rejoins on a rest floor | They are sent the seed and the floor number, as today, and build the same room |
| Someone buys a move | It is resolved on the buyer's client alone: their Poké, their copy |
| Others while someone shops | They walk about freely: with no enemies there are no rounds to wait for |
| A teammate learns about the new move | No message is needed. In combat a player's strike already carries its own moves and stats to the host (`CombatSheet`) |
| Two players at the counter | Electivire has no stock to run out of and no line, so both can shop at once. The party waits for both |
| Someone takes the stairs while another shops | The party waits, and the chat says for whom (§5.1) |
| Someone follows a teammate into the Pit | Their own remembered picks apply; with none, today's rule does (§4) |

- **One short-lived risk:** a player whose tab is still on the build from
  before this change builds an ordinary floor while the rest of the party
  stands in the rest room, and does not wait for an open decision. While such
  a player is the floor's host, nobody waits: the countdown takes everyone
  down as it did before, and an open counter closes with nothing charged.
  Neither side freezes. Reloading fixes it. Any change to how a floor is built has this risk in the hours
  after a deploy.

- **Kangaskhan's restock** (doc 104 §12) holds the party the same way, through
  the same flag, with lines of its own.

## §6 What else moves

- **Depth.** The Pit is meant to be hard, and rest floors must not make it
  easier (owner, 2026-12-22). `pnpm sim:pit` plays the same strong teams on
  the same seeds with and without them. As first drawn, they did make it
  easier: a rest floor is a floor of depth with no fight on it, and a free
  heal. So the wild Pokémon it would have held wait on the next fighting
  floor, which holds twice its usual number (`BALANCE.pitRest.foesAfterRest`,
  `pitFoeScale`). Floors reached against the same runs without rest floors,
  with the 95% interval, for a team that waits in the room until it is healed:

| | Packed bag | Hoarder's bag | Floor 50's trial beaten (without, then with) |
|---|---|---|---|
| Rest floors, nothing else (144 runs each) | +3.3 ± 1.5 | +4.7 ± 2.6 | 46% to 59%, and 85% to 85% |
| Twice the foes on the next floor, as built (120 runs each) | +0.4 ± 1.4 | -0.8 ± 2.9 | 47% to 47%, and 84% to 84% |
| Three times the foes | -2.7 ± 1.6 | -5.9 ± 3.4 | 47% to 36%, and 84% to 83% |

  Raising the foes' levels after each rest floor was tried too, and did
  nothing: stronger foes pay more EXP. The sim does not model Belly or Poké.
- **The keeper.** For a player who picks good moves at the gate and on
  level-ups, a relearned move adds nothing. For one who never picks a move it
  is worth a lot, even with twice the foes, so what he sells is limited (§3).
  Floors reached against the same runs with no rest floors, for that player
  (`PIT_SIM_CARELESS=1`, 144 runs a bag unless it says 48):

| What he sells | Packed bag | Hoarder's bag |
|---|---|---|
| Nothing (rest floors alone) | +0.2 ± 0.7 | -1.5 ± 1.4 |
| Everything, to everyone (48 runs) | +6.4 ± 2.3 | +14.8 ± 5.6 |
| One move at every rest floor (48 runs) | +4.1 ± 1.6 | +10.3 ± 4.9 |
| One move a run | +4.1 ± 1.0 | +6.9 ± 2.4 |
| One move a run, power 90 or less | +4.3 ± 1.1 | +7.4 ± 2.5 |
| One move a run, power 75 or less | +2.6 ± 0.9 | +2.9 ± 1.8 |
| One move a run, power 60 or less | +2.4 ± 0.9 | +2.9 ± 1.9 |
| **One move a run, power 50 or less (as built)** | **+0.6 ± 0.6** | **-1.2 ± 1.2** |
| One move a run, power 40 or less | +0.6 ± 0.7 | -0.2 ± 1.4 |
| One move a run, from the second rest floor on | +1.1 ± 0.7 | +2.9 ± 1.7 |

  The sim buys attacks only: what a status move is worth is not in it, which
  is one more reason for a limit of one.
- **EXP.** Of the first 50 floors, 47 are still fights, where 49 were. A run
  of `pit-exp.spec.ts`'s own model (four foes defeated a floor), with the rest
  floors as built and twice the foes on the floor after each, over 400 seeds,
  gives:

| | Floor 30 | Floor 49 | Floor 99 | Floor 124 | Furthest behind, floor 30 on |
|---|---|---|---|---|---|
| The floor's foes | 26 | 41 | 81 | 100 | |
| Team level without rest floors | 22 | 35 | 75 | 96 | 8 levels |
| Team level with rest floors | 22 | 35 to 36 | 75 | 96 | 8 levels |

  The catch-up pay closes most of the gap by itself, and the foes waiting on
  the next floor pay the rest: a team is rarely more than a level from where it
  would be without rest floors, never more than two, and stays within the 8
  levels `pit-exp.spec.ts` promises on every floor that has foes.
  `BALANCE.pitExp` did not have to change.
  `pit-exp.spec.ts` plays its runs with the rest floors where 40 seeds put
  them, to the bounds it always had.
- **Loot:** the same two floors in 50 hold no items or Poké.
- **Runs already parked:** a Pit run saved before the change gets rest floors
  from the seed it already has. If the floor it was saved on is one of them,
  it resumes in the rest room. Its bag, copies and Poké are as saved.
- **Generator version:** no bump is expected. The Pit mints no rescue codes
  and the seeded runs do not change. `floor-purity.spec.ts` is the check.
- **Player text** is keyed in en, es and ja, and the wiki's Pit and
  relearner pages gain the rest floors.

## §7 What the owner decided

Approved on 2026-12-22 with changes to 1 and 7. The other five are the
recommendations as they were written.

1. **Where are rest floors?** **Every 20 to 25 floors, a little
   unpredictable** (owner's change; §1). The draft recommended floors 10, 20,
   30, 40, 60 and so on.
2. **What is a rest floor?** **A real, numbered floor with one safe room and
   one keeper.** Not taken: a hidden-stairs room, which a reload or a late
   teammate gets wrong (§2.2).
3. **What does a move cost?** **500 Poké, the town's price, at every depth**,
   from carried Poké. Not taken: a price that rises with depth, as Kecleon's
   does.
4. **What does the keeper teach?** **Level-up moves the copy could know at
   its current level, for this run only.** Not taken: the town's egg and TM
   pages, which would make the rest floor better than the TMs found on the
   way down.
5. **Who is the keeper?** **Electivire**, as in town. Not taken: a new face
   for the Pit.
6. **Is there a move picker at the gate, and is it free?** **Yes, and free**,
   up to four moves from what the species can know by level 5. Not taken: a
   charge for it, or the rest floors only.
7. **How does it work in co-op?** **The party cannot advance while a player
   has an open move decision, and a chat message names who is being waited
   on** (owner's change; §5). Purchases are still the buyer's own, and gate
   picks are still remembered on each device. The draft recommended that
   nobody waits.

Four details the answer did not spell out are filled in here, each by the
plainest reading of it: every possible floor in the range is as likely as the
others (§1), an open decision holds the party (§5.1; the owner added the limit
for a player who is away the same day), the
rule covers the "which move to forget" question on ordinary Pit floors too
(§5.1), and it covers the picker at the gate (§5.4). Dungeons other than the
Pit do not change.

## §8 Build tickets

All three are built. Where a ticket's brief and this doc disagree, this doc
wins: a brief written before 2026-12-22 still says every 10th floor and that
nobody waits.

| # | Ticket | Where | After |
|---|---|---|---|
| PM-1 | The rest floor: `isPitRestFloor` from the run's seed, the room, no wind, the banner and log line, resume and late join, the gate panel's and the wiki's line, `BALANCE.pitExp` re-measured over many seeds | `shared/config/pit-config.ts`, `features/dungeon` | none |
| PM-2 | The keeper and the wait: Electivire's counter on the rest floor, paid from carried Poké, the run's copy only, the quicksave after a purchase; the shared "move decision open" flag, the party held on every way off a floor, the chat lines (§5.1 to §5.3) | `features/dungeon`, `features/multiplayer` | PM-1 |
| PM-3 | The gate picker: the picker on the Pit's panel, picks remembered per device, applied on a fresh entry and on a follow, and the wait at the gate (§5.4) | `features/dungeon`, `features/town` | PM-2, for the flag and the lines |

## Open items

- #7238 done: PM-1, the rest floor (§8), switched on with the keeper: the rule,
  the room, no wind or weather, the banner and the log line, a reload on a rest
  floor, the range on the gate's Pit panel and in the wiki, and the depth and
  EXP measures of §6.
- #7419 done: the purchase rules and the step that teaches a move during a run
  (`pit-tutor.ts`).
- #7420 done: Electivire's counter (`scenes/pit-tutor-counter.ts`,
  `ui/dialog/pit-tutor-dialog/`), its limit (§3), the quicksave after a
  purchase and the party told of the new move.
- #7421 done: the gate picks' rule and storage (`pit-move-picks.ts`,
  `pitCopyOf` in `run-copy.ts`), which cover a follower too.
- #7422 done: the picker the Pit's panel opens
  (`ui/dialog/pit-moves-dialog/`).
- #7238 done: the party's wait (§5): on every way off a floor while a move
  decision is open, at the gate while a move picker is, and the choice closed
  for a player who is away.
