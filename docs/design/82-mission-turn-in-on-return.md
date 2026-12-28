# 82. Turning in finished jobs on return to town

**Design** (automated job 7723, 2026-12-02, ticket #5360), **brought up to
what shipped on 2026-12-17**. The owner's report: after a rescue mission or
any board job, the player has to walk back to the bulletin board and press
Claim on each finished job. The owner wants finished jobs claimed
automatically on return, before any cutscene or interaction, and named an
offer to claim there and then as the fallback. This document is that plan.
Its decisions are the planning run's and are marked **Behavior (decided)**;
nothing in it is an owner decision beyond the brief, except the rescue pass
of 2026-12-06 (below). The build was split into child tickets, listed in §11
with what each shipped; what is still to land is under Open items.

**Status (2026-12-17).** Shipped: finished daily jobs and story quests turn
in on arrival in the square, with each quest's scene and one "Jobs turned
in" summary (#6955), through one turn-in decision (`MissionTurnInService`,
#6952) over a payout made reload-safe (`MissionPayoutService`, #6951), and a
claim record on every claimed doc (`pmdMissions` v1, #6953), which the
board reads back in its "Turned in" section and on the daily tab (§9). Finished
**rescues** had already turned in by themselves since the owner's pass of
2026-12-06 (#5785), with their reward scenes back to back, and are not in
the summary: that pass supersedes the rescue rows §3 and §4 planned. Not yet
on `main`: the e2e journey (§11). Since 2026-12-19 (owner) every paid
job, daily or quest, plays its own reward scene at the arrival, with its
handout and one Skip for the batch (§3), before the summary.

**Recommendation, in one paragraph** (as planned, with what shipped in
brackets). Claim automatically, in the square, as a new step of
`HubWorldScene.performHubEntryFlow`: after the frozen-run review, the rescue
thank-yous and the gift arrivals [before all three since 2026-12-27, §2],
before the owed-grant drain and before the hub's story beat. The claim itself moves out of the bulletin board into one
service that both the board and the arrival use, and it is made reload-safe
on the way (a reload at the wrong moment used to lose a claim's money and
rank points, §6). Every story quest keeps its outro: the quest's reward
scene plays at the arrival, once. Everything the arrival claimed is shown in
**one** summary panel [daily jobs and story quests; rescues keep their own
pass, §4]. A job the arrival could not settle stays finished on the board,
which keeps its Claim button and its reclaim prompt.

## 1. What existed before (2026-12-02)

This section is the state the plan started from; the line references are
today's.

- **The claim lived only in the board.** `settleClaim` (today
  `bulletin-board-dialog.component.ts:2110`, a caller of
  `MissionTurnInService` since #6952) did, in order: the daily claim window
  (`isBoardClaimOpen`), the server's word (`completeBoardMission` for a daily
  job, `RescueService.complete` for a rescue job), the reward and thank-you
  items as owed grants with deterministic ids (`mission:<id>:reward`,
  `mission:<id>:bonus`), the status flip `completed → claimed`, `earnMoney`,
  `awardRp`, an interactive `grants.drain`, the story quest's flags, the
  reward scene (`claimRewardScene` + `RewardSceneService.play`, with the
  outro read inside it), and one rank-up dialog per crossed tier.
- **A job is completed in the dungeon, as it happens.** `completeMission`
  writes the status and progress in one queued write the moment an
  objective is met (outlaw down, client reached, escort delivered, rescue
  marker touched). A find-item job completes at run end, in
  `DungeonScene.returnToHub`, on any exit but a collapse. Nothing pays at
  completion. (Unchanged.)
- **The results screen** (`ExpeditionResultsDialogComponent`) listed each
  finished job as "reward waiting at the bulletin board" and wrote nothing.
  Its Return to town goes to `HubWorldScene` with `{ from: 'dungeon' }`.
  Since #6955 the line (`story.results.mission-done`) reads "reward handed
  over in town".
- **The square's entry is an ordered sequence** (`performHubEntryFlow`,
  `hub-world.scene.ts:3457`). Its order as shipped is §2's table.
- **Level-ups and evolution are not part of the return.** Level-ups play in
  the dungeon; evolution happens only at Luminous Spring. Rank-ups played
  only at the board (their item prizes are owed grants, placed by the
  square's drain).
- **No mission reward is a Pokémon.** `MissionSchema.reward` is
  `{ money, rp, item?, bonusItem? }` (`pmd-contracts/src/mission.ts`). Three
  more reward kinds ride beside it, each decided outside the schema:
  - **Treasure** (owner 2026-12-04): a top-rank daily notice can carry a
    treasure-band evolution item, decided by the notice's id alone
    (`boardTreasure`, `shared/lib/items/board-treasure.ts`) and owed under
    `mission:<id>:treasure`.
  - **Eggs** (doc 91 §3): a daily notice whose "???" is an Egg
    (`boardEgg`) names it from its floor's spawn table at turn-in
    (`noticeEgg`) and hands it over by `EggService.receive` under
    `mission:<id>:egg`. A player who already holds an Egg gets none. An Egg
    is an item until it hatches, so this is still not a Pokémon reward.
  - **Points only**: a shared SOS another rescuer reached first, or one
    past the rescuer's daily limit (`rewardWon: false`, doc 05 §4) pays the rank points alone
    (`MissionPayoutService.pay`'s `pointsOnly`), and one past the pair caps
    (#6390) pays none.
- **The mission doc recorded no claim.** `PmdMissionDoc` was `id`,
  `boardDate`, `missionJson`, `status`, `progress`, `acceptedAt`. Since
  #6953 it also carries an optional `claim` record (§9).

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

`performHubEntryFlow` as shipped (`hub-world.scene.ts:3457`):

| # | Step | Doc 82 |
|---|---|---|
| 1 | Loading curtain | — |
| 2 | Guild tour's last leg (leaves the flow), party follow, Set Out handoff (each can leave) | — |
| 3 | Silent repairs (plot, camp ledger, an interrupted deed purchase) | — |
| 4 | A reload's rejoin is waited out (can leave) | — |
| 5 | **Finished rescues** (`turnInRescues`, owner 2026-12-06): paid, reward scenes back to back, rank-ups; a code rescue's all-clear code dialog | superseded §3/§4's rescue rows |
| **6** | **Finished daily jobs and story quests** (`turnInFinishedJobs`, `ArrivalTurnInService`): the server words, one reward scene per paid job (with its handout, one Skip for the batch), the summary, rank-ups | new (#6955); every job's scene 2026-12-19; before the board 2026-12-27 |
| 7 | Frozen-run review: the expedition board, when a run is saved (can leave) | — |
| 8 | Rescue thank-yous, then gift arrivals | — |
| 9 | Owed-grant drain (`grants.drain({ interactive: true })`) | now also places the jobs' items |
| 10 | Eggs: owed egg items, the "can hatch" notice | — |
| 11 | Old Well and lantern wall, then the story beat (`maybePlayStoryCutscenes`) | — |
| 12 | Team name, camp plea (only with no beat) | — |

A board rescue the guild confirms in the background (the minute after its
claim, `RescueConfirmService.confirmed$`) is also turned in at the first
quiet frame after the entry flow, by step 5's call, never by asking the
rescuer to come back.

- **Before the frozen-run review** (owner 2026-12-27, step 4 to 7:
  `turnInBeforeExpeditions`). It used to come after, and a Resume at the
  board leaves the square, so every finished job then waited unpaid for the
  next visit. The board opens once the turn-ins are over, and a review the
  player asks for at the bulletin board meanwhile waits for them too
  (`entryTurnIns`). What a job paid is in the save by then; an item with no
  room stays owed, and a beat a quest recorded waits, for the next visit.
  One thing is settled ahead of the jobs: an SOS from before the wallet went
  down with the team (doc 05 §4) that ran out takes the purse, and would take
  the jobs' Poké with it (`settlePurseSos`).
- **Before the thank-yous and gifts**, which are about someone else and keep
  their place after the board. (Rescues come before the thank-yous, which may
  be for the very rescues paid there.)
- **Before the drain**, so the jobs' items are placed in the same pass as
  everything else that is owed, with at most one make-room panel for all of
  it. The step grants **non-interactively** (§7).
- **Before the story beat.** This is the owner's "before any cutscene".
  It changes one order: the hub's beat used to play first and the quest's
  outro later at the board; now the outro plays first. Two quests record a
  beat when claimed (§3), and recording it here, before step 11, is what
  lets the scene that waits on it play in the same visit.
- **On every quiet entry, not only from a dungeon.** The step runs whenever
  the flow reaches it, whatever the square was entered from. That catches a
  job finished before a reload, a job finished in a run that was suspended
  and then given up, and every save that already held finished jobs on the
  day this shipped. A save with no `completed` doc costs one read
  (`MissionTurnInService.finishedJobs`).
- **Skipped** when the flow returns early (a map preview, the guild tour, a
  rejoined or followed run, a Set Out handoff that left): the jobs stay
  finished and the next quiet entry takes them.
- **Level-up and evolution need no ordering**: neither happens on the
  return (§1).

## 3. Story quests

All 33 quests in `STORY_QUESTS` (`features/story/config/story-quests.ts`)
carry an outro of one to five lines, so "keep the board claim for quests
with an outro" would have kept every quest at the board and left most of
the owner's report standing. **Behavior (decided): story quests are claimed
on arrival too, and each plays its own reward scene, outro included, at the
arrival.**

| Quest | Outro lines | Flags it sets | What reads them |
|---|---|---|---|
| whismur-lost-sibling | 2 | whismur_arc_started | next quest's prerequisite |
| whismur-frosty-echo | 2 | whismur_arc_done | — |
| poochyena-outlaw | 2 | magnezone_squad_intro | — |
| torchic-blaze-walk | 2 | torchic_escorted | — |
| lake-guardians-1 | 2 | lake_guardian_uxie | next quest's prerequisite |
| lake-guardians-2 | 1 | lake_guardian_mesprit | next quest's prerequisite |
| lake-guardians-3 | 2 | lake_guardian_azelf, lake_guardians_done | — |
| cosmog-first-light | 1 | cosmog_found | — |
| return-ribbon | 1 | act3_returned_ribbon | the shell's prerequisite |
| return-kite-string | 1 | act3_returned_kite_string | the shell's prerequisite |
| return-teacup | 1 | act3_returned_teacup | the shell's prerequisite |
| return-shell | 5 | act3_returned_shell; **beat** `act3.return-to-sender` | the beat: Act 3's chatter and Act 4 |
| kecleon-messages-out | 2 | kecleon_message_carried | next quest's prerequisite |
| kecleon-messages-back | 2 | kecleon_reply_carried; **beat** `quest.kecleon-messages` | the beat: the Kecleon dinner after the act card |
| loyal-three-rumor (Lastlight) | 2 | loyal_three_rumor | next quest's prerequisite |
| loyal-three-hunt (Lastlight) | 2 | loyal_three_hunted | — |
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
| skitty-first-day | 3 | skitty_joined_guild | — |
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
director moment, campaign beat or gate row reads a flag. Two quests also
record a **beat** on claim (`setsBeat`, `StoryQuestService.recordClaim`,
idempotent, after the payout's commit): `return-shell` records
`act3.return-to-sender` and `kecleon-messages-back` records
`quest.kecleon-messages`, and campaign gates wait on those. A tab closed
between the status flip and the beat leaves the job claimed without it, so
step 8 first records the beat of any claimed quest that is missing it
(`StoryQuestService.recordMissedClaims`), silently and once. So:

- **No beat is skipped or reordered by an earlier claim.** The keeper lines
  are written as "if the quest is home" (Reshiram's comment says so). A
  player who walked past the board into the next dungeon used to meet the
  boss without them; now the flag is always set by the time the player can
  set out again, which is what the lines were written for. The two beats
  are recorded before step 11, so the scene that waits on one can play in
  the same visit, after the quest's own outro. That is intended ("before any
  cutscene").
- **The outro plays once.** It plays inside the quest's reward scene, which
  is played only for a turn-in that paid (`TurnInPaid.quest`), never for one
  the ledger refused (`already-turned-in`). A reload during the scene loses
  the scene, not the reward: the job is already claimed and the flags are
  set. Replaying an outro the player may have heard is worse than losing one
  they were in the middle of.
- **Flags are written in the same commit as the money** (§6).
- **Scene shape at the arrival** (owner 2026-12-19, replacing the
  handout-free scene of #6955): the client (and, for a rescue quest, the
  Pokémon brought home) walks up, the outro is read, the client says thank
  you, then hands that quest's rewards over one press at a time (money,
  items, rank points, with the ding and the jingle), and they walk off: the
  same `claimRewardScene` the board's Claim plays. The summary (§8) still
  totals every reward after the scenes. A return rarely carries more than
  one finished quest: every quest has its own dungeon, and a party advances
  one story quest per expedition (`conflictingStoryMissions`).
- **Daily jobs get a scene too** (owner 2026-12-19: "When auto claiming,
  it should cycle through the thank yous from all the pokemon related to
  those missions. the idea is for players to click through their rewards").
  Before, `claimRewardScene` returned none for a daily job and the arrival
  listed it in the summary alone. Now each paid daily job plays the quest's
  shape without an outro: its client (`mission.client`) thanks the team in
  one of four lines (`story.reward.thanks.daily.1`–`4`, picked by the job's
  id with `dailyThanksKey`, so three jobs turned in together do not read
  alike), the Pokémon rescued stands beside them on a rescue notice
  (`mission.target`), and the client hands over the job's money, item, a
  top-rank notice's treasure and its rank points. The Egg and a vault
  credit stay summary lines. The bulletin board's Claim plays the same
  scene for a daily job (it used to keep the board open with its notice
  line), so both paths match.
- **One scene per paid job, oldest first** (`compareMissionAge`), daily
  jobs and story quests in one run. The scenes are presentation: every job
  was paid by `turnInAll` before the first scene, no scene carries a
  `grant`, and a reload during them loses the show, not the reward.
- **One Skip for the batch.** Every box of every scene carries a Skip
  button (`StorySceneSkip`, a `libGameBtn` in the story box: Tab and
  Enter or Space, a click, or the pad's START while the box has focus).
  Pressed, it ends the current scene where it is (no further handout and
  no flourish) and no later scene of the batch plays; the summary and the
  rank-ups follow as usual. A player turning in eight jobs is never made to
  sit through all eight.
- **Lastlight's quests turn in in the square too.** Kirlia's two quests
  (`board: 'lastlight'`, doc 71 §15 item 16) are offered only on Lastlight's
  own board, but once finished they are turned in on the next quiet entry
  to the square like any other, and their scene plays there.
- **Player-rescue jobs are not in this step.** Planned: no scene, one
  summary row each. **Shipped instead** (owner 2026-12-06, #5785): finished
  rescues turn in at step 5, each with its own reward scene, back to back
  (`RescueTurnInService`). The summary lists daily jobs and story quests
  only.
- **Dev tools:** the story jump's arrival line (`story-dev.service.ts:504`)
  says the outro plays "on your return to town" (#6955).

## 4. Multiplayer and rescues

The claim is local and stays local. **Behavior (decided): each client turns
in only its own jobs, on its own arrival, with no party message.**

- **Who is paid:** the owner of the mission doc. A party run's plan
  (`buildDungeonMissionPlan`) shares objectives, but credit already needs
  this save's own accepted doc (`runMissionsFromPlan`), and a client without
  one writes nothing (`settleMissionCompletion` only logs "peer-complete").
  A guest who helped finish a job they never accepted has no `completed`
  doc, so their arrival claims nothing for it, exactly as their board shows
  nothing.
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

**Rescues, as shipped** (owner 2026-12-06, #5785; doc 05 §4). The plan
below had the arrival call `RescueService.complete` per job and give each a
summary row. What shipped is `RescueTurnInService` at step 5: a board rescue
is paid once api-time has confirmed it (`RescueConfirmService`), with the
confirmed terms (`rescueMissionAsPaid`, `rescueOfferPaid`, points only); a
code rescue has no server to ask and is paid at once. Each paid rescue plays
its reward scene, back to back, then the rank-ups. The other answers, with
no prompt:

| Server answer | At the arrival | On the board afterwards |
|---|---|---|
| confirmed, full reward | Paid; its reward scene | Claimed |
| confirmed, `points-only` | Rank points only; the scene says the reward went to the rescuer who got there first | Claimed |
| too soon to confirm | Not paid; the confirmer keeps asking in the background and the square turns it in once `confirmed$` fires | Still finished |
| a lapsed claim (`claim-expired`), the SOS still listed open | Not paid; left for the board, and that completion is not sent again | Still finished; the board's Claim offers the reclaim (`offerRescueReclaim`) |
| a lapsed claim, the SOS not listed | Claimed again without a question, and turned in once confirmed; if the server refuses the claim, a box says so and the job is let go | Still finished, or gone |
| a lapsed claim, the guild unreachable for the look-up | Not paid; a box says the rescue is kept; the look-up, not the completion, is repeated on the next visit | Still finished; the board's Claim tries the reclaim |
| a withdrawn SOS or no answer | Not paid; left for the board | Still finished; the board's Claim says what happened in words: a withdrawn SOS is dropped, no answer can be tried again |

**One `claim-expired` settles a completion** (2026-12-27: one client sent the
same four refused completions every few minutes for hours, because every
arrival asked again for each finished rescue). `RescueConfirmService` writes
the refusal on the job (`progress.claimLapsed`), so a reload remembers it. A
job claimed again, or an answer that shows a live claim, takes it off. The
board's Claim still sends the completion first, because the player asked and
because the server answers a rescue it already confirmed with its payment.

**Behavior (decided): the arrival never asks the reclaim question.** It is a
decision about another player's SOS, the board already asks it with the
job's details in view, and an arrival that opens a confirm per lapsed job
is the one-dialog-per-job experience the owner asked to remove.

## 5. The daily board's window and the server

The arrival applies the board's rules unchanged, per job
(`MissionTurnInService.ask`):

- **The window** (`isBoardClaimOpen`): a daily job outside it is expired
  (abandoned), paid nothing, and its summary row says it expired.
- **The Egg**: a notice whose "???" is an Egg names it from the floor's
  spawn table first. A table that cannot be read stops that job before the
  server is told or anything is paid (`egg-unreadable`); its summary row
  says to turn it in at the board.
- **The server's word** (`completeBoardMission`), asked before anything is
  paid. `recorded { credited: true }` adds the vault credit line to the
  job's summary row; `window-closed` expires the job; a replay, a refusal or
  no answer (offline) pays the local reward only, as doc 05 §2 decided for
  the board. A story quest has no board day and asks no server.
- **Several jobs** ask the server at the same time
  (`MissionTurnInService.turnInAll`), so a slow link costs one timeout, not
  one per job. The payouts then run one at a time, oldest first, so the rank
  tiers each crosses come out in order. While the words are out the square
  shows a notice ("Turning in 3 jobs…", `ScreenNoticeService`) and holds the
  walker (`inputLocked`) until the summary and the rank-ups are closed, so
  the player cannot
  walk off into the board or the gate in the middle of a claim. The board's
  8-second timeout bounds it.

## 6. Paying once: the turn-in decision and the payout

**Behavior (decided): one claim path, used by the board and the arrival
alike.** As shipped it is two services in `features/town/services/mission-turn-in/`:

- **`MissionTurnInService`** (#6952) is the decision. It takes a completed
  doc and returns a `TurnInOutcome` (`paid`, `expired`, `egg-unreadable`,
  `already-turned-in`) without opening any UI; `turnInAll` is the arrival's
  batch, which adds `failed` for a job that threw (reported, left finished).
  The board's Turn in and `ArrivalTurnInService` both call it, and both
  present the outcome; neither pays. A board rescue is handed in with its
  confirmed terms (`rescue`).
- **`MissionPayoutService.pay`** is the payout, the one that already existed
  (the board's and `RescueTurnInService`'s since 2026-12-06), **made
  reload-safe** (#6951) rather than written a second time.
  `RescueTurnInService` calls it directly.

The old claim was not reload-safe. The items were owed first by a
deterministic grant id, but the status flipped **before** `earnMoney` and
`awardRp`, in separate writes, and the story flags were another. A tab that
died after the flip lost the money, the rank points and the quest's flags,
while the ledger said the job was paid. `pay` now runs:

1. **The server's word** (§4, §5), before `pay`. Idempotent on the server.
2. **The items**, owed by fixed grant ids (`mission:<id>:reward`, `:bonus`,
   `:treasure`), and the Egg (`:egg`), non-interactive. A second run finds
   them `already-granted`.
3. **One profile commit** (`SaveService.claimMissionReward`, the
   `claimStoryReward` pattern): money, rank points, the crossed tiers'
   money, the quest's `setsFlags`, a receipt flag `claim:<missionId>`, and
   one `claim:<missionId>:rank:<tier>` flag per tier crossed. If the receipt
   is already there, nothing is added and the recorded tiers are returned,
   so a replay can still show the ceremony it owes.
4. **The status flip** `completed → claimed`, with the claim record in the
   same patch (`setMissionStatus(id, 'claimed', claim)`, §9).
5. **The receipt flags are cleared** (`clearMissionClaimReceipts`).

Then, outside `pay`, a quest's beat is recorded (§3).

A reload between any two steps:

| Dies after | On the next entry |
|---|---|
| 1 | Doc still `completed`; server replays (no second vault credit); claim proceeds and pays once |
| 2 | Items `already-granted`; profile commit pays; flip |
| 3 | Doc still `completed`; receipt found, nothing added; flip; summary shows the job with its rewards |
| 4 | Doc `claimed`; nothing to claim. The load-time sweep (below) clears the receipt |

`mission-claim-reload.spec.ts` kills the turn-in between each pair. A
receipt can only outlive its job by dying between steps 4 and 5, so a
load-time sweep in `SaveService.normaliseMissions`
(`sweepMissionClaimReceipts` over `staleMissionClaimReceipts`) clears every
`claim:` flag whose doc is claimed or missing. The receipts never number
more than the jobs in flight (at most `BOARD.maxAcceptedMissions`), well
inside `SAVE_LIMITS.recordEntriesMax`, and a key is at most `claim:` plus a
mission id, inside `recordKeyMax` (128).

**Two tabs, one save:** the database's Web Lock already allows one tab.
**Two devices, one account:** each device claims from its own local save.
A device that turns in a job, then another that still holds an older copy
of the save in which the job is finished, can pay the local reward twice;
the server's per-user dedupe keeps the vault credit to one. This was the
board's behavior too, and sync's reconcile on sign-in makes it rare. This
plan does not make it worse.

## 7. Failure cases

- **Offline at return:** daily jobs pay locally (doc 05 §2); board rescues
  stay finished (§4); code rescues and story quests pay locally. Nothing
  waits on a network for longer than one timeout.
- **Full bag or storage:** the step grants non-interactively, so an item
  that does not fit stays owed, and the very next step (the drain) offers
  one make-room panel for every owed item. A dismissed panel leaves the item
  owed for the next entry. The summary names the item either way. (Planned:
  a "waiting for room" note beside one still owed. Not shipped: the summary
  is built before the drain runs, so it cannot know, and the drain's own
  panel says it.)
- **Full roster:** no mission reward is a Pokémon (§1). If one is ever
  added, it must arrive through a deterministic-id path that refuses twice
  and waits when the roster is full, as `addToRoster` does for gifts; the
  claim must not flip before it is placed or owed.
- **A lapsed claim:** a daily job past its window is expired with a row in
  the summary; a rescue hold that ran out is settled as §4's table says.
- **A sign-out or account switch mid-step:** the step stops at its next
  check of the visit (`alive()`), before each job's payout and before each
  scene, the summary and the rank-ups. Each job's payout is its own pay-once
  commit (§6), so whatever was not paid is still `completed` and is taken on
  the next entry. (Planned: the profile commit under
  `DatabaseService.withSaveMutation`. Shipped: an ordinary queued
  `mutateProfile` write, as `claimStoryReward` is.)
- **A thrown error:** the step reports through
  `crashReports.reportRejection('hub/turn-in')` and the entry flow carries
  on to the drain and the story beat, as every other step does. In a batch,
  one job that throws is a `failed` row ("Not turned in yet") and the others
  still pay.

## 8. What the player sees

1. The run's results screen says "reward handed over in town" for each
   finished job (`story.results.mission-done`).
2. The square fades in. Finished rescues are paid and play their scenes
   (step 5). Then, if a daily job or story quest is finished, a notice says
   the jobs are being turned in while the server words come back.
3. **One reward scene per paid job** (daily jobs and story quests), oldest
   job first: the client walks up, a quest's outro, the thank-you, then the
   job's rewards handed over one press at a time (§3). One Skip, on every
   box, ends the batch and goes straight to the summary.
4. **One summary panel**, "Jobs turned in"
   (`TurnInSummaryDialogComponent`, `features/town/ui/dialog/turn-in-summary-dialog/`,
   in `PmdDialogFrameComponent`), a heading and a list:
   - one row per paid job: its title and what it paid (money, rank points,
     items including a treasure, the Egg's outcome, a vault credit);
   - one row per job that was not paid, saying why (expired, an Egg that
     could not be read, a turn-in that failed) and, where it can still be
     paid, to turn it in at the bulletin board;
   - a total line (money and rank points).
   One `libGameBtn` button, Continue. Continue, Escape, the pad's B and the
   frame's X close it; focus opens parked on the heading so a screen reader
   reads the heading, then the list. Strings are `story.turn-in-summary.*`
   keys in en, es and ja. A job another board already took
   (`already-turned-in`) gets no row.
5. **Rank-ups**, one ceremony per tier crossed across all the jobs, after
   the summary (`MissionPayoutService.showRankUps`, unchanged).
6. The drain, then the hub's story beat if one is due.

A daily-only return plays each job's thank-you and handout, then the
summary panel; Skip on the first box makes it one press and the panel.
Nothing is shown when nothing was finished.

**Behavior (decided): no setting to turn it off.** The owner asked for it to
be automatic, and every reason a player might decline a claim (a lapsed
rescue) is already left to the board. If playtests show a reason to want the
old way, a Settings row is cheap to add later.

## 9. The board afterwards

- **A claim record on the doc** (shipped, #6953 with pmd-shared#95).
  `PmdMissionDoc` has an optional
  `claim: { at, via: 'arrival' | 'board', money, rp, items, egg?, vaultPoke? }`
  (`PmdMissionClaimSchema`), written in the same patch as the status flip.
  `pmdMissions` is at version 1 with one identity migration strategy and
  the save schema fixture regenerated. A claimed doc with no record (from
  before v1, or a blob a server on the old contract stripped) stays valid,
  and the board shows it as plain "Claimed".
- **The Accepted tab** keeps listing finished jobs with Claim: anything the
  arrival could not take (§4–§5), and every finished board rescue the
  background confirmation has not yet turned in. Below them, a "Turned in"
  section lists the jobs turned in on today's and yesterday's game days,
  newest first (`missionBoardView`'s `turnedIn`), with what each record
  says it paid: "Turned in on return: 300 Poké, 20 RP, Oran Berry", or
  "Claimed at the board: …" for a board claim, naming an Egg that reached
  the bag or Storage and Poké sent to the vault. The day is the claim
  record's game day, or the board's day for a doc claimed with no record;
  a story quest or rescue with no record has no day and is left out. A
  claimed doc with no record reads plain "Claimed". The rows are prose in
  the tab's one scroll region, beside the cursor list and not in it: no
  control and no focus stop. A region board and a place's own board scope
  the section as they scope the tab.
- **The daily tab's** claimed posting adds the same line after its offer,
  beside its "Claimed" button; with no record it adds nothing.
- **The story tab** is unchanged: a claimed quest leaves it as before
  (`claimedQuestIds`).

## 10. What this plan does not change

- When a job completes, and every rule in `run-missions.ts`.
- The server: no api-time change. Board completion and rescue completion
  are already idempotent and keep their windows.
- The board's Claim flow for a job left finished, the reclaim prompt, and
  the reward scene a board claim plays (with its handout). Since
  2026-12-19 a daily job's Claim plays one too (§3).
- What the frozen-run review, the thank-yous, gifts and the drain do.

**Out of this plan's lane, found on the way, and since done:** claimed
mission docs were never pruned, and the cloud save's schema allows at most
256 mission docs (`SAVE_LIMITS.missionsMax`), past which `buildSaveBlob`'s
parse throws and no snapshot is pushed. `SaveService.pruneClaimedHistory`
now runs on every `getMissions`, so before each push
(`shared/lib/mission-ledger/claimed-history.ts`): claimed daily jobs older
than a week go (#2665, 2026-12-12, `staleClaimedBoardJobs`), claimed board
rescues accepted more than a week ago go (#6926, 2026-12-16,
`staleClaimedRescueJobs`), and a ledger still over the cap drops its oldest
claimed docs (`claimedHistoryOverflow`). Claimed story quests are never
dropped (`claimedQuestIds`).

## 11. The children

| # | Child | Repo | Shipped |
|---|---|---|---|
| 1 | Contracts: optional `claim` record on `PmdMissionDocSchema` | pmd-shared (`pmd-contracts`) | pmd-shared#95, pinned by #6953 |
| 2 | `SaveService.claimMissionReward` (one commit with the receipt and quest flags), the receipt sweep, `MissionPayoutService.pay` reordered; then `MissionTurnInService` from the board's `settleClaim`, the board calling it | pmd-online | #6951 (payout once), #6952 (turn-in decision) |
| 3 | `pmdMissions` v1 with the claim record (migration, fixture); the board's "Turned in" section and the daily tab's detail | pmd-online | data half #6953; board half #5360 (parent, until its child id is recorded) |
| 4 | The arrival step in `performHubEntryFlow`, the parallel server words and notice, the quest scenes without a handout, the summary dialog, rank-ups after it; en/es/ja strings | pmd-online | #6955 |
| 5 | Results screen wording, the dev tools' story-jump line, doc 05 §2 and §5 updated, this doc brought up to what shipped | pmd-online | wording with #6955; docs 2026-12-17 |
| 6 | e2e: `hub.spec.ts`'s board test gains the return journey (a job completed through the test API, `reenterScene`, the summary, the board's Turned in row), not a new file | pmd-online | 2026-12-17, all but the Turned in row, which goes in with child 3's board half |

## Open items

- pmd-shared#95 done: child 1, the optional claim record in pmd-contracts.
- #6951 done: child 2's payout half, `MissionPayoutService.pay` paying once
  across a reload (`claimMissionReward`, the receipt sweep).
- #6952 done: child 2's decision half, `MissionTurnInService`, called by the
  board.
- #6953 done: child 3's data half, `pmdMissions` v1 with the claim record
  written with the flip.
- #5360 done: child 3's board half, the Accepted tab's "Turned in" section
  and the daily tab's claimed detail (§9), filed under the parent here until
  its child ticket id is recorded.
- #6955 done: child 4, the arrival step, the summary and child 5's code
  half (results wording, story-jump line).
- #5360 done: child 5's doc half, this revision and doc 05 §2 and §5
  (2026-12-17), filed under the parent here until its child ticket id is
  recorded.
- #5360 done: child 6, the e2e return journey in `hub.spec.ts` (2026-12-17):
  a job completed through the test API, `reenterScene`, the "Jobs turned
  in" summary read and closed by keyboard, the doc `claimed` with an
  `arrival` claim record, and no Claim or Abandon left for it on the
  Accepted tab. Its child ticket id is to replace the parent's here when it
  is filed or found.
- #5360: the read-only "Turned in" row asserted in that same test, which
  child 3's board half adds with the section (the test's comment marks the
  place).
