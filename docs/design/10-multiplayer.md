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
  are rare and correctable.
- Host migration on disconnect: next peerId takes over from the last synced
  event sequence number; new arrivals request a floor-state snapshot.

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
   next actor.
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
- Trystero signaling infra unreachable: MP button degrades gracefully to
  "multiplayer unavailable"; the game is fully playable solo offline.

## §5 Collapse + rescue in MP

If a whole MP session party collapses, each logged-in member may post a
rescue job (doc 05 §4). A live co-op revive is simpler though: a teammate
standing on your fallen leader's tile with a Reviver Seed in bag revives at
50% HP — in-session rescues stay P2P, cross-session rescues go through the
server board.

## Definition of done (M8)

- [ ] RNG audit → seeded streams everywhere (landed back in M2)
- [ ] Trystero party create/join with share code; presence sidebar
- [ ] Shared-seed floor sync; optimistic free-roam movement
- [ ] Host arbitration: intents/events, item first-claim, enemy turns
- [ ] Room combat lock/join/leave/end protocol with turn timer
- [ ] Host migration + rejoin + desync resync
- [ ] Sim tests: two headless clients replay identical event logs to identical state hashes
