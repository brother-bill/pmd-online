# Co-op intent delivery under latency and jitter — 2026-09-25

## Observed failure

The floor's host-to-peer stream was ordered, journalled and recoverable, but
peer-to-host intents were fire-and-forget. The local action gate forgot an
unanswered spend after five seconds. Under a join race, host migration or a
long delivery delay this produced two coupled symptoms:

- an input could disappear, leaving the round to move only on its 60-second
  timeout; or the five-second local expiry could reopen input before the host
  had answered;
- an attack and its later damage report could be released from a jittered
  receive buffer in one synchronous loop, so authoritative damage ran before
  the ordered attack/VFX callback.

The per-kind claim, defeat, faint, stairs and trap retries did not cover
ordinary attacks, waits, damage or effects and could not make that channel
reliable as a whole.

## Behavior (decided)

Every floor intent now has a per-sender, per-floor sequence and remains in one
bounded outbox until the host publishes an `intentsSeen` watermark through the
existing ordered event stream. Retries reuse the same envelope sequence and go
straight to transport; they do not call scene or presentation hooks. The host
buffers a later sequence behind a gap, applies released intents in sequence,
and gives each one its own ordered-work turn so attack/VFX presentation for N
runs before damage/effects from N+1. Duplicate delivery is acknowledged but is
not validated or presented again.

The retry cadence is 2 seconds, sampled by the existing 3-second floor sweep,
with 10 sends per delivery cycle. At the bound the client requests a snapshot
and retains the exact payloads: dropping a missing upstream sequence would
strand every later input. An accepted snapshot retires acknowledged entries and
rearms only the remaining entries; if no reconciliation arrives within 20 more
seconds, the existing visible desync path stops the scene. It never silently
opens the turn gate for an unacknowledged spend. Duplicate intents prompt a
unicast snapshot so a lost downstream acknowledgement heals on the next retry.
The host retains at most 32 early payloads per sender, matching its sequence
window, and rejects tagged intents from another floor. The stairs transition watermark and
`roundShouldAdvance` behavior from PR381 remain the sole authority for stairs
state and round closure; the outbox replaces delivery retries only.

`FloorSyncService.intentDeliveryStats()` reports pending count, oldest age,
maximum tries, resends, reconciliation cycles (the `giveUps` counter) and buffered payloads for probes without changing gameplay.

## Controlled measurements

Deterministic service tests cover two artificial network schedules:

1. Drop the first guest send. At 0 ms the queue is 1 entry at try 1; on the
   3,000 ms sweep the identical sequence is sent at try 2; the ordered
   watermark drains the queue and reopens the local action gate.
2. Deliver damage sequence 2 before attack sequence 1. Nothing applies while
   the gap exists. Arrival of sequence 1 produces exactly one VFX callback,
   then exactly one damage callback, then watermark 2. Re-delivering sequence
   1 produces neither callback.

The pure outbox/seen simulation continues to cover 30 intents with every third
send dropped and reverse-batch reordering; all 30 apply once and in order.

## Remaining uncertainty

These tests control application-level loss, latency and jitter, not browser
WebRTC scheduling, ICE path changes or two-device render timing. The next live
probe should record `intentDeliveryStats()` beside applied event sequence on
both clients under shaped RTT/loss. In particular, the three-second sweep means
the nominal two-second retry is observed between two and three seconds; a
dedicated timer is justified only if live p95 measurements show that extra
second is perceptible. Playwright is intentionally left to CI for this fleet
job.

## Operator review and real-browser findings

The operator ran the full Phaser 4/evolution baseline and added regression
coverage for exhausted sequences, lost acknowledgements, stale-floor packets,
and bounded jitter payload storage. Two real-browser findings were fixed here:

- Waiting on stairs set `haltTurnLoop` and ended the turn engine even though the
  scene intended a spectator wait. The next shared round rejected with “Turn
  engine has halted”. A stairs waiter now continues the same world-round loop
  without personal upkeep until the actual floor rebuild.
- A fast-loading client temporarily elected itself host and retired its first
  sequence before the lower-id party member finished loading. The real host
  then waited forever for that discarded sequence. Election now includes the
  expected arrival roster before the first action, with bounded grace for a
  connected party member who stays in the hub.

The two-client probe now starts one real party expedition (the guest follows
`runStart`), pins its seed before launch, waits for the player prompt, and
fails if either client does not enter. Its obsolete button path had silently
skipped entry. It reads live enemy replicas and delivery counters, independently
of the UI snapshot. Browser background throttling is disabled for this probe.

Live evidence: `/tmp/pmd-election-two-clients.log`, seed 20260802, 60-second
walking probe, 38 comparable samples and 21 in-flight samples (worst seq gap 4).
Both clients progressed through combat and a stairs wait without an engine
halt or exhausted delivery cycle. **This was not a clean whole-MP pass:** at
13.669s, seq26, both shared states agreed on enemy-0 at (4,25), but the guest's
local player body blocked that tile and its enemy replica remained at (5,24).
Both intent queues were empty. Fleet ticket #849 owns that reproducible local
collision/reconciliation conflict; do not describe it as fixed by this PR.
A public Nostr relay (`strfry.openhoofd.nl`) also rejected TLS handshakes, while
other relays paired the clients successfully. No relay or TURN infra changed.

The final full browser gate also found `garden-breeding.spec.ts` asserting
four-neighbour adjacency against `breedingCells`' documented eight-neighbour
rule. A generated plot can legally put a child at (3,3) beside (2,4); the test
now checks Chebyshev adjacency. No gameplay behavior, tolerance, or timeout was
changed to make that assertion pass.
