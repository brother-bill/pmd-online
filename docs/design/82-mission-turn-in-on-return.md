# 82. Turning in finished jobs on return to town

**Design, docs only** (automated job 7723, 2026-12-02). The owner's report:
after a rescue mission or any board job, the player has to walk back to the
bulletin board and press Claim on each finished job. The owner wants finished
jobs claimed automatically on return, before any cutscene or interaction, and
named an offer to claim there and then as the fallback. This document is that
plan. Its decisions are the planning run's and are marked **Behavior
(decided)**; nothing in it is an owner decision beyond the brief. The build
is split into child tickets, listed in §11.

**Recommendation, in one paragraph.** Claim automatically, in the square, as
a new step of `HubWorldScene.performHubEntryFlow`: after the frozen-run
review, the rescue thank-yous and the gift arrivals, before the owed-grant
drain and before the hub's story beat. The claim itself moves out of the
bulletin board into one service that both the board and the arrival use, and
it is made reload-safe on the way (today a reload at the wrong moment loses a
claim's money and rank points, §6). Every story quest keeps its outro: the
quest's reward scene plays at the arrival, once, in the same place the board
plays it now. Everything the arrival claimed is shown in **one** summary
panel. A job the arrival could not settle (offline for a rescue, a lapsed
rescue claim, a server that answered "too soon") stays finished on the
board, which keeps its Claim button and its reclaim prompt.

## 1. What exists today

- **The claim lives only in the board.** `settleClaim`
  (`bulletin-board-dialog.component.ts:1592`) does, in order: the daily claim
  window (`isBoardClaimOpen`), the server's word (`completeBoardMission` for
  a daily job, `RescueService.complete` for a rescue job), the reward and
  thank-you items as owed grants with deterministic ids
  (`mission:<id>:reward`, `mission:<id>:bonus`), the status flip
  `completed → claimed` (`setMissionStatus`, the only caller), `earnMoney`,
  `awardRp`, an interactive `grants.drain`, the story quest's flags, the
  reward scene (`claimRewardScene` + `RewardSceneService.play`, with the
  outro read inside it), and one rank-up dialog per crossed tier.
- **A job is completed in the dungeon, as it happens.** `completeMission`
  writes the status and progress in one queued write the moment an
  objective is met (outlaw down, client reached, escort delivered, rescue
  marker touched). A find-item job completes at run end, in
  `DungeonScene.returnToHub`, on any exit but a collapse. Nothing pays at
  completion.
- **The results screen** (`ExpeditionResultsDialogComponent`) lists each
  finished job as "reward waiting at the bulletin board" and writes nothing.
  Its Return to town goes to `HubWorldScene` with `{ from: 'dungeon' }`.
- **The square's entry is already an ordered sequence**
  (`performHubEntryFlow`, `hub-world.scene.ts:2987`): the loading curtain,
  a party follow, silent repairs, the frozen-run review (which can leave the
  square), the rescue thank-yous, the gift arrivals, the owed-grant drain,
  the Old Well, at most one story beat (`maybePlayStoryCutscenes`), then the
  team name and the camp plea when no beat played.
