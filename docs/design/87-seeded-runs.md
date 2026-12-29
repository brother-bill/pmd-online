# 87. Daily and weekly seeded runs, and what a leaderboard can trust

<!-- doc-followups-baseline: 7 -->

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

**§10 (2026-12-20, #7234)** plans the owner's "one rewarded attempt a week"
for the Weekly Trial: seals by depth paid by the server (vault Poké, a Trial
Chest item, badges on the player card, a wearable Laurel for a clear, Egg
steps), the attempt marked at the gate before it opens, floor loot still
never coming home, and the weekly board ranking the rewarded attempt. The
owner approved all of it on 2026-12-20 (§10.8), and its build tickets are
filed (§10.9).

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
  That is the owner's rule with no new mechanism. Since 2026-12-19 (epic
  #85) a parked run's resume rolls only its items again: its shiny coats roll
  on the coat salt it was parked with (`DungeonRunService.coatSalt`,
  `PmdRunState.coatSalt`), because a reroll on every resume was a shiny farm.
  A seeded attempt never parks, so this changes nothing here.
- **The generator has a version** (`GENERATOR_VERSION`, 15 on 2026-12-10 and 16 since 2026-12-12,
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

- **The Daily Descent:** one seed per game day. It is **50 floors in the
  Pit's shape** (owner 2026-12-17, #6962; it was 99 until then, and no
  production seeded run was ever played at 99): 5-floor segments skinned as
  registry dungeons, here in an order drawn from the day's seed rather than
  the dex order. Its ten segments are drawn from ten bands of the registry,
  so floor 50 is in the last band as the weekly's floor 99 is. The run's
  length is `SEEDED_RUN_FLOORS_BY_MODE` (pmd-contracts `seeded-gen.ts`),
  and the app reads it off the run (`run.floors`). Its depth ramp
  (`pitEnemyLevel`, `pitDungeonLevel`, and through the DL the loot band, the
  shop and the map size) is stretched over its 50 floors
  (`seededRampFloor`, `seeded-run.ts`), so its floor 50 plays at the
  weekly's floor 99. The Pit's `PIT_BOSS_INTERVAL` (50) puts no arena on it:
  a seeded run never reads the Pit's boss rule. It opens
  with the Pit and the raid, once Tiny Woods is cleared
  (`SPECIALS_OPEN_AFTER`, `gate-rows.ts`), so nobody needs Act 8. **Any team** of
  your own, entered at a synced level, with your bag left in town and a
  fixed starting kit. **One attempt.** A reload resumes the attempt as it
  does today. Giving up, fainting or reaching the 50th floor ends it. (Q2,
  Q4.)
- **The Weekly Trial:** one seed per game week, the same shape at **99
  floors** (20 segments, the last one four floors long), played with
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
  kit carries most of what matters. Q6 decided that the weekly pins its
  contents, and §11 weighs that against repeat attempts and rewards
  (decided 2026-12-19: one rewarded attempt a week, contents pinned).

### §4.2 Where the seed comes from

- **Phase 1:** `seededRunFor(dayKey)` and `seededWeekFor(weekKey)` in
  pmd-contracts (`seeded-gen.ts`, beside `board-gen.ts`). Each returns the
  seed, the segment order, the generator version and, for the weekly, the
  preset. The function is pure, the same on both sides and works offline.
  Its known limit: anyone can compute tomorrow's seed. With nothing ranked,
  that costs nothing.
- **Phase 2 and later:** the seed is `HMAC(server secret, 'daily:' + dayKey)`,
  where the server secret is the day's generator salt (§9.2.4),
  given out by `GET /pmd/seeded/today` only from the day's start. The rest
  of the day's definition (segments, preset, generator version) can stay
  public and pure, since only the seed needs to stay secret.

### §4.3 The generator pin

- A day's run names the `GENERATOR_VERSION` it is played on: the version the
  server recorded when it released the seed, which is the one in use then
  (§12).
- A client whose generator differs does not play other floors under the
  same name. What it says depends on the direction (#7345,
  `seededGeneratorFit` in `seeded-run.ts`):
  - A build OLDER than the run says "This build plays a different version
    of today's run. Reload for the update", which is the rescue code's
    refusal reworded.
  - A build NEWER than the run never says reload, since a reload loads it
    again. It says the new floors open soon: its deploy is live, and
    api-time takes its floors into use within minutes.
  - The gate's rows, its event panel and the board's Daily Descent notice
    say the same in place of "Today's attempt is open" or "No attempt
    finished this week". The row stays pressable, and the press speaks the
    full line. The hub reads the run as released now before it resumes or
    opens an attempt, and words api-time's `seeded.generator-mismatch` by
    asking for the run again.
- **No deploy rule, and no date** (owner 2026-12-29). Until generator 22 a
  bump named the day it would start in pmd-contracts'
  `SEEDED_GENERATOR_PINS`, and played from the next game day, or for the
  weekly the next Monday. A date is a guess at when a deploy lands, and a
  wrong one turned every live client away (#7345); a right one still closed
  the week to updated players. The table is closed at 22 and says what the
  days before it played. A bump now writes its number in
  `public/generator.json` (`generator-pin.spec.ts` holds the two equal), and
  §12 does the rest.
- **A rule that moves no floor can wait for a generator too.** Partners
  picking up floor items (doc 06 §3.13.1) would give the later attempts of a
  week more items than the earlier ones had, so seeded runs have it from
  generator 23 (`ALLY_PICKUP_GENERATOR`), as they had sleepers from 22.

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

#### §5.1.1 The run mode as built (SR-2, fleet job 9551, 2026-12-13)

`DungeonRunService.startSeededRun(run)` plays a `seededRunFor` day or a
`seededWeekFor` week. What it decided beyond §4.1:

- **The synced level is the Pit's entry level** (`BALANCE.seededRunEntryLevel`,
  5), because the floors use the Pit's enemy ramp. The daily's team is copies of your
  own at that level, with that level's moves and no held items. Since
  2026-12-29 (owner) their permanent stat boosts (`statBoosts`: vitamins, the
  Life Seed) stay home too, on a resumed attempt as well, so one species at
  one IQ has one set of stats. IQ still counts, and the Pit's copies keep
  their boosts. The gate says so in the daily's About panel and under Rules.
  The weekly's team is the preset as written.
- **The daily's kit is the weekly's base kit** (`SEEDED_DAILY_KIT`: three Oran
  Berries, a Reviver Seed, two Big Apples). The weekly's kit is the preset's bag.
- **No boss floors.** The last floor's stairs (the daily's 50th, the weekly's
  99th) end the run as a clear.
- **Rest gives the attempt up.** A seeded run never parks and is never
  quicksaved. The ground menu's Rest row asks first and then ends the run as a
  walk-out. A reload resumes the attempt through SR-3's record instead
  (§5.1.2), not through a parked run.
- **Nothing reaches the save.** That covers held-item equips, vitamins and
  Gummis eaten in the run (no effect there), taught moves, move rank points,
  recruits, missions, story floors, money and loot. The run ends on a results
  dialog and writes nothing. SR-3's result screen replaces that dialog.
- **The refusal** is `dungeon.seeded.refuse.daily-generator` (or
  `weekly-generator`), with the build's and the run's generator versions.
  The caller shows it. A segment this registry lacks is refused as well.

#### §5.1.2 Entry, record and result as built (SR-3, fleet job 9557, 2026-12-14)

