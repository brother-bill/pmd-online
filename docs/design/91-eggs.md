# 91 — Eggs: carried, walked and hatched, with egg moves and the 15 egg items

_Provenance: first written 2026-12-13 by fleet job 9476 as the plan that
[doc 88](88-exclusive-items.md) §11.1 asks for (ticket EX-8, #6449, epic
#84). Rewritten the same day by fleet job 9482 after the owner's first
answer, which set three rules: **be faithful to Explorers of Sky and invent
nothing except how an egg hatches**; **an egg hatches after a day roll and
250 steps walked in a dungeon in the bag**; and **newer Pokémon (not in EoS)
can come from eggs if they have egg moves**. The owner also supplied the
sources in §1. **The owner approved the plan on 2026-12-13** (recorded
2026-12-14 by fleet job 9581) with three more answers: **an Egg hatches at
the first daily roll after roughly a day has passed, with slack, not a hard
24 hours** (§2.1); **Eggs wait in storage in a tab of their own, and an Egg
can be carried in the bag, because it is walked** (§3.4, §9); **a hatchling
brings its egg item by a random chance, not always** (§6). Everything else
here is this plan's reading of those sources. Choices the sources leave open
are marked **(decided)** and can be overruled. The one question left with
the owner, §12 Q1, was answered on 2026-12-14: **a carried Egg is lost like
any other item on a team collapse**, provided a new Egg can always be had
afterwards (§2.4). The build tickets are in §11; what each one built is in
its "As built" note._

## §0 In one screen

- **What it unlocks.** The 15 egg exclusive items in `EOS_EXCLUSIVE_ITEMS`
  (group `egg`, doc 88 §2.2), and hatched Pokémon that know egg moves.
- **Where eggs come from** (§3). A daily board notice's "???" reward, as in
  EoS, where Eggs are a reward for missions listed as "???". The species
  comes from the base forms of the Pokémon on **the floor the mission was
  on**, and the gender from **that floor's number** (odd: male, even:
  female), as in EoS. EoS's other source, an Egg from a Juice Bar patron at
  Spinda's Café, is not here: our café's Juice Bar, built after this plan,
  gives no Egg.
- **One Egg at a time** (§3.4), as in EoS.
- **Where it waits** (§3.4, §9). In the bag, where it is walked, or in
  **the Eggs tab of Kangaskhan's storage**, apart from the item list
  (owner, 2026-12-13).
- **How it hatches** (§2), the owner's rule: **at the first daily roll
  after about a day has passed** since the Egg arrived (02:00 New York, the
  game's one day boundary, read from the server's clock; an hour of slack,
  so an Egg that arrives just after a roll hatches at the next one) **and**
  once it has been **walked 250 steps in a dungeon** while in the bag.
  Either can come first.
- **What hatches** (§4). The species fixed at turn-in, **at level 1** (EoS).
  Its empty move slots are filled with random **egg moves** from EoS's own
  egg-move list (§5). For species newer than EoS, the list the owner
  supplied.
- **The egg item** (§6). One of the 15 babies **may** hatch with its egg
  item, by a random chance (owner): `BALANCE.eggs.itemChance`, 0.5 to start.
  It helps only that Pokémon. A female baby of a species that has both
  genders never does (EoS).
- **A faint** (§2.4). **Owner's answer to Q1 (2026-12-14): lost like any
  item.** The collapse cut takes a carried Egg, and the results say
  "Lost your Egg". A rescue keeps it. The next Egg comes from the daily
  board's "???" notices, as the first did (EG-9, #6575).
- **The save** (§8). One `eggs` record on `pmdTownRecords`: **a save-schema
  version bump will be required.** pmd-contracts gains the egg rules the
  server re-runs and a register origin `egg`.
- **Tickets** (§11): EG-1 to EG-9 (#6567 to #6575), filed 2026-12-14
  under #6449.

---

## §1 What Explorers of Sky does, and the sources

| EoS | Here |
|---|---|
| An Egg is the reward of a mission listed as "???". | The same (§3). |
| The species is chosen at random from the base forms of the Pokémon on the floor the mission was completed on, whether or not that dungeon lets you recruit. | The same (§3.2). |
| Odd floors give males and even floors give females, where the species has both. | The same (§3.3). |
| An Egg can also come from a patron at Spinda's Café when you make a drink. | Not here: the café's Juice Bar (built after this plan) gives no Egg (§3.5). |
| Only one Egg is kept at a time. | The same (§3.4). |
| The Egg waits at Chansey's Day Care and hatches after 6 to 9 days, where a day passes each time you leave a dungeon. | **The owner's rule replaces this** (§2): the first daily roll after about a day, and 250 dungeon steps with the Egg in the bag. It waits in the bag or in the Eggs tab of Kangaskhan's storage. |
| The hatchling comes at level 1 and asks to join. | The same (§4). |
| Its blank move slots can be filled with random egg moves, and a Pokémon that already knows four moves at level 1 gets at most one. | The same (§5). |
| Each species draws from an egg-move list of its own, which is not the mainline games' list. | EoS's list for EoS's species, the owner's list for newer ones (§5.1). |
| A forgotten egg move can never be relearned. | The Guild Grounds' relearner sells egg moves, for less to a Pokémon you hatched (§5.4). |
| A baby can hatch with its egg item, which helps only that Pokémon, and only while it is a baby. A female of a species with both genders never hatches with one. | The same, by a random chance the owner set (§6). |
| Legendary Pokémon cannot come from an Egg (Kecleon probably not either). | The same (§3.2). |

**The sources**, all supplied or pointed to by the owner on 2026-12-13:

- Stargleam's *Recruitment Guide (DS)* on GameFAQs, version 2.03, its
  "Methods of Obtaining Pokémon Eggs" section: the mission and café
  sources, the floor rule, the gender rule, the café species list.
- ShinxHijinx's PMD spreadsheet (the one Stargleam links), tab "[EoX]
  Eggs/Egg Moves": hatch time, level 1, the egg-move slot rule, the
  no-relearn rule, the female rule for egg items, the 15 egg items, and
  **each EoS species' egg-move list** (Gen 1 to 4; species with no egg
  moves are left off it). Tab "[EoS] Spinda's Café": the drink event
  chances and the café species list again.
- **The owner's egg-move list** ("Egg Moves For <species>", pasted
  2026-12-13): a list for Gen 1 to 8, Alolan forms included. It is a
  mainline-style list (Gen 7 and 8 moves such as Life Dew), not EoS's,
  so it is the source for species **newer than EoS** only (§5.1).
- Bulbapedia's Chansey Day Care page, read from search excerpts (it is
  behind a challenge for automated clients): "???" rewards, one Egg at a
  time, level 1 with egg moves, species and gender fixed when the mission
  is completed.

These guides are their authors' writing, so the repository does not carry
them (`docs/faq/README.md`). EG-1 saved ShinxHijinx's EoS list under
`docs/faq/` (gitignored), added its row to that README, and commits only
the generated table (§5.1). The owner's list is committed, as the owner
provided it: `docs/audit/egg-move-list-source.txt` (2026-12-14, text
extracted from a 93-page list, 361 species and forms).