- **Level-ups and evolution are not part of the return.** Level-ups play in
  the dungeon; evolution happens only at Luminous Spring. Rank-ups play
  only at the board (their item prizes are owed grants, placed by the
  square's drain).
- **No mission reward is a Pokémon.** `MissionSchema.reward` is
  `{ money, rp, item?, bonusItem? }` (`pmd-contracts/src/mission.ts`).
- **The mission doc records no claim.** `PmdMissionDoc` is `id`,
  `boardDate`, `missionJson`, `status`, `progress`, `acceptedAt`. The only
  durable trace of a payout is the two grant rows.

## 2. Where it happens: arrival in the square

**Behavior (decided): on arrival in the square, not on the results screen.**

The results screen is the wrong place for four reasons. It is a dungeon
dialog with no stage for a reward scene (`DistrictScene` is the only
`RewardSceneHost`), so a story quest's outro would play unstaged in the dark.
It opens on every exit, a collapse and an SOS included, and the claim would
have to know which of those keep the run's jobs. The server words take up to
8 seconds a job (`BOARD.completeTimeoutMs`), and the results screen would
wait on them before it could even list the haul. And the owed-grant drain
that places the claim's items, with its make-room panel, runs in the square:
a claim on the results screen would owe items the player cannot place until
the square anyway.

The step goes into `performHubEntryFlow` here:

| # | Step (today's order) | Change |
|---|---|---|
| 1 | Loading curtain | — |
| 2 | Party follow (can leave) | — |
| 3 | Silent repairs | — |
| 4 | Frozen-run review (can leave) | — |
| 5 | Rescue thank-yous | — |
| 6 | Gift arrivals | — |
| **7** | **Turn in finished jobs** (new): claim, story-quest scenes, the summary, rank-ups | new |
| 8 | Owed-grant drain (`grants.drain({ interactive: true })`) | now also places the jobs' items |
| 9 | Old Well, then the story beat | — |
| 10 | Team name, camp plea (only with no beat) | — |

- **After the frozen-run review** because a resume leaves the square, and
  the review is the player's decision about a run, not a payout.
- **After the thank-yous and gifts**, which are other players' and the
  operator's, and are told first because they are about someone else.
- **Before the drain**, so the jobs' items are placed in the same pass as
  everything else that is owed, with at most one make-room panel for all of
  it. The step grants **non-interactively** (§7).
- **Before the story beat.** This is the owner's "before any cutscene".
  It changes one order: today the hub's beat plays first and the quest's
  outro plays later at the board; after this, the outro plays first. No
  hub-entry beat reads a quest flag (§3), so nothing a beat says depends on
  which came first.
- **On every quiet entry, not only from a dungeon.** The step runs whenever
  the flow reaches it, whatever the square was entered from. That catches a
  job finished before a reload, a job finished in a run that was suspended
  and then given up, and every save that already holds finished jobs on
  the day this ships. A save with no `completed` doc costs one read.
- **Skipped** when the flow returns early (a map preview, a resumed or
  followed run): the jobs stay finished and the next quiet entry takes them.
- **Level-up and evolution need no ordering**: neither happens on the
  return (§1).

## 3. Story quests

All 26 quests in `STORY_QUESTS` (`features/story/config/story-quests.ts`)
carry an outro of one or two lines, so "keep the board claim for quests with
an outro" would keep every quest at the board and leave most of the owner's
report standing. **Behavior (decided): story quests are claimed on arrival
too, and each plays its own reward scene, outro included, at the arrival.**

| Quest | Outro lines | Flags it sets | What reads the flags |
|---|---|---|---|
| whismur-lost-sibling | 2 | whismur_arc_started | next quest's prerequisite |
| whismur-frosty-echo | 2 | whismur_arc_done | — |
| poochyena-outlaw | 2 | magnezone_squad_intro | — |
| torchic-blaze-walk | 2 | torchic_escorted | — |
| lake-guardians-1 | 2 | lake_guardian_uxie | next quest's prerequisite |
| lake-guardians-2 | 1 | lake_guardian_mesprit | next quest's prerequisite |
| lake-guardians-3 | 2 | lake_guardian_azelf, lake_guardians_done | — |
| cosmog-first-light | 1 | cosmog_found | — |
| loyal-three-rumor | 2 | loyal_three_rumor | next quest's prerequisite |
| loyal-three-hunt | 2 | loyal_three_hunted | — |
| beasts-thunder-relic | 1 | beasts_arc_started | prerequisite; Raikou's keeper lines |
| beasts-crater-rescue | 2 | beasts_arc_crater | prerequisite; Entei's keeper lines |
| beasts-north-wind | 2 | beasts_arc_done | Suicune's keeper line |
| regi-cipher-rock | 1 | regi_cipher_rock | prerequisite; Regirock's keeper lines |
| regi-cipher-ice | 1 | regi_cipher_ice | prerequisite; Regice's keeper lines |
| regi-cipher-steel | 2 | regi_cipher_done | Registeel's keeper lines |
| wish-maker-pilgrim | 2 | wish_delivered | — |
| temporal-echo | 1 | temporal_echo_fixed | — |
| nightmare-patient | 2 | nightmare_patient_saved | — |
| canyon-post | 2 | canyon_letter_delivered | — |
| genie-stormfront | 2 | genie_storm_broken | next quest's prerequisite |
| genie-landsong | 2 | genie_debt_collected | — |
| tao-embers | 2 | tao_ember_found | Reshiram's keeper line |
| tapu-offering | 2 | tapu_offering_made | — |
| moonlight-vigil | 2 | moonlight_vigil_done | — |
| ruin-treasures-warning | 2 | ruin_ledger_recovered | — |

The flags are read in three places only: `availableStoryQuests` (the next
quest in a chain opens when the previous one is claimed or its first flag is
set), the conditional lines of the first-visit boss ("keeper") scenes in the
dungeon, and the Team Log's replay of those lines. No town cutscene, story
director moment, campaign beat or gate row reads one. So:

- **No beat is skipped or reordered by an earlier claim.** The keeper lines
  are written as "if the quest is home" (Reshiram's comment says so). Today
  a player who walks past the board into the next dungeon meets the boss
  without them; after this, the flag is always set by the time the player
  can set out again, which is what the lines were written for.
- **The outro plays once.** It plays inside the quest's reward scene, which
  is played by the claim that flipped the status (§6), and never by a claim
  that found the job already claimed. A reload during the scene loses the
  scene, not the reward: the job is already claimed and the flags are set.
  That is how the board behaves today, and it stays that way: replaying an
  outro the player may have heard is worse than losing one they were in the
  middle of.
- **Flags are written in the same commit as the money** (§6), not in a
  separate write after it as today.
- **Scene shape at the arrival:** the client (and, for a rescue quest, the
  Pokémon brought home) walks up, the outro is read, the client says thank
  you, and they walk off. The handout (the reward list and jingle) is left
  out, because the summary (§8) shows every reward once. `claimRewardScene`
  gains an option for that. One scene per quest, in the order the quests
  were accepted (`acceptedAt`, then id, as `compareMissionAge`). A return
  rarely carries more than one finished quest: every quest has its own
  dungeon, and a party advances one story quest per expedition
  (`conflictingStoryMissions`).
- **Player-rescue jobs play no scene at the arrival.** Their scene is a
  thank-you with no story in it, and the owner asked for one summary rather
  than one show per job. The fallen leader's thank-you becomes the job's row
  in the summary ("Team Ember's Pikachu thanks you"), and its SOS offer item
  is named there.
- **Dev tools:** the story jump's arrival line ("Its outro plays when the
  reward is claimed at the board", `story-dev.service.ts:496`) changes to
  "on your return to town".

## 4. Multiplayer

The claim is local and stays local. **Behavior (decided): each client turns
in only its own jobs, on its own arrival, with no party message.**

- **Who is paid:** the owner of the mission doc. A party run's plan
  (`buildDungeonMissionPlan`) shares objectives, but credit already needs
  this save's own accepted doc (`runMissionsFromPlan`), and a client without
  one writes nothing (`settleMissionCompletion` only logs "peer-complete").
  A guest who helped finish a job they never accepted has no `completed`
  doc, so their arrival claims nothing for it, exactly as their board shows
  nothing today.
- **Two players with the same daily job** each hold their own doc, each
  turns it in, and the server dedupes per (user, boardDate, missionId).
- **Rejoin and host handover** replay completions through
  `settleMissionCompletion`, whose `completeMission` refuses a status the
  doc already holds. The claim reads only the local doc's status and the
  receipt (§6), never anything from a peer, so no ordering of rejoins can
  pay twice.
- **Arriving in the square as a party** changes nothing: every client
  returns on its own (`returnToHub` has no host branch), runs its own entry
  flow, and sees its own summary. A member pulled straight into the next run
  by a follow (step 2) turns in on the next quiet entry.
- **Zosma:** the world relay carries nothing about missions and gains
  nothing.

**Rescue jobs keep the server as the final word.** The claim calls
`RescueService.complete(jobId)` as the board does, and pays only on
`success`, with the thank-you item taken from the completion's copy of the
job. A repeat `complete` by the same rescuer answers success again (the
server is idempotent and credits the vault only on the first), so the local
receipt (§6) is what keeps the local payout to one. The arrival handles the
other answers without a prompt:

| Server answer | At the arrival | On the board afterwards |
|---|---|---|
| `success` | Paid; row in the summary | Claimed, with what was received |
| `rescue-too-soon` | Not paid; row: "The guild is still confirming your rescue of Team X." | Still finished; Claim works a minute later |
| `claim-expired` | Not paid; row: "Your hold on Team X's rescue ran out. Claim it again at the board." | Still finished; Claim offers the reclaim (`offerRescueReclaim`) |
| `rescue-withdrawn`, or the job is gone | Job abandoned, as the board does; row says so | Gone |
| `unavailable` (offline, timeout, account changed) | Not paid; row: "Couldn't reach the rescue board." | Still finished; the next entry or Claim tries again |

**Behavior (decided): the arrival never asks the reclaim question.** It is a
decision about another player's SOS, the board already asks it with the
job's details in view, and an arrival that opens a confirm per lapsed job
is the one-dialog-per-job experience the owner asked to remove.

A code rescue (`rescue-code-…`, no server job) pays locally, as on the
board.

## 5. The daily board's window and the server

The arrival applies the board's rules unchanged, per job:

- **The window** (`isBoardClaimOpen`): a daily job outside it is expired
  (`expireOnTurnIn`), paid nothing, and its summary row says it expired.
- **The server's word** (`completeBoardMission`), asked before anything is
  paid. `recorded { credited: true }` adds the vault credit line to the
  job's summary row; `window-closed` expires the job; a replay, a refusal or
  no answer (offline) pays the local reward only, as doc 05 §2 decided for
  the board.
- **Several jobs** ask the server at the same time (one request each, at
  most `BOARD.maxAcceptedMissions`), so a slow link costs one timeout, not
  one per job. While they are out, the square shows a status line ("Turning
  in 3 jobs…", in a polite live region), and the step holds the walker
  (`inputLocked`, as the square already does while it starts a run) until
  the summary is up, so the player cannot walk off into the board or the
  gate in the middle of a claim. The board's 8-second timeout bounds it.

## 6. Paying once: the turn-in service and its receipt

**Behavior (decided): one claim path, `MissionTurnInService`
(`features/town/services/`), used by the board and the arrival alike.** It
takes a completed doc and returns a `TurnInOutcome` (paid, with the receipt,
or one of the refusals in §4–§5) without opening any UI. The board keeps its
notice line and its reclaim prompt; the arrival collects outcomes for the
summary. Both present the outcome; neither pays.

Today's claim is not reload-safe. The items are owed first by a
deterministic grant id, but the status flips **before** `earnMoney` and
`awardRp`, in three separate writes, and the story flags are a fourth. A tab
that dies after the flip loses the money, the rank points and the quest's
flags, while the ledger says the job was paid. An auto-claim that runs on
every entry makes that window more common, so it is closed first:

1. **The server's word** (§4, §5). Idempotent on the server.
2. **The items**, owed by the same grant ids as today, non-interactive.
   A second run finds them `already-granted`.
3. **One profile commit** (`SaveService.claimMissionReward`, the
   `claimStoryReward` pattern): money, rank points, the crossed tiers' money,
   the quest's `setsFlags`, a receipt flag `claim:<missionId>`, and one
   `claim:<missionId>:rank:<tier>` flag per tier crossed. If the receipt is
   already there, nothing is added and the recorded tiers are returned, so
   a replay can still show the ceremony it owes.
4. **The status flip** `completed → claimed`, in the same queued write as
   the claim record (§9).
5. **The receipt flags are cleared** once the flip is stored.

A reload between any two steps:

| Dies after | On the next entry |
|---|---|
| 1 | Doc still `completed`; server replays (no second vault credit); claim proceeds and pays once |
| 2 | Items `already-granted`; profile commit pays; flip |
| 3 | Doc still `completed`; receipt found, nothing added; flip; summary shows the job with its rewards |
| 4 | Doc `claimed`; nothing to claim. The load-time sweep (below) clears the receipt |

A receipt can only outlive its job by dying between steps 4 and 5, so a
load-time sweep beside `normaliseMissionDocs` clears every `claim:` flag
whose doc is claimed or missing. The receipts never number more than the
jobs in flight (at most `BOARD.maxAcceptedMissions`), well inside
`SAVE_LIMITS.recordEntriesMax`, and a key is at most `claim:` plus a
mission id, inside `recordKeyMax` (128).

**Two tabs, one save:** the database's Web Lock already allows one tab.
**Two devices, one account:** each device claims from its own local save.
A device that turns in a job, then another that still holds an older copy
of the save in which the job is finished, can pay the local reward twice;
the server's per-user dedupe keeps the vault credit to one. This is
today's board behavior too, and sync's reconcile on sign-in makes it rare.
It is not made worse by this plan.

## 7. Failure cases

- **Offline at return:** daily jobs pay locally (doc 05 §2); rescue jobs
  stay finished (§4); code rescues and story quests pay locally. Nothing
  waits on a network for longer than one timeout.
- **Full bag or storage:** the step grants non-interactively, so an item
  that does not fit stays owed, and the very next step (the drain) offers
  one make-room panel for every owed item. A dismissed panel leaves the item
  owed for the next entry, as today. The summary names the item either way,
  and says "waiting for room" beside one still owed.
- **Full roster:** no mission reward is a Pokémon today (§1). If one is ever
  added, it must arrive through a deterministic-id path that refuses twice
  and waits when the roster is full, as `addToRoster` does for gifts; the
  claim must not flip before it is placed or owed.
- **A lapsed claim:** a daily job past its window is expired with a row in
  the summary; a rescue hold that ran out is left for the board's reclaim
  (§4).
- **A sign-out or account switch mid-step:** the step stops at its next
  check of the visit (`alive()`) and the session, and the profile commit
  runs under `DatabaseService.withSaveMutation`, so nothing is paid to the
  wrong save.
  Whatever was not paid is still `completed` and is taken on the next entry.
- **A thrown error:** the step reports through
  `crashReports.reportRejection('hub/turn-in')` and the entry flow carries
  on to the drain and the story beat, as every other step does.

## 8. What the player sees

1. The run's results screen says "reward handed over in town" instead of
   "reward waiting at the bulletin board" for each finished job.
2. The square fades in. If anything is finished, a status line says the
   jobs are being turned in while the server words come back.
3. **One reward scene per story quest**, oldest job first: the client
   walks up, the outro, the thank-you (no handout).
4. **One summary panel**, "Jobs turned in", in the dialog frame
   (`PmdDialogFrameComponent`), a heading and a list:
   - one row per job: its title, what it paid (money, rank points, items,
     the SOS offer item, a vault credit), and for a rescue job the fallen
     leader's thank-you;
   - one row per job that was not paid, saying why and where to finish it;
   - a total line (money and rank points).
   One button, Continue. Keyboard, pad and pointer all work as in every
   dialog; Escape and the pad's B close it; focus starts on the heading so a
   screen reader reads the heading, then the list. Strings are `story.*` keys
   in en, es and ja.
5. **Rank-ups**, one ceremony per tier crossed across all the jobs, after
   the summary (the board's existing dialog, unchanged).
6. The drain, then the hub's story beat if one is due.

A daily-only return with nothing to show but the summary is one panel and
one press. Nothing is shown when nothing was finished.

**Behavior (decided): no setting to turn it off.** The owner asked for it to
be automatic, and every reason a player might decline a claim (a lapsed
rescue) is already left to the board. If playtests show a reason to want the
old way, a Settings row is cheap to add later.

## 9. The board afterwards

- **A claim record on the doc.** `PmdMissionDoc` gains an optional
  `claim: { at, via: 'arrival' | 'board', money, rp, items, vaultPoke? }`,
  written in the same queued write as the status flip. This needs a
  `pmdMissions` schema bump (version 0 → 1, one migration strategy, the
  save schema fixture regenerated) and the field in the contracts'
  `PmdMissionDocSchema`, landed before the game writes it. A server on the
  old contract strips the field from a restored blob; the doc is then
  `claimed` with no record, which the board shows as plain "Claimed".
- **The Accepted tab** keeps listing finished jobs with Claim (anything the
  arrival could not take, §4–§5). Below them, a "Turned in" section lists
  the jobs claimed on today's and yesterday's board days with what they
  paid ("Turned in on return: 300 Poké, 20 RP, Oran Berry"). Rows there are
  read-only and are not buttons.
- **The daily tab's** "Claimed" label gains the same detail.
- **The story tab** is unchanged: a claimed quest leaves it as now
  (`claimedQuestIds`).

## 10. What this plan does not change

- When a job completes, and every rule in `run-missions.ts`.
- The server: no api-time change. Board completion and rescue completion
  are already idempotent and keep their windows.
- The board's Claim flow for a job left finished, the reclaim prompt, and
  the reward scene a board claim plays (with its handout).
- The frozen-run review, the thank-yous, gifts and the drain.

**Out of this plan's lane, found on the way:** claimed mission docs are
never pruned, and the cloud save's schema allows at most 256 mission docs
(`SAVE_LIMITS.missionsMax`). A player who turns in three dailies a day
reaches it in about three months, after which `buildSaveBlob`'s parse
throws and no snapshot is pushed. Claimed daily docs older than the claim
window can go (the board never shows those days again); claimed story docs
must stay (`claimedQuestIds`). That belongs in its own ticket.

## 11. The children

| # | Child | Repo | After |
|---|---|---|---|
| 1 | Contracts: optional `claim` record on `PmdMissionDocSchema` | pmd-shared (`pmd-contracts`) | none |
| 2 | `MissionTurnInService` from the board's `settleClaim`; `SaveService.claimMissionReward` (one commit with the receipt and quest flags); the receipt sweep; the board calls the service. Specs: a reload between each pair of steps pays once | pmd-online | none |
| 3 | `pmdMissions` v1 with the claim record (migration, fixture); the board's "Turned in" section and the daily tab's detail | pmd-online | 1, 2 |
| 4 | The arrival step in `performHubEntryFlow`, the parallel server words and status line, the quest scenes without a handout, the summary dialog, rank-ups after it; en/es/ja strings | pmd-online | 2 |
| 5 | Results screen wording, the dev tools' story-jump line, doc 05 §2 and §5 updated | pmd-online | 4 |
| 6 | e2e: `hub.spec.ts`'s board test gains the return journey (a job completed through the test API, `reenterScene`, the summary, the board's Turned in row), not a new file | pmd-online | 3, 4 |

Children 2 and 1 can run side by side. 4 does not need 3: until the claim
record lands, the summary is built from the outcomes in hand, and the board
shows the job as plain "Claimed".
