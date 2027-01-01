# 51 — Multiplayer quality: move lag, split screens, party chat, and seeing what happened

_Provenance: written 2026-09-30 by the planning run of ticket #1218, from the
owner's live co-op report of 2026-09-29. **Plan only. No code has changed.**
(That was true when written. **Since built, 2026-10-12 note:** all ten §9
tickets landed on 2026-09-29/30 — 1 #537, 2 #538, 3 #539, 4 #540, 5 #544,
6 #551, 7 #553, 8 #541, 9 #543, 10 #545 — and the *Landed* notes below
record what the build settled.)
Every root cause below was read in the code at `bbdeed2a`, and the
load-bearing ones were re-read after the first pass. The children are the
tickets filed under #1218; §9 lists them. Line numbers drift, so a child
re-reads its lines before building on them._

> **Owner report (2026-09-29, live co-op on pmd-online.com):** "When in the
> dungeon, movement doesn't have much latency/lag. But when I use a move, it
> seems to lag behind about half a second, and the animation with its
> particles are out of sync compared to what the other player sees. Also,
> still seeing issues where a player sees pokemon that others cannot see.
> Maybe it depends on if the host or the hostee is the one that starts the
> dungeon run? … The chat when pressing "T" also doesn't open up for the non
> host player. Would be nice to have UI to tell us who is the host and what
> ping is like. … perhaps add logging, or a way for users to report this issue
> (an options button: experiencing any issues? send us a report, with a text
> entry and the latest logs)."

## §0 In one screen

| # | Symptom | Root cause (short) | Tickets |
|---|---|---|---|
| 3 | A player sees Pokémon the others cannot | **Four ways in, none of them visible to the hash.** (A) Each client's opening enemy roster skips the tiles its OWN bodies stand on, which shifts every later id and seeded roll. (B) A late floor host starts at seq 0 without announcing, and the interim host silently drops its stream. (C) A copied reinforcement that cannot be placed is lost for good. (E) A wild recruit, and allies spawned in a peer-list gap, are live allies on one screen only. The 5 s hash covers only the shared reducer state, never the scene's enemy list, and the host snapshot heals items and traps but not enemies | 2, 3, 4, 5 |
| 4 | "T" does nothing for the non-host | Chat is the Charter's `chat` row, per save (guild induction or Bronze rank). A newer save that has not reached it has no chat surface at all, even in a party: the widget is not rendered, the key handler returns, and incoming lines are dropped | 1 |
| 1 | A move lags about 0.5 s, a walk does not | Nothing waits on the network before your own swing: it is already predicted locally. The lag is the non-host's **turn gate**. It stays shut until the host acknowledges the spend (one RTT), it is polled every **250 ms**, and the attack intent only **leaves after the whole swing**. A walk sends at the start of its tween, which hides the round trip; a move adds it on top | 6 |
| 2 | Particles out of sync between screens | The observer fires particles at swing START (the attacker fires at the hit frame). The damage number and KO arrive BEFORE the swing (damage is reported at the hit frame, the attack after the animation). The host's own damage reaches peers only at round end. The ghost's timing is a hard-coded 900 ms, and a teammate's first use of a move stalls on an uncached particle fetch. There is no RNG in the VFX path | 6, 7 |
| 5 | "Who is host, what is the ping?" | A per-peer ping chip and a copyable connection report **already exist** (the dungeon party rail, the Party Status dialog). There is no host indicator anywhere, no "poor" state, and no event log. Also, "host" is not what players think it is: the floor host is the **lowest random Trystero id** on the floor, re-drawn every page load. It is not whoever made the party or launched the run, and in town there is no host at all | 8, 9 |
| 6 | "Send us a report" | Nothing sends today; the connection report only copies to the clipboard. **Recommendation: Sentry User Feedback** (`captureFeedback`) on the existing `pmd-online` project, through the loader `CrashReportService` already owns | 10 |
| 7 | Zosma feeds the same log | `WorldRoom` traffic goes through `PartySessionService.joinWorld`'s actions and `worldStatusChanged`, the same service the party room's `makeAction` wrapper lives in. One log service hooks both | 8 |

## §1 Move latency: why a move costs ~0.5 s and a walk costs nothing

**Your own move is already predicted.** Both walk and attack resolve and
animate locally, without waiting for the host:

- Walk: `dungeon-player.ts:1178-1193` fires the decision on input, and
  `turn-engine.ts:995-1001` commits the grid step. `turn-engine.ts:1109`
  (`onPlayerActionCommitted`) sends the intent, and only then does
  `:1117-1120` await the walk tween. **The network send overlaps the 250 ms
  walk.**
- Attack: `turn-engine.ts:1069-1074` `await this.executeLinkedChain(...)` →
  `executeAttackStrike` → `playCombatStrikes`. That resolves at the hit frame
  (`:2504`), fires particles (`:2510`), then **awaits the whole attack
  animation** (`:2521-2523`). Only then does `:1109` send `kind: 'attack'`
  (`dungeon.scene.ts:1163-1174`).

So "client-side prediction of the actor's own animation", the fix the ticket
proposed, is already how it works. The half-second comes from what happens
after the swing:

1. **The non-host's turn gate waits for the host.** `submitIntent` puts every
   `attack` into `pendingSpends` (`floor-sync.service.ts:1201-1204`,
   `:1228-1231`). `refreshRoundSignals` closes `myTurn` while any spend is
   pending (`:2626-2631`: `me.spent + this.pendingSpends.length <
   me.allowance`). It reopens when the host's `peerActed` or `roundAdvanced`
   comes back, one RTT after the attack left. The host validates its own
   intents synchronously and never has a pending spend (`:465-471`), so **the
   host never feels this**. That is why the lag is a non-host experience.
2. **The engine polls the gate every 250 ms.** `turn-engine.ts:873-876`:
   `else if (this.externalTurnGate && !this.externalTurnGate()) { await
   this.delayMs(250); continue; }`. A reply that lands mid-sleep cannot wake
   it (`requestExternalTick` → `tickIdleWait()` does nothing with no prompt
   open, `:425`). The wait is rounded **up** to a 250 ms boundary.
3. **Replays close input.** `isCatchingUp()` is part of `canAct`, and every
   replayed enemy attack calls `onReplayPending` → `tickIdleWait()`
   (`floor-sync.service.ts:219-249`, `dungeon.scene.ts:3440`). Input then
   reopens on the next poll boundary, another 0–250 ms.

