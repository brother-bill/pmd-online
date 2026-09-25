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
with 10 sends maximum. At the bound the client requests a snapshot and removes
the stale turn gate. It does not silently replace or age out a valid queued
action before that bound. The stairs transition watermark and
`roundShouldAdvance` behavior from PR381 remain the sole authority for stairs
state and round closure; the outbox replaces delivery retries only.

`FloorSyncService.intentDeliveryStats()` reports pending count, oldest age,
maximum tries, resends and give-ups for probes without changing gameplay.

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
