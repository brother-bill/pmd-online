/**
 * Superseding a free `move` without losing the path (doc 39 §2.5.1) — the
 * sender's pure half.
 *
 * A free step the host has not acknowledged yet need not be resent as the
 * stale tile it was: when a newer free step is submitted, every unacked
 * free step in the run before it is rewritten to land where the newest one
 * does, and carries in `via` its own tile and each later one, in order.
 * Whichever of those seqs reaches the host first moves the player there in
 * ONE `peerMoved` that still names every tile walked, and the host advances
 * its watermark over the seqs it stood for (`cover` in `intent-seen.ts`), so
 * the later copies are duplicates. An entry the host already applied is
 * dropped as a duplicate as before; the next one in the run carries the
 * rest of the walk from there.
 *
 * Three rules keep it honest:
 * - **Only free steps collapse.** A step that spends round allowance, a
 *   shopkeeper swap and a swap offer each stay their own entry, and break
 *   the run, so a collapse can never refund a turn or reorder a step
 *   around another intent (a `claimItem` stays behind the step that
 *   reached its tile).
 * - **The run is contiguous.** Its seqs end at the outbox's last one, one
 *   apart, because the host reads `via.length` as "the next N seqs".
 * - **Bounded at `MOVE_VIA_MAX`.** A run whose first entry would carry more
 *   than that starts a new run instead: truncating a path is the silent
 *   drop the owner ruled out (Q7), so the new step queues.
 */
import type { FloorIntent, GridPos } from './protocol';
import { MOVE_VIA_MAX } from './protocol';
import type { Outbox, OutboxEntry } from './intent-outbox';
import { allocate } from './intent-outbox';

export type MoveIntent = Extract<FloorIntent, { kind: 'move' }>;

/** Outbox `kind` of a collapsible run: one prefix, the run's first seq after it. */
const RUN_PREFIX = 'move@';

/** The tile this entry's own step landed on, before any rewrite. */
function ownStep(payload: FloorIntent): GridPos {
    const move = payload as MoveIntent;
    return move.via?.[0] ?? move.to;
}

/** The trailing run of collapsible moves the next free step may join. */
function trailingRun(box: Outbox<FloorIntent>): OutboxEntry<FloorIntent>[] {
    const last = box.entries[box.entries.length - 1];
    if (!last || last.seq !== box.seq || !last.kind?.startsWith(RUN_PREFIX)) return [];
    const run: OutboxEntry<FloorIntent>[] = [];
    for (let i = box.entries.length - 1; i >= 0; i--) {
        const entry = box.entries[i];
        if (entry.kind !== last.kind || entry.seq !== last.seq - run.length) break;
        run.unshift(entry);
    }
    return run;
}

/**
 * Number a FREE step and fold the unacked free steps before it into it.
 * The caller decides that `intent` is free (`isSpendingIntent`) and sends
 * the returned entry now; rewritten entries go out on their next resend.
 * `collapsed` is how many older entries now carry this step.
 */
export function collapseFreeStep(
    box: Outbox<FloorIntent>,
    intent: MoveIntent,
    now: number,
): { box: Outbox<FloorIntent>; entry: OutboxEntry<FloorIntent>; collapsed: number } {
    const step: MoveIntent = { ...intent };
    delete step.via;
    const run = trailingRun(box);
    if (run.length === 0 || run.length > MOVE_VIA_MAX) {
        const allocated = allocate(box, step as FloorIntent, now, `${RUN_PREFIX}${box.seq + 1}`);
        return { ...allocated, collapsed: 0 };
    }
    const tiles = run.map(entry => ownStep(entry.payload));
    const rewritten = new Map(run.map((entry, i) => [
        entry.seq,
        { ...step, to: { ...step.to }, via: tiles.slice(i).map(tile => ({ ...tile })) } as FloorIntent,
    ]));
    const folded: Outbox<FloorIntent> = {
        seq: box.seq,
        entries: box.entries.map(entry => {
            const payload = rewritten.get(entry.seq);
            return payload ? { ...entry, payload } : entry;
        }),
    };
    const allocated = allocate(folded, step as FloorIntent, now, run[0].kind);
    return { ...allocated, collapsed: run.length };
}
