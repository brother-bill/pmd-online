# 10 — Multiplayer (Trystero + RxDB)

<!-- doc-followups-baseline: 1 -->

_Provenance: written by the owner (2026-07-05, `ade57a0`); §2.1, §2.2 and the
2026-07 reconciliations were added by automated jobs against shipped code._

> **Reconciled 2026-09-21** (audit (`records/audit/2026-09-21-docs-passthrough.md`)).
> §1 and §3 are the ORIGINAL 2026-07 plan and are **superseded by §2.1 rule
> 4b** — combat is danger-scoped and derived, not a room lock with
> `combatStart`/`combatEnd` events. §4's peer-drop and §5's revive text now
> match the code. Read §2.1/§2.2 before §1/§3.

**Decided stack:** [Trystero](https://github.com/dmotz/trystero) for
serverless WebRTC rooms (signaling over public BitTorrent/Nostr/MQTT
infrastructure — **no backend in the live session loop**), RxDB (already
installed) for local persistence. There IS a backend for durable
cross-player state and it has grown well past rescue jobs — api-time now
carries save snapshots, the daily board, the Guild Register,
the Post Vault market and parcels, raid claims and home layouts (doc 09,
doc 24, doc 28). "No server" in this document always means "no server in
THIS loop", never "no server exists".

Shipped since this doc was written: party create/join, presence, shared-seed
floor sync, the floor-host protocol, host migration, desync resync and
reload-rejoin (#224). See the definition of done at the bottom.

## §1 Model: same dungeon, independent turns, room-scoped combat lock

> **Superseded by §2.1 rule 4b (2026-07-15).** The shipped model is
> **danger-scoped**, not room-scoped: what gates a round is being within
> `DANGER_RANGE_TILES` (5) of an enemy in SHARED state, or having spent an
> action — not sharing a room index. Combat mode is derived on every client
> from that, never stored and never announced. The text below is kept
> because it is the origin of the design, not because it describes the code.

The spec, restated precisely:

- Players in the same **dungeon session** share seed + floor layouts. Each
  player moves on their own turn clock while exploring — no global lockstep.
- **Combat lock is room-scoped:** when a player comes into contact with
  enemies (enemy in range/aggro within the same room), that room enters
  turn-based rotation: every player **in that room** and the room's enemies
  act in strict turn order, each waiting for the others.
- A player elsewhere on the floor keeps free-moving. If they walk into a
  locked room, they join its rotation at the end of the current round.
  Leaving the room (or combat ending) releases them back to free movement.

## §2 Architecture

### Determinism first (prerequisite, single-player refactor)
Everything hangs on identical simulation from identical inputs:
- One seeded PRNG stream per floor (`seedrandom`-style) used by generation
  (PIGO already takes a seed), spawns, damage variance, crits, status rolls,
  recruit rolls. Audit for stray `Math.random()` and route all rolls through
  a `Rng` service keyed by floor seed + a named stream.
- This also gives us same-seed rescue runs (doc 05 §4) and golden tests
  (doc 11) for free — do it in M2, long before MP.

### Authority: floor-host arbitration
Pure lockstep across WebRTC flakiness is miserable; instead:
- Each **floor** has a host (deterministic election: lowest peerId on that
  floor). The host's sim is authoritative for shared state on that floor:
  enemy spawns/AI turns, item pickups (first-claim), room combat order.
- Non-host players send **intents** (`move`, `attack`, `useItem`, …); host
  validates against its state, broadcasts ordered **events**; everyone
  (including host) applies events identically. Free-roam movement outside
  locked rooms is optimistic (broadcast + host echo) since collisions there
  are rare and correctable. Intents are **per-sender sequenced and
  acknowledged**: the host publishes "seen peer P through seq N" as an
  ordered event, so the upstream hop is as reliable as the downstream one
  and a lost intent is resent rather than lost forever (doc 39).
- Host migration on disconnect: next peerId takes over from the last synced
  event sequence number; new arrivals request a floor-state snapshot. The
  intent watermark migrates as **shared state**, so the new host inherits
  dedupe from its own reduced state with no handshake — and a survivor who
  is AHEAD of the new host (the old one's last events reached only them)
  takes the new host's floor whole, as in a handover, and renumbers the
  intents whose effects were lost (doc 39 §2.6; 2026-12-29).
- **After a dropped link the floor that went further stays** (2027-01-01).
  Each side may have played on alone, so there are two copies when the link
  is back. The newer one is the one with more ordered events, the rule by
  which a snapshot older than our floor is refused. Whoever holds the older
  copy takes the other whole, as in a handover, and is out of the election
  until the host has ordered an intent of theirs (the cold joiner's bench,
  doc 52 §3.3). Then the lowest id hosts again, on the newer floor. A tie is
  the lower id's. Each host's state hash tells the other how far it has got,
  so nothing new is sent. With a teammate on a build from before this, the
  lower id's floor wins after `floorSnapshotRequestHoldMs`, as it did. Not in
  a bout, where a lost link is a forfeit.
  - **The same for a friend who reaches the floor late, for the first time**
    (2027-01-01). They built it afresh from the run's seed, so the launcher
    keeps hosting until it hears of a floor that went further, and the friend
    takes the launcher's. Until they say anything they are still building it.
  - **The same with three or more, when only some links went** (2027-01-01).
    A player who follows a host keeps to that host's floor, whoever else is
    back, until the host itself stands aside (it asks for a snapshot). Then
    they go where it goes, as in a handover, with their intents renumbered.
    A host that is asked for a snapshot drops the intents it holds of the
    asker's past a hole: they may be numbered for the floor being left.
- **A desync that need not stop the floor does not** (2026-12-29). A history
  the host cannot serve, or a snapshot at our own seq with another round,
  is healed by taking the host's floor while the floor stands; only a host
  that does not answer closes it. Either way the cause (a closed word,
  `lib/floor-desync.ts`), the floor and round, and how its resync ended go on
  the breadcrumb, the event log and the co-op report.
- **A detour room shares its floor's number.** Intents, events and snapshots
  say which part of the number they come from (`FloorPlaceField`), so the
  floor being left never lands in the room. An older build ignores the field.

### §2.1 Authority buckets — the checklist for EVERY new mechanic

Every piece of game state a second player can observe MUST be assigned one
of three buckets **at design time**. Each 2026-07 desync bug (split-brain
enemy positions, per-screen damage rolls, phantom rounds, mismatched trap
reveals) traces back to state that silently sat in the wrong bucket.

| Bucket | Who writes | How it syncs | Examples |
|---|---|---|---|
| **1. Deterministic by construction** | nobody at runtime | derived from the run/floor seed; identical everywhere by math | dungeon layout, item spawns, trap identities (hash of floor salt + tile), the initial enemy roster *by intent* (see below) |
| **2. Owner-authoritative** | exactly one client | presence broadcast (100ms in dungeon); everyone else renders it | your own position/HP/belly/inventory/statuses/stat stages (`st`/`stg` presence fields) |
| **3. Contested / shared** | two or more parties | intent → floor-host validation → ordered seq events → pure reducer | enemy AI + combat outcomes (`enemyActed.hits`), enemy HP/effects, round & action spends, item claims, kills, revives, **trap reveals/springs/smashes** (`traps` + `trapReports`, 2026-09-22 — the "mismatched trap reveals" above was exactly this state sitting in no bucket at all), **intent delivery watermarks** (`intentSeen`) |

Decision rules (apply in order):

1. **"Can two clients disagree about this, and does it matter?"** If yes →
   bucket 3. If they can't disagree because only one client ever writes it
   → bucket 2. If it's computable from the seed → bucket 1.
2. **Never feed local RNG into anything another screen can observe.**
   Either the roll derives from the seed (bucket 1, and only during
   deterministic phases like floor build) or ONE client rolls it and
   broadcasts the outcome (bucket 3). Client RNG streams diverge the
   moment any client rolls something the others don't.
3. **The floor host resolves every roll on a shared target, and the
   numbers cross the wire as ONE outcome, never re-derived** (doc 55 §4.1,
   the owner's rule, 2026-10-05). Enemy attacks: host resolves, `hits[]`
   carries damage/crit/status/stages. Player attacks: the attacker sends an
   ACTION at decision time — a `strike` with what, which way, and the body
   it strikes with (`CombatSheet`) — and the floor host resolves damage,
   crit, effectiveness, accuracy, status, stages and KO on its own seeded
   sub-stream, against its own copies. It broadcasts one ordered
   `strikeResolved` (+ an `enemyDefeated` per KO) — for its own strikes
   too — that every screen renders identically, the host and the attacker
   included: the number is the hit's damage, never an HP delta. The attacker predicts only its swing and the particles along the
   tiles the move reaches; the number, sound, blink, log, faint and its
   own self effects wait for the event (`strikeRefused`, or no answer in
   `BALANCE.strikeOutcomeTimeoutMs`, ends the swing with
   `dungeon.log.party.strike-lost`). What the action does to the
   attacker's own body is still the owner's to APPLY (bucket 2), from the
   event; PP, belly and bag are spent at decision time. Nobody else rolls,
   and a non-host takes the host's enemy HP and alive state over its own
   copies on the reconcile tick. Two exceptions, both temporary or
   deliberate: a floor whose state has no `combat: 'host'` (an older host)
   keeps the old rule — attacker resolves, reports absolute `damageEnemy` /
   `enemyEffect` / `defeatEnemy` — and a spar (doc 25) is
   owner-authoritative by design. Thrown items go through the host too
   since doc 55 ticket 8 (corrected 2026-10-12: this line said they still
   reported the old way; doc 55 §4.8 "As built"): a throw whose flight
   reaches a host-owned body leaves the bag at decision time and is sent as
   `throwItem` (`ItemUseHandler.throwViaHost`, `item-use-handler.ts:661`;
   `FloorSyncService.submitThrow`, `floor-sync.service.ts:1797`), the host
   resolves it (`FloorHost.throwItem`, `floor-host.ts:1001` →
   `resolvePartyThrow`, `party-strike-resolver.ts:408`) and orders one
   `itemUsed`. A throw that reaches nothing the host owns (a miss, a catch,
   a body) stays the thrower's.
4. **Anything that spends a turn must spend it on the wire.** Every
   action intent (move/attack/wait/throwItem; item use mirrors as wait)
   spends round allowance in the shared reducer — a mechanic that costs a
   turn locally but not in the protocol desyncs round accounting. Two
   exceptions, both deliberate: over-allowance MOVES are accepted as free
   repositions (traps/warp orbs/knockback — position honesty beats turn
   accounting), and out-of-combat steps are free entirely (danger-scoped
   rounds, below).
4b. **Rounds are danger-scoped (2026-07-15).** Only ENGAGED players gate
   a round: anyone within `DANGER_RANGE_TILES` of an enemy per SHARED
   state, plus anyone who spent an action (attacking engages you from any
   range — stops ranged-attack spam). Everyone else moves freely; with
   nobody engaged the world ticks after ~one free step per player so
   enemies keep wandering. Combat mode is DERIVED, never stored — it ends
   on every screen the instant the last in-range enemy dies (the "party
   stuck in turn-based after clearing the room" bug was the old
   everyone-always-gates rule). The danger radius is 5 but a move reaches
   up to 10, so an enemy SNIPING from 6–10 tiles engages its target too
   (2026-12-10, Discord #bugs, epic #84): `FloorSimState.rangedThreats`
   records, from the ordered `enemyActed`, the players an enemy attacked
   from beyond the radius and the round it did, and `peersInDanger`
   counts them for that round and the next (`RANGED_THREAT_ROUNDS`; the
   enemy's next shot comes in the phase that opens the next round, so a
   shorter hold let a teammate close that round first). Before it, the
   sniped player never gated a round, each teammate's action closed one
   alone, and the sniper fired once per player action instead of once per
   round. The entry lapses once the enemy stops firing, and goes with the
   enemy when it falls (`ranged-threat-round.spec.ts`).
5. **Bucket-1 state still needs to be REGISTERED in shared state** (e.g.
   seeded enemies in `state.enemies`) so hash checks and snapshot resync
   can repair a client that diverged anyway. Register WHAT it is, not only
   where: an enemy entry carries `species`, `level` (at spawn) and `shiny`
   next to its tile, and the hash mixes all three. Until 2026-09-30 it
   carried only the tile, so two clients with a different Pokémon under
   the same `enemy-7` hashed as one (doc 51 §3).

   The initial enemy roster is bucket 1 by intent and was not in practice.
   Each client spawns it from the seed, but a spawn that skips an occupied
   tile, a failed sprite load or a late floor host can split it (doc 51 §3
   A, B, D). Doc 51's tickets 3 and 4 remove the known causes. Rule 5 and
   the repair in rule 6 are what catch the next one.
6. **Every bucket needs a reconciler**, because bugs ship: teammates
   re-clamp from presence, your own player re-reports then rolls back
   (`moveRejected`, self-drift check), and the 5s state hash pulls a full
   snapshot on any mismatch. Enemies reconcile in two layers, and a
   snapshot that fixes only the reducer fixes nothing a player can see:
   - **Who** (`planEnemyRosterRepair`, `enemy-roster.ts`). On a non-host,
     on every adopted snapshot (`onEnemiesAdopted`) and on the reconcile
     tick, the scene spawns an enemy the shared roster names and it lacks,
     re-species one whose species or shininess disagrees, and removes a
     living one the roster lacks. Defeated ids, including our own kills
     that the host has not ordered yet, belong to the defeat path.
   - **Where.** Enemies snap to the reducer's tile and facing after two
     consecutive 100ms strikes. A copied body that cannot take the host's
     tile, because a real body holds it, stands on the nearest free one
     (`TurnEngine.addReplicatedEnemy`) and is walked onto the host's tile
     once it frees.
7. **A bucket-3 mechanic rides the sequenced intent channel and inherits
   its retry — it does NOT hand-roll a resend timer.** Doc 39 exists
   because three of them did (`claimItem`, `defeatEnemy`, `faint`, each
   with its own bespoke loop, each covering exactly one kind while every
   other intent stayed fire-and-forget). One outbox, one interval, one
   ack. If a new mechanic seems to need its own timer, what it actually
   needs is an entry in doc 39 §3's idempotence table.

### §2.2 EXP is the party's (owner report 2026-09-21)

A defeat used to pay one client: `awardExperience` walks the LOCAL party,
and in MP every human is the leader of their own, so a teammate's kill was
worth nothing to anybody else.

- **Who is paid: everyone who was IN that enemy's fight.** Involved means
  inside `DANGER_RANGE_TILES` of it at any point while it lived — the same
  radius as danger-scoped rounds (4b), because that radius IS the owner's
  definition ("in range to trigger turn based combat, even if the player
  didn't do anything"). Acting is not required; never coming near it pays
  nothing.
- **Bucket 3, host-authoritative.** `state.enemyParticipants` accumulates
  the roster per enemy from peer steps, enemy steps, reinforcements and
  revives. At the kill the HOST's copy is frozen onto the ordered
  `enemyDefeated` event and overwrites every client's — two clients cannot
  disagree about who was in range, because only one of them is asked.
- **The XP itself never crosses the wire.** Each client pays its own leader
  (killer's share) and its own allies (the classic 50%, doc 03 §5) through
  the normal award, so level-ups learn their moves and play their fanfare.
- **Not for a kill the team didn't make.** `defeatEnemy` carries
  `byPlayer`; a trap, a Destiny Bond or one enemy's Explosion freezes an
  empty roster, exactly as a solo run pays nothing for them.
- **Reconciler (rule 6).** The roster is in the host snapshot, so a client
  that missed the ordered event still pays itself on the next one
  (`adoptSharedFloor`); the scene's `creditedDefeats` keeps it to once.
- A body that is DOWN banks nothing, including for a fight it was in before
  it fell — the roster keeps the name, the award declines to spend it.
- Amount knob: `BALANCE.multiplayerXpShare`, default `'full'` (PMD canon —
  every participating team gets the whole award), `'split'` divides it.
- **Regular attacks alone pay half (owner 2026-12-07; doc 03 §5).** The
  host owns that verdict too. `state.enemyRegularOnly` keeps the
  regular-only ledger (`regular-only-exp.ts`) from the ordered events, on
  every client alike: `strikeResolved.regular` names a regular attack (the
  wire calls the regular attack Tackle, so `moveName` cannot), a `strike`
  carries `struggle` because Struggle goes to the host as the regular
  attack, and an `itemUsed` hit, an enemy's hit on another enemy or an
  `enemyHpSet` that drops HP is mixed. The host freezes its verdict onto
  `enemyDefeated.regularOnly` beside the roster, and the reducer writes it
  back, so the snapshot back-stop and a migrated host read the same word.
  The host's own kill reads it too (its own strike is ordered inline). A
  defeat with no `regularOnly` (an older host) pays in full.

- **A foe pays what this floor could hold (doc 100 §4.8, #7153).** Each
  client checks the foe against its own floor before it takes the EXP
  (`partyFoeWorth`): its spawn table at the levels the spawner gives there
  (a Monster House, a trap's summons and a reinforcement draw from it; the
  Pit and a raid have ramps of their own), this floor's outlaws, a Kecleon
  shop's, a story mini-boss, and on a boss floor the fight's own bodies. A
  higher level pays as the highest one that fits, and a species the floor
  cannot hold pays nothing. It applies to our own kill too: a host that took
  the floor over fells foes another game placed.

### §2.3 A job is done when its owner's game saw it done (doc 100 §4.8, #7153)

The host orders `missionCompleted` once and every client follows it. For a
job of ours that order writes our save, and a rescue is reported to the
server, so the owner's own game checks it first (`partySaysJobDone`,
`lib/missions/job-evidence.ts`). What counts is what the shared floor shows,
whoever did it:

| Job | Seen done when, on its own floor |
|---|---|
| Rescue, delivery | a member stood within `BALANCE.partyJobs.clientReachTiles` of the client, or our own leader satisfied it |
| Outlaw | the shared floor has the outlaw down |
| Bodyguard | the attacker is down (or nobody could place one) and the client did not fall |
| Escort | our own game brought the client to its floor |
| Treasure hunt | the teammate the floor gave the box to is off its floor |
| Find an item | never by report: it is done by carrying the item out |

- **Not confirmed is not refused.** The job stays accepted, its client stays
  on our floor, and the scene asks again every frame. It settles as soon as
  our leader or a teammate meets the objective, although the host orders a job
  only once.
- **A late joiner** is paid for what the floor it adopts shows (an outlaw
  down, a teammate still beside the client). A rescue it never saw stays open
  and can be finished there.
- **A new host** changes nothing: the marks are each client's own memory.
- The host refuses a completion while that job's outlaw still stands.

### §2.4 A floor item goes to somebody within reach (doc 100 §4.8, #7153)

The host measures a `claimItem` as it measures a `dropItem`: from the
claimant's shared tile, with a throw's range as the tolerance
(`FloorHost.reachesItem`). Claims arrive behind the steps that led to them, so
a lagging player keeps the pickup. Too far is `itemClaimRejected` with
`outOfReach`: the claimant's pickup is undone and the item stays on every
floor, where a lost race retires the tile. The host's own claims are its
simulation's and are not measured.

Known accepted gaps (revisit when touched): mid-run wild recruits exist
only on the recruiting client, the one whose leader landed the KO, whether
its own engine resolved the strike or the floor host did and ordered the
KO back (doc 55 §4.4, as built; #7341) (their damage reports still sync;
enemies never target them); orb effects that mutate ENEMY state from a non-host
client are reverted by the drift reconciler (route through an intent when
orbs matter in MP).

### Session lifecycle
- Hub → "Play together" → create/join party (Trystero room id = short share
  code). Party enters the dungeon together; every floor event carries a `floor`
  field on the shared intent/event channels and sims drop events for other
  floors — floor-scoped in effect, one transport channel in practice.
- **2–8 players per session** (`MAX_PEERS = 7` + self in
  `party-session.service.ts`; Trystero is a full WebRTC mesh, so connection
  count grows quadratically and 8 is the practical top). The original plan
  said 2–4; the code has allowed 8 since the mesh cap was written, and
  enforces it since 2026-09-28: Trystero admits anyone holding the code, so
  the cap lives at the session's join handshake — a settled member already
  holding 7 peers refuses the next arrival (never admits it, drops what it
  sends) and tells it `partyFull`; the arrival leaves and says the party is
  full. See `MAX_PEERS` in `party-session.service.ts`.
  Each player brings their own party leader only in MP (personal party allies
  remain solo-only — "party runs are leader-only" in `dungeon.scene.ts`).
  A solo run whose player opens a party keeps its partners until a teammate
  is present; the next floor is then leader-only, and the log says who went
  back to town (`dungeon.log.party.went-home`). An escort client whose sprite
  fails on one screen stays in the shared floor state
  (`floorEscortSnapshots`), so it is never lost to the party.
  A floor built solo has no shared state, so it could list no escort, and a
  client on it went back to town once a teammate was there. When a party
  forms with a client along, the scene now opens the shared state on the
  floor as it stands (`handEscortToParty`), at the leader's own prompt or at
  the stairs at the latest. The player who was out alone hosts it until a
  teammate has taken it in (`startFloor`'s `alreadyPlayed`), and its partners
  stay until the stairs, as above. A teammate who follows is told the run's
  open jobs (`RunStartPayload.missions`) and what was taken on the floor
  (`floorTaken`), and runs that list, not its own jobs for the dungeon, as
  in any party.
  Mission escorts are shared floor entities: the host orders their movement,
  HP, defeat and floor-transition carry state separately from peer danger.
  Personal parties remain excluded because 8 players × 3 pokémon × enemies is
  a turn-rotation nightmare.
- Presence: name, rank badge (doc 04), species, floor, HP shown in a party
  sidebar; simple canned emotes + the message log as chat surface.
- The party room is owned by the root-scoped `PartySessionService`, not by a
  hub scene. A hub→district→hub transition changes presence only. The last
  guest leaving removes that peer from the host's maps but does not call
  `room.leave()`, so the host retains the code and Trystero keeps announcing
  it until explicit Leave, replacement by another party, or page unload.

#### Signaling, ICE and region latency (measured proposal, 2026-09-25)

> **Measured and partly acted on:
> [doc 49](49-multiplayer-connectivity.md).** Only one of the five derived
> relays below could carry a signaling event. The app now pins its own list
> (`relayConfig.urls`, `features/multiplayer/config/signaling.config.ts`), which cut the
> measured join from about 1.2 s to about 0.26 s. The first paragraph below
> describes the build before that change. The rest still stands, and doc 49
> §6 turns it into follow-ups.

The shipped import is the bare `trystero` entry point at 0.25.2. That entry
point exports Trystero's Nostr strategy, which deterministically selects five
public Nostr relays from its built-in list for `appId: 'pmd-online'`. Those
WebSockets carry discovery and encrypted SDP/ICE signaling. Once
`onPeerJoin` fires, party actions use the browser's `RTCDataChannel` on the
selected ICE candidate pair; they do **not** travel through a Nostr relay.
The installed Trystero source is the evidence: `nostr/dist/index.mjs` sets
`defaultRedundancy = 5`, core's `utils.mjs#getRelays` derives the selection
from the app id, and `peer.mjs` constructs the `RTCPeerConnection` with three
Google STUN endpoints plus Cloudflare STUN. At the time, this app supplied
neither `relayConfig` nor `turnConfig`. It now supplies both: a pinned relay
list, and TURN in the EU for signed-in players. Doc 49 §7 has the state on
2026-10-06.

Therefore an owned EU/NA **signaling** service can reduce discovery variance
and reconnect failures, but cannot improve steady-state NA gameplay latency:
after ICE, a direct NA↔NA connection remains direct regardless of where its
offer was exchanged. An owned **TURN** service is different: it relays the
data path only for pairs that cannot connect directly. It can turn a failure
into a working party, and a nearby NA TURN can beat a distant TURN for those
relayed pairs, but it adds a hop and should not be forced for peers that ICE
can connect directly.

No region or infrastructure change is justified without a baseline. The
concrete trial is 50 cold joins for each of NA↔NA, EU↔EU and NA↔EU, split over
at least two time windows, recording (a) click-to-`onPeerJoin` and attempt
number, (b) failures after the bounded reconnect window, (c) the selected
candidate pair/type from `RTCPeerConnection.getStats()`, and (d) 20
post-connect `room.ping()` samples. Report p50/p95 setup time, failure rate
and p50/p95 direct/relayed RTT. Repeat the same matrix against one owned NA
and one owned EU WebSocket signaling endpoint; only add TURN as a second arm
for pairings whose baseline has no viable direct pair. A signaling cutover
earns its keep on setup p95/failure rate, not gameplay RTT. TURN earns its
keep on recovered pairings, with RTT reported separately by relay region.
This ticket provisions neither.

### Where RxDB fits
- RxDB remains **local persistence** (each player's own roster/bag/progress —
  loot and XP accrue to your own save). Live tactical state (positions,
  turn order, HP-in-room) goes over Trystero data channels directly — a
  database replication layer is the wrong latency class for turn combat.
- Optional later: RxDB P2P replication for *slow* shared docs (explored-map
  fog sharing, session loot ledger). Not in the launch slice.

## §3 Turn rotation protocol (locked room)

> **Superseded, 2026-07-15.** There is no `combatStart`/`combatEnd` event in
> the protocol — grep the `FloorEvent` union in `protocol.ts` and neither
> exists. Rounds advance with `roundAdvanced`; who owes an action is derived
> per §2.1 4b. What the code actually does, item by item:
>
> 1. **No lock is announced.** Every client derives combat mode from shared
>    state each frame, which is what makes it end everywhere at once.
> 2. **The turn timer is per player, and it is 25s** (since 2026-10-05,
>    owner: "like 25 seconds for a move"; 15s from 2026-09-30, and a 60s
>    round timer, `ROUND_TIMER_MS`, before that):
>    `BALANCE.coopTurnTimeoutMs`. Each player the round waits on has their
>    own clock (`FloorSyncService.turnClocks`), started when the round
>    started waiting on THEM (a new round, their previous action of a
>    two-action turn, or the step that brought them into range), never at an
>    earlier round boundary. On expiry the host waits out their remaining
>    allowance (`FloorHost.timeoutRound`, `peerWaited` with `timedOut`) and
>    never drops them — an earlier timeout-drop kicked cinematic watchers and
>    slow loaders, which let one player free-run rounds solo. Peers reporting
>    `inCutscene` are exempt. **No clock with fewer than two players standing
>    on the floor** (`turnClockPeers`): solo, or a partner down, on the
>    stairs, or seeded into the roster but not here yet (presence decides;
>    the sweep, not the clock, removes a seat that never arrives). Every client builds the same clocks from the same ordered
>    events, so the countdown over the waited-on sprite (after a 5s grace,
>    `BALANCE.coopTurnClockGraceMs`; `turn-clock.ts`) and the sidebar's
>    "Waiting for <name> · Ns" agree on every screen; only the host's clock
>    orders the skip, and the log says so (`dungeon.log.party.turn-timed-out`).
>    The sidebar's clock line waits out the same grace, sits in a box the
>    rail always reserves (one line, fixed height, hidden rather than
>    removed), and is aria-hidden: a separate live region speaks it twice,
>    when it appears and at `BALANCE.coopTurnClockWarnMs`
>    (`TurnClockAnnouncer`), never once a second.
> 3. Combat "ends" by derivation the instant the last in-range enemy dies.
> 4. **Stairs vote is real and is 10s** (`BALANCE.stairsVoteMs`; 30s until
>    2026-09-30), all-ready
>    short-circuits, and a waiting player
>    drops off the combat grid (`atStairs: 1` in presence) so enemies cannot
>    target them. Round participation is the host-ordered `peerAtStairs`
>    event, not presence. Its peer→host `stairsWait` report carries a
>    `floor` plus a per-sender/per-floor `transitionId`; the host rejects an
>    old-floor report, echoes the id, and shared state retains the watermark,
>    so a delayed enter cannot overwrite a newer cancellation after rejoin,
>    floor change, or host migration. This is a narrow predecessor to doc
>    39's generic intent sequence: that later work
>    must absorb the guarantee rather than layering a second stairs retry on
>    top. Host re-election on the next floor is as described.
>    A Pitfall opens (or joins) the same vote. A player who has left the
>    board, by either way, still plays the floor's rounds until the floor is
>    torn down, the fade after the vote included (`DungeonScene.doneWithFloor`,
>    2026-12-31): the last player the vote waits for ends it inside their own
>    step, and an engine that stopped there refused the round that step
>    closed, which was reported as a desync. `pitfall-party.spec.ts` holds it.
>    **The waiting screen** (owner 2026-12-31): whoever leaves the board
>    before the team sees a dark screen in place of the floor, saying what
>    happened, who is still up there and the vote's countdown (in the Pit,
>    then whose choice the party waits for). It only looks (`FloorWaitWatch`):
>    the vote, the rounds and the next floor know nothing of it. It goes with
>    the floor, or when nobody else is left on it, and never comes up for the
>    last one down or for a player who fainted, who can still be revived and
>    keeps the floor in view. The HUD, the menu and the chat stay over it
>    (`FloorWaitScreenComponent`, `fitFloorWait`).
>    **In the Pit** the vote's end does not move the party by itself: it
>    leaves on the floor host's word, which waits for a player whose move
>    decision is open, until they have been away for two minutes (doc 97
>    §5.1 to §5.3). That rides
>    `stairsWait` / `peerAtStairs` as optional fields.
> 5. **The stairs prompt asks in a party too** (ticket stairs-prompt-party,
>    #5511 part 3; solo since part 1). **The invariant: a vote, once
>    proposed, always ends with the WHOLE party on the next floor, and no
>    message ever withdraws from it.** The owner once took a Cancel out
>    because one player canceled while the rest of the party was pulled
>    down; this design keeps Cancel by making it send nothing at all.
>    `co-op-stairs-prompt.spec.ts` holds it on two and three clients.
>    - *No vote open:* stepping on the stairs opens "Proceed to the next
>      floor?". Cancel sends nothing: no proposal, no stairs wait, no
>      `stairsWait` report, no `atStairs` presence, so the player stays a
>      live combatant and the party never hears of it. Proceed is the path
>      every step took before the prompt (FLOOR_ADVANCED → the vote).
>    - *A vote open:* the same prompt, with the vote's countdown in its
>      note ("The team leaves in Ns either way"). Proceed is ready; Cancel
>      is only "not ready", and the vote's timer pulls that player down with
>      everyone else. A teammate's proposal arriving while the prompt is
>      open joins the vote and leaves the prompt standing. Receivers still
>      get a log line, never a dialog, and a downed player still follows at
>      once with no prompt.
>    - *Taken away:* nothing else closes a dialog on a floor change, so the
>      scene holds the open question about leaving (the stairs prompt,
>      "leave anyway?", the hidden and sealed offers) and closes it when the
>      vote resolves or the floor is torn down. Its answer comes back null,
>      which the engine neither acts on nor logs, and an answer from an
>      older floor build is dropped the same way: a late Proceed would
>      otherwise propose a vote on the NEXT floor at once and take the party
>      past a floor. A detour taken while a vote is open joins it and keeps
>      the vote's destination.
>    - *The turn clock:* the engine awaits the question inside the step
>      that reached the stairs, before that step is mirrored, so an open
>      prompt keeps the round waiting on that player until the host's turn
>      clock (item 2) waits them out. When that clock runs out on us, the
>      open prompt is answered Cancel, which costs nothing and never splits.
>    - *From beside:* a player who canceled stands on the stairs as a live
>      body, the host refuses a step onto a teammate's tile and a swap needs
>      both players, so the walk-up prompt's "Stairs" (and the ground menu's
>      row) is also offered from any tile beside the floor's exit while a
>      teammate stands on it (`TurnEngine.stairsOffer`). Its Proceed leaves
>      by that staircase through the same prompt, and the stairs wait begins
>      on the player's own tile. Client-only: no host or wire change, so a
>      mixed-build party behaves as before for whoever runs the older build.

1. Host detects lock condition (player+enemy adjacency/aggro in room R) →
   broadcasts `combatStart(R, order)` — order: players by join time, then
   enemies (matches single-player phase order).
2. On your turn: 25s soft timer (auto-basic-wait on expiry so one player
   can't freeze the room), intent → host → event broadcast → all sims apply,
   next actor. A lost action intent is **resent until acknowledged** (doc
   39 §2.5), so the round moves on a ~2s retry rather than waiting out the
   AFK backstop.
3. Lock ends when no hostile enemies remain in R or all players left R →
   `combatEnd(R)` → free movement resumes.
4. Floor advance in MP: stairs prompt "wait for party?" — any player taking
   the stairs starts a 10s vote/countdown (PMD Sky-style; see item 4 and 5
   above); floor N+1 host
   re-elected among those present. A parked player leaves combat quorum on
   the ordered `peerAtStairs` transition; when an enemy defeat, stairs entry,
   KO, or departure removes the final engaged participant, the host closes
   that combat round once instead of switching the unfinished round to the
   free-roam movement quota.

### §3.1 Swapping places (owner report 2026-11-06)

A swap is ONE action that uses BOTH turns (PMD's rule). Until 2026-11-06
the leader walked into its partner, they traded places, and the partner
then took its own turn as well that round, although it had already moved
a tile. And in a party, one player walking into another shoved them: the
host ordered the displaced player a free step they never asked for.

- **The leader and an AI ally (solo, and every recruited ally in a run).**
  Walking onto the ally's tile trades places (`TurnEngine.commitPlayerMove`).
  The ally's walk into the leader's old tile WAS its turn. It is recorded in
  `swappedAllies` and sits out the rest of the round: no step, strike,
  item, or speed-sub-round step (`processSpeedSubRounds`). The set clears
  once the round's ally phase has run. In co-op that phase is the world
  tick after the leader's action committed, so the rule holds across the
  split. `ally-swap-turn.spec.ts` drives the real run loop. The calm
  Kecleon shopkeeper keeps his own rule (`shopkeeperSwapped`: he holds
  still for the turn).
- **Two players: the swap is MUTUAL.** They swap only when both walk into
  each other's tile in the same round, and it spends both players' turns.
  - A teammate player is solid at input (`PlayerEntityAdapter.wireEntityGrid`).
    A walk into one is refused like a wall. The leader bumps
    (`DungeonPlayer.bump`, `BALANCE.teammateBump`, no nudge under reduced
    motion), no turn is spent, and the log says how to swap
    (`dungeon.log.party.swap-bump`). The walk still goes to the floor host
    as a `move` intent with `swapOffer`, which never holds the sender's
    turn gate.
  - The host (`FloorHost.offerSwap`) keeps it as an offer. When the
    teammate's own walk back arrives in the same round, it orders the
    pair as ONE batch: two `peerMoved` events, each marked `swap`, each
    spending its player's turn the way a step of their own would (a free
    step out of combat, an action in it). Each client walks its own player
    on its event (`onSwapped` → `displacePlayerTo`) and closes the prompt
    the bump left open. Every client applies the same ordered events, so
    every screen agrees, and nothing is decided anywhere but the host.
  - **Blocked, with no offer kept:** either player has no action left this
    round (the teammate already locked a different action, so the walk is a
    wall); the two are not neighbors or not on one team (an arena); or
    nobody is standing on the tile.
  - **An offer lapses** when the round turns over, when its maker steps or
    spends an action (any other action intent withdraws it), and when a
    host migrates (offers are host-local, like the buffered spar hits).
    A lapsed bump just has to be walked again.
  - **A step onto a teammate's tile is never a shove.** A plain `move` there
    is a same-tile race and is rejected (`moveRejected`). So is one with
    `swap: true`, which an older client sends after trading locally.
    `peerMoved.free`, the old one-sided trade, is still understood when
    an older host sends it, but no host orders one now. A newer client on
    an older host is bumped the same way: that host reads the offer as a
    plain step into an occupied tile and refuses it.
  - Specs: `floor-sim.spec.ts` ("teammate swap is mutual"),
    `floor-sync.service.spec.ts` (the client half), `teammate-bump.spec.ts`
    (input), `parse.spec.ts` (the wire fields).

### §3.2 The two world-phase clocks (2026-07-27; weather moved 2026-12-04)

Solo play runs the world phase once a turn. In a party it is two clocks
(`TurnEngine.processWorldPhase`, `WorldPhaseScope`):

- **Personal**: this body's upkeep, driven by what THIS player does: belly,
  the leader's and its local allies' status ticks, damaging weather's chip on
  the party (`applyPartyWeatherChip`), and natural regen. Owner-authoritative
  (bucket 2); presence carries the HP to teammates.
- **Shared**: the floor's clock, round-locked so every client agrees: enemy
  status ticks, weather duration, damaging weather's chip on the ENEMIES
  (host only; a puppet takes enemy HP from `enemyHpSet`), floor conditions,
  the floor's turn limit, reinforcements.

One turn of a member runs its personal half once, as it does alone
(`OwnUpkeep`, `multiplayer/lib/own-upkeep.ts`):

- An action the floor charges to a round (any action but a step, and a step
  taken in combat range) is aged by that round's tick. A round that took no
  turn of ours brings only the shared half: a teammate's rounds, and the one
  a teammate's KO closes before we have acted.
- A free step is aged as it is taken (`TurnEngine.mpStepAges`). A member with
  two actions a round takes two free steps a turn.

Which of the two an action is gets settled BEFORE it is reported. Until
2026-12-27 the engine asked "am I in combat?" after reporting it. An action
that closed its own round out of combat (a wait, an item, the KO that ends a
fight, the step out of range) had already been reset by then, so it was aged
on the spot and again by the round: Belly, poison, burn, weather, recovery
and every status timer ran at double speed, and Perish Song fell from 3 to 1
in one action. A guest judges a step on its own copy of the floor; when the
host's order differs, the next round evens the count out.

None of this is on the wire. Each client ages only its own member and
presence carries the HP, so builds from before and after the change play
together: the older client still ages its own member twice, and nobody
else's. Spec: `coop-own-upkeep.spec.ts` (two clients).

Until 2026-12-04 (#5509) the leader's weather chip was on the shared clock
while its regen was on the personal one, and regen paused in damaging
weather. A free-roamer standing still in a sandstorm bled on a teammate's
rounds and never healed. The chip now sits beside regen, so both count the
same turns for every player, and it runs a little slower than base regen
(`BALANCE.damagingWeatherTickEvery`): a walking party that is not immune
just barely out-heals the weather. Specs: `world-phase-scope.spec.ts`,
`weather-regen-balance.spec.ts`.

### §3.3 Unstuck brings one of the team ashore (owner, 2027-01-02)

The owner: "i don't want to give players a free warp. but perhaps unstuck can
check if there is no path for any pokemon in the party to reach the stairs
(blocked by whatever means we have in the game). If that's the case, then we
can warp one of them". It is Unstuck's last step, solo and co-op, and it runs
only when the prompt is open and nothing was stuck.

**What counts as a way** (`features/dungeon/lib/turn-system/team-way.ts`). The
first one found is named in the log and nobody is moved:

- any living member walks there as it walks: swimming, flying, a Ghost's
  walls, an Absolute Mover's digging, a Slip that is on;
- for the leader, and for a partner where the lead can change hands: Teleport
  or an item that warps its eater (a warp lands only on ground with a way to
  the stairs, so it is no gamble), Rock Smash or an explosion with the PP for
  the rock in the way, a Tunnel Wand, a Slip Seed, a Mega Evolution that
  flies, and a Warp or Pitfall Trap in plain sight that it can walk to.

Bodies are not looked at: a foe or a shopkeeper in a doorway is never "no
way". Nor is anything that wears off (sleep, a hold, a Ghost's Exposed). What
takes luck or a wild Pokémon does not count as a way. A floor with no stairs
never moves anybody. The search takes the game's own diagonal steps, which
`cutOffFromStairs` leaves out on purpose: here a way missed would be a free
warp (`lib/way-to-stairs.ts`).

**What it does.** The leader goes to the nearest free plain ground, by rings
from where it stands, that it can walk to the stairs from. Never the stairs or
an item's tile. It is an action (`comeAshore`), asked again by the engine as
it resolves, and the enemies act after it. An enemy beside the leader does not
stop it, since the floor is cut off with or without that enemy.

**In a party the one who asks is the one who is moved.** The turn it costs is
theirs and so is the yes, so nobody else's Pokémon is carried off in the middle
of something. One is enough: whoever reaches the stairs opens the party's vote.

- A bag is known to its owner alone, so every client says in presence whether
  its own leader is cut off (`cof`, beside the tile it says it of).
- The asker sends a `move` intent with `ashore`. The host orders it only while
  every other player standing says `cof` 1 from the very tile the floor has
  them on; no word, an older build, or a player set down a moment ago is "has
  a way" (`FloorSyncService.playerWithWay`).
- The order is a `peerMoved` marked `free` and `ashore`, and a `peerWaited`
  that spends the action, so it costs a turn even where a step is free. The
  asker's own body moves on that event, like every other screen's copy.
- Refused, nothing is ordered or spent, and the asker's log says so.

## §4 Failure handling

- **Peer drop mid-combat (corrected 2026-09-21 — the old text described a
  design that was never built).** Nothing is driven off missed turns and no
  entity lingers for 10 turns:
  - The host sweeps presence every `FLOOR_SWEEP_INTERVAL_MS` (3s) and
    removes a peer from the round roster with a `peerLeftFloor` event after
    N consecutive strikes: `SWEEP_STRIKES_GONE = 2` (~6s) for a peer that
    is gone from the session, `SWEEP_STRIKES_OTHER_FLOOR = 2` for one whose
    presence names a different floor, `SWEEP_STRIKES_HUB = 4` (~12s) for one
    reporting the hub, because a floor transition can report hub
    transiently (`floor-sync.service.ts` `sweepDepartedPeers`,
    constants in `protocol.ts`).
  - **A floor is a dungeon and a number** (player report 2026-12-31: "can't
    move while another player is in combat", "waiting for…" and no
    countdown). A member may set out alone while the party is underground
    (doc 50 §7a.5), and presence finds a floor by its number, so that member
    was seated on every floor the others built, and elected its host when
    their id sorted first: an action then waited out
    `BALANCE.floorArrivalGraceMs` and the sweep, about 36s, with no clock.
    `startFloor` is told the run's `dungeonId`, and a teammate whose presence
    names another one (`FloorSyncService.inAnotherDungeon`) takes no seat, is
    not elected, sends no intents here and is swept as `other-floor`. A build
    that names no dungeon is taken at its floor. `party-two-dungeons.spec.ts`.
  - **A link that is up and silent is let go** (player report on the build of
    2026-12-31: a two-player run that stands still on floor 1). The sweep
    reads presence, and a friend's last presence stays for as long as their
    link does, so a friend whose page froze, or whose link came out of an ICE
    restart one way, kept their seat for good. Each round then ran out a
    whole turn clock for them, and when their id made them the floor's host
    nobody ordered a turn at all. `PartySessionService.letSilentPeerGo`
    closes a link over which nothing has come for longer than three pings go
    unanswered (`partyPingStaleMs`, read each `partyPingProbeMs`, so 15 to
    20s), the way it closes one whose sends stall. From there it is an
    ordinary drop: swept in about 6s, the host plays on alone, the banner says
    the connection was lost, and the two pages pair again once both are
    there. An AFK friend is heard every 3s and is never let go. In a party of
    three or more, a link a teammate still reports is the mesh ladder's
    (`party-mesh.ts`). `party-silent-friend.spec.ts`, over two real clients
    (`src/testing/party-pair.harness.ts`).
  - The same event puts one line in every remaining player's log when the
    peer is gone from the session (`dungeon.log.party.left-game`, owner
    2026-12-31): "{{name}} left the game." A peer in town or on another floor
    is still in the party, so they get none, and neither does a spar
    (`party-left-game.spec.ts`).
  - A peer who is merely slow or AFK is **never** dropped; the 60s round
    timer auto-waits them instead (§3).
  - Their **body is gone at once**, not after 10 turns: every client removes
    the `RemotePeerEntity` mirror and the ghost sprite as soon as presence
    stops listing them on this floor (`reconcileGhosts` /
    `reconcileMirrors` in `dungeon.scene.ts`).
  - In a spar, a departing seat **forfeits** before it is dropped
    (`SPAR_SWEEP_STRIKES_FORFEIT`, doc 25 §6).
  - **Rejoin is a room rejoin, not an entity rejoin** (#224,
    `party-rejoin.service.ts`): `selfId` is regenerated per page load, so a
    returning client is a NEW peer id. It re-joins the remembered share
    code and proves the room is alive from an activated peer connection. A
    missed 12s discovery/ICE window gets two fresh attempts after bounded
    backoff; only three empty attempts clear the code and say nobody was reached.
    It then asks the party where they are and follows them into the run. Their
    own local save still has runState for a solo resume.
  - **A party in the boss arena is joined in the arena** (player report
    2026-12-24: a reload in a five-player Zapdos fight put the party on
    ordinary floors with stairs, Zapdos hunting them through the maze). The
    whereabouts answer says `arena` beside the floor number, because the
    number alone built an ordinary floor under the party, and its stairs vote
    then took everybody out of the fight. The arrival builds the arena itself
    (`BossFloor.raiseArena`) and enters where the party is
    (`BossFloor.joinFight`): with the intro while the host is still in it,
    straight into a fight that is on, or out with a win already won. Stairs
    votes are ignored in the arena, a generated floor always clears the boss
    latch, and the stairs of any floor at or past the last lead to the arena,
    so a party that got past it finds its way back. See
    `boss-arena-rejoin.spec.ts`.
  - **A parked Pit run resumed on a trial it is still owed** takes the same way
    in (`DungeonRunService.returnToTrial`): the resume builds the arena, and
    its run start says `arena`, so every member builds it too. The Pit parks on
    the arena's own number, and until 2026-12-25 the resume generated an
    ordinary floor of it, which lost the trial and its shiny. Each member is
    paid by their own record. A run whose trial has paid still resumes on the
    ordinary floor, because the arena has no way out but its fight. A starter on
    an older build says no `arena`, and everybody stands on its ordinary floor.
    A member on a build from before `arena` generates that floor under a party
    in the arena, as on a rejoin: its stairs votes move nobody.
- Host drop: migration (§2) — shipped (#224 and the `hostChanged` re-anchor
  in `floor-sync.service.ts`). ⚠ **FLAGGED, owner decision:** "worst case the
  floor resets to last snapshot — acceptable at launch, note in UI" — **no
  such UI note exists.** Nothing in the HUD, the party sidebar or the log
  tells a player that a host migration rolled their floor back. Either write
  the note (needs a new `dungeon.log.*` key, doc 30 §1.7) or drop the claim.
- Desync detection: periodic state hash (entity positions+HP) piggybacked on
  events; mismatch → resync from host snapshot + telemetry log (feeds doc 11
  sim tests). **Shipped** (verified 2026-09-21): the 5s `stateHash` event,
  a snapshot request on mismatch, and a history page on a seq gap
  (`floor-sync.service.ts`). This is the DOWNSTREAM half and it is real.
- **Lost intent** (doc 39 — **floor delivery shipped 2026-09-25**):
  peer→host is the one unreliable hop, so every
  intent carries a per-sender seq and is resent every 2s until the host's
  ordered watermark acknowledges it, with a bounded give-up (10 tries)
  that requests a snapshot. The player-facing side is built too (doc 39
  §2.12): the "Syncing…" / "Reconnecting…" chip (2026-10-07) and the refund
  of a Reviver Seed (2026-11-18) or a thrown or dropped item (#6482,
  2026-12-15) whose intent never reached the host. Note *why* this needs its own bullet: the
  state hash is a **downstream** detector and structurally cannot see an
  upstream loss — a lost intent is an event that was never issued, so
  every client agrees on the hash while only the sender's local engine
  disagrees. The host also acknowledges intents it REFUSES, so a refusal
  stops being indistinguishable from a dropped packet.
  The floor now has one outbox and one watermark; the former per-kind
  claim/defeat/faint/stairs/trap retry loops are gone. The table channel and
  the dojo lobby got their own sequenced delivery on 2026-09-28 (doc 39
  §2.10, §2.11). Measurements are in
  `records/audit/2026-09-25-coop-intent-delivery.md`.
- Trystero signaling infra unreachable: MP button degrades gracefully to
  "multiplayer unavailable"; the game is fully playable solo offline.

## §5 Collapse + rescue in MP

If a whole MP session party collapses, each logged-in member may post a
rescue job (doc 05 §4). A live co-op revive is simpler though: a teammate
spends a Reviver Seed on your fallen leader and you come back at 50% HP —
in-session rescues stay P2P, cross-session rescues go through the server
board.

**The notice comes first (owner, 2026-09-21).** A rescue nobody hears about
cannot happen: the owner "died out of my friend's sight" and was never asked.
One ordered `peerFainted` drives all of it, on every client on the floor —
`dungeon.log.party.peer-down` in the log, a held HUD banner, a hollow-diamond
minimap marker on the tile the body is on, and a 💀 chip on the party rail.
The marker is published from the presence tick (`downedTeammates` in the turn
store), so it tracks the shared `downed` list rather than one event, and it is
not gated on explored ground: where your friend fell is party
knowledge, not a floor discovery. Since 2026-12-26 a teammate on their feet is
marked too, by the same tick (`standingTeammates`) and under the same rule: a
solid diamond, which opens into the hollow one when they fall (doc 69 §3 [C]). Co-op only — an arena KO is doc 25 §6's
narration.

**Three ways to spend the seed, one way back up.** All of them end in the
`reviveTeammate` intent, and the host is the only thing that decides:

1. *Step onto the body* — the original path, unchanged.
2. *Use from the bag* — with somebody down, a Reviver Seed opens a picker of
   the bodies on this floor (name, tile, distance). **No range requirement**
   (owner: "use and choose a teammate"); the distance is shown because it
   tells you who you can reach afterwards, not because it gates anything.
   It is the bag's ONE target picker (#976's, `use-target`), asking the same
   question of its other list: an Elixir's rows are our own living party, a
   seed's rows are the bodies, no item offers both (`revive` is the one effect
   kind `itemNeedsPartyTarget` refuses), and the only thing that differs
   downstream is whether the action carries `targetId` or `targetPeerId`.
3. *Throw it at the body* — a downed teammate is on nobody's entity grid, so
   the flight path is asked about the downed list separately and the seed
   breaks on the first body it reaches. A miss lands as loot like any throw.

**A refusal is an event, and the seed comes back.** Inventories are
client-authoritative, so the reviver has already paid by the time the host
rules. `revivePeer` therefore answers a bad target (nobody down under that id;
a reviver who is down themselves) with `reviveRejected` — the twin of
`itemClaimRejected` — and the reviver refunds from a per-body ledger with
`dungeon.log.party.revive-refunded`. A LOST intent is deliberately not
refunded here: that is the sequenced channel's job (§4, doc 39), whose retry
carries `reviveTeammate` like any other intent and whose bounded give-up is
the thing that refunds a consumable whose effect never landed. Rule 7 above,
in other words — a local timer in this path would be the fifth hand-rolled
resend, and it would hand the seed back to a player whose late `peerRevived`
then lands, which is a duplicated item and the worse of the two bugs.

**Your own seed cannot save you in a party.** A downed player's action intents
are dropped by the host, and the engine refuses a direct `revive` use — so the
copy says "a teammate's Reviver Seed, or the next floor" (it used to promise
"a Reviver Seed", which reads as your own).

**Verified against the code 2026-09-21 — this section is accurate.**
`tryReviveFallenTeammate` still fires on the reviver's step onto the fallen
tile (path 1 above), spends a `reviver_seed` (falling back to
`max_reviver_seed`), and sends `reviveTeammate`; the bag picker and the throw
join it at that same intent. The host answers with an ordered `peerRevived`
and the revived client stands up at `floor(maxHp / 2)` on the nearest free
tile (`floor-host.ts` `revivePeer`, `dungeon.scene.ts` `handleCoopRevive`).
A downed player is a **spectator**, not a frozen client — the engine keeps
running around them.

> ✅ **The discoverability flag raised by the 2026-09-21 audit is what this
> section answers.** It read: "nothing teaches it — with no seed in the bag
> the log says only `dungeon.log.party.peer-fallen`, which never mentions
> that standing on them with a seed would help; there is no walk-up prompt,
> no HUD affordance", and it listed the owner's options. The owner picked
> them: a log line AND a HUD banner AND a minimap marker AND a party-rail
> chip the moment anybody falls, plus two new ways to spend the seed that do
> not require finding the tile at all. `peer-fallen` survives as the
> standing-on-the-body hint, which is now the last line of the funnel rather
> than the whole of it.
>
> ⚠ **Still open from that flag:** the player wiki. `wiki.content.ts` covers
> fainting and Reviver Seeds but never says a teammate can revive you, or
> how — the separate post-release ticket the audit named, unchanged by this
> work.
>
> ✅ **Status 2026-11-18: closed.** The wiki's co-op page has a "When a
> teammate goes down" section (`wiki.content.ts`): falling in a party does
> not end the run, a teammate revives you with a Reviver Seed from their own
> bag (walk onto you, pick you from the seed's list, or throw it), you come
> back with half HP and half PP, and reaching the next floor brings you back
> at 1 HP. Its note says your own seed cannot help once you are down.

**Nobody is ever left down on an empty floor (Discord report 2026-12-04).**
A leader used an Escape Orb after a teammate fell, and the teammate stayed in
the dungeon for good: down-not-out is only true while somebody can come back
for you, and nothing re-asked once you were down. Two rules now
(`features/dungeon/lib/coop-downed-exit.ts`):

1. *An escape carries the fallen out.* A player who escapes on their own feet
   (Escape Orb, a bazaar walk-out: any `endReason` of `escape`) sends
   `pEscape` (`{ floor, dungeon }`, `parsePartyEscape`). A teammate lying down
   on that floor of that dungeon leaves with them as an escape
   (`dungeon.log.party.carried-out`), keeping what the escaper keeps.
   Standing teammates are not pulled out: the orb is one player's, and a
   friend mid-fight keeps their own run.
2. *Nobody left standing is a defeat.* A downed player with no teammate on
   their feet in the dungeon for `BALANCE.coopStrandedGraceMs` (15s) gets the
   normal defeat and its rescue offer (`dungeon.log.party.stranded`). This is
   the net under an escaper on an older build, a last teammate who collapsed,
   quit or dropped, and the slack that lets a `pEscape` arrive before the
   escaper's town presence does. `goDownNotOut` and this watch share one
   test, `teammateStillStanding`, so they cannot disagree about who can help.

**A revive keeps your moves (same report).** In a party a revived player's
move slots were empty until the next floor. A combat KO runs the leader
through `defeatEntity`, whose `removeEntity` dropped its PP slots, so the
half-PP restore had nothing to restore. `removeEntity` now only takes the
leader off the board (`leader-faint.spec.ts`). Solo never showed it: the
faint ends the run there.

## Definition of done (M8)

_Checked 2026-09-21 against the code; the two boxes doc 39 (PR #240/#242)
added a requirement to were re-checked on 2026-12-20. The list is kept for
the record rather than as a work queue; what is still undone is under Open
items below._

- [x] RNG audit → seeded streams everywhere (landed back in M2 —
      `shared/lib/util/rng.ts`, one seeded draw per call)
- [x] Trystero party create/join with share code; presence sidebar
      (`party-session.service.ts`, `share-code.ts`, `party-sidebar.component.ts`)
- [x] Shared-seed floor sync; optimistic free-roam movement
      (`floor-sync.service.ts`, `runStart` payload). A resume's run start
      also carries what the starter's parked run had taken on the floor
      (`RunStartPayload.floorTaken`, owner 2026-12-23): looted tiles, trap
      uses and how many wares Kecleon had left. Every member, a late joiner
      included, builds the floor from that one record, over its own parked
      copy
- [x] Host arbitration: intents/events, item first-claim, enemy turns
      (`floor-host.ts`; the claim ledger is `floor-item-ledger`, #227), and
      since doc 39 the **sequenced, acknowledged** intents that box's scope
      grew to include: the floor channel's per-sender seq, ordered
      watermark, dedupe and bounded resend (2026-09-25), the table channel
      and the dojo lobby (2026-09-28), the sync chip (2026-10-07), `move`
      superseded with `via` (#6481, 2026-12-14) and the give-up refunds
      (Reviver Seed 2026-11-18, thrown and dropped items #6482 2026-12-15).
      Doc 39's header and Open items have the detail.
- [x] ~~Room~~ combat lock/join/leave/end protocol with turn timer —
      shipped as **danger-scoped derived** combat + a 60s round timer
      (§2.1 4b, §3). The room-scoped version was never built and should not be.
- [x] Host migration + rejoin + desync resync — **shipped in #224**
      (`hostChanged` re-anchor, `party-rejoin.service.ts`, 5s `stateHash` →
      snapshot). Was still unchecked here on 2026-09-21, months after it
      landed; doc 18 §4 becoming PR #207 is what that class of staleness
      costs.
- [~] Sim tests: two headless clients replay identical event logs to
      identical state hashes — **shipped** (`floor-sim.spec.ts`,
      `table-sim.spec.ts`, `combat-replay.golden.spec.ts`). The same walk
      over a **lossy intent channel** (doc 39 §4 step 9) is built as well
      (`__pmdTestApi.setIntentLoss`, `scripts/mp-two-clients.mjs
      --intent-loss`, 2026-12-14), and had its first run on 2026-12-19:
      `--intent-loss 30` and `--kill-host --intent-loss 20` both passed,
      twice each (doc 39 §9). No workflow runs it yet (#6483).

A real two-browser party is in the e2e suite now: `dojo-seal.spec.ts`
pairs two contexts over WebRTC through a loopback Nostr relay and TURN
server (CLAUDE.md), so it no longer needs the public relays.

## Open items

- none (owner's call, §3.3) In the Pit and on a seeded run the lead cannot
  change hands, so a partner that can reach the stairs does not get the leader
  there, and Unstuck still moves nobody: the rule is "no path for any pokemon
  in the party". Counting only the leader there would be one condition.
- none (waits on a `@singularity/pmd-contracts` op, §3.3) A seeded attempt's
  input log has no entry for `comeAshore`, as it has none for `placeItem`.
- #6483 The lossy-channel scenario as a deploy-gate check (doc 39 §4 step
  9, the Sim tests box above): both halves are built and had their first
  run on 2026-12-19 (both scenarios passed, doc 39 §9), but no workflow
  runs them yet.
- none (owner's call, flagged in §4 with no decision) The host-migration
  rollback note: the owner's "the floor resets to last snapshot, note in
  UI" has no UI note anywhere. Either write it (a new `dungeon.log.*` key)
  or drop the claim.
- #1627 #1632 The region matrix of §2 ("Signaling, ICE and region
  latency"): production join times and the share of relayed pairs are
  unmeasured. #1627 adds the telemetry and #1632 reads it (doc 49 §7.2,
  which owns the work).
- none (accepted cosmetic drift, no plan) Per-enemy pathing is not
  host-replicated, so an enemy's walk can drift between clients until the
  next event or snapshot corrects it.
- none (idea, not in the launch slice) RxDB P2P replication for slow shared
  docs, such as explored-map fog or a session loot ledger (§2, "Where RxDB
  fits").