**No source gives** EoS's chance that a baby brings its egg item (the
owner set a random chance instead, §6), which notices EoS lets carry "???",
or how often a Pokémon with four level-1 moves gets its one egg move. A
search on 2026-12-13 found none.

## §2 How an egg hatches (the owner's rule)

An Egg is **due** when **both** of these hold:

1. **A daily roll has come after about a day** (§2.1).
2. **It has been walked 250 steps** (`BALANCE.eggs.hatchSteps`, the owner's
   number) in a dungeon while it was in the bag (§2.2).

### 2.1 The day

The owner (2026-12-13): an Egg hatches at a daily roll once about a day has
passed, and 24 hours are not enforced hard. If a player times it so the Egg
arrives a few minutes after a roll, it hatching at the next roll, a few
minutes short of a day, is fine.

- **The rule.** `eggHatchDueAt(receivedAt)` in pmd-contracts (EG-1) is
  `nextGameDayRollover(receivedAt + 24 h − slack)` (`game-day.ts`: the roll
  is 02:00 New York, the game's one day boundary). The day half is met once
  the server's instant reaches it.
- **The slack** (decided, tunable): `EGG_HATCH_SLACK_MINUTES = 60`, in
  pmd-contracts beside the rule, because api-time re-runs it. "A few
  minutes" is the owner's case; an hour covers it with room for a player
  who is a little late.
- **What a player waits**, with that slack:

  | The Egg arrives | It hatches at | Wait |
  |---|---|---|
  | 02:00 to 03:00 (within the hour after a roll) | the next roll | 23 to 24 hours |
  | any other time | the roll after the next | 24 to 47 hours, about 36 on average |

  Examples: an Egg won at 02:10 hatches at 02:00 the next day; one won at
  09:00 waits through the next 02:00 (17 hours on) and hatches at the
  02:00 after it; one won at 01:30 skips the roll half an hour away and
  hatches at the one after, 24½ hours on.
- **The server's instant.** `receivedAt` and the due check read
  `ServerClock.now()`, and only while `ServerClock.trusted()` is true, so
  changing the device's date does nothing. An Egg received while the clock
  is untrusted stores `receivedAt: null` and is stamped at the first
  trusted read, and its row says "Waiting to hear the time" until then.
- **The register checks it too** (decided). For a signed-in player a
  hatchling is a new Pokémon, and every new Pokémon is minted by the Guild
  Register (doc 28). EG-2 adds a register origin `egg`, whose mint api-time
  checks: this account claimed the notice, the notice carries an Egg by the
  shared rule (§3.1), the mint's server time has reached
  `eggHatchDueAt(the claim's server time)`, and this Egg has not hatched
  before. A guest has no register, so a guest's Egg is checked on the
  client only, like every guest acquisition.

### 2.2 The steps

- **A step** is the leader landing on the next tile by walking
  (`DungeonPlayer.onStepLanded`). A warp, a knockback, a Teleport and a
  turn spent standing do not count. Every dungeon counts: story, daily,
  rescue, the Pit and the Dojo's floors.
- **Only with the Egg in the bag.** An Egg in the Eggs tab keeps its count
  but gains no steps; the day half runs wherever it is. The town, homes and
  camps count nothing.
- **A seeded run leaves the bag in town**, so the Daily Descent's attempt and
  the rewarded Weekly Trial attempt count for the Egg in the town bag. A
  practice Weekly Trial counts nothing (doc 87 §10.2, §10.11).
- **Your own steps.** In a party each player's Egg counts that player's own
  leader. The count lives on the player's own client and is written to
  the Egg's record when the floor changes and when the run ends, like the
  run's other bag state.
- **Not checked by the server** (decided). Steps happen inside the P2P
  dungeon loop, which api-time never sees, so the register checks the day
  and leaves steps to the client, like every other in-dungeon event.

### 2.3 When it hatches

- **In town, never mid-dungeon** (decided). An Egg that becomes due inside
  a dungeon finishes the run as an Egg. Back in town, one toast says "Your
  Egg is moving! It's about to hatch." and the Egg's row (in the bag, or in
  the Eggs tab) gets **Hatch**. No dialog opens by itself. EoS's hatchling
  also waits for you in town.
- **A full roster.** At the register's cap (`rosterCap`, 1000) the Egg does
  not hatch. It says why and waits. An Egg is never lost to this.

### 2.4 A faint (owner question Q1: answered B, 2026-12-14)

The collapse cut (`applyCollapseItemLoss`, `expedition-settlement.ts`)
keeps `floor(qty × (1 − collapseItemLossPct))` of each row: half of one,
rounded down, is none. Under today's rule a carried Egg is **always lost**
when the team collapses unrescued. EoS has no case for it, because its
Eggs never leave the Day Care.

| | **A. Kept** (recommended) | B. Lost, like any item |
|---|---|---|
| Rule | On a collapse the Egg goes to the Eggs tab with its steps and arrival time kept | The cut takes it, as it takes a lone Apple |
| Player reads | "Your Egg was sent back to Kangaskhan." | "Lost: Egg" with the other lost items |
| Why | An Egg is one of a kind, at most one is held, and a new one waits on a lucky "???" notice | Carrying it is the risk the steps rule asks for |

A rescue keeps the whole bag, the Egg included, either way.

**The owner's answer (2026-12-14, on #6449): B.** A carried Egg is lost like
any other item on a team collapse, on the condition that there is always a
way to get a new Egg afterwards.

**As built (EG-9, #6575, 2026-12-15).**

- **The cut.** `applyCollapseItemLoss` (`expedition-settlement.ts`) cuts
  the Egg's row like any other. A row of one is cut to nothing at any
  `collapseItemLossPct` above 0, so the Egg always goes, and it counts in
  "Lost N carried item(s)". The function also returns `eggLost`, which
  `returnToHub` copies to the results as `eggLost`. The results dialog then
  adds its own line, "🥚 Lost your Egg" (`story.results.egg-lost`), under
  the count. An SOS that expires or is given up is the same collapse put
  off: `SaveService.settleFrozenCollapse` makes the same cut, so the Egg
  never reaches storage (`collapse-settlement.spec.ts`).
- **The record.** Nothing new is written at the collapse. `eggRecordOf`
  already reads a waiting Egg whose record says `bag`, with no `egg` item
  carried, as lost, and leaves it out. The next egg write stores that.
- **The rescue.** A run frozen for an SOS never reaches the cut. Its
  parked bag still holds the `egg` row, which counts as carried, so the
  Egg keeps its steps and arrival time while it waits, and comes home with
  the rescued team (`egg-records.spec.ts`, `egg.service.spec.ts`).
- **A new Egg afterwards** (the owner's condition). A lost Egg leaves no
  waiting record, so the one-Egg rule (§3.4) does not hold a place for it,
  and the next Egg notice the player turns in pays out (`EggService.receive`,
  "takes a new Egg once the last one was lost to a collapse"). That notice
  is the daily board's "???" (§3.1): every day's board is 8 to 12 new
  daily notices, each an Egg at `EGG_BOARD_CHANCE` (8%), at any rating.
  Over the 365 boards from 2026-12-15, 308 notices on 210 days carry an
  Egg, and no stretch goes longer than 8 days without one. 33 of them are
  1★, in the first dungeons. No other source is needed. From 2027-01-04 the
  board is up to 8 jobs in dungeons the team has reached (doc 05 §2), at the
  same 8% each.
- **A trap that scatters the bag** (the Trip trap) is the same rule: an
  Egg on the floor is an item on the floor. Picked up again, it is carried
  and walked. Left there, it is lost when the run ends, and the record
  reads it as lost.

## §3 Where eggs come from

### 3.1 The notice

- **A daily board notice's "???" reward** (EoS's mission reward). Chosen by
  the notice's id, in a pure `boardEgg(mission)` in pmd-contracts (EG-1),
  shaped like `boardTreasure` (`shared/lib/items/board-treasure.ts`): a
  hash of `board-egg:<mission id>` against `EGG_BOARD_CHANCE`. Both live
  in pmd-contracts because api-time re-runs the rule (§2.1), so the chance
  is not a `BALANCE` number: the client and the server must agree on it. Every player
  sees the same notice carry the same "???", and the grant id is fixed
  (`mission:<id>:egg`), so a second turn-in cannot pay twice.
- **Any rating** (decided). The first plan limited eggs to 5★ notices, but
  no source limits EoS's "???" to a rank, so this plan does not.
- **The chance**: `EGG_BOARD_CHANCE = 0.08` in pmd-contracts (owner,
  2026-12-26; 5% before). Every notice that carried an Egg at 5% still does,
  so api-time takes the change first: a server at 8% accepts an older
  client's Eggs, and a server at 5% would refuse some of a newer one's.
- **Daily notices only.** Story jobs and player rescues keep their own
  rewards.
- **One "???" per notice.** EX-3 also plans the type Dusts for the "???"
  slot (doc 88 §5). When `boardEgg` picks a notice, its "???" is the Egg,
  and EX-3's Dust rule reads the others. `boardTreasure` is a separate extra.
- **What the board says.** "???" in the reward column, with the accessible
  name "Mystery reward". The turn-in receipt says, in words: "You received
  an Egg! Carry it through a dungeon to help it hatch."

### 3.2 The species

- **From the mission's floor** (EoS). The candidates are the species on the
  spawn table of the notice's `dungeonId` at its `targetFloor`
  (`DungeonSpawnTablesService`), each walked back to its **base form**
  (`eggMoveBaseSpecies`: a Pikachu floor gives Pichu, a Golbat floor gives
  Zubat). Whether the dungeon lets you recruit does not matter.
- **Left out:** legendaries and mythicals (`isLegendarySpecies`; the spawn
  tables already leave them out), and Kecleon (EoS recruits it in its own
  way). A **species newer than EoS** (National Dex past 493, or a regional
  form) is a candidate only when it has at least one egg move in the
  owner's list (§5.1), which is the owner's rule.
- **Which one:** uniform over the candidates, drawn from the notice's id
  (`hash32(hashString('egg-species:' + missionId))`), never the gameplay
  RNG stream. Every player on that notice gets the same species, as every
  EoS player who took that job would.
- **Fixed at turn-in** (EoS: "when the mission is completed") and written to
  the Egg's record (§8), so a later spawn-table change does not touch an
  Egg already held.
- **A floor with no candidate** (decided): that notice carries no Egg.
  `boardEgg` alone cannot see the tables, so the board asks
  `eggSpeciesFor(mission)` too before showing an Egg's "???".

### 3.3 The gender

Odd `targetFloor` gives a male and even gives a female, where the species
has both. A species with one gender, or none, keeps its own.

### 3.4 One Egg at a time, in the bag or the Eggs tab

- **A player holds at most one waiting Egg** (EoS), either in the bag or in
  the Eggs tab of Kangaskhan's storage.
- **In the bag** (owner): the Egg is an item, `egg`, one bag slot, qty 1,
  so it can be carried into a dungeon and walked. A new Egg arrives in the
  bag; with the bag full it goes to the Eggs tab, and the receipt says so.
- **In storage, its own tab** (owner): Kangaskhan's storage dialog gains a
  third tab, **Eggs**, beside Bag and Storage. The Egg is never in the
  Storage tab's item list, never counts against storage's slots, and moves
  only between the bag and the Eggs tab (**Take along**, **Leave here**).
  With no Egg the tab says "No Egg is waiting here."
- **A second Egg** (decided). A player holding an Egg sees an Egg notice's
  reward as "???" with the note "You can carry only one Egg." Turning it
  in pays its money and rank points and no Egg. The board is honest about
  it before the job is taken rather than after.
- **Co-op.** Each player turns a notice in for themselves, so each one who
  holds no Egg gets their own.

### 3.5 Not in this plan

- **Spinda's Café drinks.** EoS's café Eggs need a Juice Bar (make a drink
  from an item, a small chance of an "event": a recruit, a dungeon or an
  Egg). Our café got a Juice Bar after this plan was written, and it has no
  such events. If the owner wants café Eggs, the list is the source's café
  list, and that is a ticket of its own.
- Eggs from raids, the Colosseum, story scenes or the market.

### 3.6 As built (EG-4, #6570, 2026-12-15)

- **The rule** is `features/town/lib/eggs/board-egg.ts`. `eggCandidates`
  reads the spawn table of the notice's `dungeonId`, keeps the entries
  whose floor band holds `targetFloor`, walks each back with
  `eggMoveBaseSpecies` and keeps it when `canHatchFromEgg` (no legendary or
  mythical, no Kecleon, a species past Dex 493 or a regional forme only with
  `eggMovesFor` nonempty), deduplicated and sorted by name, so a reordered
  table draws the same Egg. `eggSpeciesFor` picks from them by
  `hash32(hashString('egg-species:' + id))`, `eggGenderFor` is the floor's
  parity, and `noticeEgg` is `boardEgg` and a species together: the
  `NewEgg` that `EggService.receive` takes, under `eggGrantId`
  (`mission:<id>:egg`).
- **The board** reads the tables (`DungeonSpawnTablesService`, a lazy
  chunk) and whether an Egg is waiting only when a notice `boardEgg` picks is
  on it. Such a row shows "???" (`aria-hidden`) with "Mystery reward" for a
  screen reader, and "You can carry only one Egg." while one is held.
- **The turn-in** names the Egg before the server is told or anything is
  paid. A table that cannot be loaded stops it there with a line asking for
  a retry, so the Egg is never dropped. `MissionPayoutService.pay` hands it
  over with `receive` before the pay-once status flip, beside the keyed
  reward items. The receipt adds one sentence: in the bag, in the Eggs tab
  because the bag was full, or none because one is already held. A
  duplicate (a reload between the two writes) says nothing more.
- **`BALANCE.eggs`** gains `boardChance` (a mirror of `EGG_BOARD_CHANCE`,
  held equal by `board-egg.spec.ts`; the contract's number decides),
  `hatchLevel` (1) and `itemChance` (0.5) for EG-6.
- **Rescue gifts.** `shared/lib/items/rescue-gift.ts`'s `isRescueGiftItem`
  is the contract's list without the Egg, and every app caller uses it
  (`rescue-gift.spec.ts` fails one that reads the contract's list
  directly). The contract's list itself still names `egg` (§13).

## §4 What hatches

- **The species and gender fixed at turn-in** (§3.2, §3.3).
- **Level 1** (EoS) (decided). `BALANCE.eggs.hatchLevel: 1`, not
  `BALANCE.starterLevel`: a hatch is not a new save's start. The first plan
  hatched at level 5, but the owner's answer asks for EoS, and EoS's
  hatchlings start at level 1.
- **Moves:** its level-1 moves (`getDefaultMoveset`, its modern level-up list since #6785), then
  egg moves in the empty slots (§5).
- **Coat:** the game's existing rule for a new recruit, seeded from the
  Egg's id with `mixSeed`. No shiny roll of its own.
- **How it joins:** the roster, not the party. For a signed-in player
  through the register's `egg` mint (§2.1). For a guest, the local add a
  guest's recruit uses. The unlock ledger records it like any new Pokémon.
- **The hatch dialog:** the Egg wobbles and cracks (a still frame under
  reduced motion), then the Pokémon's portrait (`loadSpeciesPortraitUrl`),
  its name and gender in words, a line naming each egg move and, with an
  item, "It came with a Thundershard. It helps only this Pichu." One
  button, `libGameBtn`, inside `PmdDialogFrameComponent`; keyboard, pad and
  touch alike; text in `public/i18n` (en, es, ja).

**As built (EG-6, #6572, 2026-12-15).**

- **The rules** are `features/town/lib/eggs/egg-hatch.ts`, every draw a
  stream of its own off `eggSeed(egg id)`: `hatchMoves` (the level-1 moves
  from `getDefaultMoveset(species, 1)`, then every empty slot a different
  egg move from `eggMovesFor`, or one in the last slot for a Pokémon with
  four), `hatchItem` (§6), `hatchShiny` (`BALANCE.shinySpawnChance`, the
  recruit's coat) and `hatchRosterId`, one roster id per Egg. The due check
  is `eggReady` (`egg-state.ts`): the steps, and a trusted instant past
  `eggHatchDueAt`; an untrusted clock is never due.
- **The hatch** is `EggHatchService.hatch` (`features/town/services/`). It
  hatches only an Egg in the town bag or the Eggs tab (one in a parked
  run's bag is with that team). It refuses at the roster cap and keeps the
  Egg. For a signed-in player it asks `RegistryService.mintEgg` first
  (`POST /pmd/registry/egg`). The row's uuid is the roster id and its coat is
  the one shown. A 409 or no answer keeps the Egg ("try again soon"), never
  queued, because the coat is the register's to roll. A 400 or 404 (a
  guest turned the notice in) hatches it unregistered, as a guest's. It
  writes the roster first (in storage, level 1, the Egg's gender), then the
  record (`EggService.markHatched`: dropped without an item, kept as the
  binding with one), then takes the `egg` item out of the bag. A cut-off
  hatch retried lands on the same roster entry.
- **Behavior (decided): the save's roster origin is `egg`, behind a
  switch.** The save contract's `origin` is a closed enum, and api-time
  refuses a whole blob with a value it has not heard of, so `egg` was added
  to it (pmd-contracts' `PmdRosterEntrySchema`) and the client writes it
  only through `hatchlingRosterOrigin()` (`shared/lib/roster/`), which says
  `egg` while `BALANCE.eggs.saveOriginEgg` is on and `unfiled` while it is
  off. It shipped off and was turned on 2026-12-25, once the live api-time
  carried that contract (the same deploy order as `BALANCE.worldCafe`). A
  register `egg` row coming back to a device that did not send it
  (`rosterOriginFor`) is filed the same way. Hatchlings saved `unfiled`
  before then stay `unfiled`: nothing migrates them (§5.4 says which are
  still known). The register's row has
  said `egg` all along. The Box's origin filter does not list `egg`, as it
  does not list `pond`, `vault` or `gift`; a hatchling's origin line reads
  `story.register.origin.egg`.
- **The egg item.** Drawn at the hatch and bound in the record. It is handed
  over through `ItemGrantService` under `<egg id>:item` once the item has a
  registry row (`itemGiven` marks it), at the hatch or at a later hub
  entry (`deliverOwedItems`). An egg item gets its row, under
  `exclusiveItemId(name)` (`thundershard`, `fallen_star`), when its effect
  kind is wired (`EXCLUSIVE_ROW_KINDS`): fourteen have one (EX-1, EX-6c and
  EX-4c), and Mantyke's Heal Dew comes with EX-6d (§6, "As built (EG-7 part
  2)"). Until then
  the dialog says the item will reach the bag once it can be used.
- **Where the player meets it.** Back in the square with a ready Egg, one
  notice a session per Egg (`noticeIfReady`, `ScreenNoticeService`) says it
  is about to hatch, at Kangaskhan Storage. The Eggs tab's row and the bag
  tab's Egg tile get **Hatch** (first, the tile's F / Y move) once it is
  ready. `EggHatchDialogComponent` wobbles a drawn Egg (a still frame under
  reduced motion) while the hatch is written, then says everything in
  words: species, gender and level, each egg move, the item, where it went,
  or why it waits.
- **The wiki** has an Eggs entry, and the relearner's note no longer says
  Explorers of Sky has no egg moves.

**As built (EG-8, #6574, 2026-12-16).**

- **The art** is one Egg drawn at three sizes, staged under
  `docs/art/eggs/cdn/` until it is published (`docs/art/eggs/README.md`,
  which records the PixelLab runs, the palette and the previews in the
  game). The keys are `EGG_ART` (`shared/config/egg-art.config.ts`): the
  16 px item icon `item/Egg_Spotted.None.png`, the Eggs tab's 24 px
  `feature/eggs/v1/egg.png`, and the hatch strip
  `feature/eggs/v1/hatch.png`, eight 32×40 frames (`EGG_HATCH_FRAMES`).
  `scripts/egg-art/draw-eggs.mjs` draws all three.
- **The hatch dialog** wobbles frames 0 to 3 while the hatch is written (at
  least a second) and plays the crack, frames 4 to 6, only once the Egg has
  hatched, so an Egg the hatch refuses is shown whole (decided: the drawn
  stand-in cracked every Egg). Under reduced motion it holds frame 7, the
  cracked still, and a refusal shows frame 0.
- **Fallbacks**, so the code ships before the files: the item icon is first
  in `itemIconChain` with PMDO's `Egg.None` behind it, the Eggs tab falls
  back to the item icon, and the dialog to its drawn Egg. The Eggs tab's
  item icon had no size of its own (its host is a size container), so the
  tab drew no Egg at all before this; it now fills the 48 px box.
- **Published** (2026-12-19): the three files are on the CDN with their
  attribution rows, and the Egg's registry `texture` is `Egg_Spotted.None`,
  so the bag and the dungeon floor draw the same icon and nothing of PMDO's
  `Egg.None` is left. The Eggs tab and the hatch dialog keep their
  fallbacks for a file that fails to load.

## §5 Egg moves

### 5.1 The list

- **One table, `EGG_MOVE_POOL`** (EG-1), generated by
  `scripts/generate-egg-move-data.ts` (`pnpm run generate:egg-moves`) into
  a committed `shared/lib/pokemon-data/egg-moves.generated.ts`. Each row
  holds two lists, and no move is on both:
  - **`hatch`, what an Egg can hatch with.** For EoS species (National Dex
    1 to 493) it is ShinxHijinx's EoS list (§1,
    `docs/faq/eos-egg-moves.csv`, not committed). For newer species and
    regional forms it is the owner's committed list (§1,
    `docs/audit/egg-move-list-source.txt`); its rows for species EoS has
    (201 of its 361) are not read.
  - **`taught`, the main series' egg moves `hatch` lacks** (owner,
    2026-12-25: the main series' egg moves come back, after players missed
    Eevee's Double Kick). Every move a base form has as an egg move in any
    generation `@pkmn/dex` carries.
    `pnpm run generate:egg-moves -- --mainline` rebuilds this half alone and
    needs no CSV.
  - The generator spells names the game's way (GrassWhistle → Grass
    Whistle, Faint Attack → Feint Attack, Hi Jump Kick → High Jump Kick)
    and fails on a name it cannot match to the move data, so a typo never
    becomes a silent gap. A real move the game's dex does not carry (Burn
    Up, `Unobtainable` in Gen 9 data, on Tepig's list) is left out, and the
    table's header names it.
  - The table holds 434 species: 353 hatch with 2,888 moves, and 1,432 more
    moves are only taught. A species with no egg moves in either game
    (Magikarp, Ditto, the legendaries) has no row.
- **Two reads of it** (`features/dungeon/lib/progression/move-learn.ts`):
  - `eggMovesFor`: both lists. The relearner's egg page and the wiki.
  - `hatchEggMovesFor`: `hatch` alone. The hatch, and the rule for which
    newer species an Egg can hold (§3.2). So the taught list changes no
    Egg: neither the species in it nor the moves it hatches with.
  - Both keep two rules: the base form's list (`eggMoveBaseSpecies`) and
    only moves the engine implements (`filterImplementedMoves`).

### 5.2 How many

- **Every empty slot** is filled with a different random egg move
  (decided: the sources say the slots "can" be filled, and give no chance).
  A Pichu knowing Thunder Shock and Charm at level 1 hatches with two egg
  moves.
- **Four level-1 moves:** one egg move takes the last slot (decided; the
  sources cap it at one and say no more).
- **Drawn from the Egg's id** with `mixSeed(seed, EGG_MOVE_DRAW)`, never the
  gameplay stream. Picked at the hatch, then stored in the roster entry's
  `moves`. The server mirrors moves and never authors them
  (`RegisterMirrorSchema`), so the pick stays client-side.
- **The flag.** With `BALANCE.eggMovesEnabled` false, the hatchling knows
  only its level-1 moves, the same switch as the relearner's egg page.

### 5.3 The starters

EoS gives each gender- or partner-locked starter a preset egg move (the
sheet lists Vulpix: Faint Attack, Meowth: Hypnosis, Eevee: Flail and eight
more). That is a starter rule, not a hatch rule, and this plan does not
touch the starter. It is in §13 as a separate item.

### 5.4 Relearning

EoS never gives back a forgotten egg move. The game's Guild Grounds
relearner sells them (doc 30 §1.5), both lists of §5.1, at two prices
(owner, 2026-12-25): 15,000 Poké (`BALANCE.eggMoveCost`), and 2,000
(`BALANCE.eggMoveHatchedCost`) for a Pokémon the player hatched from an Egg.
The page's row and the stock's hint say the lower price before anything is
bought.

**Who counts as hatched** is `hatchedHere` (`features/town/lib/eggs/`):
roster origin `egg` (§4). A hatchling from before that origin was switched
on was saved `unfiled`, as board recruits and old saves' Pokémon are. Two
marks in the save still prove one: a roster id only the hatch makes
(`hatchRosterId`, a guest's or one the register never minted), and an Egg's
record binding its egg item to that id (§6). A registered one that brought
no egg item has neither, so it pays the full price; only the register's own
row says `egg`. A traded Pokémon has origin `vault` and pays the full price,
its hatcher's included once withdrawn.

## §6 The egg item

- **Who can bring one:** the 15 babies with an egg item in the source table
  (Pichu, Cleffa, Igglybuff, Togepi, Tyrogue, Smoochum, Elekid, Magby,
  Azurill, Wynaut, Bonsly, Mime Jr., Happiny, Riolu, Mantyke; checked
  against `eos-exclusive-items.generated.ts`, ROM ids 456 to 470).
  **Never a female of a species with both genders** (EoS). So a female
  Pichu never brings a Thundershard. Smoochum and Happiny, female-only,
  can.
- **The chance** (owner, 2026-12-13: a random chance, not always). An
  eligible hatchling brings its item when a draw from the Egg's id,
  `mixSeed(seed, EGG_ITEM_DRAW)`, falls under `BALANCE.eggs.itemChance`
  (decided, tunable: **0.5**, since no source gives EoS's number). The draw
  is made once, at the hatch, so reopening the dialog or reloading cannot
  reroll it. With the female rule, a two-gender baby brings its item about
  a quarter of the time.
- **How it travels** (decided). An ordinary stack in the bag or storage
  (`thundershard`, qty 1), so every item site EX-1 builds for the
  `exclusive` category handles it unchanged. The **binding** lives in the
  Egg's record after the hatch: `{ rosterId, itemId }`.
- **Who it helps.** EX-1's bag hook adds one test for group `egg`: the item
  helps a team member only when a record binds that item to that member's
  roster id **and** the member's species is in the item's `appliesTo`
  (the baby only, so it stops helping when the Pokémon evolves, as in EoS).
  A Pichu recruited in a dungeon is not helped by a hatched Pichu's
  Thundershard. The item stays a valid input for Croagunk's any-five swap
  (EX-2).
- **Released or traded away.** The binding names a roster id the save no
  longer has, so it helps nobody. Exclusive items stay off the market
  (doc 88 §9 Q5).
- **Co-op.** EX-1's party name set carries an egg item with its roster id,
  `{ item, rosterId }`, through a `parse*` validator, so a guest's hatched
  Pichu is helped on the host's simulation and nobody else's Pichu is.
- **Effects.** Five have effect kinds the engine already has (`maxHpBoost`
  for Elekid, Magby, Azurill and Bonsly; `ppSaver` for Pichu) and can be
  built with EX-1. Five use `boxDropUp` (Cleffa, Igglybuff, Wynaut,
  Happiny, Riolu), built with EX-4c. Three use `typeMatchupUp` (Tyrogue,
  Smoochum, Mime Jr.) and one `thrownBounce` (Togepi), built with EX-6c. One
  uses `regenScale` (Mantyke) and waits on EX-6d. Each lowers `EXCLUSIVE_ITEMS_NOT_BUILT`
  as it lands.

**As built (EG-7 part 1, #6573, 2026-12-16).** EX-1 has not landed: no
registry row carries `exclusive` and `EXCLUSIVE_EFFECT_KINDS_WIRED` is
empty. So this part builds what the egg items need from EG-7 itself, for
EX-1's hook to call, and no row yet; `EXCLUSIVE_ITEMS_NOT_BUILT` stays 910.

- `exclusiveItemId` moved from the town's `egg-hatch.ts` to
  `shared/config/exclusive-items/exclusive-item-id.ts`, beside
  `EXCLUSIVE_ITEMS_BY_ID` (every source item by its bag id, the Egg not
  among them) and `eggItemSourceRow`.
- `shared/lib/items/egg-item-binding.ts`, pure:
  - `exclusiveBagEntries(bag, bindings, team)` builds a player's exclusive
    set. A non-egg exclusive item is one `{ item }`; an egg item is one
    `{ item, rosterId }` per binding to a Pokémon on the team, and nothing
    when it binds none.
  - `eggItemHelps(item, member, ownerSet)` is the group `egg` test: the
    owner's set binds the item to the member's roster id, and the member's
    species is in `appliesTo`.
- `shared/lib/items/exclusive-bag-set.ts` holds the wire shape and its
  bound (`MAX_EXCLUSIVE_BAG_ENTRIES`, 128). `parseExclusiveBagSet` in
  `multiplayer/lib/parse.ts` reads it: labels and the bound, refused whole
  on a malformed entry. It does not check names against the source table,
  as `CombatSheet.heldItem` does not: the table is 213 KB and would land in
  the party's chunk, and an unknown name helps nobody.
- `CARRIED_EGG` gains `itemBindings()`, which `EggService` answers from the
  hatched Eggs' records, so the dungeon reaches the bindings without
  importing the town.

Behavior (decided):

- **One copy serves every bound Pokémon.** Two hatched Pichus, each bound
  to a Thundershard, are both helped by one Thundershard in the bag, as one
  copy of any exclusive item helps every compatible member (doc 88 §3).
- **The test reads the member's own player's set, never the party's
  union.** Roster ids are unique only within one save: a guest's hatchling
  id comes from its Egg's id (`hatchRosterId`), and a shared notice gives
  two players the same Egg id. So another player's binding never reaches
  this member.
- **The owner's own bag must hold the item.** The binding is in the owner's
  save, so only the owner can name it; a copy in another player's bag
  helps the owner's Pokémon only if the owner carries one too.
- **A member with no roster id** (an escort client) is never helped by an
  egg item.

**As built (EG-7 part 2, 2026-12-21).** EX-1 landed the rest of what part
1 waited on, so this part checks it end to end and writes nothing new in
the engine:

- **The bag hook** (EX-1b, `exclusive-bag-hook.ts`) asks
  `exclusiveItemHelpsMember` (`exclusive-team-helps.ts`), which is
  `eggItemHelps` for group `egg`. `TurnEngine.syncExclusiveGrants` builds
  the player's own set with `exclusiveBagEntries` from
  `CARRIED_EGG.itemBindings()`, and the hub menu's bag builds the same set
  for its "works from the bag" marker.
- **The party channel** (EX-1e, doc 88 §3 "As built (EX-1e)") sends the set
  as `exSet`, read through `parseExclusiveSetMessage`.
  `exclusiveSetFor(own, others)` keeps a peer's egg entries out, so a
  peer's binding never reaches a Pokémon of this save.
- **The rows.** An exclusive item gets its registry row when its effect
  kind is wired (`EXCLUSIVE_ROW_KINDS`, `exclusive-item-defs.ts`). Fourteen
  egg items have one, and a hatch hands those over at once:
  - Yellow Jewel, Red Jewel, Blue Jewel and Guard Sand (`maxHpBoost`, EX-1b)
    and Thundershard (`ppSaver`, EX-1d);
  - Heroic Medal, Chic Shard and Purple Jewel (`typeMatchupUp`) and Egg Shard
    (`thrownBounce`), since EX-6c (2026-12-22);
  - Fallen Star, Fluff Dust, Laugh Dust, White Jewel and Brave Dust
    (`boxDropUp`), since EX-4c (2026-12-22).

  Only Mantyke's Heal Dew (`regenScale`) has no row. It stays in
  `EXCLUSIVE_ITEMS_NOT_BUILT` and waits in its Egg's record
  (`deliverOwedItems`, §4) for EX-6d (#7096).
- **Verified.** `features/dungeon/lib/exclusive/egg-items.spec.ts` sweeps
  every egg item with a built row through the hook. Each one helps the
  Pokémon it hatched with while that Pokémon is still the baby, and
  nobody else: not a recruited Pokémon of the same species, not the same
  roster id once evolved, not an escort, and not this save's Pokémon when
  the binding is in a peer's set. Its set also crosses JSON and
  `parseExclusiveSetMessage` unchanged and gives the same grants read back.
  An item EX-4 or EX-6 builds joins that sweep with nothing added.
  Thundershard is `verified` in the real turn engine
  (`exclusive-weather-pp-kinds.verified.spec.ts`): a Tackle costs no PP for
  its bound Pichu, and one PP for an unbound Pichu, a Pichu bound to
  another, or the bound one evolved into Pikachu. Yellow Jewel was verified
  by EX-1b.

## §7 The Marine Cache (doc 88 §11.2)

**No change** (decided). It stays an any-five swap. Phione is mythical, so
§3.2 leaves it out of every Egg, and Serebii's "held by hatched Phione" has
nothing to apply to.

## §8 The save and the contracts

**A save-schema version bump will be required.** Nothing is written here;
EG-3 writes it.

- **In the bag, an item `egg`** (one bag slot, qty 1, cannot be sold,
  traded, sent by Post Vault or listed).
- **In storage, the Eggs tab** (§3.4) reads the same record with a place
  of `storage`. The Egg is not a row in storage's item list.
- **Its details, one `eggs` record on `pmdTownRecords`**, read through a
  tolerant `eggRecordOf`:

  | Field | Meaning |
  |---|---|
  | `id` | the grant id, `mission:<id>:egg` |
  | `species`, `gender`, `floor` | fixed at turn-in (§3) |
  | `receivedAt` | the server instant it arrived (ms), or null until the clock is trusted |
  | `place` | `bag` or `storage` while it waits |
  | `steps` | dungeon steps walked in the bag, up to `hatchSteps` |
  | `state` | `waiting` or `hatched` |
  | `rosterId`, `itemId`, `hatchedAt` | written at the hatch; `itemId` null without an item |

  A hatched record without an item is dropped once its roster entry has
  landed. One with an item is kept, as the binding (§6). The bag's `egg`
  stack and a waiting record with `place: 'bag'` must agree; `eggRecordOf`
  treats a bag Egg's record with no `egg` item in the bag as lost (a
  collapse, Q1's answer B, §2.4) and an `egg` item with no record as nothing.
- **Why there.** `pmdTownRecords` already syncs (`townRecords`, declared
  `z.unknown()` in pmd-contracts), so Eggs travel with a cloud save with no
  change to the save's contract. A new top-level property moves the
  schema's hash, so it needs a version bump with one identity strategy and
  `pnpm run generate:save-schema-fixture`. No new collection: RxDB's free
  tier caps open collections at 13, the game opens 15, and doc 74 is
  folding them down.
- **pmd-contracts** (EG-1, `eggs.ts`): `boardEgg` with
  `EGG_BOARD_CHANCE` (§3.1), `eggHatchDueAt` with `EGG_HATCH_SLACK_MINUTES`
  (§2.1; `hatchSteps` is the app's), and `egg` in `RegisterOriginSchema`. api-time's register then needs the new origin
  (EG-2).

**As built (EG-3, #6569, 2026-12-14).** The item is `EGG_ITEM_ID` in
`item-registry.ts`, category `egg` (its own, so every category table had to
decide it: trade `never`, bag sort last) and effect `egg` (using it says it
is walked). `sellPrice: 0` keeps it off the green counter; Kecleon's carpet
and Swalot refuse it by `isEggItem`. The record is `{ v: 1, eggs }`, schema
v10, read by `eggRecordOf(raw, eggCarried)` in
`shared/lib/records/egg-records.ts`, where "carried" is an `egg` row in the
bag or in a parked run's bag, the bag a run took with it. The reader never
writes; a lost Egg leaves the save at the next egg write. `EggService`
(`features/town/services/egg.service.ts`) orders each pair of writes so a
write cut off halfway reads as the Egg where it really is: `receive`,
`stampArrival`, `takeAlong` and `leaveHere` for EG-4 and EG-5. The dungeon
reaches it through `CARRIED_EGG` (`core/services/town-ledger/carried-egg.ts`:
`walking`, `addSteps`). `BALANCE.eggs.hatchSteps` holds the 250. EG-3 left
three doors treating the Egg as any item; EG-5 closed them (below). A fourth
was #6570's (EG-4), before its grant gives anyone an Egg: pmd-contracts'
generated `RESCUE_GIFT_ITEM_IDS` lists every registry item but Poké, so
`isRescueGiftItemId('egg')` is true and a rescue thank-you could hand an Egg
over. EG-4 closed it in the app (§3.6): every rescue gift check goes through
`isRescueGiftItem` and leaves the Egg out.

**As built (EG-5, #6571, 2026-12-15).**

- **The walk.** `EggWalk` (`features/dungeon/lib/egg-walk/egg-walk.ts`)
  counts the leader's landed steps through `DungeonPlayer.onStepCounted`,
  which fires right after `onStepLanded` (that hook is the click walk's).
  A step counts only while the run's bag holds an `egg` row, and the count
  stops at the goal. The scene writes it through `CARRIED_EGG.addSteps`
  when the floor changes (`performFloorAdvance`), when the run ends (in
  `returnToHub`, before the bag goes home) and when the scene shuts down (a
  Rest, a teardown). The step that reaches 250 logs `dungeon.log.egg.moved`,
  once.
- **The doors.** Every way into storage sends the Egg to the Eggs tab (its
  record's `place: 'storage'`) and writes no storage row. That covers
  `bankToStorage`, `storeGranted` and a run coming home to a full bag
  (`returnLootToBag`). A single deposit and "Deposit whole bag" leave it in
  the bag. `getStorage` hides a stray `egg` row from every list and limit.
  In a dungeon, Give and Throw refuse the Egg, and so does the full-bag
  swap. Each refusal logs `dungeon.log.egg.kept`.
- **The Eggs tab.** It is the third tab of Kangaskhan's storage dialog,
  with a count on the tab while an Egg waits there. The home chest has no
  Eggs tab. The Egg's row shows its state in words (`eggStateLines`,
  `features/town/lib/eggs/egg-state.ts`), the line "Steps only count in
  your bag." and **Take along**. A bag with no free slot gets the
  make-room panel once. In the Bag tab the Egg is a tile whose state is its
  line, and whose one move is **Leave here**.
- **Behavior (decided).** The row shows the steps line and the day line
  until both halves are met, then the single line "Ready to hatch!".
  "Ready to hatch!" ships before EG-6's Hatch button. Two doors were left
  open: a trap that scatters the bag (the Trip trap) can still put the Egg
  on the floor, and the collapse cut can still take it. Q1's answer B keeps
  both as they are (§2.4, EG-9).

## §9 What the player sees

- **The bag row:** "Egg", with its state in words: "Walked 120 of 250
  steps", "Can hatch from Tuesday, 8:00 AM" (the due roll, in the
  player's own time zone), "Waiting to hear the time", "Ready to hatch!".
  A bar may sit
  beside the words, never instead of them.
- **Kangaskhan's Eggs tab:** the same row, with "Steps only count in your
  bag." and **Take along**. The bag tab's Egg row has **Leave here**.
- **In a dungeon:** nothing per step. One log line when the count reaches
  250 ("Your Egg moved!").
- **The board, the receipt, the toast and the hatch dialog:** §3.1, §3.4,
  §2.3 and §4.
- **A bound egg item's bag row** names its Pokémon ("Pichu's"), beside
  doc 88 §6's "works from the bag" marker.
- **The wiki** gains an Eggs entry: where they come from, the day roll and
  the 250 steps, one at a time, the Eggs tab, level 1 and egg moves, the
  egg items and their chance.
- **Accessibility.** The Eggs tab is a tab of the existing
  `PmdTabStripComponent` (Angular Aria), so arrows, Tab, the pad and touch
  reach it as they reach Bag and Storage; every state is words, never color
  or a bar alone.

## §10 Fidelity, in one list

What EoS sets and this plan follows: "???" mission rewards; the species
from the mission floor's base forms; floor parity for gender; no legendary;
one Egg at a time; level 1; random egg moves in the empty slots, at most
one with four level-1 moves; EoS's own egg-move lists; the 15 egg items,
babies only, never a female of a two-gender species.

What the owner set: the hatch rule (the first daily roll after about a
day, with slack, and 250 steps in the bag), the Egg carried in the bag and
kept in a storage tab of its own, the egg item by a random chance, and
newer species with egg moves.

What this plan decided where the sources stop: the hour of slack, the
step's definition, the hatch waiting for town, no rank limit and a 5%
placeholder notice chance, a 50% placeholder item chance, the second-Egg
note, every empty slot filled, one list for the hatch and the relearner,
the record's shape. The one it left to the owner, a carried Egg on a collapse,
the owner answered: lost like any item (§12 Q1).

## §11 Tickets

Approved by the owner 2026-12-13. Filed 2026-12-14 by fleet job 9581 as
children of EX-8 (#6449), keyed EG-1 to EG-9, as #6567 to #6575.

| Id | Ticket | Depends on |
|---|---|---|
| EG-1 (#6567) | Data and contracts: save both egg-move sources under `docs/faq/` (README rows), `scripts/generate-egg-move-data.ts` → `egg-moves.generated.ts`, `eggMovesFor` reads it (fix its comment); pmd-contracts `boardEgg`, `eggHatchDueAt` and its slack, `egg` in `RegisterOriginSchema` | approval (given) |
| EG-2 (#6568) | api-time: the register's `egg` mint (claim exists, `boardEgg` true, the server time past `eggHatchDueAt` of the claim's, one per Egg id) | EG-1 |
| EG-3 (#6569) | The save: the `egg` item (no sale, trade or listing), `eggs` on `pmdTownRecords` (version bump, identity strategy, fixture), `eggRecordOf`, an egg service in `features/town`, the narrow token the dungeon reaches it through (dungeon comes before town in `FEATURE_ORDER`) | EG-1 |
| EG-4 (#6570) | The source: `eggSpeciesFor` (floor table, base forms, the exclusions, the owner's newer-species rule), gender by floor, the board's "???" and one-Egg note, the turn-in grant (bag, or the Eggs tab when the bag is full) and receipt, `BALANCE.eggs` | EG-3 |
| EG-5 (#6571) | The walk and where the Egg waits: the step count from `onStepLanded` with the Egg in the bag, written at floor change and run end; the storage dialog's Eggs tab with Take along and Leave here; the bag row; the "Your Egg moved!" line | EG-3 |
| EG-6 (#6572) | The hatch: the due check (trusted `eggHatchDueAt` and steps), the toast and Hatch action in town, the roster cap, level 1, level-1 moves, egg moves, coat, the item draw (`itemChance`, the female rule), the register mint or a guest's local add, the dialog, i18n, the wiki entry; unit specs and one e2e journey on a pinned `ServerClock` | EG-2, EG-4, EG-5 |
| EG-7 (#6573) | The egg items: EX-1's bag hook reads bindings, the co-op `{ item, rosterId }` set, then the 15 rows as their kinds are wired (five with EX-1, five after EX-4, five after EX-6) | EG-6, EX-1 |
| EG-8 (#6574) | Art: an egg item icon, the Eggs tab's Egg, the wobble and crack frames (EX-7's lane) | in parallel |
| EG-9 (#6575) | The Egg on a team collapse, as the owner answers §12 Q1 | EG-5, the owner's Q1 |

## §12 Questions for the owner

| # | Question | Options | Recommended | Answer |
|---|---|---|---|---|
| Q1 | A carried Egg when the team collapses (§2.4) | A. Kept: sent to the Eggs tab with its steps and arrival time. B. Lost, like any item (today's cut takes a lone one) | **A**: one Egg at a time and a rare source make a loss feel like a bug, and the walk is already the cost | **B: lost like any other item, provided a new Egg can always be had afterwards** (owner, 2026-12-14). Built by EG-9 (§2.4) |
| Q2 | How often a baby brings its egg item (§6). No source gives EoS's chance; a female of a two-gender species never does | Always (when not excluded); a chance | Always | **A random chance, not always** (owner, 2026-12-13); `itemChance` 0.5 to start |
| Q3 | When the day half is met (§2.1) | The first roll after the Egg arrived; the first roll after a full day | — | **The first daily roll after roughly a day, with slack** (owner, 2026-12-13) |
| Q4 | Where a waiting Egg is kept (§3.4) | Only in the bag; only in storage | — | **Both: a storage tab of its own, and the bag, where it is walked** (owner, 2026-12-13) |

## §13 Open items

- #6567 done EG-1, the egg-move data and the pmd-contracts egg rules (§5.1,
  §2.1, §3.1, §8).
- #6568 EG-2, the register's `egg` mint in api-time.
- #6569 done EG-3, the save: the `egg` item and the `eggs` record (§8,
  "As built").
- #6570 done EG-4, where an Egg comes from: the board's "???" and the
  turn-in (§3.6).
- none (proposed as a fleet ticket by job 9985) pmd-contracts'
  `RESCUE_GIFT_ITEM_IDS` still names `egg`, so api-time would accept an Egg
  as a rescue gift from a crafted request. The app never offers one (§3.6),
  and a received Egg with no record is inert (§8). The fix is the generator
  leaving the Egg out, as it leaves Poké, regenerated against the canonical
  origin/main.
- #6571 done EG-5, the walk, the bag row and the Eggs tab (§8, "As built").
- #6575 done A trap that scatters the bag (the Trip trap) can leave a carried
  Egg on the floor, where it is lost at the run's end like a collapsed one.
  Q1's answer B keeps it so (§2.4).
- #6572 done EG-6, the hatch (§4, "As built").
- none (built 2026-12-25) The save's roster origin `egg`:
  `BALANCE.eggs.saveOriginEgg` is on, now that the live api-time accepts it
  (§4, "As built").
- none (the owner's to ask for) A registered hatchling saved `unfiled` that
  brought no egg item pays the full egg-move price (§5.4). The register
  knows it: `GET /pmd/registry?origin=egg` lists the player's hatched rows,
  and the client does not call it yet.
- #6573 done EG-7, the egg items. Part 1 (§6, "As built (EG-7 part 1)"):
  the binding test, the exclusive set and its validator, and the dungeon's
  read of the bindings; the ticket closed with part 1 only. Part 2 (§6,
  "As built (EG-7 part 2)", 2026-12-21, from the 2026-12-19 missed-work
  audit): the hook and the party channel read the bindings (EX-1b, EX-1e),
  the five egg items EX-1's kinds allow are built (Thundershard verified),
  and `egg-items.spec.ts` sweeps every built egg item.
- #7094 done: EG-7's five `boxDropUp` egg items (Fallen Star, Fluff Dust,
  Laugh Dust, White Jewel, Brave Dust), built with EX-4c (doc 88 §8).
- #7096 done: EG-7's five egg items on EX-6's kinds: Heroic Medal, Chic
  Shard and Purple Jewel (`typeMatchupUp`), Egg Shard (`thrownBounce`) and
  Heal Dew (`regenScale`, EX-6d). `egg-items.spec.ts` holds each to the
  binding rule.
- #6574 done EG-8, the art: drawn, wired, published and attributed, and
  the registry `texture` is `Egg_Spotted.None`, so the dungeon floor draws
  it too (§4, "As built (EG-8)"; `docs/art/eggs/README.md`). The rest
  job 10667 proposed (publish, attribution rows, the texture switch) is
  done.
- #6575 done Q1, a carried Egg on a team collapse (§2.4, §12): the owner
  answered B on 2026-12-14, and EG-9 built it.
- #6449 EoS's chance for an egg item, the notices EoS lets carry "???", and
  how often a four-move hatchling gets its egg move: if the owner finds a
  source, it replaces the decided reading in §3.1, §5.2 or §6.
- none (owner's call, outside this plan) EoS gives each locked starter a
  preset egg move (§5.3); the game's starters have none.
- none (owner's call, outside this plan) EoS never relearns an egg move;
  the Guild Grounds relearner sells them (§5.4).
- none (owner's call, outside this plan) Eggs from the Juice Bar at Spinda's
  Café would bring EoS's second Egg source (§3.5).
- none (EG-2 decides it with api-time's code in hand) Whether api-time's
  board claim record keeps the server time EG-2's check needs, or the egg
  mint records its own, and whether the mint can also check the species
  against the floor's table.