**Budget.** A = your attack animation (≈ 0.4–0.7 s, per sprite; AnimData
durations ÷ 60, `pmd-animation-driver.ts:352-361`). RTT is the measured round
trip.

| | Host | Non-host |
|---|---|---|
| Walk, out of combat | 0 | 0 (a free step spends nothing, `floor-state.ts:708-711`) |
| Walk, in combat | 0 | 0 if RTT < one walk (the send overlapped it) |
| Swing starts | 0 | 0 |
| Dead time after the swing | ≈ 1 frame | **250 ms for RTT < ~266 ms, 500 ms up to ~516 ms**, plus the world tick and a further 0–250 ms poll |
| Your move on the other screen | A + OW late, particles misplaced (§2) | same |

For two players on one continent the non-host's dead time is about
**250–500 ms after every move**, which matches "about half a second". None of
the host timers (5 s hash, 3 s sweep, 2 s resend, 60 s AFK) is on this path,
and doc 39's 250 ms ack coalescing was never built.

**Fix (ticket 6).** Hide the round trip instead of paying it:

- **Wake on the gate.** Replace the 250 ms poll with a promise that
  `FloorSyncService` resolves when `myTurn` flips open. The dead time becomes
  RTT, not RTT rounded up.
- **Send at the hit frame, not after the animation.** The attack intent
  leaves the moment `resolve()` has run (`turn-engine.ts:2504`), because that
  is when its VFX payload (resolved geometry, hits and misses) exists. It does
  not wait for the rest of the swing. The round trip then runs under the
  recovery half of the animation, the way a walk's runs under its tween. With
  RTT < A − H (H = hit delay) the gate is open again before the swing ends,
  which is **zero dead time**. Sending at decision was considered: it would
  mean resolving before the hit delay, which moves `resolve()` relative to
  anything else that draws in that window. It buys only H more.
- **Order the wire:** attack, then its damage/effects/KO. Today damage and KO
  leave at the hit frame (`dungeon.scene.ts:4296-4304`, `:4330-4343`) and so
  get LOWER seqs than the attack. That is the reverse of what
  `floor-sync.service.spec.ts:689-713` pins, so that spec passes only because
  it hand-writes an order the client never produces.
- **The host's own damage goes on the wire at its hit frame** (it already has
  `hostSetEnemyHp`) instead of the round-end `broadcastEnemyHpDiffs`
  (`dungeon.scene.ts:6904-6911`, from `onRoundCompleted`). Today a peer can
  see the host's number a whole round late.

**Determinism.** `combat-replay.golden.spec.ts` seeds `0xc0ffee` and pins
`CombatResolver.resolve` + `StatusEngine.tick` output. Nothing above adds,
removes or reorders a `gameplayRng` draw, and nothing changes *what*
`resolve()` computes. It changes when a message is sent and when an awaited
promise wakes. The golden fixture must stay byte-identical (doc 39 §2.13 says
the same). Batching was considered and rejected: it adds latency to hide
bandwidth, and bandwidth is not the constraint.

## §2 Animation and particle desync: one timeline

Particle playback itself is deterministic (`frameRate: 30`,
`particle-loader.service.ts:260,355`; no `Math.random` in the VFX path), and
observers use the attacker's resolved geometry. The desync is **timing**:

| Event | Attacker's screen | Observer's screen |
|---|---|---|
| Particles | at the hit frame (`turn-engine.ts:2510`) | at swing **start**: `renderPeerAttack` calls `emitMoveVfx` in the same call as the swing (`dungeon.scene.ts:6620`) |
| Swing | local | skipped entirely if the ghost is mid-glide (`ghost && !ghost.walking`, `:6600`), and returned to idle on a hard-coded `delayedCall(900)` (`:6607`) |
| Damage number (non-host attacker) | hit frame + projectile delay (`:3653-3661`) | the **host** shows it when `damageEnemy` arrives, `visualDelayMs: 0` (`:3405`), i.e. **before** the swing it belongs to |
| KO (non-host attacker) | faint animation | the host removes the enemy instantly on `enemyDefeated` (`:3217-3220`, `:6515-6525`), with no faint and before the swing |
| Damage (host attacker) | hit frame | peers get it only from the round-end HP diff (`:6904-6911`) |
| Sound | use + hit/miss/crit | `use` only (`:6614-6616`) |
| First use of a teammate's move | cached | the particle sheet is fetched lazily on first play (`particle-loader.service.ts:190-210`) while the number is already up |

Multi-hit offsets are the attacker's `performance.now()` deltas
(`turn-engine.ts:2506-2508`), replayed with `time.delayedCall` from receipt.
That is the right shape and stays.

_Superseded by ticket 6 (2026-09-30): each strike now goes on the wire at its
own hit frame. The first `attack` intent spends the turn, and every later
strike of that turn (a multi-hit's next hit, a linked chain's next move, an
Extra Striker swing) is an `attack` with `followUp: true`, which the host fans
out as `peerActed { followUp }` and never charges. `replayDelayMs` is gone
from the wire. An observer renders each strike when it arrives, so the
offsets are the network's, not replayed ones._

**One timeline (ticket 7).** An attack is one ordered event carrying
`{ hitDelayMs, animMs, vfx[] (with replay offsets) }`. Every screen, the
attacker's included, runs the same sequence **relative to the moment it
starts the swing**: swing at 0, particles and hit/miss/crit sound at
`hitDelayMs`, the damage number and faint for that attack's outcomes at
`hitDelayMs` (+ projectile time), idle at `animMs`. On the observer the
damage/KO events that follow the attack in seq order (ticket 6) are held
until the swing reaches its hit frame, instead of drawing on arrival. The
ghost's `walking` flag defers the swing to the end of the glide rather than
dropping it. Teammates' movesets (in presence) are preloaded into the
particle cache on ghost spawn. The observer is still one-way latency behind
the attacker. That is physics, and it is fine as long as the ORDER and the
intervals match.

_Built by ticket 7 (2026-09-30). Where it differs from the plan above:_

- _**Each strike is its own timeline.** Ticket 6 already sends every strike
  of a multi-hit at its own hit frame, so there are no replay offsets to
  carry. `AttackTimeline` (`turn-system/attack-timeline.ts`, pure) queues an
  attacker's strikes back to back, the way the attacker plays them, whatever
  the network did to the gap between them, and bounds how far that queue may
  lag (`BALANCE.peerStrikeMaxLagMs`)._
