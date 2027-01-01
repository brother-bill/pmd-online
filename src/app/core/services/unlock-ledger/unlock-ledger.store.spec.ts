import { TestBed } from '@angular/core/testing';
import { UNLOCK_LEDGER_CONFIG } from '@singularity/pmd-contracts';
import { UnlockLedgerStore } from './unlock-ledger.store';
import { DatabaseService } from '../database/database.service';
import { fakeDatabaseService } from '../database/database.testing';
import type { PmdProfile } from '../database/database.service';

/**
 * The unlock audit ledger's outbox (owner 2026-09-21).
 *
 * Two properties carry the whole design and both are asserted here:
 *
 *  1. **The snapshot is taken at GRANT time.** It has to describe the save as
 *     it stood when the unlock happened, because that is the claim the server
 *     audits. A snapshot recomputed at flush would launder a fabricated unlock
 *     through a save that had since caught up.
 *  2. **Recording can never break what it records.** An unlock is the
 *     player's the moment the game grants it; an outbox row is bookkeeping.
 *     Every method here swallows its own failures, and the specs prove it with
 *     a database that is simply gone.
 */

/** A story record with every map present, as `PmdStoryRecord` declares them. */
function story(beats: Record<string, boolean>): PmdProfile['story'] {
    return { beats, choices: {}, witnessed: {} };
}

function profile(overrides: Partial<PmdProfile> = {}): PmdProfile {
    return {
        id: 'main',
        teamName: 'Rescue Team',
        money: 0,
        rankPoints: 0,
        storyFlags: {},
        updatedAt: '2026-09-01T00:00:00.000Z',
        ...overrides,
    };
}

function build(seed: Parameters<typeof fakeDatabaseService>[0] = {}) {
    const fake = fakeDatabaseService(seed);
    TestBed.configureTestingModule({
        providers: [{ provide: DatabaseService, useValue: fake.service }],
    });
    return { store: TestBed.inject(UnlockLedgerStore), fake };
}

describe('UnlockLedgerStore.snapshot', () => {
    it('names what the save held, from the profile handed in and one progress read', async () => {
        const { store } = build({
            progress: {
                clearedIds: ['mt-blaze'],
                unlockedIds: ['mt-blaze', 'sky-tower'],
                arrivedRegionIds: ['home-shore'],
            },
        });

        const snapshot = await store.snapshot(
            profile({ rankPoints: 820, story: story({ 'spine.act1.awakening': true }) }),
        );

        expect(snapshot).toMatchObject({
            clearedIds: ['mt-blaze'],
            unlockedIds: ['mt-blaze', 'sky-tower'],
            regionIds: ['home-shore'],
            rankPoints: 820,
        });
    });

    it('strips the `spine.` storage prefix so a beat id means one thing', async () => {
        // The gate grammar speaks `act1.awakening`; the record stores
        // `spine.act1.awakening`. The server compares beat ids from this
        // snapshot against beat ids from other rows of the same ledger, so the
        // two have to be spelled the same way on both sides of the wire.
        const { store } = build();

        const snapshot = await store.snapshot(
            profile({ story: story({ 'spine.act1.awakening': true }) }),
        );

        expect(snapshot.beats).toEqual(['act1.awakening']);
    });

    it('carries only the beats that are actually set', async () => {
        const { store } = build();

        const snapshot = await store.snapshot(
            profile({
                story: story({
                    'spine.act1.awakening': true,
                    'spine.act1.unfinished': false,
                }),
            }),
        );

        expect(snapshot.beats).toEqual(['act1.awakening']);
    });

    it('caps each id list at the contract ceiling rather than sending a 400', async () => {
        // Over the cap the server's Zod schema refuses the whole EVENT, and a
        // refused event strands every row queued behind it. A truncated
        // snapshot claims fewer prerequisites, which is never the more
        // credible direction — so truncating is the safe failure.
        const over = UNLOCK_LEDGER_CONFIG.maxSnapshotIds + 10;
        const { store } = build({
            progress: { clearedIds: Array.from({ length: over }, (_, i) => `d-${i}`) },
        });

        const snapshot = await store.snapshot(profile());

        expect(snapshot.clearedIds).toHaveLength(UNLOCK_LEDGER_CONFIG.maxSnapshotIds);
    });

    it('folds in the extras the run-derived kinds need', async () => {
        const { store } = build();

        const snapshot = await store.snapshot(profile(), {
            run: { dungeonId: 'the-pit', floor: 50, seed: '7' },
            prizeSource: 'pit-trial',
            homeTier: 2,
        });

        expect(snapshot.run).toEqual({ dungeonId: 'the-pit', floor: 50, seed: '7' });
        expect(snapshot.prizeSource).toBe('pit-trial');
        expect(snapshot.homeTier).toBe(2);
    });

    it('carries an explicit "no home" as null, not as an absent field', async () => {
        // The server reads the two differently: null is "owns none", absent
        // is "not stated" (a pre-2026-09-23 baseline).
        const { store } = build();

        const snapshot = await store.snapshot(profile(), { homeTier: null });

        expect(snapshot.homeTier).toBeNull();
        expect('homeTier' in (await store.snapshot(profile()))).toBe(false);
    });

    it('reads a doc with no `unlockedIds` through the backfill the game opens doors with', async () => {
        const { store } = build({
            progress: { highestUnlockedIndex: 1, clearedIds: [], unlockedIds: undefined },
        });

        const snapshot = await store.snapshot(profile());

        expect(snapshot.unlockedIds).toEqual(['tiny-woods']);
    });

    it('asks again for a progress it could not read, rather than stating a save with nothing in it', async () => {
        const { store, fake } = build({
            progress: { clearedIds: ['mt-blaze'], unlockedIds: ['mt-blaze', 'sky-tower'], arrivedRegionIds: ['home-shore'] },
        });
        const read = vi.spyOn(fake.service, 'getProgress').mockRejectedValueOnce(new Error('The read failed'));

        expect(await store.snapshot(profile())).toMatchObject({
            clearedIds: ['mt-blaze'],
            unlockedIds: ['mt-blaze', 'sky-tower'],
            regionIds: ['home-shore'],
        });
        expect(read).toHaveBeenCalledTimes(2);
    });

    it('still answers when the progress read is not there at all', async () => {
        // A stand-in without the method throws synchronously, which is not a
        // rejected promise and would sail past a bare `.catch`. Proven rather
        // than assumed, because the caller is `awardRp`.
        TestBed.configureTestingModule({
            providers: [{ provide: DatabaseService, useValue: {} }],
        });
        const store = TestBed.inject(UnlockLedgerStore);

        await expect(store.snapshot(profile({ rankPoints: 40 }))).resolves.toMatchObject({
            clearedIds: [],
            rankPoints: 40,
        });
    });
});

