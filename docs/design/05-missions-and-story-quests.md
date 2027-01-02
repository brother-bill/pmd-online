# 05 — Missions & Story Quests

_Provenance: **written by the owner** (2026-07-05, `ade57a0`). Automated jobs have since edited it in place as each part shipped._

**Status (2026-12-17): current.** The board, the quest runtime, rescue jobs
and the turn-in on return (§2) match the code; `story-quests.ts` holds 33
quests, two of which record a story beat when claimed (`setsBeat`, doc 82
§3). Two notes from doc 61:
the quest flags are read only as the next quest's prerequisite in their own
chain, and the lake-trio quests already give Uxie, Mesprit and Azelf a voice
at rank 1, which an Act 2 written to [doc 68](68-four-act-spine.md) (four-act
spine, draft) may need to move or rewrite.

Three quest surfaces, one shared runtime:

1. **Daily bulletin board** — procedurally generated rescue missions, reset daily (server-seeded).
2. **Story questlines** — hand-authored, per-dungeon arcs with unique rewards.
3. **Player-rescue jobs** — rescue another player's collapsed team (the classic PMD rescue system, made real via the server).

The PIGO port already understands missions: `shared/lib/floor-generator/enums.ts`
defines `MissionType` (rescue/escort/find-item/deliver/arrest-outlaw/challenge…)
and `MissionDestinationInfo` feeds the generator (special floor handling,
guaranteed spawns). This plan builds the gameplay layer on top of that
existing generation support.

## §1 Mission model

```ts
export interface Mission {
  id: string;
  kind: 'daily' | 'story' | 'player-rescue';
  type: MissionType;                 // reuse dungeon-mystery enum
  variant?: MissionVariant;          // the special job it is, if any (#7152), read through missionVariantOf
  dungeonId: string;                 // any unlocked dungeon (or bonus-pool dungeon)
  targetFloor: number;               // 1..99; a daily job's is a regular floor of its dungeon (§2)
  client: string;                    // species asking (flavor + escort body)
  target?: string;                   // species to rescue/defeat, item to fetch, a bodyguard job's attacker
  difficulty: 1 | 2 | 3 | 4 | 5;     // drives RP + reward table
  reward: { money: number; rp: number; item?: string };
  expiresAt?: string;                // dailies expire at board reset
}
```

Mission types at launch (each maps to generator + runtime behavior):

