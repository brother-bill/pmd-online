# 87. Daily and weekly seeded runs, and what a leaderboard can trust

<!-- doc-followups-baseline: 8 -->

_Provenance: **a plan, its phases approved by the owner on 2026-12-12**
(written by fleet job 9103 on 2026-12-10, epic #84; the decision is in the
"Owner decision" section below). From a player request on Discord (pulled
2026-12-08): a same-seed **daily** 99-floor run (one attempt, any team) and a
**weekly** one (a curated preset team), each with leaderboards for depth and
speed. The owner froze it on 2026-12-09 ("leaderboards reward cheating until
the server can verify runs: ghosts walking to the deepest floor, edited
saves; revisit with save verification (#5940); a no-leaderboard 'seed of the
day' could come first"). On 2026-12-10 the owner unfroze it for epic #84 with
one condition: **plan first**. The owner's own plan for the seed is "same
seed = same layout and Pokémon, with shinies and items rerolled". Every fact
below was read in the code on 2026-12-10, in this app and in api-time. The
phases in §5 and the picks in §7 were this job's proposal. The owner approved
both on 2026-12-12._

## Owner decision (2026-12-12)

> **Owner:** "we should complete this whole feature (all three phases).
> Sequence it behind #5940, the plausibility check, since leaderboards need
> it: build phase 1 only if it needs nothing from #5940, otherwise start
> when #5940 lands, then phases 2 and 3 in order. File every phase as a
> ticket with an id now."

What that settles:

- **All three phases are approved and will be built.** Phase 4 (replay
  verification, §5.4) stays unplanned, because the owner's decision names
  three phases.
- **Phase 1 needs nothing from #5940, so it starts now.** It makes no
  server call, reads no save signature or plausibility result, and ranks
  nothing (§5.1). Its tickets (SR-1 to SR-3) depend only on each other.
- **Phases 2 and 3 wait for #5940 and run in order.** SR-4, phase 2's
  first ticket, depends on SR-3 and on #5940. Phase 3's tickets depend on
  phase 2's. SR-8 (the public daily board) depends on #5940 directly as
  well, because it is the ticket that reads the team check (§5.3).
- **Every ticket in §8 is filed** (fleet job 9126, 2026-12-12). Each one
  names its §8 id (SR-1 to SR-8) in its title.
- **§7 Q2 to Q7: the recommended picks are accepted** (owner, 2026-12-12,
  a second answer the same day: "yes, accept doc 87 §7's recommended picks
  for Q2–Q7 as the seeded-runs defaults"). The phase 1 tickets carried those
  picks as defaults, with a note to confirm them before building. That
  confirmation is this answer, and nothing in §7 is open now.

## §0 In one screen

- **The seed half is nearly built already.** A run's layout comes from its
  seed, and since 2026-12-06 its contents can be rerolled on their own (the
  contents salt). That split is exactly the owner's "same layout and Pokémon,
  rerolled shinies and items" (§2.1).
- **The ranking half is the problem.** Today the server can vouch for
  **who** played, **when** each report reached it, and **how often**. It
  cannot vouch for **what happened** on a floor: the depth, the team or the
  bag. A modified client can report floor 99 at a believable pace, and
  nothing on the server can tell it from a strong player (§3).
- **So the phases go in order of what can be trusted:**

| Phase | What players get | What it trusts | Server work |
|---|---|---|---|
| **1. Seed of the Day** | A daily and a weekly seeded run, your own best, a line to share on Discord. **No ranking and no rewards.** | Nothing. There is nothing to win, so there is nothing to cheat for. | None |
| **2. Recorded attempts** | One attempt a day enforced per account, the server's own times, and a **friends-only** board | Server receipt times and the one-attempt rule | Attempt tickets and checkpoints, on the acquisition run's pattern |
| **3. Public board, weekly first** | A public board for the **weekly preset team**, then the daily | Phase 2, plus a team the server defines, an input log kept for review, and a review hold on the top rows | Logs, the board and a review queue. Gated on #5940 |
| 4. Replay verification | Nothing new for players: the board checks itself | The server re-runs the log | A headless dungeon engine in Node. Not planned (§5.4) |

Phases 1 to 3 are approved (owner, 2026-12-12). Phase 1 starts now. Phases
2 and 3 follow #5940, in that order (the "Owner decision" section above).

## §1 What was asked

- **Daily:** one seed for everyone that day, 99 floors, **one attempt**, any
  team, ranked by depth and by speed.
- **Weekly:** one seed for the week, played with a **curated preset team**
  (everyone the same Pokémon), ranked the same way.
- **Seed sharing:** a player channel already trades seeds. A daily seed
  gives everyone the same run to talk about, even before any board exists.
- **The owner's seed rule:** the same seed gives the same layout and the
  same Pokémon, while shinies and items are rerolled for each player.

## §2 What already exists to build on

### §2.1 Seeds, layouts and contents

- **A run has one seed** (`DungeonRunService.runSeed()`), and each floor's
  **layout** seed is derived from it (`floorSeed(floor)`). Party runs and
  rescues already depend on this: everyone who has the seed builds the same
  floors (doc 10).
- **A run's contents can be rerolled without moving the layout.**
  `floorContentsSeed(floorSeed, salt)` in `floor-contents.ts`: with no salt
  the contents replay with the layout, and with a salt
  (`rerollFloorContents()`, owner 2026-12-06) the floors keep their layout
  and Pokémon, while the items and shiny coats (`contentsShinyRoll`) roll
  again. A seeded run is a fixed seed plus a **fresh salt for each attempt**.
  That is the owner's rule with no new mechanism.
- **The generator has a version** (`GENERATOR_VERSION`, 15 today,
  `dungeon-generator/generator-version.ts`), and a change to any floor draw
  bumps it. The same seed under another version builds other floors. Rescue
  codes already carry the version and refuse a code from one they cannot
  reproduce. A seeded run needs the same pin (§4.3).
- **Rescue codes** (`rescue-code.ts`) are "a dungeon, not a message": the
  dungeon, the floor, the seed and the generator in 20 symbols. Of the 3
  kind bits, 4 values are used, so a `challenge` kind for a shared seed
  costs no format change (later, §6).

### §2.2 Days, weeks and shared generators

- **The game day and the game week** (`gameDayKey`, `gameWeekKey` in
  `@singularity/pmd-contracts`'s `game-day.ts`) roll over at 02:00
  America/New_York for every surface. The daily board, the hub visitor and
  the weekly raid all use them.
- **The board, the visitor and the raid are pure generators shared by both
  sides** (`board-gen.ts`, `daily-gen.ts`, `raid-gen.ts`). Given a day or
  week key, the client (as the offline fallback) and api-time (as the
  authority) produce byte-identical content. A daily seed fits that
  pattern. `daily-gen.ts` also states the limit of the pattern: anything
  computed from a public key is something a client can know ahead of time.

### §2.3 Run modes that are close to this one

- **The Pit of N Trials** (`pit-config.ts`) is an endless descent that skins
  each 5-floor segment as the next registry dungeon. **Everyone enters as a
  level-5 copy** of their Pokémon, and **nothing about the party persists**:
  no recruits, and no levels carried home (the copies' parked run resumes
  as copies, `HubWorldScene.launchFrozenPit`). That is the fairness rule an
  "any team" daily needs, and its gates already exist in `dungeon.scene.ts`.
  The Pit's own bag is real (it goes in and comes out), which the seeded
  runs change (§4.1).
- **Dojo bouts** (`dojo/`) field **authored teams** with level sync. They are
  the model for a weekly preset team.
- **The weekly raid** (`raid-config.ts`, `RAID_SCHEDULE` in pmd-contracts)
  is a schedule table keyed by the game week. A weekly preset table follows
  the same pattern.
- **The 99-floor dungeons** are Act 8 (`DUNGEON_FLOORS`: 98 regular floors
  plus the boss at the top). Most players have not unlocked them, so a daily
  built on one would shut most players out (Q2).

### §2.4 What api-time records about runs (read 2026-12-10)

- **Acquisition runs** (`acquisition/acquisition.service.ts`) are the one
  server-side trace of a dungeon run. Signed-in players only. At entry the
  server mints a `runKey`, stamps `grantedAt` with its own clock and opens a
  12-hour window. Each recruit slot names a floor, and the server refuses
  one that:
  - goes below the last slot's floor, or
  - arrives before `(floor − 1) × 15 s` have passed since the grant (the
    **pace rule**, `paceMsPerFloor`).

  The server issues **no seed**, and there is **no run-end call**: the
  outcome, the deepest floor and the time are never recorded.
- **The daily board and the weekly raid claim** are one per account per day
  (or week), keyed by the server's own day, with rewards rolled on the
  server. **Neither asks for proof that a run happened.** A board
  completion checks only that the dungeon is within the
  `highestUnlockedIndex` of the synced save, which the client writes.
- **The save is client-authoritative.** The server checks its shape and
  refuses an older `savedAt`, and the code calls that timestamp "not a
  security boundary". Since #5690 the server signs exported saves and every
  save carries a signed **lineage stamp** (`save-signature.ts`).
  `checkSavePlausibility` (`save-plausibility.ts`, 2026-12-09) and the admin
  signals (`admin-signals/rules/`) **flag** implausible money, levels,
  rosters, moves and coats for a person to read. Both only flag, never
  refuse, and none of them looks at floors, clear times or run outcomes.
- **No leaderboard, ranking, input log or replay** exists anywhere in
  api-time.

## §3 What a leaderboard would have to trust

| Cheat | What it looks like | What catches it today | What could catch it |
|---|---|---|---|
| **Edited save** | A stronger team, more money or a better bag than was earned | Flags after the fact (#5690 plausibility, admin signals), never a refusal | Level sync (§2.3) makes the team's levels irrelevant. A **server-defined team and bag** (the weekly preset) makes the save irrelevant to the run altogether |
| **Edited run report** | "Floor 99 in 40 minutes" sent without playing | Nothing: no run end exists | Server receipt times bound **speed** from below (the pace rule). Nothing short of replay bounds **depth** |
| **Ghost walkers** (the owner's term) | (a) A party member who **follows** a teammate's run (`HubWorldScene.followPartyRun`) and reaches the deepest floor without playing it. (b) A **modified client or bot** that walks itself to the stairs: teleporting, passing through walls, never fighting | (a) The run is marked as a party run (`partyRun`, `runInstanceId`) on the client only. (b) Nothing | (a) Seeded runs are **solo** and a party run never records. (b) Replay of an input log (phase 3 by hand, phase 4 automatically) |
| **Rerolled attempts** | Abandoning or reloading the daily until a good start comes up | A reload resumes the same run (doc 52 §3.3), but a wiped save or a second device starts fresh | A **server-issued attempt**, one per account per day (phase 2). Second accounts remain |
| **Scouting the seed** | Playing tomorrow's floors today, because the seed is computed from a public day key | — | The **server holds the seed** (a keyed hash of the day key) and releases it at the day's start (phase 2) |
| **Generator drift** | A deploy mid-day bumps `GENERATOR_VERSION`, and two players are on "the same seed" with different floors | — | Each day's seed **names its generator version**. A client on another version says so instead of playing other floors (§4.3) |

**The line this draws:**

- The server can **verify** who played, that it was today's seed, that it
  was the only attempt, that the reports arrived no faster than the pace
  allows, and (for the weekly) which team and bag were played.
- The server can only **believe** the depth and every turn. A rank built on
  depth is a rank built on the client's word until something replays the
  run.
- **#5940 does not close that gap on its own.** Save verification tells the
  server whether a save is one it held. It says nothing about a run that
  never touches the save, and a level-synced or preset-team run is exactly
  such a run. Save verification matters here for the **daily with your own
  team**: the team you bring should be one you have.

## §4 The design every phase shares

### §4.1 The two runs

- **The Daily Descent:** one seed per game day. It is **99 floors in the
  Pit's shape**: 5-floor segments skinned as registry dungeons, here in an
  order drawn from the day's seed rather than the dex order. It opens
  with the Pit and the raid, once Tiny Woods is cleared
  (`SPECIALS_OPEN_AFTER`, `gate-rows.ts`), so nobody needs Act 8. **Any team** of
  your own, entered at a synced level, with your bag left in town and a
  fixed starting kit. **One attempt.** A reload resumes the attempt as it
  does today. Giving up, fainting or reaching the 99th floor ends it. (Q2,
  Q4.)
- **The Weekly Trial:** one seed per game week, the same shape, played with
  **the week's preset team and kit**. The preset comes from a schedule table
  in pmd-contracts (`SEEDED_WEEKLY_SCHEDULE`, `RAID_SCHEDULE`'s pattern),
  and its rows are authored like dojo bouts: species, level, moves, held
  items and the bag. Attempts are unlimited and your best one counts. (Q5.)
- **Both are solo.** A party can talk about the seed, but a seeded run never
  forms or follows a party. This removes reading (a) of the ghost walker,
  and it means the run's own shape never has to handle co-op.
- **Nothing persists** (the Pit's rule): no levels, no recruits, no first
  clear, no money and no items taken home. Phase 1 gives **no rewards**
  beyond the record itself, so there is nothing to farm (Q3).
- **Same seed, rerolled contents** (the owner's rule): every attempt takes
  the day's seed and a fresh contents salt (`rerollFloorContents()`). Every
  player meets the same floors and Pokémon, while the item draws and shiny
  coats differ. This rule has a cost: in a 99-floor run a Reviver Seed or
  the lack of one is a large part of the result, so depth is less
  comparable between players than layout alone suggests. The weekly's fixed
  kit carries most of what matters. Q6 asks whether the weekly should also
  pin its contents.

### §4.2 Where the seed comes from

- **Phase 1:** `seededRunFor(dayKey)` and `seededWeekFor(weekKey)` in
  pmd-contracts (`seeded-gen.ts`, beside `board-gen.ts`). Each returns the
  seed, the segment order, the generator version and, for the weekly, the
  preset. The function is pure, the same on both sides and works offline.
  Its known limit: anyone can compute tomorrow's seed. With nothing ranked,
  that costs nothing.
- **Phase 2 and later:** the seed is `HMAC(server secret, 'daily:' + dayKey)`,
  given out by `GET /pmd/seeded/today` only from the day's start. The rest
  of the day's definition (segments, preset, generator version) can stay
  public and pure, since only the seed needs to stay secret.

### §4.3 The generator pin

- A day's run names the `GENERATOR_VERSION` it is played on: in phase 1 the
  version the shipped client carries at the day's start, and in phase 2 the
  version the server recorded when it released the seed.
- A client whose generator differs does not play other floors under the
  same name. It says "This build plays a different version of today's run.
  Reload for the update", which is the rescue code's refusal reworded.
- **Deploy rule:** a generator bump plays from the next game day. Today's
  run keeps the old version for anyone still on that build.

### §4.4 What the player sees

- **An entry:** a node on the Set Out gate's map beside the Pit and the
  raid (`WORLD_MAP_NODES`, `gate-map.component.ts`), plus a notice on the
  daily board that opens the same entry. The row names today's seed and the week's preset
  and shows the time left until 02:00 New York time.
- **A result screen** at the end: the deepest floor, the game turns taken,
  the time from the first floor to the last, how the run ended, and a
  **Copy result** button. The copied line is plain text, for example
  `Daily Descent 2026-12-11 · B47F · 38:12 · Pikachu, Togepi, Mudkip`. It is
  self-reported and lives on Discord, not on any board of ours.
- **Your own records:** today's attempt and your best weekly, kept in
  `townRecords` beside the Daily Dig's row (`daily-records.ts`, which is
  client-authoritative and pure).
- All text is i18n-keyed in en, es and ja, and every control is ngx-ui's
  (`apps/pmd-online/CLAUDE.md`).

## §5 The phases

### §5.1 Phase 1: Seed of the Day (no ranking)

- **What ships:** §4 in full, with the phase 1 seed (§4.2).
- **No server change.** The one-attempt rule lives in the save, as the
  Daily Dig's once-a-day rule does.
- **Why it is safe without verification:** nothing is ranked, and nothing
  that persists is won. Editing your own save to replay the daily cheats
  only yourself. A copied result on Discord carries the same trust as a
  screenshot does today.
- **What it buys for later phases:** the run mode, the generator pin, the
  result screen and real play data (where runs end, how long a floor takes)
  to set phase 2's pace rule from, instead of guessing it.

### §5.2 Phase 2: recorded attempts, friends-only board

- **Attempt tickets** on the acquisition run's pattern:
  - `POST /pmd/seeded/attempts` (signed in, with an idempotency key) returns
    an `attemptKey`, the secret seed and the server's `startedAt`. It
    returns 409 for a second daily attempt on the same account and day.
  - `POST …/checkpoints {floor}` happens on each floor reached. It is
    monotonic, and it is refused if it arrives faster than a pace rule set
    from phase 1's data.
  - `POST …/end {floor, turns, outcome}` closes the attempt.
- **What a recorded result means:** "this account's only attempt today
  reported floor N, and floor N reached the server no sooner than T after
  the start". **Speed is ranked on the server's times**, never on the
  client's.
- **Who sees it:** the player and their **friends** (the friends list
  api-time already keeps). A board among people who know each other gives
  cheating a social cost, and the board is small enough for an admin to
  read. **No public board** in this phase (Q7).
- **Offline:** an attempt started without the server plays as phase 1 and
  is never recorded. It cannot be submitted later, because an attempt
  submitted later has no server times.

### §5.3 Phase 3: public board, the weekly first (gated on #5940)

- **The weekly goes public first:** its team and bag come from the server's
  table, so an edited save has no way into the run. The daily follows once
  #5940 can say the team you brought is one the server holds: a signed save
  lineage with no plausibility flag on the team.
- **An input log:** a client in a public board attempt records its
  commands (one entry per action the turn engine accepts: a step, an
  attack, an item use, a menu choice) and uploads them with `end`. The log
  is compact, because a 99-floor run is a few thousand turns.
- **A review hold:** a result in the top rows of a board shows as
  "pending review" until an admin has looked at it. The admin views the
  run's checkpoints against the pace rule, the save's signals and the log.
  A Report button on each row feeds the same queue the admin signals use.
- **What it still trusts:** a forged log a reviewer did not open. The hold
  and a small board keep that number manageable. Phase 4 removes it.

### §5.4 Phase 4: replay verification (not planned)

- The turn engine is deterministic for a given seed and set of commands, and
  `combat-replay.golden.spec.ts` proves that for combat. However, the
  engine runs inside the dungeon's Phaser scene. To re-run a log in an
  api-time worker means extracting a headless simulator: floor build, turn
  loop, AI and items with no renderer. That is a project the size of
  doc 55.
- It is listed only so the board's limit is stated honestly. It is worth
  starting only if phase 3's review queue becomes more than an admin can
  read.

## §6 Out of scope

- **Seeded party runs**, and boards for teams.
- **A `challenge` rescue code kind** for any seed a player wants to share
  (the free kind value in §2.1). This is a small, separate ticket if the
  owner wants it, and it does not depend on any phase.
- **Rewards for placing on a board.** A reward is a reason to cheat and
  belongs after phase 4, if ever.
- **Applying save verification to the rest of the game.** That is #5940's
  scope, not this document's.

## §7 Questions for the owner (all answered 2026-12-12)

1. ~~**Approve the phases and their order?**~~ **Answered 2026-12-12:**
   all three phases, phase 1 now because it needs nothing from #5940, then
   phases 2 and 3 in order once #5940 lands (the "Owner decision" section).
Q2 to Q7 were answered on 2026-12-12: **every recommended pick is
accepted.** The alternatives are kept below for the record.

2. **The daily's dungeon.** **Decided:** **a 99-floor seeded descent in the
   Pit's shape**, open once Tiny Woods is cleared, like the Pit. Alternatives: an Act 8
   99-floor dungeon (most players are locked out), or a registry dungeon of
   the day chosen from those you have unlocked (results from different
   players would not compare).
3. **Rewards in phase 1.** **Decided:** **none**. Alternatives: a small,
   capped Poké sum by depth, or recruits on (rerolled shinies you can take
   home). That would reopen the acquisition run's checks for a run nobody
   verifies.
4. **The daily's one attempt in phase 1.** **Decided:** enforce it in the
   save, as asked, knowing that a wiped save gets another attempt. The
   alternative is unlimited attempts until phase 2 can enforce the rule.
5. **The weekly's preset teams.** **Decided:** a schedule table in
   pmd-contracts, authored like dojo bouts, with one row per week rotating
   like `RAID_SCHEDULE`. The first rows are written in SR-1 and reviewed in
   its pull request. Later rows are added to the table in the same way.
6. **The weekly's contents.** **Decided:** **pin them** (no contents salt on
   the weekly), so a preset team meets the same items too. The daily keeps
   the owner's reroll. The alternative is the reroll on both.
7. **Phase 2's board.** **Decided:** **friends only**. The alternative is
   no board at all until phase 3.

## §8 Tickets

All eight were filed on 2026-12-12, at the owner's approval. A ticket waits
on the ones in its "After" column.

| # | Phase | Ticket | Where | After |
|---|---|---|---|---|
| SR-1 | 1 | `seeded-gen.ts`: the day's and the week's seed, segment order, generator version and weekly preset table, with shared golden vectors | pmd-contracts | — |
| SR-2 | 1 | The seeded run mode: a `capRunKind` of `'seeded'`, the Pit's no-persist gates, solo only, the level sync and starting kit, the fresh contents salt for each attempt (the weekly pins its contents instead, Q6), and the generator pin's refusal | `features/dungeon` | SR-1 |
| SR-3 | 1 | Entry and records: the gate map's node, the board notice, the one-attempt record in `townRecords`, the result screen and Copy result, and keys in en, es and ja | `features/town`, `shared/lib/records` | SR-2 |
| SR-4 | 2 | Attempt tickets, checkpoints with a pace rule, end, and the server-held seed | api-time + pmd-contracts routes | SR-3, #5940 |
| SR-5 | 2 | The client side of SR-4 and the friends board | `features/dungeon`, `features/town` | SR-4 |
| SR-6 | 3 | The input log: capture, size bound and upload | `features/dungeon`, pmd-contracts | SR-5 |
| SR-7 | 3 | The public weekly board, the review hold, Report, and the admin review view | api-time, client-time's admin (`feature/admin/pmd`), `features/town` | SR-6 |
| SR-8 | 3 | The public daily board, gated on #5940's team check | api-time, `features/town` | SR-7, #5940 |

## §9 Sharing seeds (owner decision 2026-12-12)

From the Discord thread on sharing seeds (2026-12-07 to 2026-12-08), which
#6031 does not track. A player plays his runs seeded to find interesting
seeds and share them, and asked for a place to post them. The owner's
answer, 2026-12-12: a shared seed fixes the floor layouts, the Pokémon and
**which item pool each floor draws from**, but the items themselves are
**always** rolled again on the same seed, as the shiny coats are, so a seed
cannot be used to farm or copy items. The salt is held by the server, one
per game version. Seeds are shared in a Discord forum channel named `seeds`,
one post per seed, with no pings.

### §9.1 What a shared seed fixes (built, fleet job 9289)

- **Kept from the seed:** the layout (terrain, rooms, stairs, traps, the
  bonus Wonder Tile, which tiles hold items), the wild Pokémon (species,
  levels, tiles, movesets), and now the **pool** each item tile draws from:
  a Poké pile, a treasure row (`TREASURE_SUBPOOL`: the Key or a floor box)
  or the floor's theme × band pool. `DungeonStateManager.rollFloorItem`
  records the pool per tile when the floor is built, and `rerollFloorItems`
  keeps it.
- **Rolled again on every run** (the contents salt, `floor-contents.ts`):
  the item inside each pool, its count or a pile's amount, the buried items,
  the Kecleon stall, a sealed chamber's box, the Secret Bazaar and every
  shiny coat.
- **No generator bump.** The pool is read off the unsalted gameplay stream,
  which did not move, so every v16 expedition code still lays the same pools
  on the same tiles (`generator-version.ts`).
- **Share seed**, a row on the dungeon menu during an expedition
  (`share-seed.ts`, `ShareSeedDialogComponent`): one line to paste, with the
  dungeon, the seed, the expedition code that starts a run on it and the game
  and generator versions. The pit, a raid, a dojo bout, a story run and the
  tutorial list no row, because a code cannot carry their floors.

### §9.2 The server-held salt (decided, not built)

The owner's pick: the visible seed stays public, and a salt the server holds
for each game version makes a run reproducible by the server, so it can
verify a run later, and a version change retires old seeds. It belongs with
SR-4's server-held seed, which is gated on #5940. Two facts constrain it:

- **A client that plays a floor holds its seed.** Floors are built on the
  client (doc 10 §2), so whatever the salt turns a public seed into reaches
  every player who plays it. What the server can keep to itself is the salt,
  not the result: api-time answers "public seed P under version V" with the
  layout seed, an HMAC of P keyed by V's salt, one request at a time. Nobody
  can compute a public seed's floors without asking, and nobody can compute
  them in bulk.
- **Every run's seed is a shareable one,** so an expedition started offline
  has no server to ask. SR-4 has to say what such a run plays on (the public
  seed unsalted, marked as never ranked, is the cheapest answer), and
  applying the salt changes how a seed becomes a floor, which is a
  `GENERATOR_VERSION` bump that retires every outstanding code.

## Open items

- none (owner's answer needed before SR-2 is built): §7 Q6 pins the
  weekly's contents, so a preset team meets the same items, while the
  2026-12-12 rule in §9 says items are always rolled again on the same seed.
  The weekly brings nothing home (§7 Q3), so pinning cannot be used to farm,
  but the two read as a conflict. SR-2 should not be built until the owner
  says which one governs the weekly.
- none (proposed as a discord-bot ticket by fleet job 9289): the `seeds`
  forum channel in `apps/discord-bot/servers/home.yaml`.
- none (proposed as a ticket by fleet job 9289, beside SR-4): the
  server-held salt of §9.2.
