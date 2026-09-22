# 10 — Multiplayer (Trystero + RxDB)

**Decided stack:** [Trystero](https://github.com/dmotz/trystero) for
serverless WebRTC rooms (signaling over public BitTorrent/Nostr/MQTT
infrastructure — no backend to run), RxDB (already installed) for local
persistence; api-time only for durable cross-player state (rescue jobs,
doc 05/09). No networking code exists today — greenfield.

## §1 Model: same dungeon, independent turns, room-scoped combat lock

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
  dedupe from its own reduced state with no handshake — and when the
  `hostChanged` re-anchor discards events the new host never received, the
  watermark regresses with them on purpose, so senders re-send exactly the
  intents whose effects were lost (doc 39 §2.6).

### §2.1 Authority buckets — the checklist for EVERY new mechanic

Every piece of game state a second player can observe MUST be assigned one
of three buckets **at design time**. Each 2026-07 desync bug (split-brain
enemy positions, per-screen damage rolls, phantom rounds, mismatched trap
reveals) traces back to state that silently sat in the wrong bucket.

| Bucket | Who writes | How it syncs | Examples |
|---|---|---|---|
| **1. Deterministic by construction** | nobody at runtime | derived from the run/floor seed; identical everywhere by math | dungeon layout, item spawns, initial enemy roster, trap identities (hash of floor salt + tile) |
| **2. Owner-authoritative** | exactly one client | presence broadcast (100ms in dungeon); everyone else renders it | your own position/HP/belly/inventory/statuses/stat stages (`st`/`stg` presence fields) |
| **3. Contested / shared** | two or more parties | intent → floor-host validation → ordered seq events → pure reducer | enemy AI + combat outcomes (`enemyActed.hits`), enemy HP/effects, round & action spends, item claims, kills, revives, **intent delivery watermarks** (`intentSeen`) |

Decision rules (apply in order):

1. **"Can two clients disagree about this, and does it matter?"** If yes →
   bucket 3. If they can't disagree because only one client ever writes it
   → bucket 2. If it's computable from the seed → bucket 1.
2. **Never feed local RNG into anything another screen can observe.**
   Either the roll derives from the seed (bucket 1, and only during
   deterministic phases like floor build) or ONE client rolls it and
   broadcasts the outcome (bucket 3). Client RNG streams diverge the
   moment any client rolls something the others don't.
3. **All damage/effect numbers must cross the wire as outcomes, not be
   re-derived.** Enemy attacks: host resolves, `hits[]` carries damage/
   crit/status/stages. Player attacks: attacker resolves, reports absolute
   `damageEnemy` / `enemyEffect`. Nobody ever re-rolls someone else's
   combat.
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
   everyone-always-gates rule). Known mismatch to revisit: danger radius
   is 5 but max move range is 10, so an enemy sniping from 6–10 tiles hits
   a player who isn't yet gated (they can also retreat freely, so it
   self-balances).
5. **Bucket-1 state still needs to be REGISTERED in shared state** (e.g.
   seeded enemies in `state.enemies`) so hash checks and snapshot resync
   can repair a client that diverged anyway.
6. **Every bucket needs a reconciler**, because bugs ship: enemies snap to
   reducer state (200ms strikes), teammates re-clamp from presence, your
   own player re-reports then rolls back (`moveRejected`, self-drift
   check), and the 5s state hash pulls a full snapshot on any mismatch.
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

Known accepted gaps (revisit when touched): mid-run wild recruits exist
only on the recruiting client (their damage reports still sync; enemies
never target them); orb effects that mutate ENEMY state from a non-host
client are reverted by the drift reconciler (route through an intent when
orbs matter in MP).

### Session lifecycle
- Hub → "Play together" → create/join party (Trystero room id = short share
  code). Party enters the dungeon together; every floor event carries a `floor`
  field on the shared intent/event channels and sims drop events for other
  floors — floor-scoped in effect, one transport channel in practice.
- 2–4 players per session (PMD-appropriate; also keeps host-arbitration
  cheap). Each player brings their own party leader only in MP (allies
  disabled in multiplayer at launch — 4 players × 3 pokémon × enemies is a
  turn-rotation nightmare; revisit later).
