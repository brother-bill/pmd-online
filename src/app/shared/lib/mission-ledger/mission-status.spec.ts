import type { Mission } from '@singularity/pmd-contracts';
import {
    canTransitionMission,
    frozenClientBoxes,
    isMissionClaimReceiptOf,
    isTreasureHunt,
    missionBoardView,
    missionClaimRankReceipt,
    missionClaimReceipt,
    missionForPickup,
    normaliseMissionDocs,
    turnedInDay,
    staleMissionClaimReceipts,
    unfinishableEscortJobs,
} from './mission-status';

/**
 * The ledger rules behind the owner's 2026-09-23 report: two Mt. Thunder
 * jobs, one finished, both paid, and the second left reading "Accepted".
 */

function mission(over: Partial<Mission> & Pick<Mission, 'id'>): Mission {
    return {
        kind: 'daily',
        type: 'find-item',
        dungeonId: 'mt-thunder',
        targetFloor: 3,
        client: 'Pichu',
        target: 'oran_berry',
        difficulty: 2,
        reward: { money: 200, rp: 20 },
        ...over,
    };
}

interface Doc {
    id: string;
    status: string;
    progress: Record<string, boolean>;
    acceptedAt: string;
}

function doc(id: string, over: Partial<Doc> = {}): Doc {
    return { id, status: 'accepted', progress: {}, acceptedAt: '2026-09-23T08:00:00.000Z', ...over };
}

describe('frozenClientBoxes', () => {
    it("names the box of each open treasure hunt found in that dungeon, and no other job's item", () => {
        const row = (over: Partial<Mission>, state: Partial<Doc> = {}) => ({
            ...doc('daily-a', { progress: { found: true }, ...state }),
            missionJson: mission({ id: 'daily-a', variant: 'treasure-hunt', target: 'box_deluxe', ...over }) as unknown as Record<string, unknown>,
        });
        expect(frozenClientBoxes([row({}), row({})], 'mt-thunder')).toEqual(['box_deluxe', 'box_deluxe']);
        expect(frozenClientBoxes([
            row({}, { progress: {} }), row({}, { status: 'completed' }), row({ dungeonId: 'tiny-woods' }), row({ variant: undefined }),
        ], 'mt-thunder')).toEqual([]);
    });
});

describe('missionForPickup — one pickup, one job', () => {
    it("never gives a treasure hunt an ordinary pickup, and still finds the plain job behind it", () => {
        const hunt = mission({ id: 'daily-a', variant: 'treasure-hunt', target: 'box_deluxe' });
        const find = mission({ id: 'daily-b', target: 'box_deluxe' });
        expect(isTreasureHunt(hunt)).toBe(true);
        expect(isTreasureHunt(find)).toBe(false);
        expect(missionForPickup([{ doc: doc('daily-a'), mission: hunt }], 'box_deluxe')).toBeNull();
        const both = [{ doc: doc('daily-a'), mission: hunt }, { doc: doc('daily-b'), mission: find }];
        expect(missionForPickup(both, 'box_deluxe')?.mission.id).toBe('daily-b');
    });

    it('satisfies only the OLDEST of two same-dungeon, same-item jobs', () => {
        const entries = [
            { doc: doc('daily-b', { acceptedAt: '2026-09-23T09:00:00.000Z' }), mission: mission({ id: 'daily-b' }) },
            { doc: doc('daily-a', { acceptedAt: '2026-09-23T08:00:00.000Z' }), mission: mission({ id: 'daily-a' }) },
        ];

        expect(missionForPickup(entries, 'oran_berry')?.mission.id).toBe('daily-a');
    });

    it('lets a second identical item satisfy the next job, and a third nothing', () => {
        const entries = [
            { doc: doc('daily-a'), mission: mission({ id: 'daily-a' }) },
            { doc: doc('daily-b'), mission: mission({ id: 'daily-b' }) },
        ];
        // The scene writes `found` onto its own copy of the doc, exactly so.
        const pick = () => {
            const hit = missionForPickup(entries, 'oran_berry');
            if (hit) hit.doc = { ...hit.doc, progress: { ...hit.doc.progress, found: true } };
            return hit?.mission.id ?? null;
        };

        // Same accept instant: the id breaks the tie, so every client agrees.
        expect(pick()).toBe('daily-a');
        expect(pick()).toBe('daily-b');
        expect(pick()).toBeNull();
    });

    it('never picks a teammate’s job, a finished job or another item’s job', () => {
        const entries = [
            { doc: null, mission: mission({ id: 'theirs' }) },
            { doc: doc('done', { status: 'completed' }), mission: mission({ id: 'done' }) },
            { doc: doc('claimed', { status: 'claimed' }), mission: mission({ id: 'claimed' }) },
            { doc: doc('other'), mission: mission({ id: 'other', target: 'apple' }) },
            { doc: doc('outlaw'), mission: mission({ id: 'outlaw', type: 'defeat-outlaw' }) },
        ];

        expect(missionForPickup(entries, 'oran_berry')).toBeNull();
    });
});

