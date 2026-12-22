import type { QueuedRegistryWrite, QueuedRelease } from './registry-types';

/**
 * The registry's offline queues (doc 28 §5), as pure list operations.
 *
 * Every registry write is fire-and-queue, because the register is a
 * networked door and doc 19 §7 says a networked door never becomes an error
 * dialog: the Pokémon joins the roster whether or not the server is
 * reachable, and the seal arrives when the queue drains.
 *
 * Replay is safe because each queued write carries the Idempotency-Key it
 * was created with (decision 2026-09-09) and the server's uniqueness rows
 * answer a repeat with the row it already minted. That key is PERSISTED with
 * the request, not generated at send time — a key minted per attempt would
 * make a reconnect after a half-delivered request mint a second Pokémon.
 */

/**
 * Field reports the server no longer accepts (48 h from startedAt). Holding
 * them forever would mean retrying a write that can only ever be rejected.
 */
export const RUN_REPORT_MAX_AGE_MS = 48 * 60 * 60 * 1000;

/**
 * Ceiling on queued FIELD REPORTS. A player offline for a month should not
 * accumulate an unbounded replay backlog; reports are telemetry-grade and
 * the oldest are the least useful. Registrations and releases are NEVER
 * dropped by length — those are the seal itself.
 */
export const MAX_QUEUED_RUN_REPORTS = 200;

/** A fresh idempotency key. Injectable so specs get deterministic keys. */
export function newIdempotencyKey(
    generate: () => string = () => globalThis.crypto.randomUUID(),
): string {
    return generate();
}

/**
 * These are generic over the WHOLE write type, not just its body: a run
 * report is a queued write PLUS its phase, and a helper that returned the
 * base type would force every caller to cast that phase back on.
 */

/** Append a write, replacing any earlier one with the same key (re-queue). */
export function enqueue<W extends QueuedRegistryWrite<unknown>>(
    queue: readonly W[],
    write: W,
): W[] {
    return [...queue.filter(q => q.idempotencyKey !== write.idempotencyKey), write];
}

/** Remove several at once — one write per drained batch. */
export function dequeueAll<W extends QueuedRegistryWrite<unknown>>(
    queue: readonly W[],
    idempotencyKeys: readonly string[],
): W[] {
    const done = new Set(idempotencyKeys);
    return queue.filter(q => !done.has(q.idempotencyKey));
}

/** Pokémon still to release, over every queued batch. */
export function queuedReleaseCount(queue: readonly QueuedRelease[]): number {
    return queue.reduce((total, batch) => total + batch.body.ids.length, 0);
}

/** The first queued id not in `skip`, oldest batch first, or null when none is left. */
export function nextRelease(queue: readonly QueuedRelease[], skip: ReadonlySet<string>): string | null {
    for (const batch of queue) {
        const id = batch.body.ids.find(candidate => !skip.has(candidate));
        if (id !== undefined) return id;
    }
    return null;
}

/**
 * Take a settled id out of the queue. A batch keeps its key and its other
 * ids, and leaves the queue with its last one. Out of EVERY batch: a release
 * is final, so a second copy of the id has nothing left to ask.
 */
export function settleRelease(queue: readonly QueuedRelease[], id: string): QueuedRelease[] {
    return queue
        .map(batch =>
            batch.body.ids.includes(id)
                ? { ...batch, body: { ...batch.body, ids: batch.body.ids.filter(other => other !== id) } }
                : batch,
        )
        .filter(batch => batch.body.ids.length > 0);
}

/**
 * Drop field reports the server would refuse anyway, then trim the oldest
 * past the length ceiling. Returns the queue unchanged when nothing is stale
 * so callers can skip a pointless database write.
 */
export function pruneRunReports<W extends QueuedRegistryWrite<unknown>>(
    queue: readonly W[],
    now: Date = new Date(),
    maxAgeMs = RUN_REPORT_MAX_AGE_MS,
    maxLength = MAX_QUEUED_RUN_REPORTS,
): W[] {
    const cutoff = now.getTime() - maxAgeMs;
    const fresh = queue.filter(q => {
        const at = Date.parse(q.queuedAt);
        return Number.isNaN(at) || at >= cutoff;
    });
    return fresh.length > maxLength ? fresh.slice(fresh.length - maxLength) : fresh;
}

/** Did pruning actually change anything? (Avoids no-op persistence writes.) */
export function queuesDiffer<W extends QueuedRegistryWrite<unknown>>(
    before: readonly W[],
    after: readonly W[],
): boolean {
    if (before.length !== after.length) return true;
    return before.some((q, i) => q.idempotencyKey !== after[i].idempotencyKey);
}

/**
 * How long past a grant's `redeemBy` its queued redemption is still tried
 * (doc 28 §3.1.7). The server refuses it the moment `redeemBy` passes, but
 * this device's clock may run ahead of the server's; a day of slack means a
 * fast clock never retires a redemption the register would still have taken.
 */
export const REDEMPTION_GRACE_MS = 24 * 60 * 60 * 1000;

/**
 * Is this redemption past saving, by the server's clock? True once
 * `redeemBy` is more than `REDEMPTION_GRACE_MS` behind `now`, or when the
 * stored `redeemBy` is not a time at all. Retired without a request.
 */
export function redemptionExpired(
    queued: QueuedRegistryWrite<{ redeemBy: string }>,
    now: Date,
    graceMs = REDEMPTION_GRACE_MS,
): boolean {
    const redeemBy = Date.parse(queued.body.redeemBy);
    return Number.isNaN(redeemBy) || now.getTime() > redeemBy + graceMs;
}
