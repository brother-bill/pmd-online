import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import {
    UNLOCK_FLAG_REASONS,
    UnlockEventSchema,
    checkUnlockLedger,
    type RecordUnlocksRequest,
    type UnlockLedgerRow,
} from '@singularity/pmd-contracts';
import { UnlockLedgerStore } from './unlock-ledger.store';
import { UnlockLedgerService } from './unlock-ledger.service';
import { StoryStateService } from '../../../features/story/services/story-state.service';
import { SaveService } from '../save/save.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { BuildVersionService } from '../build-version/build-version.service';
import { DatabaseService } from '../database/database.service';
import { fakeDatabaseService } from '../database/database.testing';
import type { PmdProfile, PmdProgress } from '../database/database.service';
import { answerPmdApiAsSent } from '../../../../testing/pmd-api-testing';
import { sentJson } from '../../../../testing/fake-pmd-save';

/**
 * The client's REAL payloads, judged by the server's own check (Sentry
 * 7749663525, 2026-09-23: 24 `snapshot-unsupported`, 2 `clear-without-unlock`
 * and 1 `home-tier-skipped` for one honest account in a day).
 *
 * The server specs hand `checkUnlockLedger` hand-written snapshots. These do
 * not: every row here is written by the production store, from a save shaped
 * the way the game shapes one, and read back through `UnlockEventSchema` the
 * way the flush sends it. That is the only place the drift was visible —
 * each half was right about its own fixtures and wrong about the other's.
 *
 *  - The store's snapshot is the WHOLE save at grant time, so one fact the
 *    ledger never saw rides along on every row after it. The check judged it
 *    afresh on each, and one unrecorded clear became a flag per unlock.
 *  - The baseline never stated the home, and the check read that silence as
 *    "owns none" — so the first deed bought after it had "skipped" a tier.
 *  - `markBeat` persists its beat before the row is stamped, so a row written
 *    in that gap (a region the beat opened) sorted ahead of the beat.
 *  - A progress doc with no `unlockedIds` (pre-web, fresh, or F3-reset) sent
 *    `[]`, not the doors the backfill actually opens.
 */

const RECEIVED = '2026-09-23T12:00:00.000Z';

function profile(overrides: Partial<PmdProfile> = {}): PmdProfile {
    return {
        id: 'main',
        teamName: 'Rescue Team',
        money: 0,
        rankPoints: 400,
        storyFlags: {},
        updatedAt: '2026-09-01T00:00:00.000Z',
        story: { beats: { 'spine.act1.awakening': true }, choices: {}, witnessed: {} },
        ...overrides,
    };
}

/**
 * A database whose progress doc the spec can move between reads — the fake's
 * own `getProgress` answers a fixed seed — and whose reads can be HELD, to
 * open the gap a concurrent grant path lands in.
 */
function database(initial: Partial<PmdProgress>) {
    const fake = fakeDatabaseService();
    let progress: PmdProgress = {
        id: 'main',
        highestUnlockedIndex: 1,
        clearedIds: [],
        updatedAt: '2026-09-01T00:00:00.000Z',
        ...initial,
    };
    let hold: Promise<void> | null = null;
    const service = {
        ...fake.service,
        getProgress: async () => {
            if (hold) await hold;
            return { ...progress };
        },
    };
    return {
        service,
        rows: fake.collections.pmdUnlockLedger.rows,
        update(patch: Partial<PmdProgress>) {
            progress = { ...progress, ...patch };
        },
        /** Hold every progress read until the returned release is called. */
        holdReads(): () => void {
            let release!: () => void;
            hold = new Promise(resolve => (release = resolve));
            return () => {
                hold = null;
                release();
            };
        },
    };
}

/** The queued outbox exactly as the flush would send it, then as the server stores it. */
function judged(rows: readonly Record<string, unknown>[]): Record<string, string | null> {
    const stored: UnlockLedgerRow[] = rows.map(row => {
        const event = UnlockEventSchema.parse({
            eventId: row['id'],
            kind: row['kind'],
            unlockId: row['unlockId'],
            occurredAt: row['occurredAt'],
            snapshot: row['snapshot'],
        });
        return { ...event, receivedAt: RECEIVED };
    });
    const byId = new Map(rows.map(row => [row['id'], `${row['kind']}:${row['unlockId']}`]));
    return Object.fromEntries(
        checkUnlockLedger(stored).map(v => [byId.get(v.eventId)!, v.flaggedReason]),
    );
}

