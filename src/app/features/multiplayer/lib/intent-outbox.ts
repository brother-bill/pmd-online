/**
 * The sender's outbox — doc 39 §2.5 / §2.10's pure half of the peer.
 *
 * Every intent gets the next seq and an entry here; the entry leaves when
 * the host's watermark for us reaches it (`retireThrough`) — the ONLY
 * retirement rule, whatever carries the ack (the café's frame state, a
 * future table event, the dojo's reply message: the ack source is the
 * caller's). Unacked entries are resent in seq order on one timer
 * (`dueAt`), and given up after a fixed number of tries (`giveUpAt`).
 *
 * The clock is a parameter, never read, and nothing is mutated: every call
 * returns a new outbox. Resends go to the TRANSPORT, never back through the
 * scene — a retry is a network event, not a game event (doc 39 Q4).
 *
 * The café (doc 45 §3.4) runs it at 150 ms × 20 tries rather than doc 39's
 * 2 000 ms × 10: a chop press two seconds late is a different game.
 */

export interface OutboxEntry<T> {
    seq: number;
    payload: T;
    /** For `supersede`: entries of one kind where only the newest matters. */
    kind?: string;
    firstSentAt: number;
    lastSentAt: number;
    /** Sends so far, the first included. */
    tries: number;
}

export interface Outbox<T> {
    /** The last seq allocated (the next is this + 1). */
    seq: number;
    /** Unacked entries, ascending seq. */
    entries: readonly OutboxEntry<T>[];
}

export interface OutboxTiming {
    /** Resend an entry this long after its last send. */
    intervalMs: number;
    /** Give up after this many sends. */
    maxTries: number;
}

export function createOutbox<T>(seq = 0): Outbox<T> {
    return { seq, entries: [] };
}

/**
 * Number a new intent and hold it until acked. The caller sends it now; that
 * send is try 1.
 */
export function allocate<T>(
    box: Outbox<T>,
    payload: T,
    now: number,
    kind?: string,
): { box: Outbox<T>; entry: OutboxEntry<T> } {
    const entry: OutboxEntry<T> = {
        seq: box.seq + 1,
        payload,
        kind,
        firstSentAt: now,
        lastSentAt: now,
        tries: 1,
    };
    return { box: { seq: entry.seq, entries: [...box.entries, entry] }, entry };
}

/**
 * A newer intent of `kind` makes the older unacked ones stale — `mv` and
 * `wk` in the café, where only the latest direction matters.
 *
 * It must NOT drop them: the host applies a sender's seqs contiguously, so a
 * seq that is never delivered stalls every later one forever. Instead each
 * older entry keeps its seq and is rewritten to carry `payload`, the newest
 * state of that kind — delivering it twice in one tick is harmless because
 * the second overwrites the first — so a resend never replays a stale
 * direction. Call it just before `allocate`-ing the newer intent.
 */
export function supersede<T>(box: Outbox<T>, kind: string, payload: T): Outbox<T> {
    if (!box.entries.some(entry => entry.kind === kind)) return box;
    return {
        seq: box.seq,
        entries: box.entries.map(entry => (entry.kind === kind ? { ...entry, payload } : entry)),
    };
}

/** The host has seen us through `seq`: everything at or below it is delivered. */
export function retireThrough<T>(box: Outbox<T>, seq: number): Outbox<T> {
    if (!box.entries.some(entry => entry.seq <= seq)) return box;
    return { seq: box.seq, entries: box.entries.filter(entry => entry.seq > seq) };
}

/**
 * Entries to resend now, in seq order — oldest first, so the host's
 * contiguous watermark advances in the fewest rounds — marked as sent.
 * An entry out of tries is left for `giveUpAt`, never resent.
 */
export function dueAt<T>(
    box: Outbox<T>,
    now: number,
    timing: OutboxTiming,
): { box: Outbox<T>; due: OutboxEntry<T>[] } {
    const due: OutboxEntry<T>[] = [];
    const entries = box.entries.map(entry => {
        if (entry.tries >= timing.maxTries || now - entry.lastSentAt < timing.intervalMs) return entry;
        const sent = { ...entry, lastSentAt: now, tries: entry.tries + 1 };
        due.push(sent);
        return sent;
    });
    return due.length === 0 ? { box, due } : { box: { seq: box.seq, entries }, due };
}

/**
 * Entries whose last try has had its full interval and still no ack: drop
 * them. The caller requests a snapshot and shows the sync chip (doc 39
 * §2.12) — it never blocks input.
 */
export function giveUpAt<T>(
    box: Outbox<T>,
    now: number,
    timing: OutboxTiming,
): { box: Outbox<T>; given: OutboxEntry<T>[] } {
    const expired = (entry: OutboxEntry<T>) =>
        entry.tries >= timing.maxTries && now - entry.lastSentAt >= timing.intervalMs;
    const given = box.entries.filter(expired);
    if (given.length === 0) return { box, given };
    return { box: { seq: box.seq, entries: box.entries.filter(entry => !expired(entry)) }, given };
}

/**
 * After adopting a snapshot: the counter never falls below what the host
 * already saw of us (doc 39 §2.7), and anything it saw is retired.
 */
export function reanchorOutbox<T>(box: Outbox<T>, seenOfSelf: number): Outbox<T> {
    const retired = retireThrough(box, seenOfSelf);
    return seenOfSelf > retired.seq ? { seq: seenOfSelf, entries: retired.entries } : retired;
}

/**
 * After adopting a snapshot from a host that buffers NOTHING past a hole
 * (the table's `TableHost.receive`): make the outbox continue exactly where
 * the host's watermark for us stands. Entries it saw are retired; the rest
 * are renumbered `seenOfSelf + 1, + 2, …` in their original order, and the
 * counter follows them.
 *
 * That is safe only for such a host, because every entry above its watermark
 * is then one it provably never applied — so a new number cannot make it
 * land twice. And it is what heals the cases `reanchorOutbox` cannot: a
 * given-up entry's hole (the host would drop every later seq forever), a
 * counter that ran on at a table we were hosting alone before a merge, and a
 * host that remembers more of us than this client ever sent (entries it
 * took for duplicates are renumbered past its memory, not retired).
 */
export function rebaseOutbox<T>(box: Outbox<T>, seenOfSelf: number): Outbox<T> {
    const pending =
        seenOfSelf > box.seq ? box.entries : box.entries.filter(entry => entry.seq > seenOfSelf);
    if (seenOfSelf + pending.length === box.seq && pending.every((entry, i) => entry.seq === seenOfSelf + 1 + i)) {
        return pending.length === box.entries.length ? box : { seq: box.seq, entries: pending };
    }
    return {
        seq: seenOfSelf + pending.length,
        entries: pending.map((entry, i) => ({ ...entry, seq: seenOfSelf + 1 + i })),
    };
}