- **The entry.** Two rows on Set Out Exploring's Events tab, after the Pit
  and the raid, under a "Seeded" type chip: the Daily Descent and the Weekly
  Trial (`gate-rows.ts`, `seeded-gate.ts`). Each has its own map node beside
  the Pit and the raid (`WORLD_MAP_NODES`: `daily` at (138, 705), `weekly` at
  (276, 573)) and its own emblem (a calendar page, a trophy). They open with
  the Pit, once Tiny Woods is cleared (`SPECIALS_OPEN_AFTER`). A row says
  where the attempt stands ("Today's attempt is open", "Attempt in progress:
  B12F", "Played today: B47F · 38:12", the weekly's best) and the time left.
  The detail's event panel names the day's seed (its day key and number),
  counts down to the next one and says what the run is. The weekly row names
  the week's preset. Enter closes the gate with `SEEDED_DAILY_ID` or
  `SEEDED_WEEKLY_ID`, and the square launches it (`HubWorldScene.launchSeeded`).
- **The board notice.** A pinned card on the daily board, from the same
  unlock, says today's seed is posted and where today's attempt stands. Its
  button closes the board and opens the gate on the Daily Descent's row
  (`OPEN_SEEDED_ENTRY`, `SetOutDialogData.focus`).
- **The record** is `townRecords.daily.seeded` (`seeded-records.ts`, pure),
  beside the Dig's row. `daily` is an opaque object in the schema, so no
  schema bump. Per mode it keeps the attempt in play, the last result, and
  for the weekly the best of its week (deeper, then a clear, then the faster
  time). `beginSeededAttempt` refuses a second daily on the same game day,
  in play or finished (§7 Q4). An attempt from a day or week that has rolled
  over is not resumed; today's begins over it.
- **A reload resumes the attempt.** The attempt is begun before its first
  floor, with the contents salt it rolls items from. Each floor it reaches
  writes a checkpoint: the bag, belly, HP and PP, the copies' levels, moves
  and held items, the turns and the time. Entering the run again while it is
  in play starts the run with that salt and arms the checkpoint as the run's
  resume (`seededResumeOf`; the copies ride in the Pit's `pitParty` slot). It
  comes back on the floor it reached, as that floor stood on arrival. The
  floor is laid again from the seed, so what was done on it before the
  reload is not kept, as with any parked run.
- **The time** is play time from the first floor coming up. A resume adds the
  time banked at its last checkpoint (`DungeonRunService.seededElapsedMs`).
- **The result screen** (`SeededResultDialogComponent`) replaces SR-2's
  expedition results dialog: the deepest floor, the turns, the time, how it
  ended, and a read-only share line with Copy result (ngx-ui's `libCopy`).
  The line is `Daily Descent 2026-12-11 · B47F · 38:12 · Pikachu, Togepi,
  Mudkip`, in the player's language. The result is written before the
  screen opens. Entering a spent daily from the gate shows today's result
  again instead of starting anything.
- **Solo.** Launching broadcasts nothing, and neither the pending-SOS block
  nor the "unfinished run elsewhere" offer applies, because the copies and
  the preset never touch the team or a parked run (the Pit's rule).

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

#### §5.2.1 The client as built (SR-5, fleet job 9666, 2026-12-14)

`SeededAttemptsService` (`features/dungeon/services/`, its requests a lazy
chunk, `seeded-attempt-fetch.ts`) is the client side of SR-4's routes, all of
them through `pmdRoute` with the session (the cookies, and one renewal on a
401: `pmdApiFetch`'s handling, on the route definitions).

- **Where an attempt's seed comes from.** Entering a fresh attempt asks once,
  bounded by `BALANCE.seededOpenTimeoutMs` (4 s):
  - A signed-in player's attempt is **opened** (`POST /pmd/seeded/attempts`)
    and plays the ticket's server-held seed and generator, on the ticket's
    day or week.
  - A guest online plays the **released seed** (`GET /pmd/seeded/today`),
    so their floors are everyone's, and is never recorded.
  - Anything else (offline, a build with no server, a 5xx, no salt, a
    timeout) plays as **phase 1**: the public seed, never recorded, never
    submitted later.
  - The open's two refusals stop the start with a line:
    `seeded.daily-spent` (today's attempt was spent on this account, maybe
    on another device) and `seeded.generator-mismatch` (reload for the
    update).
- **The save keeps what a reload needs.** The attempt in
  `townRecords.daily.seeded` gains the server seed and its generator
  (`seed`, `generatorVersion`) and the `attemptKey` (`recording`). A resume
  lays the same floors and reports under the same key. It never opens a
  second attempt.
- **Checkpoints** go out as each floor comes up, beside SR-3's own
  checkpoint, and nobody waits on them. A refused or lost one is a floor the
  server does not hold, and the next report carries the depth on.
- **The end** is written to the save as `pending` first, then sent once
  (the result screen waits, bounded by `BALANCE.seededReportTimeoutMs`).
  The answer is written back: `recorded` with the server's time
  (`floorAt − startedAt`), or `refused` with its code. With no answer it
  stays `pending` and is sent again when the gate is entered or a board
  opens (`sendPendingEnds`). That is safe because the same end again
  answers with the stored result. A signed-out player's owed ends wait for
  their account.
- **The result screen** says where the attempt stands: recorded with its
  server time, still to be sent, refused, or not recorded (offline or a
  guest). A signed-in player also gets a **Friends board** button.
- **The friends board** (`SeededBoardDialogComponent`) reads
  `GET /pmd/seeded/board` for today's day or this week. api-time builds the
  board from the friends list it keeps and ranks it by depth, then by the
  server's time. The client shows the rows in that order, the caller's own
  row marked "(you)" in words. The two boards are two buttons with
  `aria-pressed`, the rows a plain table, and a guest is told a board needs
  an account. It opens from the result screen and from the seeded event
  panel on Set Out Exploring. It is marked online-only, so a build with no
  server shows its notice instead.
- **The gate's panel** names the released seed once the gate has read it
  (`SeededReleaseStore`), since that is the seed an online attempt plays,
  and the public one otherwise.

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

#### §5.3.1 The daily's team check as built (SR-8, fleet job 10088, 2026-12-15)

SR-8 was dispatched before SR-7. On 2026-12-15 neither api-time nor
pmd-online had a public board, a review hold or Report on any branch, and
SR-6's input log was not on pmd-online's `main`. So this job built only the
piece of SR-8 that needs none of them: the rule that says whether a daily
attempt's team is one the server holds.

`seededTeamCheck` (api-time, `app-modules/pmd/seeded/seeded-team-check.ts`)
reads the `pmd_save_scan` rows that `SaveScanService` already writes for the
save slot the attempt was played from. #5940's `checkSavePlausibility` feeds
those rows. The check writes nothing and runs no scan of its own. A team is
held when all three of these are true:

1. **The brought slot revision was scanned.** Otherwise it fails
   `unscanned`: a push's scan can fail without failing the push.
2. **Its lineage is signed.** The newest scan of that revision does not say
   `stamp-unsigned`, and no scan of it says `stamp-signature-mismatch`,
   otherwise it fails `lineage`. (Until api-time `75ec0fc9`, 2026-12-23, any
   unsigned scan of the revision failed it, which kept a new account's daily
   off the board: a first push has no stamp to carry.) An operator's
   dismissal does not excuse a stamp, and a server with no signing key puts
   nobody on the board.
3. **No flag on the team stands at that revision or any earlier one.**
   Otherwise it fails `team-flag`. The flags on the team are `xp-gain`,
   `roster-gain`, `shiny-gain`, `saved-in-future`, a
   `stamp-signature-mismatch` on an earlier revision, and an
   `impossible-value` whose clamps reach a `roster.N.` path or are cut from
   its evidence. Earlier revisions count because a flagged save can become
   the base that later scans measure against. A flag stops counting once
   an operator dismisses its scan; a `confirmed` flag, or one nobody has
   reviewed, keeps counting. A reason row that does not parse fails closed.

Money, bank, unlock and item flags are not about the team. The daily is
played level-synced with the run's own starting kit (§4.1), so neither the
bag nor the purse enters it.

**The rest of SR-8, as built.** #7166 is the contracts and server half
(fleet job 10983: pmd-shared `227c2fc`, api-time `f837bca3`). #7167 is the
client half (fleet job 11333, 2026-12-23).

- **The open names its save.** A signed-in Daily Descent pushes the save
  first and sends its slot, revision and `saveBlobHash` on
  `POST /pmd/seeded/attempts` (`save`), through the same
  `SyncService.worldTicketSave` a world ticket uses. The wait is bounded
  (`BALANCE.seededSaveTimeoutMs`): with no push landed in time the open names
  no save, and the attempt still records. A weekly names none.
- **No verdict refuses the open** (decided). The team is judged once, at the
  open, and the attempt starts, records and goes on the friends board
  whatever the answer. The verdict decides only whether it may reach the
  public daily board.
- **The attempt keeps the verdict**, with the slot and revision it was judged
  on (`pmd_seeded_attempt.team_verdict`, `team_slot`, `team_revision`; all
  null on a weekly and on a daily opened before SR-8). `team` on the open's
  ticket and on the end's result is `held`, `unnamed`, `out-of-sync`,
  `unscanned`, `lineage` or `team-flag`.
- **The verdict is told to its own player only** (decided). No board row
  carries it, on either board. The client keeps it with the
  recorded result in the save, and the result screen says whether the result
  can go on the public board, or why not. A response with no verdict, or one
  this build does not know, records as before and shows no line.
- **The public daily board** is `GET /pmd/seeded/board/public?mode=daily`,
  behind the same Friends / Everyone choice as the weekly's. The server
  leaves out every attempt whose team is not held before it ranks the rest,
  so the client has no team filter of its own: it shows the rows of its
  latest read and keeps none from an earlier one.
- **Only an attempt the open judged `held` is judged again, at each read**
  (decided), from the scans of the same slot and revision. One whose team is
  no longer held (a later scan of that revision, such as a world join's,
  raised a flag) is left out of that read. The recorded verdict does not
  move, so the attempt comes back if an operator dismisses the flag. Any other
  verdict is final: an attempt judged `unscanned` or `team-flag` at the open
  never joins the board, even if its save would pass now.
- **The daily uses the weekly's review hold** (decided): the same top 10
  ranks (`SEEDED_PUBLIC_BOARD_LIMITS.heldRows`, §5.3.3), counted over the
  held teams only, so the hold never covers a row nobody can see. This
  "hold" is the admin review; a `held` team is the check above.
- **The player's own line.** A line above the table says where the player's
  own result stands: on the board, not on it and why, or no longer on it.
  The route is public, so an expired access token is read as a guest; a held
  result the board does not mark is read once more under a renewed session
  before it is called gone.
- The friends board stays as it is: it shows every attempt.

#### §5.3.2 The input log as built (SR-6, fleet job 9681, 2026-12-14)

- **The format** is pmd-contracts' (`seeded-input-log.ts`), one codec for
  the client, api-time and the admin view: a names table (each move, item
  key and party id once) and a stream of short tokens over it, a command
  repeated in a row folded into one token (`s2*12` is twelve steps right).
  `SeededInputLogWriter` builds it, `readSeededInputLog` reads it back into
  entries, and `SeededInputLogSchema` checks it, the stream read back whole.
- **The bound** is sized for 99 floors and for api-time's global JSON
  parser (100 kb): 80,000 stream characters (400 commands a floor with no
  two alike in a row; the seeded floor's wind blows at 500 turns), 120,000
  entries, 128 names of at most 48 characters. A spec builds the largest end
  body the schema allows and measures it under 100 kb, so api-time needs no
  parser of its own. Past a bound the writer stops and marks the log
  `truncated`; the end still goes up.
- **What is recorded**: every command `TurnEngine.onPlayerInput` hears, the
  one observer the engine calls where the leader's prompt hands its action
  over and where each prompt's answer comes back (the stairs, hidden and
  sealed stairs, leaving a job, a delivery, a Reviver Seed on an ally,
  Kecleon's sale and checkout, a full bag, learning a move). An MP world
  tick is never heard. The observer reads and never draws: a spec runs the
  same floor with and without it and gets the same events and the same next
  draw, and `combat-replay.golden.spec.ts` and the RNG equivalence spec are
  unchanged. Only recorded attempts (with an `attemptKey`) record.
- **A Secret Bazaar counter** (fleet job 10990, 2026-12-21): the keeper's
  sheet is the scene's, so the engine heard only the step onto the counter.
  `onBazaarStall` now resolves to the offer taken (`BazaarOffer.id`, such as
  `buy:oran_berry`), null for a stall left with nothing, or undefined when
  no sheet opened. The engine passes the first two to `onPlayerInput` as a
  `bazaar` choice with the stall's key. The log writes it as `Zk.n` or `Zk-`
  (fleet job 11056, 2026-12-22): `k` is the stall's digit in pmd-contracts'
  `SEEDED_LOG_BAZAAR_STALLS`, `n` the offer's name, `-` none taken. api-time
  has to run the contract that reads `Z` before a client that writes it
  ships, or it refuses that log.
- **The Trawl omen's pick** (doc 95 §4.4, 2026-12-21): a `trawl` choice with
  the kept item's key, or null, written `T.n` or `T-`. It follows the floor's
  `#n`, since the pick is asked as the floor begins.
- **Floors and reloads**: a floor's arrival writes `#n`, and the log is kept
  on the device as it stands then (`localStorage`, one key per attempt,
  `seeded-log-store.ts`; not the save, which would carry ~100 kB to every
  device). A reload replays the floor from its arrival, so it reopens that
  copy and writes `r`: the first try's commands go with the try, and a
  reviewer sees the floor was played again. A resume with no copy of its
  floor (cleared storage, another device) writes `~`, a gap, before the
  floor rather than pass the log off as whole.
- **The upload**: the whole log is kept as the run ends, and
  `SeededAttemptsService.end` sends it as the end's `log`, the first time
  and on each resend of a pending end. It goes only when it passes the
  route's schema, so a mangled copy never costs the attempt its end. Once
  the server answers (recorded or refused) the kept copy is dropped; one
  whose end never goes ages out after eight days
  (`BALANCE.seededInputLogKeepMs`). An api-time on the contract before this
  strips the unknown key, so the client needs no wait on the server.

#### §5.3.3 The public weekly board, review and Report as built (SR-7, fleet job 10377, 2026-12-17)

The shapes are pmd-contracts' (`seeded-public-board.ts`); the admin ones
are `@singularity/contracts`' (`PmdAdminSeeded*`).

- **The board** is `GET /pmd/seeded/board/public?mode=weekly&key=<week>`,
  open to guests. It ranks every live account's best ended Weekly Trial
  attempt of the week the way the friends board ranks (the deepest floor,
  then the server's time; ties share a rank), at most 50 rows, plus the
  caller's own row as `own` when it ranks lower. The weekly was the only
  mode with a public board until SR-8 added the daily behind its team check
  (§5.3.1). A row carries the player's chosen name or pseudonym and
  `entryId`, the attempt's id, which Report takes. It never carries an
  account id, an `attemptKey`, a seed or a turn count.
- **The review hold** covers the top 10 ranks (`SEEDED_PUBLIC_BOARD_LIMITS.heldRows`;
  a tie at the cut is held as a whole). A row there reads `pending` until
  an admin clears its attempt. A cleared attempt reads `cleared` wherever
  it ranks afterwards, and a row below the hold that nobody reviewed reads
  nothing. An attempt the admin removes leaves every public board, and the
  account's next best attempt takes its place. A review can be redone, so a
  removal can be undone by clearing. Pending rows keep their result and
  their rank: the hold labels a result, it does not hide it.
- **Report** is `POST /pmd/seeded/board/reports {entryId, note?}`, for
  signed-in players only. It writes a `pmd_seeded_report` row, one per
  reporter and attempt, and at most 10 in any rolling 24 hours
  (`SEEDED_REPORT_LIMITS`). It changes nothing on the board. Each report
  feeds the admin signals: the reported account raises `seeded_run_reported`
  (`warn`, with the attempts' ids) until an admin has reviewed every
  reported attempt, either way. The attempt also joins the review queue.
  The refusals are keyed: `seeded.entry-unknown`, `seeded.self-report`,
  `seeded.already-reported` and `seeded.report-limit`.
- **The input log is kept.** The end's `log` is stored on the attempt
  (`pmd_seeded_attempt.input_log`, a lazy column, so no report reads it). A
  repeat end that brings a log the first end lacked fills it in.
- **The admin review** (client-time's PMD admin, "Seeded runs") reads three
  routes:
  - `GET /admin/pmd/seeded/review` is a week's queue: the held attempts by
    rank, then the reported ones by report count. `open` lists only the
    attempts nobody has reviewed.
  - `GET /admin/pmd/seeded/attempts/{id}` is one attempt as a reviewer
    reads it. It has each checkpoint's server receipt against the pace
    rule's floor (`(floor − 1) × paceMsPerFloor`) with its split, the
    account's admin signals at the time of reading, the board reports, and
    the input log both raw and summarized per floor
    (`summarizeSeededInputLog`: commands, actions by type, replays after a
    reload, and gaps).
  - `POST /admin/pmd/seeded/attempts/{id}/review {verdict, reason}` clears
    or removes an attempt. Reading needs `pmd:players:read` and reviewing
    needs `pmd:players:write`, as the save review does.
- **The game's board view** is the friends board's dialog. On the weekly
  it offers Friends and Everyone. Everyone is the public board, readable
  by a guest, with "Pending review" written in words, a line explaining
  the hold, and a Report button on each row except your own.
- **A migration is needed** for the new columns and the new table. An
  operator generates it (`migration.create`). Nothing here hand-writes one.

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
  belongs after phase 4, if ever. The Weekly Trial's rewarded attempt (§10,
  #7234) is not one: it pays by depth reached on your own attempt, never by
  place.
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
   verifies. The owner reopened this on 2026-12-19 for the weekly's one
   rewarded attempt only (#7234); §10 plans it, recruits stay out.
4. **The daily's one attempt in phase 1.** **Decided:** enforce it in the
   save, as asked, knowing that a wiped save gets another attempt. The
   alternative is unlimited attempts until phase 2 can enforce the rule.
5. **The weekly's preset teams.** **Decided:** a schedule table in
   pmd-contracts, authored like dojo bouts, with one row per week rotating
   like `RAID_SCHEDULE`. The first rows are written in SR-1 and reviewed in
   its pull request. Later rows are added to the table in the same way.
6. **The weekly's contents.** **Decided:** **pin them** (no contents salt on
   the weekly), so a preset team meets the same items too. The daily keeps
   the owner's reroll. The alternative is the reroll on both. §10.4
   reconciles this with §9's reroll rule (#7234, §10.8 Q-W5).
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
| SR-4 | 2 | Attempt tickets, checkpoints with a pace rule, end, and the server-held seed (the version's salt, §9.2.4) | api-time + pmd-contracts routes | SR-3, #5940, salt-api (§9.2.6) |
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

### §9.2 The server-held salt (planned by fleet job 9471; client built by fleet job 9553)

**Client status (fleet job 9553, 2026-12-14).** salt-client is built:
`LayoutSeedService` (`features/dungeon/services/`, its request a lazy chunk,
`layout-seed-fetch.ts`), the run's seeds as `RunSeeds`
(`shared/lib/run-seeds/`), `PmdRunState` v18 (`publicSeed`, `layoutSource`),
the rescue code's offline bit (reserved bit 0), and `GENERATOR_VERSION` 17
with its `SEEDED_GENERATOR_PINS` row from 2026-12-15. A rescue code the
rescuer types in resolves at the gate (`claimedRescueSeed`), and a mission
code in the code dialog before it closes. `floor-purity.spec.ts` kept every
hash; only its `PINNED_GENERATOR_VERSION` moved with the version.

The owner's pick (2026-12-12): the visible seed stays public, and a salt the
server holds for each game version makes a run reproducible by the server,
so it can verify a run later, and a version change retires old seeds. This
section is the plan for it, written on 2026-12-13 against the code of that
day. It settles the route (§9.2.2), what a run started offline plays on
(§9.2.3), and the generator bump and how it relates to SR-4 and #5940
(§9.2.4). The tickets are in §9.2.6.

#### §9.2.1 What the salt can and cannot keep

- **A client that plays a floor holds its seed.** Floors are built on the
  client (doc 10 §2), so whatever the salt turns a public seed into reaches
  every player who plays it. What the server can keep to itself is the salt,
  not the result. Nobody can turn a public seed **they chose** into its
  floors without asking the server, and nobody can do it in bulk.
- **Two seeds, from here on:**
  - The **public seed** is the number a player sees and shares: the
    `seed` field of an expedition code and of an SOS code, and the number on
    the Share seed line (§9.1).
  - The **layout seed** is the number the floors are built from. It is what
    `DungeonRunService.runSeed()` holds today, and it keeps that name and
    meaning, so `floorSeed(floor)`, the contents salt, the parked-run guard
    and the party's rejoin all read it unchanged. Today the two seeds are the
    same number.
- **A layout seed travels freely once a run exists.** A party follower gets
  it from the starter, and a rescuer from the rescue board (§9.2.3). That
  gives away nothing the salt protects: the pair belongs to a run somebody
  already played, and the rule is about a public seed somebody chose.
- **It does not stop a modified client.** Such a client can build floors
  from any layout seed it likes. What it cannot do is say which public seed
  those floors belong to. That is the property a later check relies on: a
  recorded run names its public seed and its generator version, and the
  server derives the layout seed itself.

#### §9.2.2 The route: `GET /pmd/seeds/layout`

- **Request:** `GET /api/pmd/seeds/layout?generator=<V>&seed=<P>`.
  - `V` is the client's own `GENERATOR_VERSION`. A client only ever asks
    for its own version.
  - `P` is the public seed, an unsigned 32-bit integer in decimal.
  - It is one seed per request. There is no batch form, now or later.
- **Answer:** `200 { generator: V, seed: P, layoutSeed: L }`, where `L` is
  unsigned. The client starts the run from `L | 0`, as `seedFor` does for a
  code.
- **The derivation.** pmd-contracts owns the formats, and api-time owns the
  key, the same split as `pseudonymMessage` / `pseudonymFromDigest` and
  `PseudonymService`:
  - **The salt for version V** is `HMAC-SHA256(master, "pmd-layout-salt:v1:" + V)`.
    `master` is one env secret, `PMD_LAYOUT_SALT_SECRET`. This gives one
    salt per version without a new secret at every bump. Every version's
    salt can still be derived later, so an old recorded run can be checked
    long after its version stopped being played.
  - **The layout seed** is `L = HMAC-SHA256(salt_V, "pmd-layout:v1:expedition:" + P)`,
    taking the first four bytes of the digest, big-endian.
  - **The `expedition` tag is a domain.** `daily:<dayKey>` and
    `weekly:<weekKey>` are reserved for SR-4 (§9.2.4). The route only ever
    builds the `expedition` message, so it cannot be asked for a day's
    floors.
- **"Game version" means the generator version.** The owner said "one salt
  per game version", and this plan reads that as `GENERATOR_VERSION`, not
  the build stamp (`version.json`). The build changes several times a day
  while floors stay the same, and a salt per build would retire every shared
  seed at every deploy. The generator version moves exactly when a seed's
  floors move, and rescue codes and the seeded runs' pins
  (`SEEDED_GENERATOR_PINS`) already treat it as the version that matters.
- **Which versions it answers.** It answers any `V` from the **oldest live
  version** up to 255 (the code's 8-bit field).
  - The oldest live version is the generator pinned for yesterday's game day
    (`seededGeneratorVersionFor`, read from the pmd-contracts api-time was
    built with). A client that has not reloaded since the last bump keeps
    working for one game day, and nothing older does.
  - A version newer than api-time knows of is answered too. Its salt can be
    derived like any other, so a pmd-online deploy never has to wait for
    api-time to learn the new number.
  - An older version gets `410 generator_retired` with the oldest live
    version. That is how "a version change retires old seeds" happens: an
    old build gets no answer for any public seed, including the ones it
    shared.
- **Who may ask:** anyone, guests too. Guests play expeditions, and a route
  that required an account would make every guest's run an offline seed
  (§9.2.3).
  - It uses `UserThrottlerGuard` with a named bucket `seed-layout` in
    `app/throttlers.ts`, keyed by user id, or by IP for a guest, like the
    market's.
  - The bucket is the "nobody computes them in bulk" half. It allows a
    burst of a few runs a minute and a few hundred a day. The api-time
    ticket sets the exact numbers, and a player who reaches them still
    plays (§9.2.3).
- **Errors:**
  - `400` for a malformed `V` or `P`.
  - `410 generator_retired`, as above.
  - `429` with `Retry-After`.
  - `503 layout_salt_unconfigured` when the secret is not set.
- **What api-time stores:** nothing. The route is a pure function of the
  secret, `V` and `P`. It keeps no table and logs no seeds. A recorded
  attempt (SR-4) keeps its own rows.
- **No secret, no boot failure.** In production, with the secret unset, the
  route answers 503 and logs one error at boot. Nothing else in api-time
  depends on it, and clients fall back to the offline rule. Outside
  production, a fixed development secret applies, as
  `PSEUDONYM_DEV_SECRET` does. Creating the production secret is the owner's
  step at deploy time (a credential). The tickets prepare everything
  around it.

#### §9.2.3 What a run started offline plays on

**The rule:** a run that gets no answer plays its public seed **unsalted**
(`L = P`) and is marked as an **offline seed** for its whole life. That
mark goes into every code it mints. An offline seed is never ranked or
recorded (SR-4 already refuses an attempt it did not issue), and anyone can
replay it with no server. The cases:

| Situation | What happens |
|---|---|
| A fresh run (no code), and the route answers | The client drew `P` (`freshSeed()`) and plays `L`. A salted run |
| A fresh run, no answer | It plays `L = P`. An offline run. "No answer" means a build with no api-time (the community build, `apiBaseUrl: ''`), a network error, a 5xx, a 429, or no reply within `BALANCE.layoutSeedTimeoutMs` (about 3 s; the client ticket sets it). A timeout is reported to `ConnectionHealthService.record`. A `410` here (the client is a retired build) also plays offline: those are this build's own floors |
| A salted code (an expedition code or an SOS code), and the route answers | The run plays `L` |
| A salted code, no answer | **Refused, by name:** "This seed needs a connection to the game's server. Try again when you are online." It never plays other floors under the code's name. That is the rescue code's own rule (`generator-version.ts`). A `410` is refused as an out-of-date build ("Reload for the update") |
| An offline code (its offline bit is set) | `L = P`, no request, works for everyone, online or not |
| A party follower | Never asks. The starter's `RunStartPayload.runSeed` is already the layout seed. Two optional fields, `publicSeed` and `layoutSource`, give the follower the starter's Share seed line. An offline starter's party plays offline |
| A rescuer from the rescue board | Never asks. The job's `seed` stays the fallen run's layout seed (`PostRescueRequestSchema.seed`, unchanged), so a board rescue works as it does today |
| A reload or a resume | Never asks again. The run state holds the layout seed (`runSeed`), the public seed and the mark |
| A run that knows only its layout seed (a board rescue, or a follower whose starter is on an older build) | Shares `L` as an offline seed. That is the same floors, and it is honest about having no public seed |

- **Why unsalted and not something cleverer.**
  - The alternative is a stock of server-minted `(P, L)` pairs fetched
    while online and spent offline. It would make offline runs salted too.
    It costs a stored stock, a batch the route otherwise never serves, and
    it still fails on a first launch offline.
  - Offline runs rank nothing either way. So the cheapest rule that never
    blocks play, and never builds the wrong floors under a code, is the
    rule.
- **No waiting at the gate.** The Set Out gate asks for a fresh run's
  layout seed as soon as it opens, while the player is still choosing, so
  a run start normally finds the answer already there. The bound only
  matters when the network is down.
- **The run never changes mid-run.** An offline run whose connection comes
  back stays offline to its end. Its floors were already built from `P`.
- **What "retires" means for an offline seed.** Nothing about an offline
  seed is server-held, so a version change retires it the way it retires
  codes today: the code names its generator, and a newer build refuses it.

#### §9.2.4 The generator bump, SR-4 and #5940

- **Applying the salt needs one `GENERATOR_VERSION` bump** (16 → 17, or the
  next number if another bump lands first). From the same public seed, the
  salted build builds other floors than v16 did. Without the bump, a v16
  expedition code would decode on the new build and walk the wrong floors
  under its own name: the hazard `generator-version.ts` exists to prevent.
  The bump retires every outstanding code, including the posts in the
  `seeds` channel (§9.1). That is the cost, and it is the same cost every
  generator bump has.
- **`floor-purity.spec.ts` will not catch it.** That spec pins the floors
  built from a layout seed, and the salt changes how a public seed becomes
  a layout seed, which happens before any floor is built. So the client
  ticket bumps the version by hand. It writes the history entry ("17: a
  public seed is no longer the layout seed"). It adds a spec that pins the
  derivation's identity (the contracts' `v1` message format and its
  `expedition` tag) next to the version, so a later change to the
  derivation goes red pointing at `generator-version.ts`.
- **The pin row** (the rule until generator 22; §12 replaced it). The bump
  appends a `SEEDED_GENERATOR_PINS` row: version 17 from the game day after
  it ships.
  - The table is already one row behind. The v16 bump on 2026-12-12
    appended none, so the table still ends at 15. No spec holds the newest
    pin equal to `GENERATOR_VERSION`.
  - That matters before the salt does. SR-2's refusal would turn every
    current build away from the daily, and the oldest-live rule (§9.2.2)
    reads the same table. The first ticket in §9.2.6 fixes it on its own.
- **The codes need no new format.** The offline mark is one of the 10
  reserved bits, so the code stays the same length. A v16 build that reads
  a v17 offline code fails on the reserved bit ("a newer rescue-code
  feature"). It reads a v17 salted code as from another generator. Both
  tell the player to update, so `RESCUE_CODE_FORMAT_VERSION` stays 1.
- **SR-4's server-held seed is this salt.**
  - §4.2 gives the daily's server-held seed as an HMAC of the day key under
    a server secret. That secret is `salt_V` for the day's pinned version.
    The daily is `HMAC(salt_V, "pmd-layout:v1:daily:" + dayKey)` and the
    weekly is `HMAC(salt_V, "pmd-layout:v1:weekly:" + weekKey)`. SR-4's
    `GET /pmd/seeded/today` releases them from the day's start. The route
    above cannot be asked for them (§9.2.2).
  - So SR-4 adds no second secret and **no generator bump of its own**.
    Moving the daily onto the server-held seed changes which floors a
    **day** has, from a stated game day, under the pin table's own rule.
    No code carries a daily, so nothing outstanding is retired.
  - SR-4 therefore depends on the salt's api-time ticket as well as on
    SR-3 and #5940 (§8).
- **#5940 gates SR-4, not the salt.**
  - The salt ranks nothing, reads no save, signature or plausibility flag,
    and needs nothing from save verification. By the owner's own rule for
    phase 1 ("build it only if it needs nothing from #5940"), its tickets
    start without waiting.
  - Landing it early also retires fewer of the `seeds` channel's posts than
    landing it beside SR-4 would.
  - If the owner would rather hold it for SR-4's release, nothing in this
    plan changes except the tickets' order.

#### §9.2.5 Behavior (decided)

- The salt is per **generator** version, derived from one master secret
  (§9.2.2).
- Offline means the public seed unsalted, marked, never ranked. A salted
  code with no answer is refused, never played unsalted (§9.2.3).
- The run seed keeps meaning the layout seed. The public seed and the mark
  are new fields beside it (§9.2.1).
- Board rescues and party followers carry the layout seed and never ask
  (§9.2.3).
- One generator bump, made by the client ticket. SR-4 reuses the salt and
  needs no bump. The salt does not wait for #5940 (§9.2.4).

#### §9.2.6 Tickets

Four, in order. These are proposals by fleet job 9471. They are filed from
the job's final message, and they have no ids yet (Open items).

```
FLEET_TICKET_BEGIN
Seeded runs: append the missing v16 generator pin, and hold the newest pin equal to GENERATOR_VERSION
key: pin-drift
touches: libs/pmd-shared/pmd-contracts/src/seeded-gen.ts, libs/pmd-shared/pmd-contracts/test/seeded-gen.spec.ts, apps/pmd-online/src/app/features/dungeon/lib/dungeon-generator/generator-pin.spec.ts
apps: pmd-online, singularity
pmd-online doc 87 §9.2.4. GENERATOR_VERSION went 15 → 16 on 2026-12-12 (87c5a7fe7) and SEEDED_GENERATOR_PINS (pmd-contracts seeded-gen.ts) still ends at version 15, so SR-2's generator pin would refuse the daily on every current build. Append { fromDay: <the game day after this lands>, version: 16 } (append only; no seeded run has been played yet, so no day is re-pinned). Add a pmd-online spec (generator-pin.spec.ts beside generator-version.ts) asserting the newest SEEDED_GENERATOR_PINS row's version equals GENERATOR_VERSION, so the next bump that forgets the row goes red; say so in generator-version.ts's "When to bump". Acceptance: pmd-contracts build and node tests; pmd-online eslint on the changed files, typecheck, test:dir src/app/features/dungeon/lib/dungeon-generator.
FLEET_TICKET_END
```

```
FLEET_TICKET_BEGIN
pmd-contracts: the layout-seed derivation formats, the GET /pmd/seeds/layout schemas and golden vectors
key: salt-contracts
depends_on: pin-drift
touches: libs/pmd-shared/pmd-contracts/src/layout-seed.ts, libs/pmd-shared/pmd-contracts/src/core.ts, libs/pmd-shared/pmd-contracts/src/index.ts, libs/pmd-shared/pmd-contracts/test/layout-seed.spec.ts
apps: singularity
pmd-online doc 87 §9.2.2. A new layout-seed.ts, browser-safe and with no crypto of its own (api-time owns the HMAC, as with pseudonymMessage / pseudonymFromDigest): layoutSaltMessage(version) = "pmd-layout-salt:v1:" + version; layoutSeedMessage(domain, input) for the domains 'expedition' (input: the public seed, unsigned decimal), 'daily' (a day key) and 'weekly' (a week key), "pmd-layout:v1:<domain>:<input>"; layoutSeedFromDigest(bytes) = the first four bytes big-endian as an unsigned 32-bit integer; oldestLiveGeneratorVersion(dayKey) = seededGeneratorVersionFor(the game day before dayKey); LAYOUT_SEED_MAX_GENERATOR = 255. Zod schemas for the query { generator, seed } (integers, seed 0..2^32-1, generator 1..255) and the 200 body { generator, seed, layoutSeed }, plus the error codes generator_retired (with oldestLive) and layout_salt_unconfigured. Golden vectors: a fixed test master secret, three versions and five public seeds per domain → their salts and layout seeds, computed once with node:crypto in the spec and exported as LAYOUT_SEED_VECTORS so api-time's spec checks its HMAC against the same numbers. Acceptance: pmd-contracts build and node tests; the browser tsconfig accepts the file.
FLEET_TICKET_END
```

```
FLEET_TICKET_BEGIN
api-time: GET /pmd/seeds/layout, the layout seed under each generator version's salt
key: salt-api
depends_on: salt-contracts
touches: apps/api-time/src/app-modules/pmd/seeds/**, apps/api-time/src/app-modules/pmd/pmd.module.ts, apps/api-time/src/app/throttlers.ts, apps/api-time/env.schema.json
apps: api-time
pmd-online doc 87 §9.2.2. A LayoutSeedService beside PseudonymService's pattern: master = env PMD_LAYOUT_SALT_SECRET (trimmed); outside production a fixed development constant; in production with it unset the route answers 503 layout_salt_unconfigured and the service logs one error at boot, and nothing else fails. salt_V = HMAC-SHA256(master, layoutSaltMessage(V)), memoized per version; L = layoutSeedFromDigest(HMAC-SHA256(salt_V, layoutSeedMessage('expedition', P))). The controller: GET /pmd/seeds/layout?generator&seed, open to guests, UserThrottlerGuard with a named bucket seed-layout in app/throttlers.ts (keyed by user id, by IP for a guest; a burst of a few a minute and a few hundred a day, the numbers in config with a comment); 400 on a bad query, 410 generator_retired below oldestLiveGeneratorVersion(today's game day), 200 for any V from there to 255. One seed per request, no batch form, no table, no seed in any log. Expose the service's daily/weekly derivation as methods for SR-4 but route nothing for them. Specs: LAYOUT_SEED_VECTORS reproduce; the retired and future-version cases; the 503 path; the throttle bucket is attached (as no-save-to-vault.spec.ts checks the market's). Creating PMD_LAYOUT_SALT_SECRET in production is the owner's step at deploy and is not part of this ticket. Acceptance: api-time lint, both typechecks, unit + integration.
FLEET_TICKET_END
```

```
FLEET_TICKET_BEGIN
pmd-online: salted layout seeds for expeditions, the offline rule, the offline code bit and GENERATOR_VERSION 17
key: salt-client
depends_on: salt-api
touches: apps/pmd-online/src/app/features/dungeon/**, apps/pmd-online/src/app/features/town/scenes/hub-world/**, apps/pmd-online/src/app/features/multiplayer/lib/protocol.ts, apps/pmd-online/src/app/features/multiplayer/lib/parse.ts, apps/pmd-online/src/app/core/services/database/**, apps/pmd-online/src/app/core/services/save/suspended-runs.ts, apps/pmd-online/src/app/shared/config/balance.config.ts, apps/pmd-online/public/i18n/**, apps/pmd-online/i18n/translation-state.json, libs/pmd-shared/pmd-contracts/src/seeded-gen.ts
apps: pmd-online, singularity
pmd-online doc 87 §9.2.3 and §9.2.4. A LayoutSeedService in features/dungeon/services: resolve(P) → { publicSeed, layoutSeed, layoutSource: 'salted' | 'offline' } over pmdApiFetch to GET /pmd/seeds/layout with the client's GENERATOR_VERSION, bounded by BALANCE.layoutSeedTimeoutMs (about 3000; a timeout goes to ConnectionHealthService.record); started from the Set Out gate's opening so a fresh run usually has its answer ready. Expedition starts (capRunKind() === 'expedition') only: the pit, a raid, a dojo bout, a story run, the tutorial and the seeded runs keep L = P. The doc's table is the spec: a fresh run with no answer plays L = P as offline; a salted code with no answer is refused by name, and a 410 as an out-of-date build (keys in en, es and ja, pnpm run i18n:state); an offline code plays L = P with no request. runSeed keeps meaning the layout seed; PmdRunState gains publicSeed and layoutSource (schema bump, one migration strategy: old rows get publicSeed = runSeed and 'offline', which is what they were; pnpm run generate:save-schema-fixture), mirrored in suspended-runs.ts. RunStartPayload gains optional publicSeed and layoutSource (parse.ts validates them); followers never ask. The rescue code spends reserved bit 0 as offline (RESCUE_CODE_FORMAT_VERSION stays 1); mission and SOS codes carry the public seed and the bit; share-seed.ts shows the public seed and says "offline seed" when marked, and a run with no public seed shares its layout seed as offline. pinNextRunSeed pins an offline seed, so e2e-floor-seeds.ts is unchanged; the e2e build's /api routes stay stubbed. Bump GENERATOR_VERSION to 17 with its history entry, add the spec pinning the derivation's identity beside it, and append the v17 SEEDED_GENERATOR_PINS row (the game day after the deploy). combat-replay.golden.spec.ts and floor-purity.spec.ts stay green unchanged. Acceptance: eslint on the changed files, typecheck, test:dir on every changed folder, the AOT run for a changed template's folder, validate:story-keys, lint:spelling; the full suite runs in the pointer-bump gate.
FLEET_TICKET_END
```

## §10 The one rewarded Weekly Trial attempt (#7234)

_Planned by fleet job 10655 on 2026-12-20, against the code of that day.
**Approved by the owner on 2026-12-20**, every recommended pick in §10.8
as written. The build tickets were filed the same day by fleet job 10697
(§10.9)._

> **Owner (2026-12-19, #7234, round 3):** "one rewarded attempt a week", and
> "be more thorough about this and make sure we are adding satisfying
> mechanics for players".

What this section settles: what the Weekly Trial pays and why it is worth
playing for (§10.2), how the one attempt that pays is chosen (§10.3), why it
cannot copy an item (§10.4), what the weekly board ranks (§10.5), and whether
the Daily Descent gets the same treatment (§10.6). Its picks are the
owner's decision since 2026-12-20 (§10.8).

### §10.1 Today's rules, and what pinned floors would hand out

**The rules as built**, read in the code on 2026-12-20:

- **Unlimited attempts.** `SEEDED_ATTEMPT_CONFIG.dailyAttemptsPerDay` is 1
  and binds only the daily. The weekly has no limit on the server
  (`seeded-attempt.ts`: "the weekly's are unlimited") or in the save
  (`beginSeededAttempt` refuses only a second daily).
- **The best counts.** The save keeps the week's best (`best`, by
  `betterSeededResult`: deeper, then a clear, then faster). The friends board
  ranks each account's best ended attempt of the week
  (`SeededBoardResponseSchema`).
- **The contents are pinned.** `seededWeekFor` returns `contents: 'pinned'`
  (§7 Q6), so every attempt of every player meets the same items on the
  same tiles, the same Kecleon stall and the same shiny coats. The daily
  rerolls them for each attempt (`contents: 'rerolled'`).
- **Nothing persists.** No item, Poké, level, recruit or move leaves a
  seeded run (§5.1.1). The run starts from the preset's bag and ends on the
  result screen, and the town bag never enters it.

**So nothing is duplicated today.** An attempt that keeps nothing has
nothing to copy. Duplication appears only when something comes home, and the
cheapest thing to send home, the floor loot, is exactly what pinning makes
copyable.

**What pinned floors would hand out if the loot came home.** The numbers
come from the generator's tables: `floorItemDensityByDL` (a floor lays
density − 1 to density + 2 item tiles, so density + 0.5 on average), the
Pit's ramp `pitDungeonLevel` (DL = 3 + ⌊0.75 × floor⌋, the weekly's own
ramp), `moneyPileChance` 0.22, a pile of about `moneyPilePerDL` × DL, and
`treasureShare` (10 in 491 item draws a Key or a floor box). Buried items
(one to four a floor, inside walls) are left out, because only a tool opens
them.

| One attempt that reaches | Item tiles | Items (of which treasure) | Poké piles | Poké |
|---|---|---|---|---|
| B10F | ~32 | ~25 (~0.5) | ~7 | ~290 |
| B25F | ~94 | ~74 (~1.5) | ~21 | ~1,650 |
| B50F | ~220 | ~172 (~3.5) | ~48 | ~6,900 |
| B99F (a clear) | ~490 | ~382 (~8) | ~108 | ~27,800 |

On pinned floors every replay is the same haul again, on the same tiles:

| Replays a week to B25F | Items | Poké | Who |
|---|---|---|---|
| 1 | ~74 | ~1,650 | anyone |
| 5 | ~370 | ~8,250 | a keen player: about an hour each, at the ~2.5 minutes a floor `dungeonMoneyWarnThreshold`'s comment measures |
| 20 | ~1,480 | ~33,000 | a player with a free weekend |
| ~1,680 | ~124,000 | ~2,800,000 | a script at the pace rule's bound: floor 25 no sooner than 24 × 15 s = 6 minutes after the open, all week |

The targeted form is worse than the table. The floors are public within the
week, so a player who finds a treasure box on B12F can walk straight to it,
take it, give up, and open again: one copy of that box every 2¾ minutes to a
scripted client (11 × 15 s), about 3,600 a week. That is the duplication the
owner's rule in §9 exists to prevent, and §9's own answer (the contents salt)
is unavailable here, because the weekly pins its contents on purpose.

**The conclusion that shapes everything below:** the Weekly Trial's floor
loot never comes home, rewarded attempt or not. What the rewarded attempt
pays is granted by the server, from the server's own tables, and never read
off the bag.

### §10.2 What the rewarded attempt pays, and why it feels good

#### The candidates, weighed

| Candidate | What exists today | What it would take | Verdict |
|---|---|---|---|
| **Depth milestones** (Poké and an item, by the deepest floor reached) | The Post's server-held credits: `MARKET_CONFIG.raidPostCreditPoke` (2,000 vault Poké a raid claim), `rescuePostCreditPoke` (750), `coinFlipPostCreditPoke` (300), and a rolled item on a hard enough board notice (`postCreditItemDifficulty`). The raid claim (`POST /pmd/raid/claim`) is one a week, keyed by the server's game week and rolled on the server | A grant row per account and week, a vault credit and a server roll, all on the raid claim's pattern | **Yes**, capped. The vault is the one store a save edit cannot reach, so the credit lands where it is the server's and not the save's |
| **A weekly ribbon or title** | No title system. **Player badges do exist** (`PLAYER_BADGES` in pmd-contracts `home.ts`, #6137): ids the account holds, carried on every player card (my card, friends, homes, visits and Zosma's world card), up to `PLAYER_BADGES_MAX` (16), each shown as an ngx-ui icon plus its name in words (`player-badges.ts`). The wire already accepts any well-formed id, "achievement badges, say" | Badges: append ids to `PLAYER_BADGES`, have api-time derive them from the grant rows, add a `PLAYER_BADGE_VIEWS` row and two keys each. A title would need a new system: a title list in the contracts, an earned set on the server, a chosen-title field on the card and the world presence, a chooser, and a nameplate on the canvas (`addReadableWorldText`), the size of #6137 again | **Badges, yes.** A title is not worth a new system when the badge already shows on every card. A PMD-style ribbon on a Pokémon is out too: the preset team is nobody's Pokémon |
| **A cosmetic shown only on a board** | The friends board (SR-5) is built. The public board (SR-7) is not, and waits on #5940 | A seal column on the board's row | **Yes, small:** each row shows the seal its rewarded attempt reached (§10.5). A board-only cosmetic would reach friends only until SR-7 ships |
| **A wearable trophy** | Earned wardrobe pieces exist (`unlock: 'earned'`, `earnedBy`, the locked hint `story.wardrobe.earn.<earnedBy>`, the café's five) | One new piece of art through the wardrobe's pipeline (`docs/art/wardrobe-src`, `convert:wardrobe-art`), owned when the account's card carries the clear's badge, so the server's badge, not the save, decides it | **Yes, for a clear only** (§10.8 Q-W1). It is the reward a player shows off in town, which is what makes a top tier feel earned |
| **Egg steps** | Doc 91 §2.2: a step counts only while the Egg rides in the run's bag, and the count is the client's. A seeded run leaves the town bag in town, so an Egg never walks in one today (`EggWalkHost.carrying()` reads the run's bag) | In the rewarded attempt, `carrying()` answers for the Egg waiting in the town bag instead of the run's bag. Steps stay the client's, as doc 91 decided for every dungeon | **Yes.** It cannot make an Egg (only a board notice does, doc 91 §3.1) or hatch one early (the day half is the register's, checked on the server), so it costs nothing to trust, and a player carrying an Egg gets a reason to play the Trial this week |

Rejected outright: floor loot (§10.1), recruits or any Pokémon (§7 Q3's
rejected alternative still holds), levels, and Guild rank points, which buy
bag slots and storage (`rank.config.ts`), so a reward in them is progression
a modified client would buy with a forged report.

#### The proposed reward table

Every number lives in one table in pmd-contracts, `SEEDED_WEEKLY_REWARD`,
which api-time grants from and the client shows from, as `MARKET_CONFIG` is
shared. The rewarded attempt earns every seal up to the deepest floor the
server **accepted** for it (a checkpoint, or the end's own floor), never a
refused one.

| Seal | Reached | Vault Poké (running total) | Trial Chest roll | Badge, once per account |
|---|---|---|---|---|
| — | below B10F | 0 | — | — |
| **I** | B10F | 300 (300) | — | — |
| **II** | B25F | +500 (800) | — | `trial-explorer` |
| **III** | B50F | +700 (1,500) | one roll | `trial-expert` |
| **IV** | B75F | +1,000 (2,500) | — | — |
| **V** | B99F cleared | +1,500 (4,000) | a second roll | `trial-master`, and the Trial Laurel to wear |

- **`trial-veteran`**, a fourth badge, for ten different game weeks whose
  rewarded attempt reached seal II. The rotation is eight presets
  (`SEEDED_WEEKLY_SCHEDULE`), so ten weeks means playing every preset at
  least once.
- **The Trial Chest** is rolled on the server at the grant and deposited in
  the Post Vault, as a board notice's item credit is. Its rows are items the
  Post already lists (`market-items.generated.ts`), four of them rank-up
  rewards today (`rank.config.ts`): `reviver_seed` ×2 (weight 30),
  `max_elixir` (25), `joy_seed` (15), `all_mach_orb` (10), `wonder_orb`
  (10), `luminous_orb` (8), `golden_seed` (2).
- **Egg steps.** Every step the leader walks in the rewarded attempt counts
  for the Egg waiting in the town bag, up to `BALANCE.eggs.hatchSteps`
  (250), the cap the Egg already has, so a few floors of walking finish
  the steps half of a hatch.
- **The card shows the highest depth badge only** (`trial-master` hides
  `trial-expert` and `trial-explorer`), plus `trial-veteran`: at most two of
  the 16 slots.
- **Caps, per account per game week:** 4,000 vault Poké, two Trial Chest
  items, 250 Egg steps. Badges and the Laurel are granted once per account,
  ever.

**How that compares.** A raid claim pays 2,000 vault Poké and a legendary
once a week. A clear of the Weekly Trial is about four hours of play at
~2.5 minutes a floor, the hardest weekly thing in the game, and pays twice
the raid's Poké and no Pokémon. Seal II, the one most players will reach,
pays 800, a little over a rescue. The same run's floors would have paid
~27,800 Poké if the loot came home (§10.1), so the seals are a fraction of
what the run itself hands the player inside it.

#### Why it feels good

- **Scout, then declare.** Practice is free and the floors are pinned, so
  the week is a puzzle a player learns: where the stairs are, which room
  holds the Reviver Seed, which floor the preset struggles on. The declared
  attempt is the test of what they learned. Pinned contents, which make loot
  dangerous, are what make practice worth doing.
- **A seal, once banked, is kept.** A seal is banked the moment the server
  accepts the checkpoint that reaches it, so a faint on B60F still pays seal
  III. The only risk in going on is not going deeper. The run says so as it
  happens: on the accepted checkpoint of B10F, B25F, B50F and B75F a line
  reads "Seal II banked: 800 Poké waiting at the Post" (keyed, in en, es
  and ja).
- **The result screen pays out.** The seals reached, the Poké, the chest's
  item revealed, a badge earned for the first time, and the Laurel on a
  clear. A practice attempt's screen says what the rewarded one would have
  paid at that depth, so practice shows the target.
- **Something to show.** The badge travels on every player card, Zosma's
  included, and the Laurel is worn in town. A friend who sees it knows what
  it took.
- **A weekly habit.** A new preset each week, the veteran badge over ten
  weeks, and an Egg that walks while you play.

### §10.3 How it is chosen

| | **A. The first attempt** | **B. Marked before it opens** (recommended) | C. Marked after the result |
|---|---|---|---|
| Rule | The week's first recorded attempt is the rewarded one | The player says "this one counts" at the gate, and the open carries it: `rewarded: true` on `POST /pmd/seeded/attempts` | The player picks one of the week's finished attempts |
| Practice | Impossible before the reward: the first look at the floors is the attempt | Unlimited, before or after | Unlimited |
| Risk | A misclick or a curious first look spends the week | A player who forgets to mark plays a great run for nothing. The gate asks every time while the reward is unspent, so nobody forgets twice | It is best-of-N with extra steps: the reward pays the best of all attempts |
| Verdict | Simple, but it punishes learning the week | **The pick** | **Refused:** a mark made after the result is best-of-N |

**How B behaves:**

- **The gate asks.** While this week's reward is unspent, entering the
  Weekly Trial offers two buttons, **Rewarded attempt** and **Practice**,
  and the rewarded one confirms first ("This is your one rewarded attempt
  this week. It counts however it ends."). Once it is spent, the row offers
  **Practice** only and says which seal the week's attempt reached. Both
  are ngx-ui `libGameBtn`s, so keyboard, pad and touch press them alike.
- **One per account per game week, on the server.** A second open with
  `rewarded: true` under another `Idempotency-Key` is refused 409
  `seeded.reward-spent`, on any device. A replay of the same key answers
  with the same ticket. The daily refuses the field (400): its one attempt
  is already the only one.
- **Opened is spent.** The reward is the deepest accepted floor, whatever
  happens after: a faint, Rest (which gives up, §5.1.1), a lost connection.
  A reload resumes the attempt as today, under the same `attemptKey`.
- **An attempt never ended still pays.** One whose end never reaches the
  server pays its deepest accepted checkpoint. That is settled when the end
  arrives, or after the week's `closesAt` at the account's next open or
  reward read, so no cron is needed.
- **The mark cannot move.** A checkpoint and an end carry no flag, so no
  report made after the open can make an attempt rewarded or unrewarded.
- **No silent fallback.** When a rewarded open gets no answer (offline, a
  timeout, a 5xx), the run does not start as an unrecorded attempt the
  player believes is rewarded. The gate says the server could not be
  reached and offers **Try again** or **Practice offline**.
- **The generator check comes first**, as today: an out-of-date build is
  refused `seeded.generator-mismatch` before the open, so it never spends
  the week's reward.

### §10.4 Why it cannot duplicate items

- **The rewards are the server's alone.** Vault Poké and the Trial Chest's
  item are credited by api-time to the Post Vault, from
  `SEEDED_WEEKLY_REWARD` and a server roll. Badges are rows api-time derives
  its card from. The grant reads only the attempt's server record (its mode,
  its week, its deepest accepted floor and whether it was rewarded), never
  the bag, the save or the client's word on what it carried.
- **Floor loot never leaves.** The seeded run's no-persist rule (§5.1.1)
  stays exactly as built, for practice and rewarded attempts alike.
- **The contents stay pinned.** Pinning is safe again for the same reason:
  nothing on a pinned floor reaches the town.
- **One grant per account per game week**, keyed by the server's game week
  and idempotent, as the raid claim is (a unique row per account and week;
  a replay answers with the stored grant).
- **Egg steps** are the client's, as every dungeon's are (doc 91 §2.2). They
  are capped at the Egg's own 250, cannot make an Egg, and cannot hatch one
  before the register's day rule.

**The honest limit.** Depth is the client's word (§3). A modified client can
report B99F cleared at the pace rule's bound, 24.5 minutes after the open,
every week, and take seal V: 4,000 vault Poké, two Trial Chest items, the
badges and the Laurel. Each second account can do it again. What bounds it:

- **The pace rule is the only bound on a single attempt**
  (`SEEDED_ATTEMPT_CONFIG.paceMsPerFloor`, 15 s a floor from the open). Its
  number was set before any recorded play data existed (its own comment
  says so). SR-4 now records server times on every recorded attempt, so the
  api-time ticket below reports the distribution of floor times on recorded weekly
  attempts, and the bound can be raised from that data rather than a guess.
- **The weekly cap.** The most any account can take is 4,000 vault Poké and
  two items a week, what two raid claims' Poké comes to.
- **Vault Poké moves only through the Post**, whose wash-trade check
  (`MARKET_CONFIG.washTradeFlagCount`) already flags an account feeding
  another.
- **The input log rides the end** (SR-6, §5.3.2). A new admin signal flags a
  seal IV or V grant whose end carried no log, or whose floor times sit
  within 10% of the pace bound for its whole run. It flags for a person to
  read and never refuses, as `checkSavePlausibility` does (#5940).

**How this squares with what the doc already ruled:**

- **§6 rules out "rewards for placing on a board".** That stays. A seal is
  absolute: the same for everyone who reaches a floor, earned on your own
  attempt, never read off a board, so nobody loses a place or a prize when a
  cheater takes one. Ranking-based rewards remain out until phase 4 (§5.4),
  if ever.
- **§7 Q3 answered "none" for phase 1**, which had no server at all, and its
  reason was "a run nobody verifies". The owner's decision of 2026-12-19
  (#7234) reopens it for the weekly's one rewarded attempt only, now that the
  attempt is recorded: the server verifies who played, that it was this
  week's run, that it was the one marked attempt, and the pace. Q3's
  rejected alternative, recruits, stays rejected.
- **§7 Q6 and §9.** Pinning the weekly's contents (Q6) and "items are always
  rolled again on the same seed" (§9) only conflict when a pinned floor's
  items can come home. With §10's rule they never can, so Q6 governs the
  weekly and §9 governs expedition seeds, whose loot does come home
  (§10.8 Q-W5, approved by the owner on 2026-12-20, which closed the Open
  item that set the two against each other).

**Who gets nothing:**

- **Guests** have no account, so no recorded attempt and no reward. Their
  gate row says "Sign in to earn this week's seals", and their practice
  plays as today.
- **Offline and unrecorded attempts** (a guest's released seed, a build with
  no server, a timeout) are never rewarded. They cannot be marked, because
  the mark is a field on an open that never happened, and they cannot be
  submitted later (§5.2's rule).
- **A pending end** (sent again by `sendPendingEnds`) still pays, because
  the grant waits for the server's acceptance, not for the first send.

### §10.5 What the weekly board ranks

| | **A. The rewarded attempt only** (recommended) | B. The best of all attempts (today) |
|---|---|---|
| A row is | Each account's one declared attempt of the week, ranked by depth, then by the server's time | Each account's best of N attempts, the rewarded one marked with its seal |
| Comparable | Yes, as the daily's one attempt is | Less: a row with twenty practice runs behind it beats one with two |
| Pinned floors | Practice teaches the floors, the board measures one try at them | Rewards grinding the same floors until a lucky run |
| Who drops off | A player who only practices that week | Nobody |

**Recommended: A**, from the first week the reward ships, on the friends
board now and on SR-7's public weekly board when it is built. The board and
the reward then mean the same thing, and the public weekly board SR-7
plans ranks a one-shot run, which is what the review hold can afford to
read. Each row shows its seal. A player's best practice stays theirs: the
save's `best`, the gate's row and the result screen keep it, and Copy result
still shares it. The board's response keeps its shape, with an optional
`seal` on each row.

### §10.6 Against the daily

| | Daily Descent | Weekly Trial, with §10 |
|---|---|---|
| Attempts | One a day, on the server | Unlimited practice, plus one rewarded a week |
| Contents | Rerolled for each attempt | Pinned |
| Team | Your own, as level-synced copies | The week's preset |
| Reward | None | Seals I to V, badges, the Laurel, Egg steps |
| Board | Its one attempt | The rewarded attempt (§10.5 A) |

**Recommended: the daily keeps no reward, with one exception: its attempt
walks the Egg.**

- **No seals on the daily.** A daily reward is seven unverified grants a
  week instead of one. Its team is the player's own, so the save enters the
  run, and that is what SR-8's team check exists for; the check reads the
  save only for the public board. Its rerolled contents make one
  player's depth a different run from another's. Revisit once SR-8's check
  runs in production (§10.8 Q-W4).
- **The Egg walks on the daily's one attempt** too, for guests as well: it
  has no value to cheat for (§10.4), the attempt is already one a day, and
  it gives a player carrying an Egg a reason to play both runs.
- The daily needs no choice of attempt: its one attempt is already the only
  one.

### §10.7 Behavior (decided)

These are this plan's calls, made within the owner's "one rewarded attempt a
week". The owner's approval of §10.8 on 2026-12-20 stands behind them all.

- The Weekly Trial's floor loot never comes home, rewarded or not. Every
  reward is granted by api-time from `SEEDED_WEEKLY_REWARD` (§10.1, §10.4).
- The rewarded attempt pays every seal up to its deepest **accepted** floor:
  a seal is banked when its checkpoint is accepted, and a faint never takes
  it back. A refused floor pays nothing (§10.2).
- Vault Poké and the Trial Chest's item go to the Post Vault, as the raid
  claim's credit does. Badges are derived from the grant rows; the card
  shows the highest depth badge and the veteran badge (§10.2).
- The Trial Laurel is owned when the account's card carries `trial-master`,
  never by a flag in the save (§10.2).
- An attempt that is opened rewarded is spent, however it ends; one never
  ended pays its deepest accepted checkpoint, settled lazily after the week
  closes (§10.3).
- A rewarded open with no answer never falls back to an unrecorded run; the
  gate offers a retry or practice (§10.3).
- The daily refuses `rewarded` with a 400 (§10.3).
- Guests and unrecorded attempts are never rewarded (§10.4).
- A practice attempt's result screen shows what the rewarded attempt would
  have paid at that depth (§10.2).
- A new admin signal flags seal IV and V grants with no log or with floor
  times near the pace bound, and never refuses (§10.4).

### §10.8 Questions for the owner (all answered 2026-12-20)

> **Owner (2026-12-20, the decision page for #7234):** "approve Q-W1 to
> Q-W5 as written."

So every recommended pick below is the decision, and the alternatives are
kept for the record. What that settles:

- **The reward table stands** (Q-W1): seals I to V, the 4,000 vault Poké
  and two Trial Chest items a week, the four badges, the Trial Laurel and
  Egg steps.
- **The rewarded attempt is marked at the gate before it opens** (Q-W2).
- **The weekly board ranks the rewarded attempt only** (Q-W3).
- **The daily gets no seals, and its one attempt walks the Egg** (Q-W4).
- **The weekly stays pinned** (Q-W5): §7 Q6 governs the weekly and §9's
  reroll governs expedition seeds, which settles the Open item that set the
  two against each other.

The questions as they were put:

- **Q-W1. The reward table** (§10.2): seals I to V at B10F, B25F, B50F, B75F
  and a clear, 4,000 vault Poké and two Trial Chest items at most a week,
  four badges, the Trial Laurel for a clear (one new piece of wardrobe art),
  and Egg steps. **Recommended: as written.** The alternative is badges, the
  Laurel and Egg steps only, with no vault Poké or items, which removes
  anything a forged report can move between accounts.
- **Q-W2. How it is chosen** (§10.3). **Recommended: B, marked at the gate
  before it opens.** The alternative is A, the week's first recorded attempt.
- **Q-W3. The weekly board** (§10.5). **Recommended: the rewarded attempt
  only.** The alternative is the best of all attempts, with the rewarded
  one's seal shown.
- **Q-W4. The daily** (§10.6). **Recommended: no seals, but its one attempt
  walks the Egg.** The alternatives are nothing at all, or a small seal on
  the daily too (300 vault Poké at B25F, capped at seven a week).
- **Q-W5. The weekly's contents** (§10.4, the Open item). **Recommended:
  §7 Q6 governs the weekly, so it stays pinned as built, and §9's reroll
  governs expedition seeds.** The alternative is to reroll the weekly too,
  which makes practice teach the layout but not the items.

### §10.9 Tickets

Proposed by fleet job 10655 and filed by fleet job 10697 on 2026-12-20,
after the owner's approval, from that job's final message: the pmd-contracts
wire first, then api-time's grant, then pmd-online's client, with the Egg's
walk and the Laurel's art beside it. At filing the client ticket was split
in two, so the Egg's walk (two files) is its own ticket, and every ticket's
`touches` was narrowed to the files it edits. The blocks below are the
tickets as filed; the board holds their ids.

```
FLEET_TICKET_BEGIN
pmd-contracts: the rewarded Weekly Trial attempt, its reward table, the weekly-reward route and the trial badges
key: weekly-reward-contracts
touches: libs/pmd-shared/pmd-contracts/src/seeded-reward.ts, libs/pmd-shared/pmd-contracts/src/seeded-attempt.ts, libs/pmd-shared/pmd-contracts/src/http/pmd-seeded/routes.ts, libs/pmd-shared/pmd-contracts/src/home.ts, libs/pmd-shared/pmd-contracts/src/core.ts, libs/pmd-shared/pmd-contracts/test/seeded-reward.spec.ts, libs/pmd-shared/pmd-contracts/test/seeded-attempt.spec.ts, libs/pmd-shared/pmd-contracts/test/player-badges.spec.ts
apps: singularity
pmd-online doc 87 §10 (#7234), approved by the owner 2026-12-20 (§10.8: Q-W1 to Q-W5 as written). In seeded-attempt.ts: OpenSeededAttemptRequestSchema gains optional `rewarded: boolean` (the weekly only; a daily with it is a 400), SeededAttemptTicketSchema gains `rewarded: boolean`, SEEDED_ATTEMPT_ERRORS gains rewardSpent 'seeded.reward-spent' (409 in SEEDED_ATTEMPT_ERROR_STATUS), SeededAttemptResultSchema gains optional `reward`, and SeededBoardRowSchema gains optional `seal` (0..5). A new seeded-reward.ts: SEEDED_WEEKLY_REWARD (seals at floor 10, 25, 50, 75 and the clear of SEEDED_RUN_FLOORS_BY_MODE.weekly; vault Poké 300, 500, 700, 1000, 1500; a Trial Chest roll at seals III and V; the chest's weighted rows reviver_seed x2 30, max_elixir 25, joy_seed 15, all_mach_orb 10, wonder_orb 10, luminous_orb 8, golden_seed 2; the weekly caps; eggSteps true; veteranWeeks 10 at seal II), the pure helpers seededSealFor(floor, outcome) and seededRewardFor(seal) both sides read, SeededWeeklyRewardSchema (seal, vaultPoke, items, badges, eggSteps), and the signed-in GET /pmd/seeded/weekly-reward's response { weekKey, state: 'unspent' | 'in-play' | 'granted', attemptKey?, reward? }, its route in http/pmd-seeded/routes.ts. home.ts: PLAYER_BADGES appends trial-explorer, trial-expert, trial-master and trial-veteran (append only). core.ts exports the new names. Golden vectors for seededSealFor over every boundary floor and each outcome. Acceptance: pmd-contracts build and node tests; the OpenAPI bundle regenerates.
FLEET_TICKET_END
```

```
FLEET_TICKET_BEGIN
api-time: grant the rewarded Weekly Trial attempt, the weekly-reward route, rewarded-only weekly boards and the trial badges
key: weekly-reward-api
depends_on: weekly-reward-contracts
touches: apps/api-time/src/app-modules/pmd/seeded/**, apps/api-time/src/app-modules/pmd/admin-signals/rules/**
apps: api-time
pmd-online doc 87 §10 (#7234), approved by the owner 2026-12-20. A migration: pmd_seeded_attempt gains `rewarded` (boolean, default false) with a unique partial index on (user, week key) where rewarded, and a pmd_seeded_reward table (user, week key, attempt key, seal, vault Poké, items, granted at; unique per user and week). One migration may be pending at a time, so sequence it after SR-7's and SR-8's if either is open. The open takes `rewarded` (400 on a daily; 409 seeded.reward-spent on a second rewarded open with another Idempotency-Key; a replay answers the stored ticket). The grant runs on the end, or lazily after the week's closesAt at the account's next open or weekly-reward read (no cron), from the deepest ACCEPTED floor through seededSealFor. It credits vault Poké and rolls the Trial Chest on the server into the Post Vault through the existing Post credit path the raid claim uses (MARKET_CONFIG.raidPostCreditPoke), idempotent per user and week, and the end's response carries `reward`. GET /pmd/seeded/weekly-reward. The player card derives trial-explorer, trial-expert and trial-master (the highest only) and trial-veteran (ten weeks at seal II) from pmd_seeded_reward, where the card's badges (sos-rescuer) are derived today; extend touches to that file and the migrations folder when the work starts, since this checkout had no api-time tree to name them from. The weekly board ranks each account's rewarded attempt only and fills `seal`; the daily board is unchanged. An admin signal rule flags a seal IV or V grant whose end had no input log, or whose floor receipts all sit within 10% of the pace bound; it flags, never refuses. The admin view prints the distribution of floor times on recorded weekly attempts so paceMsPerFloor can be set from data. Acceptance: api-time lint, both typechecks, unit and integration tests (the spent refusal, the lazy settlement, idempotent grants, a refused floor paying nothing, the board's rewarded-only rows).
FLEET_TICKET_END
```

```
FLEET_TICKET_BEGIN
pmd-online: the rewarded Weekly Trial attempt at the gate, in the run, on the result screen and the friends board, and the trial badges
key: weekly-reward-client
depends_on: weekly-reward-contracts, weekly-reward-api
touches: apps/pmd-online/src/app/features/dungeon/services/seeded-attempts.service.ts, apps/pmd-online/src/app/features/dungeon/services/seeded-attempt-fetch.ts, apps/pmd-online/src/app/features/dungeon/ui/dialog/set-out-dialog/seeded-gate.ts, apps/pmd-online/src/app/features/dungeon/ui/dialog/set-out-dialog/set-out-dialog.component.ts, apps/pmd-online/src/app/features/dungeon/ui/dialog/seeded-result-dialog/seeded-result-dialog.component.ts, apps/pmd-online/src/app/features/dungeon/ui/dialog/seeded-board-dialog/seeded-board-dialog.component.ts, apps/pmd-online/src/app/features/dungeon/lib/seeded-entry.ts, apps/pmd-online/src/app/features/dungeon/scenes/dungeon.scene.ts, apps/pmd-online/src/app/features/town/scenes/hub-world/hub-world.scene.ts, apps/pmd-online/src/app/shared/lib/records/seeded-records.ts, apps/pmd-online/src/app/shared/lib/player-badges/player-badges.ts, apps/pmd-online/public/i18n/en.json, apps/pmd-online/public/i18n/es.json, apps/pmd-online/public/i18n/ja.json, apps/pmd-online/i18n/translation-state.json
apps: pmd-online
pmd-online doc 87 §10 (#7234), approved by the owner 2026-12-20; the specs beside each file change with it. The Set Out gate's weekly row (seeded-gate.ts) reads GET /pmd/seeded/weekly-reward and, while unspent, offers Rewarded attempt (with a DialogService.confirm: "This is your one rewarded attempt this week. It counts however it ends.") and Practice, both libGameBtn; spent, Practice only with the week's seal; a guest is told to sign in to earn the week's seals. The rewarded open (HubWorldScene.launchSeeded through SeededAttemptsService.source) sends `rewarded: true`; seeded.reward-spent and a no-answer open stop the start with Try again or Practice offline, never an unrecorded rewarded run. seeded-records.ts' attempt and result carry `rewarded` and the grant, read tolerantly. On each accepted checkpoint that reaches a seal, dungeon.scene.ts logs that the seal is banked and what waits at the Post (a dungeon.log key; seededSealFor from the contracts). The result screen shows the seals, the Poké, the chest's item and a first badge, and on a practice attempt what the rewarded one would have paid at that depth. The friends board shows each row's seal in words and an icon, never by color. PLAYER_BADGE_VIEWS gains the four trial badges (ngx-ui icons, name and about keys). Keys in en, es and ja, then pnpm run i18n:state. Acceptance: eslint on the changed files, typecheck, test:dir on every changed folder, the AOT run for each changed template's folder, validate:story-keys, lint:spelling; the full suite runs in the pointer-bump gate.
FLEET_TICKET_END
```

```
FLEET_TICKET_BEGIN
pmd-online: the Egg walks in the Daily Descent's attempt and the rewarded Weekly Trial attempt
key: weekly-reward-egg
depends_on: weekly-reward-client
touches: apps/pmd-online/src/app/features/dungeon/lib/egg-walk/egg-walk.ts, apps/pmd-online/src/app/features/dungeon/lib/egg-walk/egg-walk.spec.ts, apps/pmd-online/src/app/features/dungeon/scenes/dungeon.scene.ts
apps: pmd-online
pmd-online doc 87 §10.2 and §10.6 (#7234), approved by the owner 2026-12-20 (Q-W1, Q-W4). A seeded run leaves the town bag in town, so today an Egg never walks in one (EggWalkHost.carrying() reads the run's bag). In the daily's one attempt, for guests too, and in a recorded weekly attempt opened with `rewarded`, carrying() answers for the Egg waiting in the town bag (its record's location is the bag) instead of the run's bag. A practice weekly attempt walks nothing. Steps stay the client's, as doc 91 §2.2 decided, capped at BALANCE.eggs.hatchSteps as today, and an Egg in the Eggs tab gains none. Specs: a daily walks a bag Egg, a rewarded weekly walks it, a practice weekly does not, an Eggs-tab Egg does not. Acceptance: eslint on the changed files, typecheck, test:dir src/app/features/dungeon/lib/egg-walk and src/app/features/dungeon/scenes, lint:spelling.
FLEET_TICKET_END
```

```
FLEET_TICKET_BEGIN
pmd-online: the Trial Laurel, a wardrobe hat earned by clearing a rewarded Weekly Trial
key: weekly-reward-laurel
depends_on: weekly-reward-client
touches: apps/pmd-online/docs/art/wardrobe-src/Wear_Trial_Laurel.None.png, apps/pmd-online/src/app/shared/lib/wardrobe/wardrobe-sources.ts, apps/pmd-online/src/app/shared/config/accessories.config.ts, apps/pmd-online/public/i18n/en.json, apps/pmd-online/public/i18n/es.json, apps/pmd-online/public/i18n/ja.json, apps/pmd-online/i18n/translation-state.json
apps: pmd-online
pmd-online doc 87 §10.2 (#7234), approved by the owner 2026-12-20 (Q-W1). One new hat in the wardrobe's PixelLab style, added to WARDROBE_SOURCES and converted with pnpm run convert:wardrobe-art (wardrobe-art.spec.ts holds it). Its ACCESSORIES row is unlock 'earned' with earnedBy 'weekly-trial-clear' and the locked hint story.wardrobe.earn.weekly-trial-clear. It is owned when the account's player card carries trial-master (the last known card kept as a hint for offline play), never by a flag in the save, and never on the Wares shelf. Keys in en, es and ja, then pnpm run i18n:state. Acceptance: eslint on the changed files, typecheck, test:dir src/app/shared/lib/wardrobe and src/app/shared/config, lint:spelling.
FLEET_TICKET_END
```

### §10.10 The client as built (fleet job 11691, 2026-12-24)

- **The gate.** Set Out Exploring reads `GET /pmd/seeded/weekly-reward` as it
  opens (`SeededAttemptsService.readWeeklyReward`), after sending any end the
  save still owes, so an attempt that ended offline is settled in the answer.
  The weekly's row and panel say where the reward stands
  (`SeededRewardStand`, `seeded-gate.ts`): ready, in play, "Practice only"
  with the seal it reached, or, for a guest, to sign in for it. An api-time
  without the route answers 404, and the gate then says nothing of a reward.
- **Enter asks.** While the reward is unspent, Enter on the weekly opens a
  small question with two buttons, Rewarded attempt and Practice
  (`SeededChoiceDialogComponent`), and the rewarded one confirms, its focus
  on Not yet. It is not `DialogService.confirm`, whose No is an answer: here
  both answers start a run, so the X, Escape and B are the way to start
  neither. An attempt in play is resumed without a question. When the read
  got no answer, Enter says so and offers Try again or Practice.
- **The open is never lost.** The rewarded open's `Idempotency-Key` is kept
  on the device, for one account and one game week, from before it is sent
  until the attempt is in the save (`seeded-reward-open.ts`). An open whose
  answer was lost, or a tab closed before the save was written, is asked for
  again under the same key and gets the same attempt back, and until then the
  gate still offers it. A 422 on that key (an update changed the generator in
  between) reads as spent.
- **No silent fallback** (§10.3). A rewarded ask that gets no answer, or a
  ticket the server did not mark `rewarded`, starts nothing: the square
  offers Try again or Practice offline. Practice offline plays the week's
  released seed when the gate has read it, unrecorded, and waits on no
  server. A spent reward offers Practice.
- **The run.** An accepted checkpoint that reaches a new seal logs it, with
  the running total now waiting at the Post. A checkpoint that was lost costs
  nothing: the next accepted floor names the seal. A reload does not repeat
  the seals above its floor.
- **The result screen** shows the grant line by line, or, on a practice
  attempt, what the table pays at that depth. With no grant in yet (the end
  is owed or was refused, or the Post could not take the credit) it gives no
  figure and says the server pays by the deepest floor it recorded.
- **The boards.** A Seal column, in words with an icon, on the friends board
  and the public weekly board. It is there only when the server sent seals,
  so the daily has none.
- **The badges** are four rows of `PLAYER_BADGE_VIEWS`.

### §10.11 The Egg's walk as built (fleet job 11884, 2026-12-25)

- **Which bag.** `EggWalkHost.carrying()` answers with a bag, not a yes:
  `eggWalkBag` (`features/dungeon/lib/egg-walk/egg-walk.ts`) says `'run'`
  for a run that took its bag along and holds an Egg in it, `'town'` for the
  daily's attempt and for a weekly attempt whose ticket was `rewarded`, and
  null for a practice weekly.
- **The daily asks nothing more.** A guest's attempt and one opened offline
  walk the Egg too: neither the account nor the recording is read.
- **The town bag is looked in once**, at the run's first step
  (`CarriedEgg.walking('town')`). An Egg in the Eggs tab, or in the bag of
  a run parked elsewhere, is not in the town bag and gains nothing.
- **The rest is doc 91 §2.2's:** the 250 cap, the write at each floor change
  and at the end, and the one "Your Egg moved!" line. A faint takes nothing,
  because the Egg never left town.

### §10.12 The Trial Laurel as built (fleet job 11885, 2026-12-25)

- **The hat** is the `trial-laurel` row of `ACCESSORIES`: a low wreath of
  gold leaves, open at the top, with a blue stone at the brow, posed like the top hat. The
  Champion's Laurel of doc 64 §17 is green with gold berries, so the two are
  told apart. Its source is `docs/art/wardrobe-src/Wear_Trial_Laurel.None.png`,
  drawn by hand in the wardrobe's style.
- **The card owns it.** `cardBadgeFor` names the badge behind a piece
  (`trial-master`), and `WardrobeOwnershipService` adds the card's pieces to
  the save's owned set as it is read. The save's record drops the id and a
  grant of it writes nothing, so no save can claim it.
- **Offline** goes by the badge ids of the last card this device read for this
  account (`card-badges-hint.ts`, localStorage, not in the save). Signed out,
  the hat is locked.
- **After a clear** the wardrobe and Edit look ask for the card as they open,
  for `BALANCE.wardrobeCardWaitMs` at most, so the hat is there without a
  reload. The card read is cached for `MARKET.readCacheMs` (15 s).

## §11 Repeat Weekly Trial attempts (decided: d) (fleet job 10661, 2026-12-20, #7234)

_Provenance: the owner asked on 2026-12-19 (decision page #7145): "can
someone do a weekly run more than once? we'd be risking having some items be
duplicated by running weeklies very often. maybe we just reroll rarer items
but keep some items the same?" This section is analysis only. No code
changed. The rules in §11.1 were read in this app at `8294cab8c`, in
`libs/pmd-shared/pmd-contracts` as pinned there, and in api-time's main
checkout at `72f7a747` (2026-12-17). Every count in §11.2 comes from a probe
written for this section and not committed (§11.2.1). The owner picked
option (d) on 2026-12-19 (§11.5). What the rewarded attempt pays, and how
it is marked, is §10 (#7262, pmd-online PR #3133), which this section does not design._

**Decided (owner, 2026-12-19, decision page round 3): option (d).** One
attempt a week is rewarded, and the server enforces that the way it enforces
the daily's one attempt. Every other attempt is practice and pays nothing.
The weekly's contents stay pinned. The reward itself is §10's (#7262).

**In one line: today there is no duplication risk, because nothing found in
a Weekly Trial leaves it.** Yes, a weekly can be run any number of times,
and every attempt meets the same items. But the run keeps none of them. So
the question is really whether the weekly should reward anything, and if it
does, how that reward is bounded.

### §11.1 Today's rules, read from the code

| | Daily Descent | Weekly Trial |
|---|---|---|
| Floors | 50 (`SEEDED_RUN_FLOORS_BY_MODE`, pmd-contracts `seeded-gen.ts`) | 99, the same table |
| Team and bag | Your own team as copies at level 5, the fixed `SEEDED_DAILY_KIT` (`features/dungeon/lib/seeded-run.ts`) | The week's preset team and bag (`SEEDED_WEEKLY_SCHEDULE`, `seeded-gen.ts`: eight rows, three level 10 members each, the base kit of three Oran Berries, a Reviver Seed and two Big Apples, plus two themed stacks) |
| Attempts, in the save | One per game day, finished or not (`beginSeededAttempt` refuses unless `seededStatus` is `open`, `shared/lib/records/seeded-records.ts`) | Unlimited. `seededStatus` never says `done` for a weekly. An attempt in play is resumed on entry, never doubled, so a fresh one starts once the last one ended (a clear, a faint, or Rest, which gives it up) |
| Attempts, on the server | One per account and game day (`SEEDED_ATTEMPT_CONFIG.dailyAttemptsPerDay` and `seeded.daily-spent`, pmd-contracts `seeded-attempt.ts`; api-time `SeededService.open` counts `dailyKey` rows, with a unique index behind it) | No cap. `SeededService.open` checks the generator, then counts only when `mode === 'daily'`. The one limit is the throttle: `seeded-attempt` allows 30 opens an hour per account and `seeded-report` 300 checkpoints and ends an hour (api-time `app/throttlers.ts`, whose comment calls 300 "about three clears back to back"). A guest or offline attempt never reaches the server and has no limit at all |
| Contents | `contents: 'rerolled'` (`seededRunFor`): a fresh contents salt each attempt | `contents: 'pinned'` (`seededWeekFor`): `DungeonRunService.startSeededRun` passes `'replayed'` to `seedForNewRun`, so there is no contents salt. Every attempt, and every player, meets the same floor items, buried items, Kecleon wares, chamber boxes and shiny coats |

**What a repeat weekly attempt gives:** the same floors, the same wild
Pokémon and the same items, and another chance to beat your own best of the
week.

**What counts from an attempt.** Nothing comes home:

- `DungeonRunService.keepsNothing()` is true for a seeded run, and the
  scene's roster and item writes ask it (`dungeon-run.service.ts`).
- The run carries no wallet: `carried-wallet.provider.ts` builds a
  `SaveCarriedWallet` gated on `keepsNothing`, so Kecleon sells against the
  run's own Poké.
- The run grant skips it (`run-grant-entry.ts`, skip `'seeded'`).
- §5.1.1 lists the rest, and §7 Q3 decided it: no items, money, recruits,
  levels, first clear, move rank points or missions.

Three things do count:

- **The record:** `townRecords.daily.seeded`, which keeps the best attempt
  of the week (`betterSeededResult`: deeper, then a clear, then faster).
- **The friends board:** api-time ranks each account's best ended attempt
  of the week (`seeded-board.service.ts`).
- **Egg steps:** the scene flushes `eggWalk` before `finishSeededRun`,
  because every dungeon counts toward an Egg (doc 91 §2.2).

### §11.2 How many items a weekly would duplicate, if its finds were kept

#### §11.2.1 How it was measured

The numbers come from a vitest probe (uncommitted, run with
`pnpm run test:dir`). For each of the 20 game weeks `2027-W01` to
`2027-W20`, it took `seededWeekFor(week)` and built floors 1 to 99 the way
the seeded branch of `DungeonScene.buildDungeon` does, on
`GENERATOR_VERSION` 20:

- **The floor:** the segment's registry dungeon (`seededSegmentDef`), the
  dungeon level `pitDungeonLevel(floor)` (a weekly's `seededRampFloor` is
  the floor itself), the floor profile `SEEDED_RUN_ID` and
  `DungeonGenerator.generateReachableFloor`.
- **What lies on it:** `processGenerationResult` under the
  `runFloorLootKey` inputs, `buryItems` on the unsalted contents seed,
  `layBonusWonderTile`, `layShopWares`, `floorHasSealedStairs` with
  `sealedStairsSite`, and `hiddenStairsDestination`.

Two limits on the probe:

- **It plays the public phase 1 seed.** A recorded attempt plays the
  server-held seed (§9.2.4), which lays other floors from the same tables.
  That changes which items lie where, not how many.
- **It moves no traps** (`trapBlocksWay` always false). That pass moves a
  trap off the way to the stairs, and it touches no item.

The cut for "rare" is **a sell price of 150 Poké or more**
(`ITEM_REGISTRY[id].sellPrice`). Why that cut:

- **It starts at the Reviver Seed (150).** §4.1 names that item as the one
  that most decides a run.
- **Above it are only items that cannot be bought cheaply:** the four
  vitamins (400), the Wonder Gummi (150), Joy, Life and Golden Seeds (500,
  700 and 1,200), the Stamina Band (450), the floor deposit boxes (200 to
  400), the Golden Apple (750), TM Dig (650) and the Tunnel Wand (180).
- **Each of them is under 1% of a weekly's floor items** (the most common,
  the Nifty Box, is 2.35 of 424).
- **The Key (60) falls under the cut** but matters as the way into a sealed
  chamber, so it is counted on its own.

A second run at a cut of 400 is given beside it.

#### §11.2.2 One 99-floor attempt

The mean of the 20 weeks:

| What | Per attempt | Source |
|---|---|---|
| Item tiles on the floors | 543 (518 to 585 by week) | probe |
| … of them Poké piles | 120 (31,000 Poké in all) | probe |
| … of them items | 424 | probe |
| … of them rare (sell ≥ 150) | 24.1 (18 to 31 by week) | probe |
| … rare at a cut of 400 | 14.8 (9 to 24) | probe, `PROBE_CUT=400` |
| Buried items (only a leader that phases through walls, or a broken wall, reaches them: `tile-interaction-handler.ts`'s `pickUpBuriedItem`) | 240, of them 116 Poké piles and 41.0 rare | probe |
| Kecleon stalls, and their wares (bought with the run's own Poké) | 21 stalls, 125 wares, 12.9 rare | probe |
| Sealed staircases, each a chamber with one deposit box | 9.95 | probe |
| Keys on the floors, so the chambers one attempt can open | 1.75 | probe |
| Hidden staircases | 4.85: 1.90 Secret Bazaars, 2.95 treasure rooms of `BALANCE.secretRoomItems` (8) items each | probe, `balance.config.ts` |
| Golden Seeds on the floors | 1.20. The shallowest was on B54F; in 5 of the 20 weeks none lay on any floor | probe |
| Reviver Seeds on the floors | 0 to 5 by week | probe |
| Rare items on B1F to B10F, and by B25F | 1.55 and 4.45 (0.85 and 2.45 at the 400 cut) | probe |
| The shallowest rare item of the week | B1F to B16F, median between B7F and B8F | probe |

Some lines come from the preset rather than the tables. `after-dark`'s
leader is Gastly, a Ghost, so that week's leader can step into walls and
reach the 41 buried rare items an attempt (`traversalOf(stats).walls`).
Whatever comes out is still bounded by the bag: the rank tier's
`bagSlots`, 28 to 56 (`rank.config.ts`), which the scene applies to a
seeded run too (`setBagCap`).

#### §11.2.3 How many attempts a week

There is no measured weekly clear time yet. Phase 1 keeps times in the
client's save only, and `seeded-attempt.ts` says no such data existed
when SR-4 was built. So there are three bounds:

- **The fastest the server allows:** the pace rule's 15 s a floor
  (`SEEDED_ATTEMPT_CONFIG.paceMsPerFloor`), so a 99-floor clear in 24.5
  minutes or more. That is at most ~2.4 clears an hour on a recorded
  attempt. An attempt that is not recorded has no bound at all.
- **The ordinary pace:** 2.5 minutes a floor (the `dungeonMoneyWarnThreshold`
  comment in `balance.config.ts`: eight floors in 20 minutes). A clear then
  takes about 4 hours 8 minutes, so a player with 2 hours a day finishes
  about 3.4 clears a week.
- **Quick resets:** an attempt can end on any floor (Rest gives it up), and
  the next starts at once. With pinned contents the farm loop is: dive to
  the week's shallowest rare item, pick it up, give up, start again.
  - **The fastest loop:** at B7F–B8F (the median) at 15 s a floor, a loop
    is about 1.6 minutes, ~37 an hour. A recorded loop is capped at 30 opens
    an hour by `seeded-attempt`.
  - **At the ordinary pace** the same loop is ~16 minutes, ~3.7 an hour. A
    player who knows the route walks faster than that.

#### §11.2.4 Copies of one rare item a week, against normal play

- **Pinned contents (today):** an attempt meets the same items every time,
  and the player knows the floor and the tile. If finds were kept, a known
  rare item on B7F would give a copy every loop: **~4 to ~37 copies an
  hour**, 30 an hour on recorded attempts, and as many hours a week as the
  player plays. The item is the same one every time, chosen by the player.
- **Rerolled contents (the daily's rule):** a loop meets the floor's tiles
  with fresh items. B1F to B10F lay 1.55 rare items an attempt, ~0.16 a
  floor. So a loop over seven floors finds ~1.1 rare items, of whatever kind
  comes up. That is the same rate as playing the same floors anywhere else.
- **An ordinary expedition at the ordinary pace** is 24 floors an hour. A
  floor at dungeon level 31 and up lays the same 5.5 item tiles a seeded
  floor does (`floorItemDensityByDL`, density 5, and the probe's 543 in 99
  floors). Using the weekly's own mix (424 items and 24.1 rare in 99 floors)
  that is ~103 items and ~5.8 rare items an hour. Any one rare kind is a few
  tenths of that: an Iron is 1.8 of 424 items, ~0.44 an hour. An expedition
  code can be replayed too, but §9's rule rerolls its items on every run,
  so the player cannot pick an item in advance.
- **So "duplicated" means this:** a weekly whose pinned finds were kept
  would give a chosen rare item **about 9 to 85 times** as fast as an
  ordinary expedition gives that item (~4 to ~37 an hour against ~0.44). A
  weekly with rerolled finds would give rare items at the ordinary rate. The
  pinned weekly is the one place in the game where a player knows an item's
  tile before the run starts, and §9's always-rerolled rule exists to stop
  exactly that. Today it is harmless only because the weekly keeps nothing.

### §11.3 The options

What each column means:

- **Duplication bound:** the most copies of a reward one account can take a
  week. Second accounts are outside every bound below, as they are for the
  daily (§3).
- **Board fairness:** with pinned items, depth compares the same floors and
  the same finds (§4.1). Rerolled items put luck into the rank, and since
  the best attempt counts and attempts are unlimited, more attempts means
  more draws at luck.
- **Cheat surface:** a reward is only as safe as the run it comes from, and
  the server cannot verify a run's depth or bag (§3). It can verify the
  account, the week, the pace of the reports and the one-attempt rule where
  there is one. §6 put board rewards after phase 4 (§5.4) for this reason.
  Two kinds of reward are very different here:
  - **The run's finds:** the client says what is in the bag, and nothing on
    the server can check it. #5940's plausibility flags read the save later
    and never refuse.
  - **A reward the server rolls itself:** like the raid claim and the daily
    board today (§2.4), which give one reward per account per week or day
    with no proof that a run happened. A cheat gains at most the reward
    table, under the per-account limit.
- **Build:** which of pmd-contracts, api-time and pmd-online change, and
  whether floors move (a `GENERATOR_VERSION` bump and a
  `SEEDED_GENERATOR_PINS` row).

| Option | Duplication bound | Board fairness | Cheat surface | Build |
|---|---|---|---|---|
| **(a) Pinned contents, rewards on the first clear only** | One reward a week per account | Unchanged: contents stay pinned | (a1) Keep the run's finds on the first clear: the client names the items, and a modified client "clears" every week at the pace rule's 24.5 minutes with any bag it likes. (a2) A fixed reward the server rolls on the first `cleared` end of the week: bounded by the table | pmd-contracts (the reward table, a field on the end's answer); api-time (a once-a-week claim on a recorded `cleared` end, a migration); pmd-online (the result screen's line; under a1 also lifting `keepsNothing` for the bag on that one clear). No bump, no pin row |
| **(b) The owner's hybrid: layout and common items pinned, rare items rerolled** | It depends on the cut. (b1) **Salting whole pools:** the seed already fixes each tile's pool (§9.1: money, treasure, lookalike, floor). Salting the treasure and lookalike pools rerolls the Key and the floor deposit boxes: the boxes are 7.5 of the 24.1 floor rare items an attempt. The vitamins, seeds and Reviver Seeds stay pinned in the theme × band pool, and so do all 41 buried rare items, so the farm loop still works. (b2) **Salting rare items one by one:** each tile whose pinned roll is a rare item rolls again from its whole pool on the attempt's salt, so usually comes up common. The farm loop then finds a rare item at the floor's ordinary rate | Worse. The rare items include the Reviver Seed, so the rank turns on luck that more attempts buy more of | Unchanged from what it is attached to. (b) is a rule about contents, not a reward. It bounds duplication only if the finds are kept, which is the worst cheat surface | pmd-contracts (a third `SeededContents` value, switched on from a stated week key, so no week changes halfway, the pin table's rule); pmd-online (a seeded-only pass after the floor is built, on its own stream as `rerollFloorItems` is, over floor items, buried items, wares and the chamber box). No bump, because no floor's gameplay stream moves and `floor-purity.spec.ts`'s unsalted hashes stay. A split made inside `rollFloorItem` instead (a recorded `rare` pool) would move every expedition floor: a bump, a pin row, and every outstanding code retired (§9.2.4) |
| **(c) Rewards that shrink with each attempt** | Halving each attempt, the week pays at most twice the first attempt's reward | Unchanged | As (a): finds are client-named; a server reward scaled by the week's attempt count is bounded. Only recorded attempts can be counted, so offline and guest attempts pay nothing | pmd-contracts (the decay rule, the multiplier on the end's answer); api-time (count the week's `PmdSeededAttempt` rows at the end; they exist already); pmd-online (say the share before entering and on the result screen). No bump. The player has to understand a reward that changes with every try |
| **(d) One rewarded attempt a week, enforced by the server like the daily; the rest are practice** | One a week per account | Unchanged, and everyone can scout the floors in practice first | As (a2) when the server rolls the reward. The one-a-week rule is the daily's, already enforced | pmd-contracts (`weeklyRewardedAttemptsPerWeek: 1`, a `rewarded` flag on the open, a `seeded.weekly-reward-spent` refusal); api-time (a column and a unique index on account and week for rewarded rows: a migration, queued behind SR-7's and SR-8's, since one may be pending at a time, §5.3.1); pmd-online (the gate asks "rewarded or practice?" before entering). No bump |
| **(e) Status quo: no item rewards; at most a reward that is not an item** | Zero items | Unchanged | A record or a badge is worth nothing to trade, so forging one is like forging a Discord result line (§5.1) | Nothing, or a badge: pmd-online alone for one kept in `townRecords` (shown on the weekly row and the result screen), or api-time too for one shown to friends from the recorded end. No bump |

### §11.4 Recommendation (made before the decision)

- **(e), and keep the weekly's contents pinned.** Pinned contents are what
  make the weekly fair: one preset team, one bag, one set of floors and
  finds. They are safe for the reason §7 Q3 gave: nothing comes home. A
  badge for clearing the week (or for passing set depths) gives players a
  reason to come back without giving anyone a reason to cheat.
- **If the owner wants an item reward, (d) with a reward the server rolls,
  never the run's finds.** Size it against the weekly raid claim, which
  already pays once a week with the same trust, and offer it to recorded
  attempts only. It changes no floor and needs no generator bump.
- **Not (b).** It only matters if finds are kept, and kept finds are
  exactly what the server cannot check. Salted by pool (b1), it leaves most
  rare items and every buried one pinned, so the farm loop survives. Salted
  item by item (b2), it puts luck into the rank, the Reviver Seed's above
  all. (a1) and (c) with finds share the first objection.
- **The owner picked (d)** (§11.5). The recommendation is kept as written
  for the record; (d) was its fallback for an item reward.

### §11.5 Owner decision (2026-12-19)

> **Owner (decision page round 3, 2026-12-19):** option (d), one rewarded
> attempt a week, enforced by the server; the rest are practice, and the
> contents stay pinned.

What that settles, from §11.3's row for (d):

- **Duplication bound:** one reward a week per account. Practice attempts
  carry nothing home, as every weekly attempt does today (§11.1), so the
  farm loop of §11.2.4 has nothing to farm.
- **Board fairness:** the contents stay pinned, so every player's rewarded
  attempt meets the same floors and finds, and anyone can scout them in
  practice first.
- **Cheat surface:** the reward is the server's own to roll, never the
  run's finds (§11.3, "a reward the server rolls itself"), bounded by its
  table and the one-a-week rule.
- **No floor moves:** no `GENERATOR_VERSION` bump and no
  `SEEDED_GENERATOR_PINS` row.
- **Not settled here:** what the attempt pays, how a player chooses or is
  shown the rewarded attempt, and what the weekly board ranks. Those are
  §10 (#7262), which the owner approved on 2026-12-20 (§10.8). Its build
  tickets are filed (§10.9).

## §12 A release that changes the floors starts the day and week again (built, fleet job 12379)

Owner, 2026-12-29: a release has to be possible on any day. A week pinned to
its Monday's floors closed the Weekly Trial to every updated player until the
next Monday.

### §12.1 Restarting, against letting the new game play the old floors out

1. *Play out*: the new build keeps laying the old floors until Sunday, so
   nobody loses a run and no board restarts.
2. It needs every input of a floor kept twice: `GENERATOR_VERSION` names the
   whole surface (`generator-version.ts`), and only a few rules read a number.
3. The rest is unversioned data: spawn tables, item pools and bands, shop and
   Monster House chances, learnsets, the dungeon registry, balance numbers.
4. The weekly pins its contents too, so an item's price or a move's power
   that shifts a draw is part of it.
5. So it would work for a change behind a version check, and quietly lay
   other floors for any change that forgot one.
6. A second copy of the generator and its data beside the first is the only
   form that covers every change, in the bundle and in every later bump.
7. *Restart*: one number moves on the server, whatever changed about the
   floors, and the client keeps one generator.
8. Its cost is a week cut short: a run in play ends, and a board starts over.
9. That cost is bounded: nothing earned is lost, everybody gets a fresh
   attempt, and it falls only on releases that move floors.
10. Playing out is neither simpler nor able to cover every kind of change,
    so the restart is what is built.

### §12.2 What happens

- **The live game decides when.** The server ships first, so its own version
  says nothing. The game's site carries `generator.json`. Once a deploy is
  proved live (`/webhooks/deployed`), api-time reads that file and takes its
  generator into use (`SeededGeneratorService`). Nobody types a version.
- **The running day and week start again**, each as a new *round* with its
  own seed (`layoutSeedMessage`'s round), so a round never lays floors anyone
  has seen. The preset, the omen and the segments stay the week's.
- **The reset times never move**, however many updates come (owner,
  2026-12-29). The week still ends on Monday at 2 AM Eastern and the day at
  2 AM: a restart keeps the key, and the end and the countdown are read from
  the key and the clock, never from the restart. `seeded-restart.integration.spec.ts`
  (the server) and `seeded-gate.spec.ts` (the gate) hold a week and a day
  restarted twice to it.
- **Attempts are not touched.** Each carries its round. One of an earlier
  round takes no more reports (`seeded.attempt-restarted`), is on no board,
  and counts against no limit, so everyone may open the day's and the week's
  attempt again.
- **A week pays once.** An account the week has paid may play the new board's
  one ranked attempt, which pays nothing (`paidBefore`). One it has not paid
  is paid the best seal of its rewarded attempts of the week, the one cut
  short included, at the fresh attempt's end or the week's close. So the
  restart never takes a seal away.
- **The boards** show the new round. Old results stay stored.
- **One small icon says it** (owner, 2026-12-29), ngx-ui's `lib-info-tip`, on
  the run's row at the gate and beside the board's title: "New floors since
  this week began, after an update. It still resets on Monday.", or "New
  floors since today began, after an update." It opens on hover, on focus (Tab
  or Right from the row, the pad's walk) and on a tap. Besides it there are
  three lines: "New floors open soon. Try again in a few minutes." before the
  server has followed the game (the row, and the answer to pressing it), "The
  floors changed while you played, so this run is not ranked. You have a fresh
  attempt." on the result of a run cut short, and "This week's reward is
  already paid. You can play once more for the ranking." in the row, the panel
  and the confirm of a week that has paid.
- **A tab on the old build** is told to reload when it opens an attempt. One
  in the middle of a run finishes it, and the result screen says it is not
  ranked and a fresh attempt is open.
- **Undo** (`POST /admin/pmd/seeded/generator/undo`, or a deploy of the
  earlier game) goes back a step: a day or week the change restarted is again
  what it was, attempts in play included. One that began since the change has
  no earlier round, so it starts again on the earlier floors.
- **Repeating any of it changes nothing**, under one database lock that a
  key's first release takes too.
- **Expedition seeds** (§9.2.2) follow the same record: a generator is
  retired once another has been in use for a whole game day.

### §12.3 Behavior (decided)

- No top-up: a deeper attempt on the new board does not pay the difference
  in a week that has paid.
- An attempt offline at the restart whose end was never sent is treated as
  one in play: the floors the server had count, the unsent ones do not.
- In the minutes between the game going live and the server following it, an
  updated player reads that the new floors open soon.

## Open items

- none (proposed as a fleet ticket by job 12379): a button on the admin's
  seeded runs page for `/admin/pmd/seeded/generator` (state, follow, undo).
  The routes are there; until then an operator calls them.
- none (proposed as a discord-bot ticket by fleet job 9289): the `seeds`
  forum channel in `apps/discord-bot/servers/home.yaml`.
- none (built 2026-12-22 by fleet job 11056, after fleet job 10990's engine
  half and the contract's `Z` token): a Secret Bazaar purchase in the input
  log (§5.3.2, "A Secret Bazaar counter").
- none (planned by fleet job 9471 on 2026-12-13, four tickets proposed in
  its final message, ids not yet assigned): the server-held salt of §9.2,
  as pin-drift, salt-contracts, salt-api and salt-client (§9.2.6). SR-4's
  filed ticket also needs salt-api added to its dependencies (§8).
- #6434 done SR-8's team check, `seededTeamCheck` (§5.3.1, fleet job
  10088, 2026-12-15). The ticket closed with that piece only.
- #7166 done SR-8's contracts and server half (fleet job 10983): the open
  naming its save, the attempt's verdict column, and the public daily board
  of held teams (§5.3.1, "The rest of SR-8, as built").
- #7167 done SR-8's client half (fleet job 11333, 2026-12-23): the save
  named at the open, the verdict on the result screen and the public daily
  board (§5.3.1, "The rest of SR-8, as built").
- none (filed by fleet job 10697 on 2026-12-20 from its final message,
  after the owner approved §10.8; the board assigns the ids): the rewarded
  Weekly Trial attempt, as weekly-reward-contracts, weekly-reward-api,
  weekly-reward-client, weekly-reward-egg and weekly-reward-laurel (§10.9).
  The contracts are merged, and the client (§10.10), the Egg's walk (§10.11)
  and the Laurel (§10.12) are built.
- none (part of the proposed weekly-reward-api ticket, §10.9): the pace rule
  (`paceMsPerFloor`, 15 s a floor) is still the acquisition run's guess. Once
  seals pay, it is the only bound on a forged depth (§10.4), so it should be
  set from the recorded weekly attempts' floor times that ticket reports.
- none (an operator step before api-time ships SR-7): generate the
  migration for `pmd_seeded_attempt`'s input log and review columns and the
  `pmd_seeded_report` table (§5.3.3) with `migration.create`.
