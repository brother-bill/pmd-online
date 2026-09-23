import { BALANCE } from '../../config/balance.config';
import type { Outbox } from './intent-outbox';
import {
    allocate,
    createOutbox,
    dueAt,
    giveUpAt,
    reanchorOutbox,
    retireThrough,
    supersede,
} from './intent-outbox';
import { record } from './intent-seen';

/**
 * Doc 39 §2.5's outbox with the café's timing (doc 45 §3.4: 150 ms × 20).
 * The clock is a number the spec passes in.
 */
const TIMING = {
    intervalMs: BALANCE.restaurant.outboxIntervalMs,
    maxTries: BALANCE.restaurant.outboxMaxTries,
};

interface Msg {
    kind: string;
    n: number;
}

function fill(count: number, kind = 'ia'): Outbox<Msg> {
    let box = createOutbox<Msg>();
    for (let n = 1; n <= count; n++) box = allocate(box, { kind, n }, 0, kind).box;
    return box;
}

describe('intent-outbox', () => {
    it('numbers intents 1, 2, 3 and holds each until the watermark reaches it', () => {
        const box = fill(3);
        expect(box.entries.map(e => e.seq)).toEqual([1, 2, 3]);
        expect(box.entries[0]).toMatchObject({ tries: 1, firstSentAt: 0, lastSentAt: 0 });
        const retired = retireThrough(box, 2);
        expect(retired.entries.map(e => e.seq)).toEqual([3]);
        expect(retired.seq).toBe(3);
        expect(retireThrough(retired, 2)).toBe(retired);
        expect(allocate(retired, { kind: 'ia', n: 4 }, 0).entry.seq).toBe(4);
    });

    it('resends every unacked entry after the interval, oldest first, and counts the tries', () => {
        const box = fill(3);
        expect(dueAt(box, TIMING.intervalMs - 1, TIMING).due).toEqual([]);
        const first = dueAt(box, TIMING.intervalMs, TIMING);
        expect(first.due.map(e => e.seq)).toEqual([1, 2, 3]);
        expect(first.box.entries.every(e => e.tries === 2 && e.lastSentAt === TIMING.intervalMs)).toBe(true);
        expect(dueAt(first.box, TIMING.intervalMs + 1, TIMING).due).toEqual([]);
    });

    it('gives up after 20 tries — 3 s at 150 ms — and never resends a spent entry', () => {
        let box = fill(1);
        let now = 0;
        let resends = 0;
        for (;;) {
            now += TIMING.intervalMs;
            const tick = dueAt(box, now, TIMING);
            resends += tick.due.length;
            box = tick.box;
            const quit = giveUpAt(box, now, TIMING);
            if (quit.given.length > 0) {
                expect(quit.given.map(e => e.seq)).toEqual([1]);
                box = quit.box;
                break;
            }
        }
        expect(resends).toBe(TIMING.maxTries - 1);
        expect(now).toBe(TIMING.intervalMs * TIMING.maxTries);
        expect(box.entries).toEqual([]);
    });

    it('supersedes stale movement by rewriting it, never by dropping a seq', () => {
        let box = createOutbox<Msg>();
        box = allocate(box, { kind: 'mv', n: 1 }, 0, 'mv').box;
        box = allocate(box, { kind: 'ia', n: 2 }, 0, 'ia').box;
        box = supersede(box, 'mv', { kind: 'mv', n: 3 });
        box = allocate(box, { kind: 'mv', n: 3 }, 0, 'mv').box;
        expect(box.entries.map(e => [e.seq, e.payload.n])).toEqual([[1, 3], [2, 2], [3, 3]]);
        expect(supersede(box, 'wk', { kind: 'wk', n: 0 })).toBe(box);
    });

    it('with intent-seen, delivers every seq exactly once through loss and reordering', () => {
        // A lossy link: drop every third send, deliver the rest in reverse batches.
        let box = createOutbox<number>();
        let seen = {};
        let ahead = {};
        const applied: number[] = [];
        let now = 0;
        let sends = 0;
        const deliver = (entries: readonly { seq: number }[]) => {
            for (const entry of [...entries].reverse()) {
                if (++sends % 3 === 0) continue;
                const result = record(seen, ahead, 'me', entry.seq, 16);
                seen = result.seen;
                ahead = result.ahead;
                applied.push(...result.ready);
            }
            box = retireThrough(box, (seen as Record<string, number>)['me'] ?? 0);
        };
        for (let n = 0; n < 30; n++) {
            const { box: next, entry } = allocate(box, n, now);
            box = next;
            deliver([entry]);
        }
        for (let round = 0; round < 40 && box.entries.length > 0; round++) {
            now += TIMING.intervalMs;
            const tick = dueAt(box, now, TIMING);
            box = tick.box;
            deliver(tick.due);
        }
        expect(box.entries).toEqual([]);
        expect(applied).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    });

    it('re-anchors after a snapshot: never below what the host saw, and retires it', () => {
        const box = fill(3);
        expect(reanchorOutbox(box, 2)).toMatchObject({ seq: 3, entries: [{ seq: 3 }] });
        const fresh = reanchorOutbox(createOutbox<Msg>(), 12);
        expect(fresh.seq).toBe(12);
        expect(allocate(fresh, { kind: 'ia', n: 1 }, 0).entry.seq).toBe(13);
    });
});