describe('canTransitionMission — the status state machine', () => {
    it('allows only open → accepted → completed → claimed', () => {
        expect(canTransitionMission('open', 'accepted')).toBe(true);
        expect(canTransitionMission('accepted', 'completed')).toBe(true);
        expect(canTransitionMission('completed', 'claimed')).toBe(true);
    });

    it('refuses everything else: claimed is terminal, nothing skips or goes back', () => {
        expect(canTransitionMission('claimed', 'completed')).toBe(false);
        expect(canTransitionMission('claimed', 'accepted')).toBe(false);
        expect(canTransitionMission('completed', 'accepted')).toBe(false);
        expect(canTransitionMission('accepted', 'claimed')).toBe(false);
        expect(canTransitionMission('open', 'completed')).toBe(false);
        expect(canTransitionMission('garbage', 'completed')).toBe(false);
    });
});

describe('missionBoardView — the board reads status and nothing else', () => {
    it('heals the owner’s shape: a claimed job is neither on the Accepted tab nor "Accepted"', () => {
        // The save as the owner left it: both Mt. Thunder jobs claimed (one
        // of them paid by the old fan-out), plus a job still in progress.
        const docs = [
            doc('daily-2026-09-23-1', { status: 'claimed' }),
            doc('daily-2026-09-23-2', { status: 'claimed' }),
            doc('daily-2026-09-23-5'),
            doc('daily-2026-09-23-6', { status: 'completed' }),
        ];

        const view = missionBoardView(docs);

        expect(view.active.map(d => d.id)).toEqual(['daily-2026-09-23-5', 'daily-2026-09-23-6']);
        expect([...view.taken]).toEqual(['daily-2026-09-23-5', 'daily-2026-09-23-6']);
        expect([...view.claimed]).toEqual(['daily-2026-09-23-1', 'daily-2026-09-23-2']);
    });
});

describe('missionBoardView — the Accepted tab\'s "Turned in" section (doc 82 §9)', () => {
    type Claimed = Doc & { boardDate?: string; claim?: { at: string } };
    const claimed = (id: string, over: Partial<Claimed> = {}): Claimed => ({ ...doc(id, { status: 'claimed' }), ...over });

    it("lists the jobs turned in on today's and yesterday's game days, newest first", () => {
        const docs: Claimed[] = [
            claimed('daily-2026-12-16-1', { boardDate: '2026-12-16', claim: { at: '2026-12-16T15:00:00.000Z' } }),
            claimed('daily-2026-12-17-2', { boardDate: '2026-12-17', claim: { at: '2026-12-17T15:00:00.000Z' } }),
            claimed('daily-2026-12-15-3', { boardDate: '2026-12-15', claim: { at: '2026-12-15T15:00:00.000Z' } }),
            // A rescue has no board day: its record says when.
            claimed('player-rescue-7', { boardDate: '', claim: { at: '2026-12-17T13:00:00.000Z' } }),
            doc('daily-2026-12-17-4', { status: 'completed' }),
        ];

        const view = missionBoardView(docs, '2026-12-17');

        expect(view.turnedIn.map(d => d.id)).toEqual(['daily-2026-12-17-2', 'player-rescue-7', 'daily-2026-12-16-1']);
        expect(view.active.map(d => d.id)).toEqual(['daily-2026-12-17-4']);
    });

    it('reads the claim on the game day, which turns at 02:00 in New York, not at UTC midnight', () => {
        // 01:00 in New York on the 16th's civil night is still game day the 15th.
        expect(turnedInDay({ claim: { at: '2026-12-16T06:00:00.000Z' } })).toBe('2026-12-15');
        expect(turnedInDay({ claim: { at: '2026-12-16T12:00:00.000Z' } })).toBe('2026-12-16');
    });

    it("falls back to the board's day for a doc claimed with no record, and leaves out one with neither", () => {
        const docs: Claimed[] = [
            claimed('daily-2026-12-16-1', { boardDate: '2026-12-16' }),
            claimed('daily-2026-12-14-2', { boardDate: '2026-12-14' }),
            claimed('story-rumor', { boardDate: '' }),
            claimed('player-rescue-code-ABC', { boardDate: '', claim: { at: 'not a time' } }),
        ];

        expect(missionBoardView(docs, '2026-12-17').turnedIn.map(d => d.id)).toEqual(['daily-2026-12-16-1']);
        expect(turnedInDay({ boardDate: '', claim: { at: 'not a time' } })).toBeNull();
    });

    it("keeps a claim dated after today: an unsynced clock a day behind reads today's claim as tomorrow's", () => {
        const docs = [claimed('daily-2026-12-18-1', { boardDate: '2026-12-18', claim: { at: '2026-12-18T15:00:00.000Z' } })];
        expect(missionBoardView(docs, '2026-12-17').turnedIn).toHaveLength(1);
    });

    it('is empty without a day to measure from', () => {
        const docs = [claimed('daily-2026-12-17-1', { boardDate: '2026-12-17' })];
        expect(missionBoardView(docs).turnedIn).toEqual([]);
        expect(missionBoardView(docs, 'not-a-day').turnedIn).toEqual([]);
    });
});