- _**On the wire:** `attack` / `peerActed` carry `hitDelayMs`, `animMs` and
  `sfx` (`{ outcome: hit|miss, eff, impactMs, critMs }`, the strike's
  hit/miss/crit cues, from `strikeSfxFromResults`). The attacker's engine and
  the observer both play them through `emitStrikeSfx`. `enemyHpSet` carries
  `byPeerId`, whose strike left that HP. There is no strike id: an outcome
  belongs to the latest strike its attacker has in progress, which ticket 6's
  ordering makes exact. The host's `damageEnemy` handler already knows the
  sender, and `enemyDefeated` already had `byPeerId`._
- _**Held, not delayed.** HP and removal apply on arrival, so the sim, the
  hash and the roster repair never wait on a picture. Only the damage
  number waits (`visualDelayMs`), and so does the faint: the KO'd enemy
  leaves the board at once (`removeEntity(…, { keepBody: true })`) and its
  body faints at the hit. A KO with no swing in progress faints on arrival.
  Before, it vanished with no faint at all._ A faint opens with one turn on
  the spot (`faint-spin.ts`, 2026-12-22: the body's `Rotate`, else its Idle
  through the eight facings; not a boss, not under Reduce motion). `playFaint`
  still resolves after 250 ms, so no turn waits for the spin.
- _**Movesets were not in presence.** Presence gained `mvs` (the leader's
  moves, comma-joined, party-only, never a world key).
  `ParticleLoaderService.preloadMoves` fetches through the same
  `resolveKeysWithFallback` a play uses. A load error now rejects only its
  own key: a batch with one 404 used to mark every sheet in it missing._
- _The observer's swing no longer waits for presence to stop reporting a
  walk. A ghost mid-glide swings when the glide lands
  (`BALANCE.ghostGlideMs`), and while it swings a late position sample moves
  the body without cutting the animation._

## §3 "A player sees Pokémon others cannot"

How enemies reach each client today:

| Source | Authority | Evidence |
|---|---|---|
| Opening roster | Every client generates it from the run seed, **filtered by its own grid's occupancy** | `enemy-spawner.ts:247-268` |
| 55-turn reinforcements, Monster House, boss add-waves, summon traps | Host only, announced as `enemyReinforced` | `turn-engine.ts:1790-1849`, `:3069-3073`, `dungeon.scene.ts:3205-3212`, `:6710`, `:8578-8600` |
| Outlaws, mission clients | Every client, from the run's mission plan (identical when the launcher negotiated one, `hub-world.scene.ts:2408-2411`) | `dungeon.scene.ts:7656-7744` |
| Your own allies | Local only, suppressed in a party | `dungeon.scene.ts:5911-5921`, `:2898-2899` |

The #477 reinforcement gate (`isPuppet()`, live) is correct, and no non-host
runs solo spawn logic. Darkness and blindness are per-viewer by design
(`darkness-layer.ts:10-18`) and never hide a sprite. The divergence is in the
scene's copy of the roster:

**A. The opening roster depends on where the local bodies stand. This is the
most likely cause, on every floor, with any launcher.**
`spawnTasks = selectedLocations.filter(pos => !entityGrid.getAt(pos)).map((pos,
i) => …)` (`enemy-spawner.ts:247-268`). The local player is already on the
grid (`dungeon.scene.ts:2594`, before `spawnEnemies` at `:2733`). The
generator keeps enemies off the rank-0 spawn tile only
(`dungeon-mystery/dungeon.ts:5146-5149`), but a non-rank-0 player stands on a
ring tile (`mp-spawn.ts:20-24`). When that tile is also an enemy location,
this client alone skips it. Every later `index` (`enemy-${index}`, `:302`)
shifts, every later species/level/shiny draw shifts, and the roster is one
short. Each client then seeds its OWN list into shared state
(`seedFloorSyncEnemies`, `dungeon.scene.ts:6684-6695`, via
`floor-sync.service.ts:1078-1082`).

**B. A late floor host silently forks the stream. This is the launcher-
dependent case the owner guessed.**
1. A launcher that is NOT the lowest id builds the floor.
2. The follower it expects (`seedExpectedPeers`) does not arrive within 12 s
   (`FLOOR_SWEEP_INTERVAL_MS × SWEEP_STRIKES_HUB`,
   `floor-sync.service.ts:1062`, `protocol.ts:718-720`), for example because
   it is still reading the Follow prompt.
3. The launcher promotes itself (`:2446-2449` → `:2458-2467`) and runs enemy
   AI and reinforcements up to seq N.
4. The follower then builds, is elected, and starts `new FloorHost(floor)` at
   **seq 0 without announcing** (`:924-926`).
5. The launcher demotes itself, but the new host's snapshot has a lower seq
   and is ignored (`:985`), and its events 1..N are dropped as duplicates
   (`if (event.seq <= this.state.seq) return;`, `:2044`). The hash is never
   compared because the seqs differ (`:2605`). Enemies the launcher spawned
   or killed exist on one screen only, and **no desync is reported**.

**C. A copied reinforcement that cannot be placed is lost.**
`spawnReplicatedReinforcement` ignores `engine.addEnemy(enemy)`'s result
(`dungeon.scene.ts:6987`). `addEnemy` destroys the enemy when a non-mirror
body holds the tile (`turn-engine.ts:1877-1880`). A failed sprite load
returns early (`:6971`). The comment at `:6994` claims "the periodic hash
sweep resyncs the roster", and it does not. The reverse also exists: a boss
wave announces even when the host's own `addEnemy` refused it (`:8592-8600`).
A failed sprite load in the opening roster (**D**, `enemy-spawner.ts:295-297`)
drops an enemy on one client the same way.