| Type | On the target floor | Complete when |
|---|---|---|
| Rescue | Client Pokémon spawns on a tile ("Help me!") | Player reaches it → warps out with them |
| Defeat outlaw | Stronger hostile with outlaw marker (+3 levels, slight stat boost) | Outlaw defeated |
| Thief (an outlaw, #7152) | The outlaw, marked `runsFromFoes`: while it sees a foe it steps away, over tiles that foe could stand on too, and it fights when it has no step to take. It never leaves the floor | Outlaw defeated |
| Monster house (an outlaw, #7152) | The outlaw waits in a room armed as the floor's Monster House (`outlawRoom`): the floor's own house when it has one, else the drawn tile's room or the nearest that fits, never the leader's starting room or a Kecleon shop. The ambush drops on whoever steps in. With no room that fits, it is an ordinary outlaw | Outlaw defeated; the gang does not have to fall |
| Impostor (an outlaw, #7152) | The outlaw wears the guise of another species from the floor's spawn table (`impostorGuise`) until a hit takes HP. The floor's line names the wanted species, never the guise. With nobody to pass for, it is an ordinary outlaw | Outlaw defeated |
| Find item | Mission item guaranteed in floor item pool | Item picked up + dungeon exited (any direction) |
| Treasure hunt (a find-item whose `target` is the Deluxe Box, #7152) | The client's box lies on a tile, tagged with the job; any other Deluxe Box is the player's own and never counts | Box carried off that floor: stairs, pitfall, detour or a live exit. The box leaves the bag with the job, so the player never keeps it. Until then it stays in the bag, as the Egg does (`staysInBag`): it cannot be placed, thrown, given, traded, sold or put in an SOS, and unlike the Egg a Trip Trap cannot shake it loose. The player's own Deluxe Boxes can. Leaving without it, or a collapse, keeps the job; an SOS freeze keeps the box; Save & leave puts it back on its floor |
| Deliver item | Client waits on floor | Hand over the requested item from bag |
| Escort | Client joins as fragile ally on floor 1 | Client alive at target floor destination |
| Bodyguard (an escort with a `target`, #7152) | The client stands beside the leader and one attacker of the target species is staged as an outlaw is | Attacker beaten while the client stands. A fallen client, or leaving the floor first, ends the attempt and keeps the job |

**Special jobs are a `variant`, not five more types** (#7152). Each of the
five is played on a base type and is worded and staged on its own; the rest,
reward included, is the base job's. `missionVariantOf` (pmd-contracts) is the one
reader: a variant that does not fit its `type`, that lacks the `target` it
needs (bodyguard, treasure hunt) or that a build does not know is played as
the plain base job. The daily board posts them from `BOARD_VARIANTS_FROM_DAY`
(2026-12-28) on, rolled on a stream of their own, so nothing but `variant`
and `target` differs from the plain notice: half the escorts are bodyguard
jobs, half the find-item notices are treasure hunts, and an outlaw notice is
equally likely plain, a thief, a monster house or an impostor. The same boards
also reach deeper floors (§2, "How deep a job points"), so on them `targetFloor`
and the pay that reads it changed as well.

**Overlap is allowed and encouraged:** multiple accepted missions can point
at the same dungeon and resolve in a single run ("you can overlap quests for
a specific dungeon"). Active missions cap: 8 accepted at once, at most 4 of
them player rescues. A finished player rescue waiting for the guild's word
counts in neither (`holdsJobPlace`), so it never keeps a rescuer from
taking another.

## §2 Daily bulletin board

- **Generated from the date** (doc 09): the same pure code makes the jobs in
  the game and on the server, and a new day starts at 02:00 New York time
  (`gameDayKey`).
- **From `DAILY_POOLS_FROM_DAY` (2027-01-04) on, a pool per dungeon** (owner
  2026-12-24, #7786; `daily-pool.ts` in pmd-contracts). Each dungeon has three
  jobs a day, made from the date and the dungeon, the same for everybody. One
  team's board is a selection of them, `dailyJobsFor`: 3, 5, 7 and then 8
  jobs for 1, 2, 3 and 4 or more dungeons reached, most of them in the newer
  ones. A job's id is `daily-<date>-<dungeon>-<n>`, and the server pays any
  job of the day in a dungeon the team has reached, at most eight a day.
- **The board stays all day.** The save keeps the ids posted today in
  `townRecords.daily.board` (`{ day, jobs }`, `daily-board.ts`).
  `TownRecordsService.postDailyJobs` is the one place the bulletin board and
  the Set Out gate get the jobs, so they show the same ones: a job posted
  keeps its place, and a dungeon reached at noon adds its jobs after them
  while there is room. The list needs no database version and no contract
  field (town records are one opaque field of the cloud save). It holds at
  most eight ids and the next day's replaces it (`save-list-keepers.spec.ts`).
- **Before that day**, one board of 8 to 12 jobs for everybody
  (`generateDailyBoard`), spanning difficulty 1–5. Those boards are
  unchanged, each team is shown the ones in dungeons it has reached, and
  nothing about them is written to the save.
- **Offline and guests:** the client makes the jobs itself, always, from the
  same code (shared and pure, in
  **`libs/pmd-shared/pmd-contracts/src/`** — the superproject package, NOT
  `features/dungeon/lib/missions/`, so both the client and api-time import the one
  copy) — server and client literally run the
  same function; the server call exists for completion validation + RP award
  integrity, not for the data.
- **How deep a job points** (owner 2026-12-19: "there should be larger floor
  missions that scale with what you unlock"). From
  `BOARD_DEEP_FLOORS_FROM_DAY` (2026-12-28) on, a notice points at any
  regular floor of its dungeon from B2F down (`rollDeepTargetFloor`), two in
  three of them in the deeper half, each half even. Before that day every
  notice pointed at B1F to B5F, and those boards are unchanged. The dungeon
  lengths travel in the board universe (`BoardDungeon.floors`, held equal to
  `DUNGEON_FLOORS` by `pmd-contracts.spec.ts` and
  `validate-dungeon-registry.ts`), so changing a length moves the floors of
  boards already served and needs a from-day of its own.
  - **A job never depends on who is reading it**, so the game and api-time cannot
    disagree. Depth follows progress because the 104 dungeons grow from 3 to
    98 floors: the dungeons a team has reached decide how deep a job it is
    shown. Team rank is not read.
  - **Pay is linear in depth and has no cap**: 12% of the base for each floor
    below the first (`floorDepthBonus`). A 5★ job pays 2,220 Poké and 222 RP
    on B5F, 12,120 and 1,212 on B60F, 18,960 and 1,896 on B98F, before the
    random change. Pay for each floor walked falls with depth (44 RP a floor
    at B5F, 19 at B98F), so a deep job is never the quicker way to rank up.
    Player rescues read the same bonus. The vault Post credit is a quarter of
    the Poké, so it grows too.
- **Which dungeons a team has reached** (owner 2026-12-23): `dungeonsInReach`
  (`features/story/lib/notice-reach.ts`). A dungeon counts when it is open AND
  the story has reached its boss, or when it is cleared. Open alone is not
  enough, because Tiny Woods opens five doors at once and a rank opens whole
  regions.
  - Act 1 goes by the guild's leads (`Act1Lead.follows`): down the road to
    Lugia, with the three beasts one after another off Mt. Blaze. After Lugia
    every Act 1 dungeon counts.
  - Acts 2 to 4 go by the movement the dungeon is in and its boss scene's own
    gate. A dungeon no act holds needs only its open door.
  - A job already taken stays on both tabs and can be finished. Rescue
    requests are not filtered by story.
  - The side quests that lead to a boss say the same with
    `requires.dungeonCleared`: Magnemite's outlaw waits for Frosty Forest,
    Torchic's walk for Mt. Thunder, Growlithe's relic for Mt. Blaze.
  - Before the pools a new team's board is often bare: few of a day's 8 to 12
    notices are for the first dungeons.
- Completion: client marks done → syncs `POST /api/pmd/board/complete`
  (idempotent, one completion per mission per user per day).
- **Claim window** (api-time #549, 2026-11-10): the server accepts a
  completion only for today's game day board or yesterday's, and answers 400
  otherwise. The client holds the same window
  (`shared/lib/mission-ledger/board-claim-window.ts`): an accepted or finished job
  whose window closed comes off the list when the board opens (the player is
  told how many went), and a turn-in waits for the server's answer before
  paying. A 400 expires the job and pays nothing; a first completion shows the
  vault Post credit it minted; a replay, another refusal, or no answer
  (offline) pays the local reward only, as before.
- **Turned in on return** (doc 82, 2026-12-17, #6955). Nobody has to walk
  back to the board to claim a finished job. On every quiet entry to the
  square, before the expedition board opens over a saved run (owner
  2026-12-27) and before the owed-item drain and the
  story beat (`performHubEntryFlow`), finished daily jobs and story quests
  are turned in by themselves (`ArrivalTurnInService`): their server words
  go out at once while the walker is held under a "Turning in N jobs…"
  notice, each story quest plays its reward scene with its outro (no
  handout), and ONE "Jobs turned in" summary lists what each job paid, what
  expired and what was left unpaid, with a total; the rank-ups follow it.
  Finished **rescues** have turned in by themselves since 2026-12-06
  (owner, #5785), earlier in the same entry, with their reward scenes back
  to back and no summary row (§4). The window, the Egg and the server's
  word above apply unchanged; the decision is `MissionTurnInService`, which
  the board's Turn in calls too, and the payout `MissionPayoutService.pay`,
  which pays once across a reload (doc 82 §6).
- **The board afterwards** keeps Claim for whatever the arrival leaves: an
  Egg whose spawn table could not be read, a turn-in that failed, a rescue
  the guild has not confirmed or refused, and a lapsed rescue claim on an SOS
  still open, with its reclaim prompt (doc 82 §4). A rescue claimed again there is confirmed in the background
  and turned in by the square, since the new claim lapses in 20 minutes. Each claimed doc carries a claim record of what it paid
  (`PmdMissionDoc.claim`, doc 82 §9). The Accepted tab's "Turned in"
  section lists today's and yesterday's turned-in jobs with what each paid
  (`turnedInRows` in `bulletin-board-dialog.component.ts`); it is doc 82
  child 3's board half, built under #5360 (doc 82 Open items).

## §3 Story questlines

Hand-authored content in `features/story/config/story-quests.ts`. Each quest: id,
prerequisite (dungeon cleared / rank / prior quest), dialogue script
(i18n keys), mission payload (same `Mission` model), unique reward, and
`storyFlags` writes. The `Player.storyFlags` field that already exists in
`shared/types/pokemon.ts` becomes the persistence for quest state.

Authoring direction (content, not code): 2–4 short arcs per rank band,
themed on the dungeon + boss lore established in doc 02's mapping — e.g. a
Team Skull-style rival gang around the early dungeons; Uxie/Mesprit/Azelf
chain where each lake guardian's quest unlocks the next; the Loyal Three
ambush arc on the Path dungeons before Ogerpon's dungeon; a Cosmog escort
line that pays off at Solgaleo/Lunala's dungeons. Launch target: ~25 quests
covering bands 1–4, grow from there.

## §4 Player-rescue jobs (the marquee feature)

Faithful to the originals' rescue system, but live:

1. **Collapse:** a logged-in player's team collapses on floor N of dungeon D
   → client posts `POST /api/pmd/rescues` `{dungeonId, floor, seed, teamName,
   leaderSpecies}` and the run enters **awaiting-rescue** state (player can
   abandon instead → normal fail penalty).
2. **Board:** other players see open rescue jobs on the bulletin board
   (`GET /api/pmd/rescues?open=true`), filtered to dungeons they've unlocked.
3. **Rescue run:** rescuer accepts (job locks for, say, 2h), runs the same
   dungeon **with the same seed** (identical layout — that's the poetry of
   it, and the deterministic generator makes it free), reaches floor N where
   a "fallen team" marker spawns, touches it → rescue complete.
4. **Resolution:** server marks rescued; the fallen player's client (on next
   launch/poll) offers **continue from floor N** with full HP or exit with
   loot intact. Rescuer gets 30 RP + a reward item mailed to storage.
   Rescued player can send a thank-you item (classic).
5. Jobs expire after 48h → auto-fail to normal collapse penalty (doc 03 §4,
   "What a collapse takes", held items included once they are switched on).

Rules added 2026-07-11 (implemented):

- **SOS blocks new story expeditions.** While a run sits awaiting-rescue,
  the hub refuses to launch any new story dungeon (and party follows into
  story dungeons are skipped). The **pit stays open** — level-5 copies
  never touch the collapsed team. Resuming OTHER parked runs from the
  expedition board is likewise fine.
- **Nor is somebody else's rescue taken on meanwhile** (owner 2026-12-27).
  The gate would refuse the trip, so a claim would only lock that SOS away
  from rescuers who can go. The board refuses before it asks the server for
  the claim, and a typed SOS code is refused the same way, both in the same
  words (`teamAwaitingRescue`, `core/services/save/parked-job.ts`). Daily
  jobs and story quests are still taken.
- **The wallet goes down with the team** (owner 2026-12-23, #7710). When an
  SOS goes up, the whole carried wallet moves into the frozen run beside its
  bag (`PmdRunState.walletAtCollapse`, `core/services/save/sos-wallet.ts`),
  and it stays there after the rescue. When the player resumes the run, the
  purse of that moment goes to the Persian Bank and the held Poké is the
  purse again, in one write, so only what went down with the team is at risk
  a second time. A give-up, a withdrawal or an expiry loses the held Poké and
  touches nothing else. Every case is in "The held wallet, case by case"
  below.
- **A run left with Save & leave keeps the wallet too** (owner 2026-12-27).
  The same fields, receipts and steps as an SOS: the whole wallet stays with
  the saved run, the bank is not touched, and a resume banks the purse of
  that moment and makes the held Poké the purse again, at risk as normal. A
  run ended from town, replaced, or past rebuilding sends it home to the
  purse. Only the player's own choice holds it: the save at every floor, a
  reload, a closed tab and a crash leave the wallet alone. "Return to town" in
  a party scene that waits too long is the same way out, so it holds it too.
  The cases are "The wallet of a run that was left" below.
- **No self-rescue.** The server excludes your own posts from
  `GET /pmd/rescues` and rejects self-claims on `POST claim`; the client
  additionally cross-filters via `listMine`.
- **Accept & return.** When the job flips to `rescued`, the expedition
  board's row shows "Accept & return" — resuming the run at the collapse
  floor with its carried inventory intact (loaded into the run store, NOT
  the bag). Until then the run's row still says `awaiting-rescue`, so the
  gate asks the board before it refuses a dungeon or the raid: with one of
  the player's SOS calls answered it opens the expedition board instead
  (player report 2026-12-29, `rescued-gate.spec.ts`). The gate, Marowak's
  dojo, a follow into a teammate's run and a shared expedition code all go by
  one answer, `sosStanding` (`core/services/save/parked-job.ts`): a team the
  board says was rescued is not waiting. The dojo then opens its bout, a
  follow treats the run as any parked one (and goes back into it rested, its
  rescuer thanked first, when it is the party's own run), and a shared code
  asks the gate, which opens the expedition board. A row whose Release or
  Give up finds the team already rescued turns into Accept & return where it
  stands, and an open expedition board asks about its waiting rows again
  every `BALANCE.expeditionBoardRereadMs`.
- **Single-consumption inventory (anti-dupe).** A run's carried items live
  in exactly ONE place at a time: the live run store while playing, the
  runState doc while parked/awaiting rescue, the bag only after the single
  merge on abandon/expiry/run-end. Launching a dungeon that already has a
  parked doc RESUMES it instead of starting fresh (a fresh run's first
  quicksave shares the doc id and would clobber the parked loot), for the
  pit too, and party follows sit out when a parked doc exists.
- **A saved run refuses only the jobs of its own dungeon** (owner
  2026-12-27). Until then any saved run, the Pit's too, refused every job on
  every board. The reason holds for one dungeon: a job taken after the save
  could be finished on resume against floors laid before it. So a job is
  refused while a run is saved in the job's dungeon, one waiting for a rescue
  included (`parkedRunBlocksJob`, `core/services/save/parked-job.ts`), and
  taken otherwise. A run stages its own dungeon's jobs alone, and the Pit, a
  raid and a story run stage none, so a run resumed later neither pays nor
  loses a job taken meanwhile (`saved-run-jobs.spec.ts`). A quest's keepsake
  in a saved run's bag counts as held: taking the quest again hands over no
  second one. The refusal names the dungeon.
- **The gate asks about a run saved elsewhere, starting on "Set out"** (owner
  2026-12-27), the answer the player had just given, not on Resume: the saved
  run waits either way. A press left over from the dialog before answers
  nothing (`ConfirmGrace`), and a saved Pit run is asked about in its own
  words (`HubWorldScene.offerUnfinishedRunFirst`).
- **A resume carries the home bag too** (player report 2026-12-03). The
  parked stacks come back exactly as the quicksave wrote them, and then the
  home bag is carried in on top, the same move a fresh run makes
  (`stockRunBag` in `features/dungeon/scenes/carry-bag.ts`). So what the
  player took out of storage while the run was parked, a deliver job's item
  above all, comes along. What lands leaves the home bag, and what has no
  room stays there. The carry runs under the rank's slot cap, set before
  anything is added.
- **A deliver client says where your copy really is** (the same report:
  "it's in storage" with Blast Seeds in the bag AND storage). With none
  loose in the run bag, `deliveryItemsLeftHome` (`run-missions.ts`), read
  after the carry, checks the home bag first: a copy still there is one
  the run bag had no slot for, and the client and the entry warning say the
  bag was too full to carry it (`deliver-ask-left-in-bag`,
  `deliver-left-in-bag`). Only with none in the bag do they name storage.

Shared SOS rules (2026-12-09, parent #6019; the wire contract is
`RescueJobSchema` in `@singularity/pmd-contracts`):

- **Several rescuers, each paid who set out in time** (doc 100 §4.4). Claims
  are per rescuer, so more than one player can hold the same SOS at once, and
  it stays on the board after its first rescue until the server's `closesAt`.
  The first rescue, and that of everyone who set out before it landed, wins
  the reward: the job's own item, the poster's offer and the post credit. The
  thank-you is the first rescuer's alone. api-time decides each one in a
  transaction. A completion that set out later, or is past one of the
  rescuer's caps, still succeeds with `rewardWon: false` and earns
  `RESCUE_REWARD_RP` alone. One past a cap takes the reward from nobody, so
  it stays on offer (`rewardClaimed: false`).
- **Every way into the dungeon is setting out** (2026-12-24). A fresh run, a
  parked run resumed, a teammate's run followed and a run on an SOS code each
  tell the server (`pmdStartRescue`) for every live, unstarted claim carried
  into that dungeon (`carried-rescue-start.ts`). The run never waits on it.
- **The board's note** (owner 2026-12-22). With other rescuers on the way and
  the reward still there, a row reads "Set out before the first rescue lands
  and you get the item too".
- **Before accepting.** A board row whose reward is gone (`rewardClaimed`)
  reads "Reward claimed: rescue points only" and shows no offer item, and
  accepting it maps to a mission paying the rescue points only
  (`rescueJobToMission`). Rows whose reward is still there sort first
  (`sortRescueJobs`). The time left reads `closesAt` when the server sends
  it, otherwise the post time plus 48 hours.
- **Mid-run** (2026-12-14, after #6297's check at the entrance). Each stairs
  re-reads the run's claimed rescue (`DungeonScene.recheckRescueReward`):
  only this player's own accepted board rescue in that dungeon that still
  promises an item, only when signed in, through
  `RescueService.listMine()` (bounded by `RESCUE_REQUEST_TIMEOUT_MS`, never
  awaited by the floor). When the row's `rewardClaimed` says another
  rescuer took the item (`rescueRewardGone`, the same rule the entrance
  reads), the mission is rewritten at once to points only
  (`refreshAcceptedMission`, and the floor's copy with it), and one line
  says so: "Another rescuer already finished this rescue. You will earn
  rescue points only. Continue or leave?" Continue changes nothing. Leave
  is a live escape exit (the bag comes home, the claim is kept) under the
  plain escape heading. The rewrite is what makes the line once per
  rescue: a later stairs and the next entry see no promised item. The
  ordinary save upload cannot carry this news: it never runs during floor
  play (`SyncService.armCheckpoint` re-arms while a run is in play, and
  `flushOnHide` skips one). A missed, failed or late read only costs time;
  the reward itself is decided at turn-in (`rewardWon`).
- **At turn-in.** `RescueService.complete` reports
  `reward: 'full' | 'points-only'`, read from `rewardWon`.
  `MissionPayoutService.pay` with `pointsOnly` pays the RP and nothing
  else. The board's Turn in and the square's automatic turn-in
  (`RescueTurnInService`) both go through it. The ledger's one
  `completed → claimed` flip and grant ids keyed by the mission id (which
  carries the SOS id) mean a retry, a second tab or a refresh pays once.
  The board's notice and the reward scene say the reward went to the
  rescuer who reached the team first, but only when somebody has it. A
  rescuer past the daily limit (`rewardWon: false` with `rewardClaimed:
  false`, `rescueRewardLeft`, and their rescue points paid) reads "Claimed
  50 RP! You are past today's limit for rescue rewards, so the item stays on
  offer." (owner 2026-12-22): in the board's notice, and in a box after the
  scene, whose leader then only gives thanks.
- **The poster** sees `rescuersOnTheWay` on their own SOS row when it is
  above 0.
- **An older server** sends none of these fields, and the client then
  behaves as before: a missing `rewardClaimed` means the reward is still
  there, and a missing `rewardWon` means this completion won it.

This is server-authoritative end to end (both parties may be offline at
different times) — exactly the split chosen in the persistence decision.

### The held wallet, case by case

One example throughout: the team falls with **200** Poké on it and **700** in
the bank, and earns **50** in town while it waits. The columns are what the
player has after the row. "Lost" is the only way Poké leaves the save here.
Specs: **W** is `core/services/save/sos-wallet.spec.ts`, **P** is
`features/town/scenes/hub-world/sos-wallet-paths.spec.ts`, **C** is
`core/services/sync/sos-wallet-cloud.spec.ts`; the test's name starts with the
row's number.

What the player reads (owner 2026-12-24) names everything the run holds, the
wallet and the Poké found on the run together (`parkedRunPoke`): the SOS
window, the give-up and withdrawal questions, the expired and withdrawn
boxes, "Holding … Poké" on the expedition board, and the notice on a resume
that banked something (`SosWalletReturnService`). An SOS that holds nothing,
one from before v23 (S31), and one whose run is not on this device keep the
older lines, which name no amount and do not call the purse safe
(`sosPokeAtStake`).

A cloud save that replaces the one on the device ends every run that sent an
SOS, rescued on the board or not (S27), and the player reads so (owner
2026-12-30): one sentence with the dungeon, in the "Which save do you want?"
prompt and in the question before a save file is loaded. A restore that asks
nothing says it after, in the notice banner (`lostSosRuns`). A run already
thawed by a code is not named this way: it is a parked run like any other.

| # | What happens | Purse | Bank | Held | Spec |
|---|---|---|---|---|---|
| S01 | The SOS goes up, to the board or as a code | 0 | 700 | 200 | W |
| S02 | 50 earned in town while it waits | 50 | 700 | 200 | W |
| S03 | Rescued by the board, not resumed yet, however often the board is opened | 50 | 700 | 200 | P |
| S04 | Rescued by a code, not resumed yet | 50 | 700 | 200 | W, `rescue-code.service.spec.ts` |
| S05 | Resumed, rescued either way: the purse is banked and the held Poké is the purse, in one write | 200 | 750 | 0 | W, P |
| S06 | Resumed with an empty purse: nothing to bank | 200 | 700 | 0 | W |
| S07 | Resumed after falling with an empty purse: nothing was held, so there is nothing to keep the purse apart from. It stays the purse and goes along, as on any resume | 50 | 700 | 0 | W |
| S08 | Given up | 50 | 700 | 200 lost | W |
| S09 | Withdrawn (here or on another device), or expired | 50 | 700 | 200 lost | P |
| S10 | Rescued by a code, then abandoned on the expedition board: a rescued run is not a lost one, so the held Poké goes home to the purse beside what the run found | 250 | 700 | 0 | P |
| S11 | The run cannot be rebuilt by this build, rescued or not: its goods go home (`returnParkedGoods`), the held Poké with them | 250 | 700 | 0 | P |
| S12 | Rescued by a code, then left to follow the party into the same dungeon, or replaced by another run of it: as S11 | 250 | 700 | 0 | P |
| S13 | Rescued by the board, then "Give up": refused, with "You were rescued!". It waits until it is resumed | 50 | 700 | 200 | `expedition-board-dialog.component.spec.ts`: "names the rescuer and the offer that went to them, and Give up says to accept instead", "says a withdrawal that found the SOS already rescued, not \"try again\"" |
| S14 | A second faint in the resumed run, 40 spent inside, and a second SOS | 0 | 750 | 160 | W |
| S15 | A second faint in the resumed run, abandoned on the spot: 200 lost | 0 | 750 | 0 | P |
| S16 | Two SOS open in two dungeons: each run holds its own (200 and 50), and what happens to one leaves the other | 0 | 700 | 200 and 50 | W |
| S17 | A second run entered with the 50 and its own SOS, 5 earned, then the first resumed: the second still holds its 50 | 200 | 705 | 0 and 50 | W |
| S18 | Rescued by a code and resumed from the expedition board or the gate | 200 | 750 | 0 | P |
| S19 | Rescued by a code and rejoined through the party | 200 | 750 | 0 | P |
| S20 | The dungeon entered on the run's own seed with no resume armed: the door hands it back | 200 | 750 | 0 | P |
| S21 | The tab closes between any two writes (the run saved, the wallet held, the purse banked, the run told): the next look finishes the step, and no write is done twice | as the finished step | | | W (4 tests) |
| S22 | The same step twice, or the same SOS saved again | as once | | | W (2 tests) |
| S23 | Two at once. Two tabs cannot both have the save open (`openSaveDatabase` takes a Web Lock); two calls in one tab move it once | as once | | | W |
| S24 | The account changes under a step: nothing moves, and the run is not entered, from the square or at the dungeon door | 50 | 700 | 200 | W, P, `saved-run-refused.spec.ts` |
| S25 | The cloud save, before the rescue, after it, after the resume and after a give-up: a held wallet counts in its purse, never on the run | 250, 250, 200, 0 | 700, 700, 750, 750 | never named | C |
| S26 | The cloud save built while the wallet is moving | 900 in all | | | C |
| S27 | The cloud save restored on this device: the held Poké is in the purse, and the run holds none. An SOS still open is gone with the restore, as its bag is; a run already thawed by a code stays | 250 | 700 | 0 | C |
| S28 | The cloud save taken by another device: in the purse there. This device takes that save's word when it restores it | 250 | 700 | 0 | C |
| S29 | The save kept aside while another account plays, then brought back | 250 | 700 | 0 | C |
| S30 | The cloud copy of a rescued run written in before "Keep this device's save" is answered: the held Poké stays with this device's save | 50 | 700 | 200 | C |
| S31 | An SOS from before save schema v23, whose wallet never moved: a resume banks nothing, and a give-up takes the purse as it is, as before | 250, or 0 after a give-up | 700 | none | W |
| S32 | Offline: a board SOS reads as still waiting and cannot be given up; a code works | 50 or 200 | 700 or 750 | 200 or 0 | P |
| S33 | A player who never used the bank: Persian's counter is open from the first visit to the square and has no limit, so banked Poké can always be taken out | 200 | 50 | 0 | W |
| S34 | The warning about carrying a lot of Poké: a resume from the board asks nothing, as any resume. At the gate it names the held amount, which is what goes in, and not the purse, which is banked | unchanged | | | `set-out-dialog.component.spec.ts` |
| S35 | The thank-you gift before a resume: asked first, so it is paid from the 50 in the purse and then the bank, never from the held Poké | 50 | 700 | 200 | P |
| S36 | The runs cannot be read while one holds the wallet: no cloud save is built, rather than one without that Poké | unchanged | | | C |
| S37 | 45 random steps over three dungeons on each of ten seeds, with writes that fail before or after they land: the Poké of the save changes only by what a step earns, spends or states as lost | | | | W |
| S38 | An all-clear for an SOS that is on the board too, cut short once the board took it down (the answer lost, the tab closed): the next visit finishes the thaw, and it is S04, never S09. The all-clear is noted in the save before the board is asked (`sosAllClearFlag`) | 50 | 700 | 200 | P, `all-clear-cut-short.spec.ts` |

#### The wallet of a run that was left

The same example: the team is left with **200** Poké on it and **700** in the
bank, and earns **50** in town. `walletAtCollapse` on a run that is `active`
says that the run holds the wallet, never that its team fell: everything that
settles an SOS asks for `awaiting-rescue` first. Specs: **R** is
`features/town/scenes/hub-world/left-run-wallet.spec.ts`, **D** is
`features/dungeon/scenes/left-run-wallet.spec.ts`, **U** is
`core/services/sync/left-run-cloud.spec.ts`.

| # | What happens | Purse | Bank | Held | Spec |
|---|---|---|---|---|---|
| L01 | Save & leave, in a dungeon or the Pit, alone or in a party (each player's own wallet with their own run). The upload is built after it | 0 | 700 | 200 | D |
| L02 | 50 earned in town. The expedition board's "Holding" names the wallet and what the run found together | 50 | 700 | 200 | R |
| L03 | Resumed from the board or the gate: the purse is banked and the held Poké is the purse. The team comes back as it was, not rested | 200 | 750 | 0 | R |
| L04 | Rejoined through the party, or entered on the run's own seed. The Pit, the raid and a story run get it at the dungeon's door (`DungeonScene.guardSavedRun`), before the first floor is built; one that cannot get it is not entered | 200 | 750 | 0 | R |
| L05 | Resumed with an empty purse: nothing to bank, nothing said | 200 | 700 | 0 | R |
| L06 | Left with an empty purse: nothing is held, and the purse goes along on the resume, as in S07 | 50 | 700 | 0 | D, R |
| L07 | Ended from town: home to the purse beside what the run found, once | 250 | 700 | 0 | R |
| L08 | It cannot be rebuilt, is left for the party's run, is replaced by another run, or is a raid of a past week: as L07 | 250 | 700 | 0 | R |
| L09 | A defeat in the resumed run: 200 lost, and not what was banked | 0 | 750 | 0 | R |
| L10 | The save at a floor, a reload, a closed tab or a crash: nothing is held | 200 | 700 | 0 | D |
| L11 | A run saved before the rule: it holds nothing and resumes with the purse | 250 | 700 | 0 | R |
| L12 | Left, resumed, 40 spent inside, left again: a new settlement id, since the old one's receipts are spent | 0 | 750 | 160 | R (2 tests) |
| L13 | Left, resumed, then an SOS: the SOS's rules from there | 0 | 750 | 200 | R |
| L14 | An SOS, rescued by the board or a code, resumed and then left, more than once | 50 | 700 | 200 | R |
| L15 | Two runs in two dungeons, left or fallen: each holds its own | 0 | 700 | 200 and 50 | R |
| L16 | The tab closes, or a write fails, between any two writes: the next look finishes the step, and no write is done twice | as the finished step | | | R (3 tests) |
| L17 | The same leave saved twice, a floor save behind it, or two resumes at once | as once | | | R |
| L18 | The account changes under the leave: nothing moves | 200 | 700 | not yet | R |
| L19 | Left often: the receipts of a settlement id no parked run carries are dropped with the next hold (`SaveService.dropSpentSosReceipts`), so there are at most two a parked run | unchanged | | | R |
| L20 | The cloud save, and that save on this device, on another device, kept aside for another account, or through Export and Import: the held Poké counts in the purse and is never named on the run (S25 to S29) | 250 | 700 | 0 once restored | U (5 tests) |
| L21 | The cloud save built while the wallet is moving | 900 in all | | | U |
| L22 | The cloud copy of the run written in before "Keep this device's save" is answered, as S30 | 50 | 700 | 200 | U |
| L23 | The Save & leave window says it, with the real amount, and says nothing at 0 | unchanged | | | `dungeon-ground-menu-rest.spec.ts` |
| L24 | The gate's warning about carrying a lot of Poké names the held amount for a dungeon's run that was left, as S34: the same read (`SaveService.heldSosWallet`) | unchanged | | | R (in L02), `set-out-dialog.component.spec.ts` (S34) |
| L25 | 45 random steps over two dungeons and the Pit on each of ten seeds, leaves and SOS mixed, with writes that fail before or after they land: the Poké of the save changes only by what a step earns or states as lost | | | | R |

## §5 Runtime pieces to build

- `features/dungeon/lib/missions/` — **shipped as one file, `run-missions.ts`**, not the
  three proposed here. The accept/track/complete machine and the per-type
  objective handlers are both in it (`board-rewards.spec.ts` and
  `run-missions.spec.ts` are the guards); the seeded daily generator went to
  `libs/pmd-shared/pmd-contracts/src/board-gen.ts` so the server runs the same code.
  `mission-runtime.ts` and `mission-objectives.ts` never existed — do not
  grep for them.
  _(Original proposal: `mission-runtime.ts` (accept/track/complete state
  machine, listens to EventBus: FLOOR_ADVANCED, entity-defeated, item-picked),
  `board-gen.ts` (seeded daily generator, shared client/server),
  `mission-objectives.ts` (per-type objective handlers feeding
  `MissionDestinationInfo` into `DungeonGenerator`).)_
- Bulletin board UI in the hub (doc 08) + "active missions" panel in the
  dungeon HUD.
- **Expedition results dialog** (2026-07-11, implemented): end-of-run
  credits — outcome, money/RP, first-clear item, loot banked/lost, mission
  + rescue completions — shown in the DUNGEON scene before the hub
  transition so it never races the hub-entry dialog queue. Pure recap;
  every reward it lists was already granted, except finished board jobs and
  story quests, which it lists as "reward handed over in town": they are
  turned in on the next quiet entry to the square (§2, doc 82), as finished
  rescues are (§4). The board's Claim stays for what that turn-in leaves.
- api-time endpoints: doc 09 §4.

## Definition of done (M6 + M8 slice)

_Checked 2026-09-21 (docs passthrough): every box below shipped in M0–M9 and had been sitting unticked ever since — STATUS.md has claimed "M0–M9 fully implemented" since 2026-07-05. Exceptions are called out inline._

- [x] Mission runtime with all 5 launch types resolving in-dungeon
- [x] Seeded daily board, identical client/server output (golden test, doc 11)
- [x] Accept/turn-in loop in hub with RP + rewards
- [x] Story quest engine + first quest arc playable end-to-end
- [x] Rescue job lifecycle: post on collapse → accept → same-seed run → rescue → continue-from-floor

## Open items

- #7786 The daily jobs' pools (§2) are built here; they start on 2027-01-04,
  and the client ships only after the server that pays them.
- #5360 The e2e assertion of the Accepted tab's read-only "Turned in" row:
  the row is built (§2), but `e2e/tests/hub.spec.ts`'s return-journey test
  still carries a comment marking where its assertion goes (doc 82 Open
  items).