- Presence: name, rank badge (doc 04), species, floor, HP shown in a party
  sidebar; simple canned emotes + the message log as chat surface.

### Where RxDB fits
- RxDB remains **local persistence** (each player's own roster/bag/progress —
  loot and XP accrue to your own save). Live tactical state (positions,
  turn order, HP-in-room) goes over Trystero data channels directly — a
  database replication layer is the wrong latency class for turn combat.
- Optional later: RxDB P2P replication for *slow* shared docs (explored-map
  fog sharing, session loot ledger). Not in the launch slice.

## §3 Turn rotation protocol (locked room)

1. Host detects lock condition (player+enemy adjacency/aggro in room R) →
   broadcasts `combatStart(R, order)` — order: players by join time, then
   enemies (matches single-player phase order).
2. On your turn: 15s soft timer (auto-basic-wait on expiry so one player
   can't freeze the room), intent → host → event broadcast → all sims apply,
   next actor. A lost action intent is **resent until acknowledged** (doc
   39 §2.5), so the round moves on a ~2s retry rather than waiting out the
   AFK backstop.
3. Lock ends when no hostile enemies remain in R or all players left R →
   `combatEnd(R)` → free movement resumes.
4. Floor advance in MP: stairs prompt "wait for party?" — any player stepping
   stairs starts a 30s vote/countdown (PMD Sky-style); floor N+1 host
   re-elected among those present.

## §4 Failure handling

- Peer drop mid-combat: host removes them from rotation after 2 missed
  turns; their entity persists 10 turns for rejoin, then despawns (their own
  local save still has runState for a solo resume).
- Host drop: migration (§2); worst case the floor resets to last snapshot —
  acceptable at launch, note in UI.
- Desync detection: periodic state hash (entity positions+HP) piggybacked on
  events; mismatch → resync from host snapshot + telemetry log (feeds doc 11
  sim tests).
- **Lost intent** (doc 39): peer→host is the one unreliable hop, so every
  intent carries a per-sender seq and is resent every 2s until the host's
  ordered watermark acknowledges it, with a bounded give-up (10 tries)
  that requests a snapshot, tells the player, and refunds any consumable
  whose effect never landed. Note *why* this needs its own bullet: the
  state hash is a **downstream** detector and structurally cannot see an
  upstream loss — a lost intent is an event that was never issued, so
  every client agrees on the hash while only the sender's local engine
  disagrees. The host also acknowledges intents it REFUSES, so a refusal
  stops being indistinguishable from a dropped packet.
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
the ONE marker not gated on explored ground: where your friend fell is party
knowledge, not a floor discovery. Co-op only — an arena KO is doc 25 §6's
narration.

**Three ways to spend the seed, one way back up.** All of them end in the
`reviveTeammate` intent, and the host is the only thing that decides:

1. *Step onto the body* — the original path, unchanged.
2. *Use from the bag* — with somebody down, a Reviver Seed opens a picker of
   the bodies on this floor (name, tile, distance). **No range requirement**
   (owner: "use and choose a teammate"); the distance is shown because it
   tells you who you can reach afterwards, not because it gates anything.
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
in other words — a local timer in this path would be the fourth hand-rolled
resend, and it would hand the seed back to a player whose late `peerRevived`
then lands, which is a duplicated item and the worse of the two bugs.

**Your own seed cannot save you in a party.** A downed player's action intents
are dropped by the host, and the engine refuses a direct `revive` use — so the
copy says "a teammate's Reviver Seed, or the next floor" (it used to promise
"a Reviver Seed", which reads as your own).

## Definition of done (M8)

- [ ] RNG audit → seeded streams everywhere (landed back in M2)
- [ ] Trystero party create/join with share code; presence sidebar
- [ ] Shared-seed floor sync; optimistic free-roam movement
- [ ] Host arbitration: intents/events, item first-claim, enemy turns —
      with sequenced, acknowledged intents (doc 39)
- [ ] Room combat lock/join/leave/end protocol with turn timer
- [ ] Host migration + rejoin + desync resync
- [ ] Sim tests: two headless clients replay identical event logs to identical state hashes — including over a LOSSY intent channel (doc 39 §4 step 9), which is the scenario a reliable-transport assumption hides