**E. Local-only allies (not in the ticket's list, found here).** Party runs
are leader-only (doc 10 §1; `dungeon.scene.ts:5914-5920`), but:

- The guard is the LIVE peer list (`if (this.session.isActive() &&
  this.session.peers().length > 0) return;`, `:5921`). `peers()` is filled
  only by presence and emptied by `onPeerLeave`
  (`party-session.service.ts:941-951`, `:1281-1298`), so a floor built during
  a link blip spawns the saved party on this client only. They carry to later
  floors through `allyCarry`.
- **A wild recruit in co-op spawns as a live ally on the killer's floor only**
  (`dungeon.scene.ts:2898-2899`). Recruitment is rightly owner-authoritative
  (`recruitment.ts:5-12`), but the *body* on the floor is not private: it
  fights, takes tiles, and changes the enemy roster the next floor rolls
  (cause A).

**Why the state hash did not catch any of it.** `floorStateHash`
(`floor-state.ts:1503-1700`) does mix `state.enemies` (id, x, y, hp,
direction; `:1647-1654`), but:

1. It hashes the **shared reducer state**, never the scene's `this.enemies`.
2. On a mismatch the follower adopts the host's snapshot
   (`floor-sync.service.ts:2606-2608` → `:1002-1023`). That re-syncs floor
   **items and traps** into the scene (`syncFloorItems`, `syncFloorTraps`) and
   has no enemy equivalent. The next hash agrees and the screens still
   differ, so **the snapshot hides the divergence for good**.
3. The one scene-side repair, `reconcileReplicatedEnemies`
   (`dungeon.scene.ts:1404-1444`), walks the shared map. It moves a local
   enemy with a known id, skips an id it does not have (`if (!enemy …)
   continue`), never removes a local enemy the state lacks, and never compares
   species. Under cause A it walks the guest's *wrong-species* `enemy-j` onto
   the host's `enemy-j` tile.
4. `EnemyLiveState` has no species or level, so a species split cannot be seen
   even in the reducer.
5. With diverged seqs (cause B) nothing is compared at all.

Doc 10 §2.1 calls the opening roster "deterministic by construction" and
rule 6 says "enemies snap to reducer state". Both are untrue today; tickets 4
and 5 make them true.

**Fixes.**

- **Ticket 2 (E):** co-op floors never hold a local-only ally. Latch "party
  run" at run start on `DungeonRunService` and read that instead of the live
  peer count. A co-op recruit joins the roster (keeping its party slot) but is
  not spawned on the floor. The existing `dungeon.log.recruit.joined` line
  stays true, because it joined the team.
- **Ticket 3 (B):** the floor host handover converges. The demoted interim
  host adopts the rightful host's stream (or the elected host announces
  itself). Arrival expiry must not promote a lone launcher while a follower is
  still answering the run start. `FloorSyncService` also exposes the host as a
  signal (tickets 8 and 9 read it).
  *Landed (2026-09-30):* the interim host, and anyone who followed it, hands
  over. When the elected host and the author of our applied stream
  (`streamAuthor`) are both on the floor, `reevaluateHost` starts a handover.
  Input stays closed and live events are dropped until the rightful host's
  snapshot is adopted, at whatever seq it has reached, lower included
  (`adoptSnapshot(…, 'handover')`). The outbox is renumbered for that host,
  as a table merge renumbers it. An ordinary migration, where the old host
  has left, still continues the stream. An expected arrival now stays
  electable for `BALANCE.floorArrivalGraceMs` (30 s, up from 12 s) while
  connected, so a Stay frees the floor after that. The signal is
  `FloorSyncService.hostId`.
  *Changed (2027-01-01):* the late host no longer wins by its id. The floor
  that went further stays (doc 10 §2), so a follower who arrives late takes
  the launcher's floor first and hosts it after. The handover above is how
  either of them takes the other's (`party-older-floor.spec.ts`).
- **Ticket 4 (A):** in a party run, the spawner excludes a **deterministic**
  set, every entrant's `assignSpawnTiles` tile, instead of "whatever my grid
  holds". Every client then skips the same tiles, assigns the same ids and
  draws the same stream. Solo stays byte-identical.
- **Ticket 5 (C, D, and the hash):** `EnemyLiveState` carries species, level
  and shiny, and the hash mixes them. The snapshot and the reconciler heal the
  scene roster on non-hosts: spawn an id the state has, remove a local enemy
  it lacks, re-species a mismatch. A copied reinforcement that cannot take its
  tile takes the nearest free one, and a boss wave is announced only if the
  host placed it. **Mixed-build note:** mixing species into the hash changes
  the bytes on every co-op floor. A party on two builds will pull a snapshot
  every 5 s until both reload. That is harmless, and it is how the hash has
  always behaved across a protocol change.
  *Landed (2026-09-30):* `EnemyLiveState` carries `species`, `level` (the
  spawn level) and `shiny`, and `parse.ts` requires all three ('' and 0 are
  the "not known yet" pair an event can mint for an id this client never
  seeded). `planEnemyRosterRepair` (`enemy-roster.ts`) is the pure plan. The
  scene applies it on every adopted snapshot (`onEnemiesAdopted`, both
  adoption paths) and on the reconcile tick. It spawns first and removes
  last, so a boss floor is never empty between the two, and it waits for a
  boss intro to finish. Level is not compared, because a Joy Seed moves one
  screen's copy without an event. Our own kills count as defeated until the
  host orders them. `TurnEngine.addReplicatedEnemy` puts a copy on the
  nearest free tile when its own tile is held, and `replaceEnemy`
  re-species a body without running the annihilation check. A failed
  sprite load is retried after `BALANCE.enemyBodyRetryMs`.
  *Fixed (2026-12-24):* the plan skips an enemy the shared roster has at 0 HP.
  The scene lists only the living, so that body read as missing and was built
  again on every tick until its defeat arrived. The defeat took one of them
  down and the others stood on every later floor
  (`floor-leftover-figures.spec.ts`).
  *Fixed (2026-12-24):* a foe linked to a guest by Destiny Bond, and felled
  by the recoil or crash the guest took, is reported. The host named only the
  bodies the strike itself hit, so the foe stayed at 0 HP in the shared roster
  with no defeat. Its share is a hit of its own on `strikeResolved` now, and
  the KO's roster is empty, as in solo (`coop-destiny-bond.spec.ts`).

### §3.1 "It said they were waiting on me, but my buttons did nothing"