describe('UnlockLedgerStore.record', () => {
    it('queues a row with a fresh id and the snapshot it was given', async () => {
        const { store, fake } = build();

        await store.record('story-beat', 'act1.awakening', await store.snapshot(profile()));

        const rows = fake.collections.pmdUnlockLedger.rows;
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
            kind: 'story-beat',
            unlockId: 'act1.awakening',
            status: 'queued',
        });
        expect(String(rows[0]['id']).length).toBeGreaterThan(7);
    });

    it('dates the row when the caller says the unlock landed, if it says', async () => {
        const { store, fake } = build();

        await store.record('story-beat', 'act1.awakening', await store.snapshot(profile()), {
            occurredAt: '2026-09-23T00:40:00.000Z',
        });

        expect(fake.collections.pmdUnlockLedger.rows[0]['occurredAt']).toBe(
            '2026-09-23T00:40:00.000Z',
        );
    });

    it('mints a distinct id per row, so two unlocks are two records', async () => {
        const { store, fake } = build();

        await store.record('story-beat', 'a', await store.snapshot(profile()));
        await store.record('story-beat', 'b', await store.snapshot(profile()));

        const ids = fake.collections.pmdUnlockLedger.rows.map(r => r['id']);
        expect(new Set(ids).size).toBe(2);
    });

    it('never throws when the database is gone', async () => {
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: DatabaseService,
                    useValue: {
                        collections: async () => {
                            throw new Error('IndexedDB quota exceeded');
                        },
                    },
                },
            ],
        });
        const store = TestBed.inject(UnlockLedgerStore);

        await expect(
            store.record('rank-tier', '4', {
                clearedIds: [],
                unlockedIds: [],
                regionIds: [],
                beats: [],
                rankPoints: 820,
            }),
        ).resolves.toBeUndefined();
    });
});

