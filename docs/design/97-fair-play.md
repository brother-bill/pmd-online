# 97. Fair play online: what cheating costs honest players, and the smallest root fixes

_Provenance: **a proposal, waiting for the owner's yes or no on §7**
(written by fleet job 11102 on 2026-12-22, ticket #7153). Nothing here is
built. Every server fact was read in the code: api-time `5e46d57f`,
pmd-contracts `ed9e6ee`, pmd-online `e491c950f`. Line numbers are from those
commits and will drift. A bare file name in a server citation is under
api-time's `src/app-modules/pmd/`. This repository is public, so this
document says no more about how to cheat than docs 24 §5 and 87 §10.4
already do. The rest is in the maintainers' private record,
`records/pmd-online/audit/2026-12-fair-play-gaps.md`._

> **Owner (2026-12-21, #7153):** "We need to work towards making our online
> service more fair and rewarding for players who don't cheat. But we can't
> rely on updates like this to bandage fix larger issues in this domain."

## In one screen

- **Most cheating hurts nobody else.** A forged save makes a forged game for
  its owner. The market is walled off from saves (doc 24 §2), and that wall
  holds in the code.
- **Three things do hurt honest players**: a rescue reward taken by somebody
  who did not do the rescue, a place on the weekly board, and vault Poké that
  nobody earned entering the market everyone shares.
- **One cause is behind most of it.** The server pays for a run it has no
  record of. It already keeps a record of most runs, for wild recruits, and
  the board, rescue and raid claims never look at it.
- **No record proves a run was played.** Only replaying it on the server
  would, and that is a large project. So the plan is to remove the harm where
  a rule change can, tie every paid claim to the run record, and keep replay
  for the one board that ranks players.
- **Recommended order (§7):** rescue pay stops being a race, claims are
  matched to the run record, one standing check covers every reward, honest
  records become badges, and the Dojo key is filled in.

## §1 What an honest player loses today

"Most one account can take" is the server's bound, not a measurement. How
often it happens is not known: this job had no access to production data, and
§7 starts by measuring.

### §1.1 Harm to other players

| Surface | Who loses what | Most one account can take |
|---|---|---|
| **Rescues** | **Another rescuer loses the reward.** The first completion takes the Post credit, the SOS's item and the thank-you. Everyone after it gets rescue points only, even a rescuer already deep in the dungeon. The stranded player loses nothing: they are sent home either way. | 5 credits of 750 vault Poké a day, so 3,750 a day and 26,250 a week |
| **Seeded runs, the weekly board** | **A board place.** A false row pushes every honest row below it down one, until an admin removes it. Nothing is paid for a place. Once #7234 ships, the rewarded attempt also pays vault Poké, which counts under the market row. | One row a week (an account appears once). With #7234: 4,000 vault Poké and two items a week |
| **Market and parcels** | **Prices and stock.** Vault Poké from claims nobody checked buys the same listings, and the Kecleon Import stall's stock is one pool for the whole server: 3 to 12 of each item a day. Goods cannot be forged, stolen or copied. | Nothing directly. It spends what the other rows bring in |
| **Daily board** | Nobody loses a notice: each player has their own copy. The cost is the vault Poké and items it adds to the market. | One board a day: 1,427 to 3,408 vault Poké (2,366 on average) and 3 to 6 small items. The heaviest seven days in a row come to 20,015 |
| **Weekly raid** | Nobody loses a raid. Its vault Poké reaches the market. Its legendary does not: it is minted to the roster, and only a Pokémon in the vault can be listed. | 2,000 vault Poké and one legendary a week |
| **Party trades** | At most what you put on the table, which you saw before pressing Ready (doc 54 §5). | No server bound: a trade never touches the server |
| **Dojo** | **The feature itself.** Every production player-versus-player seat is refused (§2.8), for honest players and cheaters alike. | Nothing |

The daily board's figures were computed from `generateDailyBoard` and
`MARKET_CONFIG.postCreditRate` over the 730 boards from 2026-12-21.

**Rescues are the largest source.** At their caps, a week of rescues mints
26,250 vault Poké, the boards about 16,600 on an average week, the raid 2,000
and the coin flip at most 2,100. The flip is the one the server rolls itself.
A second account can take all of it again.

### §1.2 A player forging only their own save

| Surface | What it changes | Who else notices |
|---|---|---|
| Money, items, levels, unlocks | That player's own game | Nobody: no route moves goods from a save to the vault |
| **Wild recruits** | A sealed Pokémon that was never met. The species comes from a real floor's pool, and the server rolls the coat and gender. 8 a day, at most one of them shiny | Nobody today. A sealed Pokémon can take a Dojo seat once seats open, where level sync caps it |
| Rank points | The rank shown on a player card | Whoever compares cards |

This is doc 09's accepted stance, and this document does not reopen it. Save
checks matter here only where a save is read to decide something that reaches
other players.

## §2 What the server checks today

**Verifies** means the server knows it from its own rows or clock.
**Bounds** means it limits how much or how fast. **Flags** means a person
sees it and nothing is refused. **Believes** means it takes the client's
word.

### §2.1 Daily board (`POST /pmd/board/complete`)

| | What | Where |
|---|---|---|
| Verifies | The board is today's or yesterday's, by the server's clock | `pmd.service.ts:1943-1948`, `game-clock.ts:46-49` |
| Verifies | The notice is on that board, and its reward is the server's own roll | `pmd.service.ts:1959-1962`, `:1973-1979` |
| Verifies | One completion per account, board and notice | `pmd.service.ts:1950-1957`, `:1982-2001` |
| Bounds | The dungeon is within the synced save's unlocks, a field the client writes | `pmd.service.ts:1967-1971`, `save-fields.ts:38-43` |
| Believes | **That a run happened.** The request has only a date and a notice id (pmd-contracts `mission.ts:221-224`) | `pmd.service.ts:1935-1939` |

A first completion mints 25% of the notice's money as vault Poké, and one
item at four stars and up (`market/post-credit.service.ts:75-94`).

### §2.2 Rescues (`POST /pmd/rescues/:id/complete`)

| | What | Where |
|---|---|---|
| Verifies | The rescuer is not the poster, and holds a live claim | `pmd.service.ts:2611-2612`, `:2711-2716` |
| Verifies | One reward per SOS, decided in one transaction | `pmd.service.ts:2725-2744` |
| Bounds | At least a minute between claim and completion | `pmd.service.ts:2717-2722`, `rescue-balance.ts:63` |
| Bounds | 5 paid credits a game day | `rescue-balance.ts:40`, `market/post-credit.service.ts:246-262` |
| Bounds | A daily and a weekly cap, per pair of players in either direction, on completions that earn points or credit | `rescue-farming.ts:19`, `:27`, `:62-67`; `pmd.service.ts:2746-2749` |
| Bounds | 3 open SOS calls a poster, 10 new ones a day | `rescue-balance.ts:47`, `:54`; `pmd.service.ts:2412-2433` |
| Believes | **That the rescuer reached the floor.** The completion carries nothing about the run | `pmd.service.ts:2698` |
| Believes | **That the SOS is real.** The poster sends the dungeon, the floor and the seed | `pmd.service.ts:2356-2367`, `:2386-2391` |

### §2.3 Market and parcels

| | What | Where |
|---|---|---|
| Verifies | Goods and Poké exist: only the seller's own vault rows can be listed. A raid or recruit Pokémon is minted to the roster, so it cannot be | `market/market.service.ts:202-214`, `pmd.service.ts:3307-3309` |
| Verifies | Two buyers cannot both get one listing | `market/market.service.ts:309-316` |
| Verifies | Import stock and price are the server's, one pool for everyone | `market/import-stall.service.ts:130-140` |
| Bounds | Prices, stall size, listings and Import buys a day | `market/market.service.ts:176-187`, `market/import-stall.service.ts:238-244` |
| Flags | Mint rate, wash trades, circular chains and wallet mismatches. The audit never freezes | `market/market-audit.service.ts:26-45`, `:107-126` |
| Sanctions | A person can freeze an account's trading | `market/market-audit.service.ts:176-198`, `market/vault.service.ts:572-576` |

### §2.4 Party trades

Nothing, by design. A trade is peer to peer and api-time has no route for it
(doc 54 §5). What enters a bag this way is seen only by the save scan
(§2.7), and it cannot reach the market.

### §2.5 Weekly raid (`POST /pmd/raid/claim`)

| | What | Where |
|---|---|---|
| Verifies | The week is the current one, by the server's clock | `pmd.service.ts:3148-3154` |
| Verifies | The boss is that week's, and the coat is the server's roll | `pmd.service.ts:3155-3166` |
| Verifies | One claim a week. Releasing the Pokémon does not give it back | `pmd.service.ts:3175-3185`, `:3304-3336` |
| Believes | **That the raid was cleared**, or entered | `pmd.service.ts:3148` |

The raid is also the one paid claim with no run row at all. The game already
asks for a run grant when a raid starts and names it as a raid
(`run-grant-entry.ts`, pmd-contracts `RUN_ENTRY_KINDS`, `acquisition.ts:56`).
api-time does not read that field yet: it looks the raid's id up in the
dungeon catalog and refuses it (`acquisition/acquisition.service.ts:178-182`).

### §2.6 Wild recruits and the run record

| | What | Where |
|---|---|---|
| Verifies | The coat and gender (server rolls) and the dex number (catalog) | `acquisition/acquisition.service.ts:399-436` |
| Verifies | When the run was opened, by the server's receipt | `acquisition/acquisition.service.ts:196-210` |
| Bounds | 3 recruits a run, 8 a day, one shiny a day | `acquisition/acquisition.service.ts:381-412` |
| Bounds | Floor N no sooner than (N − 1) × 15 seconds after the run opened, and never a floor above the last one | `acquisition/acquisition.service.ts:355-368` |
| Bounds | The species lives on that floor | `acquisition/acquisition.service.ts:370-379` |
| Flags | The bag carried in, against the last save | `acquisition/acquisition.service.ts:270-292` |
| Believes | The fight, the recruit roll and the yes | `acquisition/acquisition.service.ts:121-128` |

**This is the record the other claims lack.** Every signed-in expedition asks
for a `pmd_acquisition_run` row on its first floor, rescues included, because
a rescue is an expedition into the stranded team's dungeon. The row
holds the account, the dungeon and the server's time. It is kept for 14 days
after its 12-hour window (`acquisition/acquisition.service.ts:551-576`).
Nothing but recruits reads it.

### §2.7 Seeded runs, saves and sanctions

| | What | Where |
|---|---|---|
| Verifies | One daily attempt, the right week, and the start time | `seeded/seeded.service.ts:127-164` |
| Bounds | The pace: 15 seconds a floor from the start | `seeded/seeded.service.ts:279-283` |
| Believes | **The depth**, the turns and the outcome | `seeded/seeded.service.ts:202-232` |
| Flags | The top ten ranks read "pending review" until an admin clears them, and any row can be reported | `seeded/seeded-public-board.service.ts:94-97`, `:173-216` |
| Sanctions | An admin can remove an attempt from the public board | `seeded/seeded-review.service.ts:140-151`, `seeded/seeded-public-board.service.ts:41` |
| Not used yet | The daily's team check, written and called by nothing (doc 87 §5.3.1) | `seeded/seeded-team-check.ts:79-90` |
| Bounds | Impossible save values are pulled back into range | `save-scan/save-clamp.interceptor.ts:36-42` |
| Verifies | A registered Pokémon in a save keeps its species, coat and gender | `pmd.service.ts:1780-1793`, `registry-mirror.ts:84-93` |
| Flags | Every changed save is scanned, and a flag refuses nothing | `pmd.service.ts:1070-1078`, `save-scan/save-scan.service.ts:51-56` |
| Flags | Player reports, for a person to read | `reports/player-reports.service.ts:89-127` |
| Sanctions | A person can ban an account from online play | `online-standing/online-standing.service.ts:108-124` |

### §2.8 The Dojo

**Doc 62 is still right: every production player-versus-player seat is
refused.** `PMD_REGISTRY_PUBLIC_KEY` is `''` in the pmd-contracts this was
read from (`attestation.ts:45`) and on that repository's `main` on
2026-12-22. An empty key makes `verifyAttestation` answer `no-key`
(`attestation.ts:164`), and the game checks every seat with it
(`dojo-seal.ts:217-222`).

The server's half is ready. It signs with a key production cannot start
without (`registry-key.service.ts:59-64`), and it binds the statement to the
player's device (`pmd.service.ts:3430-3475`), which answers the second of
doc 62's Open items as far as the code goes. What is missing is one operator
step: publishing the public half. This document creates and prints no key.

What a seat would vouch for: species and coat are the server's.
Level and moves are the last synced save's, so a forged level passes, and
level sync is what makes it harmless (doc 25 §5.1).

## §3 The gaps, ranked by harm to honest players

| # | Gap | Harm | Root cause |
|---|---|---|---|
| 1 | A rescue reward goes to whoever reports first | A named player loses a reward they were earning | **A** and **B** |
| 2 | Rescue, board and raid claims mint vault Poké for runs nobody recorded | Everybody: prices, and the Import stall's shared stock | **A** |
| 3 | The weekly board ranks a depth the client reports | A place, for everyone below a false row | **C** |
| 4 | Dojo seats are closed | Everybody loses a feature | **D** |
| 5 | A market freeze, an online ban and a board removal are three separate tools, each used by hand (details: the private record, §4) | Slower help for the players an account has already cost something | **E** |
| 6 | Wild recruits, trades, forged saves | The forger's own game | Accepted (doc 09) |

**The root causes:**

- **A. Paid claims do not point at a run.** Gaps 1 and 2 are one gap. The
  record exists (§2.6) and three claims ignore it.
- **B. The rule makes players rivals.** A rescue pays one winner, so a false
  claim takes from somebody. The daily board pays everyone their own copy,
  so a false claim there takes nothing directly.
- **C. The server cannot see inside a run.** With a perfect run record, depth
  is still the client's word (doc 87 §3).
- **D. An operator step was never done** (doc 62, Open items).
- **E. Standing is kept per feature, not per account.**

## §4 The options

### §4.1 Weighed

| Option | What it stops | What a modified client can still do | Cost to honest, offline and guest players | Build | Migrations |
|---|---|---|---|---|---|
| **1. One run record.** Board, rescue and raid claims must match a run the server recorded | Claims with no run, claims in the wrong dungeon, and claims made faster than the floors could be walked. Many claims at once, because one account's runs take turns | Open runs, wait, and claim. The daily and weekly caps in §1 do not fall | Honest online: nothing, the game already opens the run. **Offline: the local reward stays, the Post credit does not** (§4.3). Guests: nothing, they have no server claims | Small to medium: api-time, a small contract change, a few lines of text in the game | One |
| **2. Replay an input log** (doc 87 §5.4) | A false depth or clear, wherever a log exists | Play by script, or choose the best line with a tool: the log would be legal | Honest: a run on an old build cannot be checked after a generator change. Offline: no log, no reward. Guests: nothing | Large: a dungeon engine without its scene, "a project the size of doc 55", kept in step with every generator version | One or more |
| **3. Tighter bounds and pace only** | The fastest forgeries | The same claims, a little later | **Falls on honest players first:** a strong team on an easy floor is quick, and a refused honest run is worse than a paid false one | Small | None |
| **4. Review and sanctions only** | Repeat offenders, after the harm | Everything, until somebody looks, and again on a new account | Honest: a flag can be wrong, so a person must read each. Costs the owner's time every week | Small | None |
| **5. Change the rule so a false claim takes nothing** | Gap 1 at its root, whether or not the claim was honest | Collect its own capped credit, as now | Honest: only better. Guests and offline: nothing | Small: api-time only | None |

### §4.2 What this recommends

**5, then 1, with 4's sanctions joined into one check.** 3 is used only where
recorded data says where the bound should be, and 2 waits for a reason
(§4.5).

- **5 removes the worst harm instead of policing it.** It needs no proof.
- **1 is the root fix for A.** It does not prove a run. It makes every paid
  claim cost real time in the right dungeon, one run at a time, and it gives
  a reviewer something to read. It is also what replay would need first, so
  nothing is wasted if 2 is built later.
- **The honest limit.** After all of this, a patient modified client can
  still collect §1's daily and weekly maximum. At today's pace rule the
  waiting is short. What changes is that it takes nothing from another
  rescuer, it leaves a record, and one decision by a person ends it
  everywhere.

### §4.3 The run record, in detail

- **The server finds the run. The client names nothing new.** For a claim in
  dungeon D, api-time adds up the account's recorded time in D since the
  claim could first have been worked on (the board's day, the rescue's claim,
  the raid week). It needs (floor − 1) × the pace. Old builds keep working,
  because they already open runs.
- **Runs take turns.** A run's time ends when the account opens its next one.
  A parked run that is resumed opens a new row, and the two add up.
- **One run backs one rescue.** Two SOS calls have two seeds, so they are two
  runs.
- **api-time learns the run's kind** (`entryKind`), so a raid gets a row.
  The game already sends it (§2.5). Raid, Pit, story and Dojo runs open no
  recruit slots, as the contract says.
- **The verdict is stored on the claim**, not as a link, because run rows are
  deleted after 14 days.
- **It watches before it refuses.** Every claim gets its verdict from the
  first day, and nothing is refused. A source is switched on only once at
  least 98% of its claims, from accounts with no open signal, match a run
  over 14 days. Below that, the misses are honest players, and the miss is
  fixed first.

**When a source is switched on**, a claim with no matching run:

| Claim | What still happens | What does not |
|---|---|---|
| Board | The notice is completed and pays its local money, points and item | The Post credit |
| Rescue | **The stranded player is sent home**, always | The Post credit. The reward stays open for the next rescuer |
| Raid | The week stays open, so the raid can be run again online | The sealed legendary and the vault Poké |

**What that costs an honest player** who was offline for a whole run and then
turned the notice in online: a Post credit they get today. The game asks for
the run again while the run lasts (`run-grant-retry.ts`), so this needs a
connection that never came back before the run ended. The game says so in
words when it happens. This is the one real loss in the plan, and the 98%
rule is there to size it before anybody pays it.

### §4.4 The two smaller changes

- **Rescue pay stops being a race.** A rescuer who had set out before the
  first rescue landed is paid in full when they finish: the Post credit and
  the SOS's item. The first rescuer still gets the thank-you, because the
  stranded player sends one. A rescuer who claims after the first rescue
  still earns points only, as the board already tells them. Each account's
  caps (5 a day, and the pair caps) are unchanged, so no account can bring
  more vault Poké to the market than it can now. This changes #6019's "several rescuers, one reward".
  A second, smaller rule goes with it and is in the private record, §1.
- **One standing check in front of every server reward.** A person's decision
  (a ban, or a market freeze) is read in one place by the Post credits, the
  raid claim, the Weekly Trial's grant and the public board. **Flags still
  decide nothing**: the audit's and the scan's rule that a person looks first
  stays. A decision reversed by mistake is made good with a gift, which the
  admin tools already send.

### §4.5 When replay becomes worth building

Not now. Start it when one of these is true:

1. Somebody wants to pay for a **place** on a board. Doc 87 §6 already rules
   that out until replay exists.
2. The weekly board's review queue is more than an admin reads for two weeks
   running (doc 87 §5.4's own test).

The Weekly Trial is the first target: its team, bag and floors are the
server's, and its input log is already uploaded and kept
(`seeded/seeded.service.ts:228-229`). Expeditions would be last. They bring
the player's own team and bag from a save the server does not control.

## §5 The floor-state proof does not fit

Doc 24 §2.3 proposed that a rescuer send its `floorStateHash` sequence, for
the server to compare with the poster's recorded run. It cannot work:

- **There is no recorded run to compare with.** An SOS carries the dungeon,
  floor, seed, team name and leader (pmd-contracts `rescue.ts:117-132`), and
  api-time stores those and nothing else (`pmd.service.ts:2386-2391`).
- **The two would differ even when both are honest.** The hash mixes in who
  is on the floor, where they stand, their HP and the items taken
  (`floor-state.ts:2086`). A rescuer is another team on the same map.
- **It proves nothing about who computed it.** It is a 32-bit check the
  client works out from its own state, made to notice two party screens
  drifting apart. The game sends it only in a party.

**Where it does belong:** where it is, catching party desync. If replay is
ever built, the server's own engine can compare its floor state with the
log's at each floor, to find where the two part. That is a debugging aid,
and the replay is the proof.

The other half of doc 24's proposal, a "clear token" made from the run's
seed, fails for the same reason: the client holds the seed.

## §6 Making honest play more rewarding

A fair service that only refuses things is not a better one. The rule for
every reward here: **it must take nothing from anybody if a cheater gets it
too.** So: no prizes for rank, nothing that can be sold, and records that
build up over weeks.

| | What | Why it rewards honest play | State |
|---|---|---|---|
| 1 | **Every rescuer who set out gets paid** (§4.4) | Today, a rescuer can finish a hard run and be told somebody was quicker | Proposed here |
| 2 | **Weekly Trial seals** (doc 87 §10) | A big weekly goal, paid by depth on your own attempt | Approved, #7234 |
| 3 | **Service badges on the player card** | Helping and turning up are visible to everyone you meet. Counted from claims with a matched run, so months of play count and one busy night does not | Proposed here |
| 4 | **The Dojo opens** (§2.8) | Sparring other players with Pokémon you really have | Waiting on the operator step in doc 62 |
| 5 | **The game says what a claim paid, and why** | "No Post credit: this run was played offline" instead of a number that is quietly missing | Proposed here |

**The badges, as proposed:** `rescue-regular` for 25 rescues of 15 different
players, `board-regular` for a notice turned in on 30 different game days,
and `raid-veteran` for ten different raid weeks. They cannot be sold or
traded, and the server works them out from its own rows. They count from the
day the run record ships. A patient cheater can earn one, and nobody loses
anything when they do.

**Not proposed:** a bonus for "trusted" accounts. It would pay for a clean
flag history, and flags have innocent causes (doc 24 §5 item 12).

## §7 Recommended order

| Step | What | Who | Depends on |
|---|---|---|---|
| **0. Measure** | How many recent rescues and board claims already match a run. A read-only query over the last ten days, in the private record, §7 | An operator | — |
| **1. Rescue pay stops being a race** | §4.4 | api-time | — |
| **2. The run record** | Run kinds, the match, the verdict on each claim, watching only. **One migration** | pmd-contracts, then api-time | — |
| **3. One standing check** | §4.4 | api-time | — |
| **4. The game's words, and the badges** | §6 rows 3 and 5, and the admin's view of a claim's run | pmd-contracts, api-time, pmd-online, client-time | 2 |
| **5. Switch on, source by source** | Rescue first (most vault Poké), then the board, then the raid. A flag for each, no deploy | An operator, on §4.3's 98% rule | 2, 4 and 14 days |
| **6. The Dojo key** | Doc 62's operator step, already in its Open items | An operator | — |

**How this fits approved work, without redoing it:**

- **The Weekly Trial (#7234)** keeps its own attempt record, which is already
  a run record of the same kind. Step 3 adds one line to its grant. Its
  ticket already reports real floor times, and that is the data to set the
  pace from, for both.
- **Roster rows (#7237)** move `roster` out of the save. Nothing here reads
  it.
- **The rest of SR-8** (doc 87 §5.3.1) is unchanged. It decides which daily
  rows may be public, and step 3 applies to that board too.
- **Migrations go one at a time.** Step 2's waits for whichever of #7234's,
  #7237's and SR-8's is open. They touch different tables, so the order among
  them does not matter.

**The build tickets it becomes, once approved:**

| Key | Where | What |
|---|---|---|
| `fair-contracts` | pmd-contracts | The board answer says whether a Post credit was paid and why not, the raid's "no run" refusal, the three badge ids, and the rescue reward's new wording |
| `fair-rescue-pay` | api-time | Step 1 |
| `fair-run-record` | api-time | Step 2, with the per-source switch (off). A migration is required |
| `fair-standing` | api-time | Step 3 |
| `fair-badges` | api-time | The three badges, from matched claims |
| `fair-client` | pmd-online | What a claim paid and why, and the badges' names and icons |
| `fair-admin` | client-time | A claim's matched run, and each source's match rate |

**The alternative** is review and sanctions only: step 3 and the admin view.
It is two of the seven tickets. It leaves the rescue race and the unrecorded
claims as they are, and it costs reading time every week.

### §7.1 Owner decision

Waiting. The question is whether to approve steps 0 to 6 in this order. The
answer will be recorded here, and no build ticket is filed before a yes.

## §8 Behavior (decided)

These are this job's calls within the plan. The owner can overrule any.

- The server finds the matching run. No claim names one (§4.3).
- A stranded player is always sent home, whatever the verdict on the
  rescuer's claim (§4.3).
- Every source is watched before it refuses, and switched on at a 98% match
  rate over 14 days (§4.3).
- Flags never stop a reward. Only a person's decision does (§4.4).
- Badges count from the day the run record ships, never backwards (§6).

## Open items

- #7153 The owner's yes or no on §7. The build tickets of §7 are filed after
  a yes, and each writes its id here.
- #7153 Step 0's measurement (§7): how many honest claims already match a
  run. It decides nothing alone, but a low number means step 2 fixes the miss
  before anything else.
- none (doc 62's Open items own it) The registry key step that opens Dojo
  seats (§2.8).
- none (not proposed: §4.5 says what would start it) Replaying input logs on
  the server, doc 87 §5.4's phase 4.
- none (doc 87's Open items own it) The pace rule's number, from the weekly
  attempts' recorded floor times. Step 2's run record can use the same
  figure.