Owner report, 2026-09-30, live co-op: the leader engaged an enemy the friend
could not see; the friend walked past and engaged; the friend's screen said
the round was waiting on the leader, and the leader's input did nothing.
The enemy nobody else could see is cause A or B above. The softlock is what
cause B does to the leader's TURN, and it is reproduced two-client in
`floor-sync.service.spec.ts` ("the player whose turn it is can act after
adopting a floor").

"Host" in the report is the leader, who launched the run; the friend had
the lower id and was the rightful floor host (§10). The leader hosted
alone while the friend read the Follow prompt, and fought: the rounds
advanced on the leader's stream. The friend then built the floor on its
own stream from round 0 and played on it. On presence the leader handed
over and adopted the friend's floor at the friend's round.

- **Before #539 (the build the owner played).** The leader's intents kept
  the numbers of the stream it had been hosting. The friend buffered them
  "ahead" forever and never acknowledged them (`intent-seen.ts`), so the
  leader's `pendingSpends` never cleared. The turn gate
  (`me.spent + this.pendingSpends.length < me.allowance`,
  `floor-sync.service.ts:2924`) stayed shut: the buttons did nothing. The
  friend never applied the leader's action and kept showing "waiting on"
  the leader. #539 renumbers the outbox on the handover.
- **On HEAD after #539: the same handover still killed the turn, one layer
  down.** Nothing re-anchored the leader's turn engine. `lastProcessedRound`
  (`turn-engine.ts:366`) is written only where a world tick finishes
  (`:1374`), so it still held the leader's own round count. When the
  friend's round had passed it, the friend's next `roundAdvanced` failed
  the gap check (`:414`). `halt()` then locked the input for the rest of the
  floor (`:1531`), and the scene's rethrow desynced floor-sync. A cold join
  onto a floor past round 0 hit the same gap on the host's first round. A
  handover to a host BEHIND us instead resolved its next rounds as already
  done and silently skipped their world ticks.

**Fix (landed 2026-09-30).** Every whole-floor adoption reports its round
(`FloorSyncService.onRoundRebased`, `floor-sync.service.ts:506`). The scene
re-anchors the engine (`TurnEngine.rebaseExternalRound`,
`dungeon.scene.ts:3510`), once more when it wires the hooks, from wherever
the floor already is. With the rebase removed, both repro specs fail with
"World round gap".

**Safety net.** No player's turn can now hold a co-op round past 25s (15s
until 2026-10-05). Each
waited-on player has a clock (`BALANCE.coopTurnTimeoutMs`), and at expiry
the host waits out the rest of their allowance as ordered
`peerWaited { timedOut }` events. A clock shows over the sprite after 5s,
and the sidebar gives the seconds left. Solo, and any floor with one player
standing, runs no clock (doc 10 §3 item 2).

One limit remains. The host acts on a clock only between its own replay
effects (`isCatchingUp`). A host whose own scene effect never settles
therefore times nobody out, and the clock checks again every second. A guest
whose effect hangs is covered, because the host skips that guest's turn and
the party goes on.

### §3.2 "I can't move my character": a guest that fell behind for good

Player report, 2026-12-22 (build 2026.12.22+51242ad): a guest on Tiny Woods
floor 1, on a healthy 50 ms link, could not move. It had applied event #388
while the host had sent #480, and it applied one round every 2.0 s (#7558).
Ticket #7363 (build 2026.12.19) is the same on Mt. Thunder floor 4, 542
entries behind, and it had no rejoin and no desync: a sped-up guest that fell
behind in ordinary play.

**Cause.** 2.0 s is `awaitAnimation`'s bound (`ANIMATION_BOUND_MS`), spent once
in every world tick. A tick calls `PlayerEntityAdapter.executeAction`, which
waits for whatever animation the last prompt armed, and that was disarmed only
when the animation ended or a new prompt opened. An animation that never
reports its end (something replaced it on the sprite) therefore stayed armed,
and with world rounds queued the loop runs them without opening a prompt. So
each round waited the whole bound on the same lost animation, the host played
faster than that, and the backlog, which holds the turn gate shut
(`isCatchingUp`), only grew. The report cannot say which animation was lost.
The tab was not hidden and the loop was not parked: a round also waits for an
animation frame, and the rounds kept finishing.

**Fix, two parts.**

- **An armed animation is waited on once.** `executeAction` takes it before it
  waits, so a lost one costs one bound and not one a round.
- **A guest far behind waits for no animation.** With
  `BALANCE.coopReplayFarBehindRounds` of the host's rounds queued
  (`FloorSyncService.isFarBehind`, read by the engine as `replayFarBehind`),
  `awaitAnimation` returns at once, a replayed attack skips its hit delay, and
  a replayed step stands the body on its tile (`warpTo`) instead of queueing a
  walk. The ticks, their order and their outcomes are the same, and nothing on
  the wire changed. The last rounds of the backlog animate again.

A replayed enemy attack's walk and damage flash, which had no bound at all, now
go through `awaitAnimation` too. `coop-catch-up.spec.ts` covers both reports
with animations that never end: 18 rounds missed on a dropped link, and a
sped-up guest on a link that never drops.

**A lost animation, named** (player report 2026-12-23, same build, #7664:
"after defeating a pokemon using trailblaze my pokemon freezes"). A move that
raises its user's Speed lands the raise at its own hit frame, and
`DungeonPlayer.playSpeedUpAnim` played the `Double` pose there, over the swing.
The pose could not end the swing either: it runs 600 ms, and the method idles
over it at 500. So every such cast lost its swing, solo or in a party: one 2 s
stall solo, and on that build one more for every round queued behind it. A
guest whose fight had just ended, with the host playing on, never got its turn
back. The pose is now never played over a swing, nor idled over one that
started during it, as the hurt pose already was. `self-boost-swing.spec.ts`
casts every damaging move that changes its user's stats through the real body,
adapter and turn loop.

## §4 Chat "T" does nothing for the non-host

- The widget renders only while `chat.chatEnabled()`
  (`chat-widget.component.ts:1254-1259`), and the key handler returns at once
  without it (`onDocumentKeydown`, `:1607-1608`: `if (!this.visible() || …)
  return;`).
- `chatEnabled` is the Charter's `chat` row (`chat.service.ts:143` →
  `FeatureGateService.remembered().chat`). It is evaluated against **this
  save**: `act1.guild-induction`, or Bronze rank (`town-features.ts:96-103`).
- Receive is gated the same way (`chat.service.ts:442`), and
  `chat.service.spec.ts:654-679` pins that a forgotten row sends and receives
  nothing, **even in a party**.
- The Play Together station has no gate (`hub-world.scene.ts:590-592`).

So a friend on a newer save who has not been inducted can join a party,
follow into a dungeon, and have no chat at all: no pill, no "T", no incoming
lines. The owner's save is older, so it works on their side. The player who
joined someone else's party is the one called "the non-host" (in town there
is no host, §5). The code offers no other explanation that differs by role.