describe('normaliseMissionDocs — load-time repair', () => {
    it('has nothing to repair in a healthy save, the owner’s included', () => {
        expect(
            normaliseMissionDocs([
                doc('a', { status: 'claimed' }),
                doc('b', { status: 'completed' }),
                doc('c'),
            ]),
        ).toEqual([]);
    });

    it('returns an unknown status to accepted, which pays nothing', () => {
        expect(normaliseMissionDocs([doc('a', { status: 'done' })])).toEqual([
            { id: 'a', from: 'done', to: 'accepted', reason: 'unknown status' },
        ]);
    });
});

describe('unfinishableEscortJobs — escorts to floor 1 leave the save (owner ruling 2026-12-04)', () => {
    const stored = (id: string, over: Partial<Mission>, status = 'accepted') => ({
        ...doc(id, { status }),
        missionJson: mission({ id, ...over }) as unknown as Record<string, unknown>,
    });

    it('names an accepted escort to floor 1, and nothing else', () => {
        const docs = [
            stored('escort-b1', { type: 'escort', targetFloor: 1 }),
            stored('escort-b2', { type: 'escort', targetFloor: 2 }),
            stored('rescue-b1', { type: 'rescue', targetFloor: 1 }),
            stored('find-b1', { type: 'find-item', targetFloor: 1 }),
        ];
        expect(unfinishableEscortJobs(docs).map(d => d.id)).toEqual(['escort-b1']);
    });

    it('treats an unknown status as accepted, and keeps a completed or claimed one', () => {
        const docs = [
            stored('odd', { type: 'escort', targetFloor: 1 }, 'done'),
            stored('done', { type: 'escort', targetFloor: 1 }, 'completed'),
            stored('paid', { type: 'escort', targetFloor: 1 }, 'claimed'),
        ];
        expect(unfinishableEscortJobs(docs).map(d => d.id)).toEqual(['odd']);
    });

    it('leaves a doc whose mission has no numeric floor alone', () => {
        const broken = { ...doc('broken'), missionJson: { type: 'escort' } };
        expect(unfinishableEscortJobs([broken])).toEqual([]);
    });
});

describe('the turn-in receipts (doc 82 §6)', () => {
    const receipts = (id: string, tiers: number[] = []) => ({
        [missionClaimReceipt(id)]: true,
        ...Object.fromEntries(tiers.map(tier => [missionClaimRankReceipt(id, tier), true])),
    });

    it('names a receipt and its rank receipts under the mission id', () => {
        expect(missionClaimReceipt('daily-2026-12-17-1')).toBe('claim:daily-2026-12-17-1');
        expect(missionClaimRankReceipt('daily-2026-12-17-1', 3)).toBe('claim:daily-2026-12-17-1:rank:3');
        expect(isMissionClaimReceiptOf('claim:a', 'a')).toBe(true);
        expect(isMissionClaimReceiptOf('claim:a:rank:2', 'a')).toBe(true);
        // A job whose id merely starts with another's owns none of its flags.
        expect(isMissionClaimReceiptOf('claim:a-2', 'a')).toBe(false);
        expect(isMissionClaimReceiptOf('claim:a-2:rank:1', 'a')).toBe(false);
    });

    it('a healthy save has nothing to sweep', () => {
        expect(staleMissionClaimReceipts({}, [])).toEqual([]);
        expect(staleMissionClaimReceipts({ 'story.seen': true }, [{ id: 'a', status: 'claimed' }])).toEqual([]);
    });

    it("sweeps a claimed job's receipt and its rank receipts (the tab died between the flip and the clear)", () => {
        expect(staleMissionClaimReceipts(receipts('a', [2, 3]), [{ id: 'a', status: 'claimed' }])).toEqual([
            'claim:a',
            'claim:a:rank:2',
            'claim:a:rank:3',
        ]);
    });

    it("sweeps a missing job's receipts", () => {
        expect(staleMissionClaimReceipts(receipts('gone', [1]), [])).toEqual(['claim:gone', 'claim:gone:rank:1']);
    });

    it("keeps a completed job's receipts: they are the record that its money was paid", () => {
        expect(staleMissionClaimReceipts(receipts('a', [2]), [{ id: 'a', status: 'completed' }])).toEqual([]);
    });

    it('sweeps only what is stale, and never a flag that is not a receipt', () => {
        const flags = { ...receipts('live', [1]), ...receipts('paid'), ...receipts('live-2'), 'story.claimed': true };
        const docs = [
            { id: 'live', status: 'completed' },
            { id: 'paid', status: 'claimed' },
        ];
        // `live-2` has no doc of its own; `live`'s doc does not own it.
        expect(staleMissionClaimReceipts(flags, docs)).toEqual(['claim:paid', 'claim:live-2']);
    });
});
