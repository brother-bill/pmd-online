/**
 * Intent delivery watermarks — doc 39 §2.4 / §2.10's pure half of the host.
 *
 * A sender numbers its own intents 1, 2, 3…; the host keeps, per sender, the
 * highest seq it has received CONTIGUOUSLY (`seen`) and a small buffer of
 * seqs that arrived early (`ahead`). An intent is applied only when it is
 * `seen + 1`, so a resend is always safe: a duplicate is recognised and
 * dropped, and a gap simply holds the watermark until the sender's outbox
 * resends the missing one — self-healing, no timer here.
 *
 * Built first for the café's `ck*` channel (doc 45 §3.4) and deliberately
 * generic, so doc 39's own ticket can hand the same module to `FloorHost`
 * and `TableHost` as it is. No transport, no clock, no mutation: every call
 * returns new books.
 */

/** Sender key → highest contiguous seq applied. A missing key is 0. */
export type SeenBook = Readonly<Record<string, number>>;
/** Sender key → seqs received past the watermark, ascending. */
export type AheadBook = Readonly<Record<string, readonly number[]>>;

/** Doc 39's default buffer bound; the café uses `BALANCE.restaurant.seenAheadMax` (16). */
export const DEFAULT_AHEAD_MAX = 32;

export type SeenVerdict =
    /** At or below the watermark, or already buffered: re-ack, process nothing. */
    | 'duplicate'
    /** Exactly the next one: apply it (and whatever it released). */
    | 'next'
    /** Early: buffered, nothing to apply yet. */
    | 'ahead'
    /** Early, and the highest of a full buffer: dropped — the sender's resend covers it. */
    | 'overflow';

export interface SeenResult {
    seen: SeenBook;
    ahead: AheadBook;
    verdict: SeenVerdict;
    /**
     * Seqs now safe to apply, in order: `seq` itself when it was next, then
     * every buffered seq the advance made contiguous. Empty otherwise.
     */
    ready: number[];
}

export function seenOf(seen: SeenBook, from: string | number): number {
    return seen[String(from)] ?? 0;
}

/**
 * Record the arrival of `seq` from `from`.
 *
 * On `next`, the watermark advances through `seq` and then drains every
 * buffered seq that became contiguous — the caller applies `ready` in order.
 * The buffer is bounded at `aheadMax` per sender; past it the HIGHEST entry
 * is dropped, which costs only a resend (a hostile client cannot make the
 * host hold more than that).
 */
export function record(
    seen: SeenBook,
    ahead: AheadBook,
    from: string | number,
    seq: number,
    aheadMax = DEFAULT_AHEAD_MAX,
): SeenResult {
    const key = String(from);
    const mark = seen[key] ?? 0;
    const buffered = ahead[key] ?? [];
    if (!Number.isInteger(seq) || seq <= mark || buffered.includes(seq)) {
        return { seen, ahead, verdict: 'duplicate', ready: [] };
    }
    if (seq > mark + 1) {
        const next = [...buffered, seq].sort((a, b) => a - b);
        const overflow = next.length > aheadMax;
        if (overflow && next[next.length - 1] === seq) {
            return { seen, ahead, verdict: 'overflow', ready: [] };
        }
        return {
            seen,
            ahead: { ...ahead, [key]: overflow ? next.slice(0, aheadMax) : next },
            verdict: 'ahead',
            ready: [],
        };
    }
    const ready = [seq];
    let top = seq;
    const rest = [...buffered];
    while (rest.length > 0 && rest[0] === top + 1) {
        top = rest.shift()!;
        ready.push(top);
    }
    const nextAhead = { ...ahead };
    if (rest.length > 0) nextAhead[key] = rest;
    else delete nextAhead[key];
    return { seen: { ...seen, [key]: top }, ahead: nextAhead, verdict: 'next', ready };
}

/**
 * An applied intent stood for every seq of `from` through `through` (a
 * collapsed floor `move`, doc 39 §2.5.1): advance the watermark over them
 * as if each had arrived, and drop whatever of them was buffered — those
 * payloads are older copies of what was just applied. `ready` is what the
 * advance released past `through`, in order, exactly as `record` reports it.
 * At or below the watermark already, it changes nothing.
 */
export function cover(
    seen: SeenBook,
    ahead: AheadBook,
    from: string | number,
    through: number,
): { seen: SeenBook; ahead: AheadBook; ready: number[] } {
    const key = String(from);
    const mark = seen[key] ?? 0;
    if (!Number.isInteger(through) || through <= mark) return { seen, ahead, ready: [] };
    const rest = (ahead[key] ?? []).filter(seq => seq > through);
    const ready: number[] = [];
    let top = through;
    while (rest.length > 0 && rest[0] === top + 1) {
        top = rest.shift()!;
        ready.push(top);
    }
    const nextAhead = { ...ahead };
    if (rest.length > 0) nextAhead[key] = rest;
    else delete nextAhead[key];
    return { seen: { ...seen, [key]: top }, ahead: nextAhead, ready };
}

/** Forget a sender entirely — a genuine departure (doc 39 §2.7's belt and braces). */
export function prune(
    seen: SeenBook,
    ahead: AheadBook,
    from: string | number,
): { seen: SeenBook; ahead: AheadBook } {
    const key = String(from);
    const nextSeen = { ...seen };
    const nextAhead = { ...ahead };
    delete nextSeen[key];
    delete nextAhead[key];
    return { seen: nextSeen, ahead: nextAhead };
}
