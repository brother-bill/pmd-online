import {
    MAX_QUEUED_RUN_REPORTS,
    RUN_REPORT_MAX_AGE_MS,
    dequeue,
    dequeueAll,
    enqueue,
    newIdempotencyKey,
    pruneRunReports,
    queuesDiffer,
} from './registry-queue';
import type { QueuedRegistryWrite } from './registry-types';

const NOW = new Date('2026-09-10T12:00:00.000Z');

const write = (key: string, queuedAt = NOW.toISOString()): QueuedRegistryWrite<{ n: number }> => ({
    idempotencyKey: key,
    queuedAt,
    body: { n: Number(key.replace(/\D/g, '')) || 0 },
});

describe('registry offline queues (doc 28 §5)', () => {
    it('appends writes in order', () => {
        const queue = enqueue(enqueue([], write('a1')), write('b2'));
        expect(queue.map(q => q.idempotencyKey)).toEqual(['a1', 'b2']);
    });

    it('re-queuing the same key replaces it instead of duplicating the mint', () => {
        const first = enqueue([], write('a1'));
        const requeued = enqueue(first, { ...write('a1'), body: { n: 99 } });
        expect(requeued).toHaveLength(1);
        expect(requeued[0].body.n).toBe(99);
    });

    it('drops exactly the writes the server accepted', () => {
        const queue = [write('a1'), write('b2'), write('c3')];
        expect(dequeue(queue, 'b2').map(q => q.idempotencyKey)).toEqual(['a1', 'c3']);
        expect(dequeueAll(queue, ['a1', 'c3']).map(q => q.idempotencyKey)).toEqual(['b2']);
        // Draining nothing leaves the queue exactly as it was
        expect(dequeueAll(queue, [])).toHaveLength(3);
    });

    it('prunes field reports the server would refuse (48 h)', () => {
        const fresh = write('fresh', new Date(NOW.getTime() - 60_000).toISOString());
        const edge = write(
            'edge',
            new Date(NOW.getTime() - RUN_REPORT_MAX_AGE_MS + 1000).toISOString(),
        );
        const stale = write(
            'stale',
            new Date(NOW.getTime() - RUN_REPORT_MAX_AGE_MS - 1000).toISOString(),
        );
        const kept = pruneRunReports([stale, edge, fresh], NOW);
        expect(kept.map(q => q.idempotencyKey)).toEqual(['edge', 'fresh']);
    });

    it('trims the oldest past the length ceiling, keeping the newest', () => {
        const many = Array.from({ length: MAX_QUEUED_RUN_REPORTS + 10 }, (_, i) =>
            write(`r${i}`),
        );
        const kept = pruneRunReports(many, NOW);
        expect(kept).toHaveLength(MAX_QUEUED_RUN_REPORTS);
        expect(kept[kept.length - 1].idempotencyKey).toBe(`r${MAX_QUEUED_RUN_REPORTS + 9}`);
    });

    it('keeps a write whose stamp is unreadable rather than silently dropping it', () => {
        const broken = write('broken', 'whenever');
        expect(pruneRunReports([broken], NOW)).toHaveLength(1);
    });

    it('reports whether a prune actually changed anything', () => {
        const queue = [write('a1'), write('b2')];
        expect(queuesDiffer(queue, pruneRunReports(queue, NOW))).toBe(false);
        expect(queuesDiffer(queue, dequeue(queue, 'a1'))).toBe(true);
    });

    it('mints a distinct idempotency key per write', () => {
        const keys = new Set(Array.from({ length: 50 }, () => newIdempotencyKey()));
        expect(keys.size).toBe(50);
        // …and specs can pin it down
        expect(newIdempotencyKey(() => 'fixed')).toBe('fixed');
    });
});
