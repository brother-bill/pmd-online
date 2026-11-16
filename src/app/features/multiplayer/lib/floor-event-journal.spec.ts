import { BALANCE } from '../../../shared/config/balance.config';
import { FloorEventJournal } from './floor-event-journal';
import { parseFloorHistoryPage, parseFloorHistoryRequest } from './parse';
import type { FloorEvent } from './protocol';

const request = { floor: 1, requestId: 1, afterSeq: 0 };
const event = (seq: number): FloorEvent => ({ seq, floor: 1,
    body: { kind: 'enemyEffectSet', enemyId: 'enemy', byPeerId: 'peer', status: ['burn'] } });

describe('floor event journal', () => {
    it('retains a bounded contiguous suffix and reports evicted or missing history explicitly', () => {
        const journal = new FloorEventJournal();
        const last = BALANCE.floorEventHistoryLimit + 1;
        for (let seq = 1; seq <= last; seq++) journal.record(event(seq));
        expect(journal.page(request, last).events).toBeNull();
        const page = journal.page({ ...request, afterSeq: 1 }, last);
        expect(page.events).toHaveLength(BALANCE.floorEventReplayPageSize);
        expect(page.events?.[0].seq).toBe(2);
        expect(parseFloorHistoryPage(page)).toEqual(page);
        expect(journal.page({ ...request, afterSeq: last + 1 }, last).events).toBeNull();
        journal.record(event(last + 2));
        expect(journal.page({ ...request, afterSeq: last }, last + 2).events).toBeNull();
    });

    it('ignores hash side-channel events and duplicates, and protects payloads from scene mutation', () => {
        const journal = new FloorEventJournal();
        const original = event(1);
        journal.record(original);
        if (original.body.kind === 'enemyEffectSet') original.body.status?.push('poison');
        journal.record(original);
        journal.record({ seq: 1, floor: 1, body: { kind: 'stateHash', hash: 42 } });
        journal.record(event(2));
        expect(journal.page(request, 2).events).toEqual([event(1), event(2)]);
        journal.clear();
        expect(journal.page(request, 2).events).toBeNull();
        expect(journal.page(request, 0).events).toEqual([]);
    });
});

describe('floor history parse gate', () => {
    it('accepts valid pages and explicit unavailable replies', () => {
        expect(parseFloorHistoryRequest(request)).toEqual(request);
        for (const page of [
            { ...request, throughSeq: 2, events: [event(1), event(2)] },
            { ...request, throughSeq: 0, events: [] },
            { ...request, afterSeq: 10, throughSeq: 2, events: null },
        ]) expect(parseFloorHistoryPage(JSON.parse(JSON.stringify(page)))).toEqual(page);
    });

    it('rejects malformed, oversized, cross-floor, duplicate, incomplete, and hash-bearing pages', () => {
        for (const raw of [null, [], {}, { ...request, requestId: -1 }, { ...request, afterSeq: 0.5 }]) {
            expect(parseFloorHistoryRequest(raw)).toBeNull();
            expect(parseFloorHistoryPage(raw)).toBeNull();
        }
        for (const events of [
            [event(1), event(1)],
            [event(1)],
            [event(1), { ...event(2), floor: 2 }],
            [event(1), { ...event(2), body: { kind: 'unknown' } }],
            [event(1), { ...event(2), body: { kind: 'stateHash', hash: 0 } }],
            Array.from({ length: BALANCE.floorEventReplayPageSize + 1 }, (_, i) => event(i + 1)),
        ]) expect(parseFloorHistoryPage({ ...request, throughSeq: 2, events })).toBeNull();
        expect(parseFloorHistoryPage({ ...request, throughSeq: Infinity, events: null })).toBeNull();
    });
});