/** Stamp the next row at a known instant, so the replay's order is the spec's. */
function at(iso: string): void {
    vi.setSystemTime(new Date(iso));
}

afterEach(() => {
    vi.useRealTimers();
});

describe('unlock ledger drift — the store’s rows through the server’s check', () => {
    function build(initial: Partial<PmdProgress>) {
        const db = database(initial);
        TestBed.configureTestingModule({
            providers: [{ provide: DatabaseService, useValue: db.service }],
        });
        return { store: TestBed.inject(UnlockLedgerStore), db };
    }

    it('flags a clear the ledger never saw ONCE, not on every unlock the save makes after it', async () => {
        const { store, db } = build({
            clearedIds: ['tiny-woods'],
            unlockedIds: ['tiny-woods', 'thunderwave-cave'],
            arrivedRegionIds: ['home-shore'],
        });
        const player = profile();

        at('2026-09-23T00:30:00.000Z');
        await store.record('baseline', 'baseline', await store.snapshot(player, { homeTier: 0 }));

        // F3 → "Clear all dungeons" is `ProgressService.markCleared` in a
        // loop: the save gains the clear, the ledger gains no row. (A cloud
        // restore does the same thing to a whole save.)
        db.update({ clearedIds: ['tiny-woods', 'thunderwave-cave'] });

        at('2026-09-23T00:36:00.000Z');
        await store.record('dungeon-unlock', 'mt-steel', await store.snapshot(player));
        db.update({ unlockedIds: ['tiny-woods', 'thunderwave-cave', 'mt-steel'] });
        at('2026-09-23T00:40:00.000Z');
        await store.record('rank-tier', '2', await store.snapshot({ ...player, rankPoints: 1_500 }));
        at('2026-09-23T00:50:00.000Z');
        await store.record('dungeon-clear', 'mt-steel', await store.snapshot(player, {
            run: { dungeonId: 'mt-steel', floor: 9, seed: '7' },
        }));
        db.update({ clearedIds: ['tiny-woods', 'thunderwave-cave', 'mt-steel'] });
        at('2026-09-23T00:50:01.000Z');
        await store.record('region-open', 'sky-peak', await store.snapshot(player));

        expect(judged(db.rows)).toEqual({
            'baseline:baseline': null,
            // The first row to repeat the unrecorded clear is the one to read…
            'dungeon-unlock:mt-steel': UNLOCK_FLAG_REASONS.snapshotUnsupported,
            // …and nothing downstream is flagged for repeating it.
            'rank-tier:2': null,
            'dungeon-clear:mt-steel': null,
            'region-open:sky-peak': null,
        });
    });

    it('flags nothing, then or later, for a row whose progress could not be read at all', async () => {
        const { store, db } = build({ clearedIds: ['tiny-woods'], unlockedIds: ['tiny-woods', 'mt-steel'], arrivedRegionIds: ['home-shore'] });
        const player = profile();
        const run = { dungeonId: 'mt-steel', floor: 9, seed: '7' };

        at('2026-09-23T00:30:00.000Z');
        await store.record('baseline', 'baseline', await store.snapshot(player, { homeTier: 0 }));
        vi.useRealTimers();
        const read = vi.spyOn(db.service, 'getProgress').mockRejectedValue(new Error('The read failed'));
        const unread = await store.snapshot(player, { run });
        read.mockRestore();
        at('2026-09-23T00:40:00.000Z');
        await store.record('dungeon-clear', 'mt-steel', unread);
        db.update({ clearedIds: ['tiny-woods', 'mt-steel'] });
        at('2026-09-23T00:50:00.000Z');
        await store.record('rank-tier', '2', await store.snapshot({ ...player, rankPoints: 1_500 }));

        expect(unread).toMatchObject({ clearedIds: [], unlockedIds: [], regionIds: [], run });
        expect(judged(db.rows)).toEqual({ 'baseline:baseline': null, 'dungeon-clear:mt-steel': null, 'rank-tier:2': null });
    });

    it('names the doors a pre-web or F3-reset save actually has open', async () => {
        // No `unlockedIds` on the doc: the game opens dungeon 1 through the
        // chain backfill, and the baseline must say so — `[]` made the next
        // clear of Tiny Woods a `clear-without-unlock`.
        const { store, db } = build({ highestUnlockedIndex: 1, clearedIds: [] });

        at('2026-09-23T00:30:00.000Z');
        await store.record('baseline', 'baseline', await store.snapshot(profile()));
        at('2026-09-23T00:40:00.000Z');
        await store.record('dungeon-clear', 'tiny-woods', await store.snapshot(profile(), {
            run: { dungeonId: 'tiny-woods', floor: 4, seed: '1' },
        }));

        expect(db.rows[0]['snapshot']).toMatchObject({ unlockedIds: ['tiny-woods'] });
        expect(judged(db.rows)['dungeon-clear:tiny-woods']).toBeNull();
    });
});