describe('UnlockLedgerStore queue drain', () => {
    it('returns queued rows oldest first, bounded by the batch ceiling', async () => {
        const { store } = build({
            unlockLedger: [
                { id: 'c', kind: 'story-beat', unlockId: 'c', occurredAt: '2026-09-03T00:00:00.000Z', snapshot: {}, status: 'queued' },
                { id: 'a', kind: 'story-beat', unlockId: 'a', occurredAt: '2026-09-01T00:00:00.000Z', snapshot: {}, status: 'queued' },
                { id: 'b', kind: 'story-beat', unlockId: 'b', occurredAt: '2026-09-02T00:00:00.000Z', snapshot: {}, status: 'queued' },
            ],
        });

        expect((await store.queued()).map(r => r.id)).toEqual(['a', 'b', 'c']);
        expect((await store.queued(2)).map(r => r.id)).toEqual(['a', 'b']);
    });

    it('leaves already-sent rows out of the next batch', async () => {
        const { store } = build({
            unlockLedger: [
                { id: 'a', kind: 'story-beat', unlockId: 'a', occurredAt: '2026-09-01T00:00:00.000Z', snapshot: {}, status: 'sent' },
                { id: 'b', kind: 'story-beat', unlockId: 'b', occurredAt: '2026-09-02T00:00:00.000Z', snapshot: {}, status: 'queued' },
            ],
        });

        expect((await store.queued()).map(r => r.id)).toEqual(['b']);
    });

    it('settles only the ids the server named', async () => {
        const { store, fake } = build({
            unlockLedger: [
                { id: 'a', kind: 'story-beat', unlockId: 'a', occurredAt: '2026-09-01T00:00:00.000Z', snapshot: {}, status: 'queued' },
                { id: 'b', kind: 'story-beat', unlockId: 'b', occurredAt: '2026-09-02T00:00:00.000Z', snapshot: {}, status: 'queued' },
            ],
        });

        await store.settle(['a']);

        const byId = new Map(fake.collections.pmdUnlockLedger.rows.map(r => [r['id'], r['status']]));
        expect(byId.get('a')).toBe('sent');
        expect(byId.get('b')).toBe('queued');
    });

    it('prunes the sent tail but never the baseline', async () => {
        // The baseline is the durable marker that says this device already
        // stated its cold start. Pruned away, every session would emit another
        // one at the server — which is harmless but noisy, and noise is the
        // one thing this ledger cannot afford.
        const overflow = UnlockLedgerStore.TOMBSTONE_LIMIT + 5;
        const { store, fake } = build({
            unlockLedger: [
                { id: 'baseline-row', kind: 'baseline', unlockId: 'baseline', occurredAt: '2026-09-01T00:00:00.000Z', snapshot: {}, status: 'sent', sentAt: '2026-09-01T00:00:00.000Z' },
                ...Array.from({ length: overflow }, (_, i) => ({
                    id: `sent-${String(i).padStart(4, '0')}`,
                    kind: 'story-beat',
                    unlockId: `b-${i}`,
                    occurredAt: '2026-09-02T00:00:00.000Z',
                    snapshot: {},
                    status: 'sent',
                    sentAt: `2026-09-02T00:00:${String(i % 60).padStart(2, '0')}.000Z`,
                })),
                { id: 'fresh', kind: 'story-beat', unlockId: 'fresh', occurredAt: '2026-09-03T00:00:00.000Z', snapshot: {}, status: 'queued' },
            ],
        });

        await store.settle(['fresh']);

        const ids = fake.collections.pmdUnlockLedger.rows.map(r => r['id']);
        expect(ids).toContain('baseline-row');
        expect(ids.filter(id => String(id).startsWith('sent-')).length).toBeLessThan(overflow);
        expect(await store.hasBaseline()).toBe(true);
    });

    it('reports no baseline on a device that has never stated one', async () => {
        const { store } = build();

        expect(await store.hasBaseline()).toBe(false);
    });

    it('says neither yes nor no to a collection it cannot read, so nothing is emitted again or sent ahead', async () => {
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: DatabaseService,
                    useValue: {
                        collections: async () => {
                            throw new Error('collection missing');
                        },
                    },
                },
            ],
        });
        const store = TestBed.inject(UnlockLedgerStore);

        expect(await store.hasBaseline()).toBeNull();
        expect(await store.queued()).toEqual([]);
    });
});

describe('captured tutorial grant ledger ownership', () => {
    it('does not insert a grant whose owner retired while real collections were pending', async () => {
        const { store, fake } = build();
        const snapshot = await store.snapshot(profile());
        let finish!: () => void; let started!: () => void;
        const held = new Promise<void>(resolve => { finish = resolve; });
        const entered = new Promise<void>(resolve => { started = resolve; });
        const collections = fake.service.collections.bind(fake.service);
        vi.spyOn(fake.service, 'collections').mockImplementationOnce(async () => { started(); await held; return collections(); });
        let alive = true;
        const record = store.record('home-tier', '0', snapshot, { isActive: () => alive });
        await entered; alive = false; finish(); await record;
        expect(fake.collections.pmdUnlockLedger.rows).toEqual([]);
        await store.record('home-tier', '0', snapshot);
        expect(fake.collections.pmdUnlockLedger.rows).toHaveLength(1);
        expect(fake.collections.pmdUnlockLedger.rows[0]).toMatchObject({ kind: 'home-tier', unlockId: '0', status: 'queued' });
    });
});