The one other role-dependent path was in the dungeon only. `visible()` is also
false while `store.cutsceneActive()`, which then ORed
`SharedCutsceneService.blocking()` (`dungeon.scene.ts:538-549`). A peer whose
barrier never released would lose chat for the floor. No evidence ties that to
this report. (Since #583 boss cutscenes play locally, and the barrier and
its service are gone; `cutsceneActive` is this client's own scene only.)

**Behavior (decided, ticket 1):** being in a party opens chat.
`chatEnabled` is `remembered.chat || session.isActive()`. A player who joined
a party is there to play with people, and the Charter row exists to pace a
solo player's town, not to mute a teammate. Solo and a world with no party
stay behind the Charter exactly as today. The alternative was to keep the gate
and explain it on "T". It was rejected because it leaves the reported case
broken, with a message about story progress in the middle of a co-op run.

## §5 Observability: a multiplayer event log, the host and the ping

**What exists.**

- `mplog` (`mp-debug.ts`) prints `[MPSync:tag]` to the console behind
  `?debug` and stores nothing.
- The dungeon party rail has a per-peer ping chip
  (`party-sidebar.component.ts:212-216`).
- The Party Status dialog shows HP and RTT per member and has "Copy
  connection report" (`party-status-dialog.component.ts:411-433`,
  `party-connection-report.ts`). That report **includes team names and
  species**, so it is not anonymous.
- `connectionDiagnostics()` (`party-session.service.ts:2272-2315`) gives the
  ICE route, `iceRttMs` and ping spread.
- RTT: a targeted `rttProbe` every 5 s (`BALANCE.partyPingProbeMs`), and the
  reply handler (`party-session.service.ts:967-980`) keeps the last 12
  samples.
- There is no ring buffer, and no host concept outside `FloorSyncService`
  (`isHosting()`, `currentHostId()`, both plain methods).

**The log (ticket 8).**

- A pure bounded ring buffer (`shared/lib/net/mp-event-log.ts`) owned
  by a root `MpEventLogService`, with a capacity of `BALANCE.mpEventLogCap`
  (512).
- Entries: `{ t (ms since the session began), room: 'party' | 'world', dir:
  'send' | 'recv' | 'sys', kind, seq?, bytes?, peer? (alias), detail? }`.
- **Hook points:**
  - Party-room send and receive: one place, the `admittedOnly` Proxy
    (`party-session.service.ts:1466-1477`). Every party action is made
    through the local `makeAction` (`:900-901`). Add a `get` trap for `send`
    beside today's `set` trap for `onMessage`. The channel name is the kind
    (action names are ≤ 12 bytes).
  - Room join and leave (`:1265`, `:1281`), RTT samples (`:974-979`).
  - World room: the `joinWorld` actions (`:1506-1510`, which do NOT go through
    `admittedOnly`), `worldStatusChanged` (`:1655-1681`) and the relay's own
    RTT (`WorldRoom.ping`, today unused).
  - Floor sync, without editing `floor-sync.service.ts`: its `mplog` calls
    ('resync', 'host', …) also append a `sys` entry, and the service watches
    the `desync` and recovering signals and ticket 3's host signal.
- **No PII, no chat text:**
  - Peer ids become per-session aliases (`P1`, `P2`, … in order of first
    sight). Names, share codes, relay URLs and IPs are never recorded.
  - For the `chat` action only `k` (the kind) is kept: never `t` (free text)
    and never `p` (the phrase or emote id).
  - Payloads are never stored. `seq` is read only from the known floor/table
    envelope fields, and `bytes` is the JSON length.
  - A spec feeds the log a chat payload carrying a sentinel string and
    asserts the string appears nowhere in the serialized log.
- Exposed as `__pmdTestApi.mpLog()` for e2e and probes.

*Landed (2026-09-30):* `mp-event-log.ts` (the ring, `PeerAliases`,
`payloadFacts`, `mplogDetail`) and `MpEventLogService`. Choices the plan
left open:
- Our own ids (party `selfId`, world `welcome` id) log as `me`, not a `P`
  number, so "the host is me" reads directly.
- An `mplog` line keeps its string and number arguments only; object
  arguments (intents, event bodies) are payloads and are dropped. After the
  aliases are applied, anything shaped like a share code becomes `[code]` and
  any unaliased 16+ character id becomes `[id]` (party-rejoin's lines name
  the code).
- The relay RTT is logged against `relay`, not a peer alias, because the
  world has one link. It is sampled when a `peers` frame seats someone,
  which is when `WorldRoom.ping` has a fresh round trip.
- `summary()` covers what the log knows: counts, evictions, per-link RTT
  median and jitter (last 12 samples, kept outside the ring so eviction
  cannot erase them), the current host alias, and host-change, desync and
  recovery counts. Party size, floor and ICE route stay with their own
  services, and ticket 10 reads them there.
- Floor sync is watched through a root effect that resolves
  `FloorSyncService` lazily. That breaks the DI cycle floor sync → party
  session → log.

**The host and ping (ticket 9).**