describe('unlock ledger drift — a beat is dated when it LANDS', () => {
    it('keeps a region the beat opened behind the beat, even when it was written first', async () => {
        const db = database({
            clearedIds: [],
            unlockedIds: ['tiny-woods'],
            arrivedRegionIds: [],
        });
        let current = profile({ story: { beats: {}, choices: {}, witnessed: {} } });
        const save = {
            getProfile: async () => current,
            mutateProfile: async <T>(
                mutate: (p: PmdProfile) => { patch: Partial<PmdProfile>; result: T },
            ): Promise<T> => {
                const { patch, result } = mutate(current);
                current = { ...current, ...patch };
                return result;
            },
            setStoryFlag: async () => undefined,
        };
        TestBed.configureTestingModule({
            providers: [
                { provide: DatabaseService, useValue: db.service },
                { provide: SaveService, useValue: save },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
            ],
        });
        const store = TestBed.inject(UnlockLedgerStore);
        const story = TestBed.inject(StoryStateService);

        at('2026-09-23T00:30:00.000Z');
        await store.record('baseline', 'baseline', await store.snapshot(current));

        // The beat lands at 00:40, and its audit row's progress read stalls —
        // IndexedDB costs ~550 ms a write once the square is standing.
        const release = db.holdReads();
        at('2026-09-23T00:40:00.000Z');
        const marking = story.markBeat('act1.first-mission');
        await vi.waitFor(() =>
            expect(current.story?.beats['spine.act1.first-mission']).toBe(true),
        );

        // In the gap, the progression refresh sees the beat and opens the
        // region it gates. Its row is written (and dated) first.
        at('2026-09-23T00:40:01.000Z');
        const snapshotted = store.snapshot(current);
        release();
        await store.record('region-open', 'sky-peak', await snapshotted);
        at('2026-09-23T00:40:02.000Z');
        await marking;

        const stamps = Object.fromEntries(
            db.rows.map(row => [`${row['kind']}:${row['unlockId']}`, row['occurredAt']]),
        );
        expect(stamps['story-beat:act1.first-mission']).toBe('2026-09-23T00:40:00.000Z');
        expect(judged(db.rows)).toEqual({
            'baseline:baseline': null,
            'story-beat:act1.first-mission': null,
            'region-open:sky-peak': null,
        });
    });
});

describe('unlock ledger drift — the baseline states the home', () => {
    it('lets an established home-owner buy the next deed without a flag', async () => {
        const db = fakeDatabaseService();
        const posted: RecordUnlocksRequest[] = [];
        TestBed.configureTestingModule({
            providers: [
                // api-time's `POST /pmd/unlocks`: it holds everything it is sent.
                answerPmdApiAsSent(request => {
                    const body = sentJson(request) as RecordUnlocksRequest;
                    posted.push(body);
                    const settled = body.events.map(e => e.eventId);
                    return { body: { accepted: settled.length, duplicates: 0, settled } };
                }),
                { provide: DatabaseService, useValue: db.service },
                {
                    provide: SaveService,
                    useValue: { getProfile: async () => profile(), getHome: async () => ({ tier: 2 }) },
                },
                { provide: PmdAuthService, useValue: { isSignedIn: () => true, renewSession: async () => false } },
                { provide: BuildVersionService, useValue: { load: async () => undefined, version: () => 'dev' } },
            ],
        });
        const store = TestBed.inject(UnlockLedgerStore);

        at('2026-09-23T00:30:00.000Z');
        await TestBed.inject(UnlockLedgerService).flush();
        // `HomeDeedsService.buy`: the row goes in before the tier moves.
        at('2026-09-23T01:00:00.000Z');
        await store.record('home-tier', '3', await store.snapshot(profile(), { homeTier: 2 }));

        const rows = db.collections.pmdUnlockLedger.rows;
        expect(posted[0].events[0].snapshot.homeTier).toBe(2);
        expect(judged(rows)['home-tier:3']).toBeNull();
    });
});