- **The crown goes on the floor host** (`FloorSyncService`'s host signal) in
  the dungeon rail row and the Party Status row, with a spoken "host" label.
- **In town nothing is crowned, on purpose:** the town has no host (a full
  mesh). Crowning the party's creator would teach players the wrong model,
  the one this report already reasons from. The Party Status note line says
  what the host is: the teammate whose game referees this floor.
- **A `poor` connection state:** a measured RTT ≥ `BALANCE.partyPingPoorMs`
  (300) reads as poor. `deriveConnection` (`party-status.ts:52-70`) gains the
  state and the chip gets `--pmd-warn`. It is a word, not a color alone (WCAG
  1.4.1).

*Landed (2026-09-30):* `PartyStatusRow.isHost` (`buildPartyStatusRows`'s
`floorHostId`), `poor` in `deriveConnection`, and the crown in both places.
Choices the plan left open:
- `poor` needs a FRESH answer. An old slow answer reads as `stale` first,
  because "no recent reply" is the worse news, and a closed link is
  `disconnected` however slow it was.
- A departed row is never crowned, even while `hostId` still names it for
  the moment before migration: a peer that has gone cannot referee.
- The rail lists teammates only, so when WE host it shows one extra line,
  "👑 You host this floor". Without it a host player would see no crown at
  all and could read that as "there is no host".
- In the rail the crown is a `role="img"` with the "Floor host" label, like
  the danger chip. In Party Status it is the visible word "Host" inside the
  member's heading, so it is spoken with the name.
- The host note is its own line under the ping note, shown only on a floor.
  In town there is no host to explain.

## §6 In-game issue report

**Where it goes: Sentry User Feedback, not api-time.**

| | Sentry `captureFeedback` | api-time endpoint |
|---|---|---|
| Backend work | none. `CrashReportService` already loads the project's Loader Script lazily (`crash-report.service.ts:171-209`) | a new entity + migration, a controller, an operator flow to read reports |
| Quota | User Feedback is its own category, separate from the errors quota the crash reporter uses; the log rides as an attachment | none, but it is the owner's own storage and UI to build |
| Privacy | `sendDefaultPii: false` already, no `setUser` (CLAUDE.md) | same rules, restated on a new surface |
| Reading it | Sentry's Feedback inbox, grouped by release | nothing exists yet |
| Weak spot | ad blockers block the loader → fall back to today's copy-to-clipboard | api-time downtime |

**Recommended: Sentry.** It is also the tool that already holds the crash
reports from the same build, so a report and the errors around it share a
release.

**The report (ticket 10).**

- **Entry points:**
  - "Experiencing issues? Send a report" in the Options dialog
    (`settings-dialog.component.ts`, between the build line and Done).
    The Options dialog is reachable from the town menu, the dungeon ground
    menu and the title, so every scene has the entry.
  - The same button beside "Copy connection report" in the Party Status
    dialog. _Removed on 2026-12-17 (#6942), with the copy itself: see the
    entry points as of that day at the end of this section._
- **Contents:** one dialog (`PmdDialogFrameComponent`) with:
  - a labeled textarea (≤ 1000 characters) and a line saying what is sent;
  - the latest log (ticket 8) as a JSON attachment;
  - `BuildVersionService.version()`;
  - an anonymized summary: party size, in world or not, the floor, whether
    you are host, per-alias RTT median/jitter, ICE route kind, and recent
    desync/recovery counts. This is a new builder: the existing report carries
    names and cannot be reused.
- **Sending:** `Sentry.captureFeedback({ message }, { attachments })`, with no
  name and no email. `SentryLike` gains the method.
- **Before relying on the send:** the ticket verifies that the live loader
  bundle exposes `captureFeedback` (SDK ≥ 8), and feature-detects it at
  runtime. Without it, or with the loader blocked, the dialog says so and
  offers the copy fallback. It never says "sent" when nothing was.
- In dev and e2e (`sentryLoaderUrl`, since 2026-10-06 `sentryDsn`, empty) the send logs to the console, like
  `captureMessage` does today.

*Landed (2026-09-30):* `issue-report.ts` (the summary, tags, attachments,
copy text), `IssueReportService`, `IssueReportDialogComponent`, and
`CrashReportService.captureFeedback`. The live loader was checked that day:
it serves `@sentry/browser` 10.75.3 (`bundle.tracing.replay.min.js`), which
has `captureFeedback`, hint attachments and the client's `afterSendEvent`
hook. No project setting needs to change. Choices the plan left open:
- **"Sent" means Sentry answered the upload with a 2xx.** That status is
  read off `afterSendEvent` for this event's id. Handing the event to the SDK
  is not enough. A loader that errors, a bundle that never runs, a non-2xx
  answer or `BALANCE.issueReportSendTimeoutMs` (20 s) all read `blocked`. A
  bundle that turns up after the timeout sends nothing. An SDK without
  `captureFeedback` or `getClient().on`, or an empty loader URL, reads
  `unavailable`.
- **The loader's stub has no `captureFeedback`.** Its stub methods are init,
  capture*, withScope and showReportDialog. So the send waits on the stub's
  `onLoad` for the real bundle.
- **The message is optional.** A pad cannot type, and the log alone is still
  a report. Sentry receives a fixed English placeholder for an empty
  message.
- **The attachments are `issue-summary.json` and `mp-event-log.json`.** The
  tags are `build`, `party.size`, `in_world`, `location`, `floor.host` and
  `desyncs`.
- **Blocked offers Try again beside Copy report.** Unavailable offers only
  Copy.
- ~~Over the 3D café, the dialog opens as a full-view panel.~~ Gone with
  the 3D café (2026-10-07, doc 45 §18): the dialog is always a CDK dialog.

*Changed (2026-10-06): reports are first-party.* The owner's playtest that
day answered "An ad blocker or the network may have stopped it" on a
healthy network, and the project had no issues at all in 14 days. The
Loader Script came from js.sentry-cdn.com and uploaded to
`*.ingest.sentry.io`, and every common block list carries both. So:
- **The SDK is bundled.** `@sentry/browser` is a dependency. Its lazy chunk
  (`crash-report/sentry-sdk.ts`, six named re-exports, about 30 KB gzip) is
  fetched from the game's own origin on the first report.
  `CrashReportService` calls `init` itself. `environment.sentryLoaderUrl` is
  gone. The project's public DSN is now `environment.sentryDsn`.
- **Uploads go through a tunnel.** Sentry's `tunnel` option is
  `environment.sentryTunnel`, which is `/api/pmd/issues` in prod. That is
  an api-time endpoint, behind the same `/api` proxy as every other call.
  It forwards an envelope only when the envelope's DSN names this one
  project. It also caps the body size and rate-limits per client. It is
  api-time's own ticket, and until it is deployed every send through the
  tunnel fails and reads `blocked`.
- **The outcomes are unchanged.** The tunnel passes back Sentry's own
  status, so `sent` is still a 2xx from Sentry. A chunk that cannot be
  fetched, a refused upload (413, 429, 5xx) or a timeout reads `blocked`.
  No DSN reads `unavailable`. The copy fallback is untouched.

*Changed (2026-12-17, #6942): what a report carries now.* Since #6342 the
one report dialog ("Report a bug", `IssueReportDialogComponent`) files with
api-time (`POST /pmd/reports/bug`, `BugReportService`), and Sentry's
feedback inbox is only its fallback. That rework sent no connection data,
and `IssueReportService` (which attached `issue-summary.json` and
`mp-event-log.json` to the Sentry send) was left unused; it is deleted, and
its no-message placeholder `ISSUE_REPORT_NO_MESSAGE` lives in
`bug-report.service.ts`. A report now carries:
- **`diagnostics.connection`**, pmd-contracts' `BugReportConnectionSchema`
  (pmd-shared #97). `IssueSummaryService.bugReportConnection` builds it:
  the anonymized summary above (`IssueSummaryService.summary()`, minus its
  build, which the report has), the floor's round state with every peer id
  swapped for its event-log alias (`aliasedRoundDiagnostics`, moved there
  from the Party Status dialog, whose copy went with its Copy connection
  report), and the newest 30 event-log entries, each `detail`
  scrubbed. `buildBugReportConnection` (`issue-report.ts`) is the mapper: it
  cuts every list to the contract's cap, checks every word against the
  contract's list and every alias against `BUG_REPORT_PEER_ALIAS`, and holds
  every number and time to the contract's range.
  `bug-report-connection.spec.ts` pins pmd-online's unions (`IceRoute`,
  `CandidateType`, `RelaySocketState`, the world states and reasons, and the
  rest) equal to the contract's word lists, and the `BALANCE` caps equal to
  its limits.
- **Null** for a session with no party (none now, no report tag held, no
  party traffic), no Zosma (not in it, no state change, no world traffic)
  and no recorded join attempt (`hadOnlineSession`).
- **Checked before it leaves.** `BugReportService` parses the section with
  the contract's schema. A section api-time would refuse is dropped and
  reported (`bug-report-connection`) rather than costing the whole report a
  400.
- **The preview says it.** `prepare` awaits the section (the party's links
  are read for their ICE routes), so it is async, and the dialog shows its
  rows once it answers. "What gets sent" gains a Connection row: party size,
  the worst route and the join attempts recorded, or "No online connection
  this session". The rows are built from the request itself, and Send
  prepares again and shows that report before filing it, so the preview
  never says less than what is sent. The privacy line names the connection
  and says other players appear only as P1, P2 and so on.
- **The Sentry fallback** attaches `bug-report.json` and, as the old service
  did, `mp-event-log.json`.

*Changed (2026-12-17, #6942, owner-approved layout): the entry points.*
With the connection diagnostics in every report, the party status screen
stopped being a way to report. Its footer's Report a bug, the Report a bug
beside its degraded-link hint (the hint line stays), its Copy connection
report (`party-connection-report.ts`, gone with its spec) and its
diagnostics view's Copy diagnostics (`formatAttemptExport`, gone) were
removed, and the screen is called Connection (doc 59 §3.2). The
diagnostics view went too, not just its Copy button (2026-12-17, #6979):
without Copy it was a read-only history of join attempts with a Refresh
button, and this report attaches the same attempts
(`IssueSummaryService.bugReportConnection`). Play Together's Connection
diagnostics button, which opened the screen onto that view, went with it.
The screen keeps the live party: members, ping, the weak-link hint. A
report is opened from:
- the town menu's Zosma & Reports page, whose rows are Zosma and Report a
  bug (`hub-menu.component.ts`; the Connection row went on 2026-12-17,
  #6979, and in a build with no world the main row is Report a bug
  itself, doc 59 §3.2);
- the dungeon ground menu's Report a bug row;
- the Options dialog (Settings → Help), from the town, a floor or the title;
- the main menu;
- the report shortcut anywhere (F8 or the pad's SELECT by default,
  `issue-report-input.service.ts`).

## §7 Zosma shares the layer

The world room is a different transport (WebSocket through `apps/pmd-world`)
behind the same service. Ticket 8 hooks it at the service layer (§5), so one
log interleaves `room: 'world'` and `room: 'party'` entries on one clock. That
is what a report about "we partied up in Zosma and then …" needs. The relay
never sees the log, and nothing in this plan changes the wire or
`apps/pmd-world`.

## §8 Names shared by parallel children

| Name | Owner ticket | Read by |
|---|---|---|
| `FloorSyncService.hostId` (a `Signal<string \| null>`) | 3 | 8, 9 |
| `MpEventLogService` (`features/multiplayer/services/mp-event-log.service.ts`): `entries()`, `snapshot()` → `MpLogEntry[]`, `summary()` | 8 | 10 |
| `BALANCE.mpEventLogCap` (512), `BALANCE.partyPingPoorMs` (300) | 8 (adds both, so 9 needs no `balance.config.ts` edit) | 8, 9 |
| `EnemyLiveState.species / level / shiny` | 5 | 5 |
| `DungeonRunService.partyRun()` (latched at run start) | 2 | 2, 4 |

## §9 Tickets

| # | Deliverable | Depends on | Runs beside |
|---|---|---|---|
| 1 | Chat opens for everyone in a party | — | everything |
| 2 | Co-op floors hold no local-only ally (latched party run, recruits stay off the floor) | — | 1, 3, 8 |
| 3 | The floor host handover converges; host id as a signal | — | 1, 2 |
| 4 | Deterministic opening roster in a party run | 2 | 1, 8 |
| 5 | Enemies heal from shared state: species in `EnemyLiveState` + hash, scene reconcile, snapshot, reinforcement placement | 4 (and after 3 on `floor-sync.service.ts`) | 1, 8–10 |
| 6 | Latency: wake on the turn gate, send the attack at its hit frame, attack-before-damage on the wire, the host's damage at its hit frame | 5 | 8–10 |
| 7 | One VFX timeline on every screen, sounds, teammate particle preload | 6 | 8–10 |
| 8 | Multiplayer event log (party + world + floor), `__pmdTestApi.mpLog()` | 3 | 2, 4–7 |
| 9 | Host crown and `poor` ping state | 8 | 4–7 |
| 10 | "Experiencing issues? Send a report" via Sentry User Feedback | 8 | 4–7 (queues with 9 on the i18n packs and the Party Status dialog) |

Tickets 2, 4, 5, 6 and 7 all edit `dungeon.scene.ts`, and 3, 5 and 6 edit
`floor-sync.service.ts`. That chain is serial by construction, and its order
is the owner's: the bugs first (2 → 4 → 5), then latency (6 → 7).
Observability (8 → 9, 10) runs beside it from the moment ticket 3 lands.
Ticket 1 runs from the start.

## §10 Found here, not in the request

- The ping display the owner asked for half-exists (§5). The ticket that
  follows is a crown and a `poor` state, not a new screen.
- "Host" is the lowest random peer id per floor (`host-election.ts:21-23`).
  Who made the party or launched the run does not decide it, and the town has
  no host. The owner's host/launcher hypothesis is right for cause B only.
- A co-op recruit is a local-only ally (§3 E).
- `floor-sync.service.spec.ts:689-713` pins an attack-before-damage wire
  order the client never produces (§1).
- Doc 10 §2.1's "deterministic by construction" roster and the comment at
  `dungeon.scene.ts:6994` are both untrue today (§3).
- Doc 39 §2.4's 250 ms ack coalescing was never built. Nothing here needs it.
- The api-time submodule is empty in planning worktrees. It was not needed,
  because the report goes to Sentry.

## §11 Open items

- #537 #538 #539 #540 #544 #551 #553 #541 #543 #545 done: §9's ten tickets
  (1 to 10, in that order) landed on 2026-09-29/30; the *Landed* notes
  above record what each settled. The report's entry points and contents
  changed since (#6942, #6979, §6).
- none (a known limit the doc records, with no fix proposed) §3.1's last
  paragraph: the host runs the co-op turn clock only between its own replay
  effects, so a host whose own scene effect never settles times nobody out.
- none (owned by doc 39 §2.4, and nothing here needs it) §10's 250 ms ack
  coalescing, never built.
