import { TestBed } from '@angular/core/testing';
import type { RecordUnlocksRequest } from '@singularity/pmd-contracts';
import { UnlockLedgerService } from './unlock-ledger.service';
import { UnlockLedgerStore } from './unlock-ledger.store';
import { DatabaseService } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { BuildVersionService } from '../build-version/build-version.service';
import { fakeDatabaseService } from '../database/database.testing';
import type { PmdHome, PmdProfile } from '../database/database.service';
import { answerPmdApiAsSent } from '../../../../testing/pmd-api-testing';
import { sentJson } from '../../../../testing/fake-pmd-save';

/**
 * The unlock audit ledger's flush (owner 2026-09-21).
 *
 * What these hold, in order of how much they matter:
 *
 *  1. **It dequeues only what the server said it holds.** Anything not named
 *     in the response stays queued, so a partial acceptance is a retry rather
 *     than a silent loss.
 *  2. **Offline keeps everything.** The queue is the durable record; a failed
 *     POST costs a delay, never a row.
 *  3. **The baseline goes first, once.** Without the cold-start statement,
 *     every established account's first honest unlock is flagged for standing
 *     on history the ledger never saw — noise, on the one surface whose value
 *     is that a flag means something.
 *  4. **Signed out is a no-op that keeps the queue.** The ledger is about an
 *     ACCOUNT; there is nowhere to send a guest's rows until there is one.
 */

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

/**
 * Ids are spelled out at full length on purpose: `UnlockEventSchema` requires
 * at least 8 characters (they are uuids in the field), and a one-letter
 * fixture id would be filtered out by the wire parse rather than sent —
 * a spec that then "passed" by asserting on a row nothing ever tried to send.
 */
function queuedRow(id: string, occurredAt: string) {
    return {
        id,
        kind: 'story-beat',
        unlockId: `beat-${id}`,
        occurredAt,
        snapshot: { clearedIds: [], unlockedIds: [], regionIds: [], beats: [], rankPoints: 0 },
        status: 'queued',
    };
}

interface Harness {
    service: UnlockLedgerService;
    store: UnlockLedgerStore;
    /** The stand-in database, for a read of it to fail. */
    db: ReturnType<typeof fakeDatabaseService>;
    rows: Record<string, unknown>[];
    posted: RecordUnlocksRequest[];
    setResponse(value: unknown): void;
    goOffline(): void;
}

/** What `version.json` says in a deployed build. */
const STAMPED_VERSION = '2026.09.23+abc1234';

function build(
    options: {
        signedIn?: boolean;
        seedRows?: Record<string, unknown>[];
        /** The home `SaveService.getHome` answers; `'unreadable'` rejects. */
        home?: Partial<PmdHome> | 'unreadable';
    } = {},
): Harness {
    const fake = fakeDatabaseService({ unlockLedger: options.seedRows ?? [] });
    const posted: RecordUnlocksRequest[] = [];
    let online = true;
    // Default: the server accepts everything it is handed, which is the case
    // every assertion about dequeuing has to be measured against.
    let response: unknown = null;

    TestBed.configureTestingModule({
        providers: [
            // api-time's `POST /pmd/unlocks`, through the real HttpClient and
            // route definition. Offline is no answer at all.
            answerPmdApiAsSent(request => {
                if (!online) return 'offline';
                const body = sentJson(request) as RecordUnlocksRequest;
                posted.push(body);
                const settled = body.events.map(event => event.eventId);
                return { body: response ?? { accepted: settled.length, duplicates: 0, settled } };
            }),
            { provide: DatabaseService, useValue: fake.service },
            {
                provide: SaveService,
                useValue: {
                    getProfile: async () => profile(),
                    getHome: async () => {
                        if (options.home === 'unreadable') throw new Error('home is gone');
                        return options.home ?? {};
                    },
                },
            },
            {
                provide: BuildVersionService,
                useValue: { load: async () => undefined, version: () => STAMPED_VERSION },
            },
            {
                provide: PmdAuthService,
                useValue: {
                    isSignedIn: () => options.signedIn ?? true,
                    renewSession: async () => false,
                },
            },
        ],
    });

    return {
        service: TestBed.inject(UnlockLedgerService),
        store: TestBed.inject(UnlockLedgerStore),
        db: fake,
        rows: fake.collections.pmdUnlockLedger.rows,
        posted,
        setResponse: value => (response = value),
        goOffline: () => (online = false),
    };
}

describe('UnlockLedgerService.flush', () => {
    it('carries the cold-start baseline in the same batch as the queued rows', async () => {
        // Same batch, and deliberately NOT "first in the batch". The baseline
        // is stamped with this session's clock, so on an established account
        // it is the NEWEST row — which is why `checkUnlockLedger` seeds from
        // the baseline before it judges anything rather than when the replay
        // reaches it. Asserting position here would pin the wrong property.
        const h = build({ seedRows: [queuedRow('ev-aaaa-0001', '2026-09-02T00:00:00.000Z')] });

        await h.service.flush();

        expect(h.posted).toHaveLength(1);
        const kinds = h.posted[0].events.map(e => e.kind);
        expect(kinds).toContain('baseline');
        expect(kinds).toContain('story-beat');
    });

    it('emits the baseline once per device, never again', async () => {
        const h = build({ seedRows: [queuedRow('ev-aaaa-0001', '2026-09-02T00:00:00.000Z')] });

        await h.service.flush();
        await h.service.flush();

        const baselines = h.posted.flatMap(p => p.events).filter(e => e.kind === 'baseline');
        expect(baselines).toHaveLength(1);
    });

    it('stamps the build that granted the unlocks — the deploy’s, not a hand-bumped string', async () => {
        // Every row before 2026-09-23 said `pmd-0.0.1`, so the ledger could
        // not tell one release from the next.
        const h = build({ seedRows: [queuedRow('ev-aaaa-0001', '2026-09-02T00:00:00.000Z')] });

        await h.service.flush();

        expect(h.posted[0].clientVersion).toBe(STAMPED_VERSION);
    });

    it('states the home tier on the baseline, so the next deed is judged against it', async () => {
        const h = build({ home: { tier: 2 } });

        await h.service.flush();

        const baseline = h.posted[0].events.find(e => e.kind === 'baseline');
        expect(baseline?.snapshot.homeTier).toBe(2);
    });

    it('states "no home" as null, and an unreadable home not at all', async () => {
        // Null is evidence ("owns none"); absent is silence ("not told").
        // The server reads the two differently, so the client must not blur them.
        const none = build({ home: {} });
        await none.service.flush();
        expect(none.posted[0].events.find(e => e.kind === 'baseline')?.snapshot.homeTier).toBeNull();

        TestBed.resetTestingModule();
        const unreadable = build({ home: 'unreadable' });
        await unreadable.service.flush();
        const baseline = unreadable.posted[0].events.find(e => e.kind === 'baseline');
        expect(baseline).toBeDefined();
        expect(baseline && 'homeTier' in baseline.snapshot).toBe(false);
    });

    it.each(['progress', 'profile', 'ledger'] as const)('states no baseline from a failed read of the %s: nothing goes up before it, and the next flush states it whole', async what => {
        const h = build({ seedRows: [queuedRow('ev-aaaa-0001', '2026-09-02T00:00:00.000Z')] });
        const failed = new Error('The read failed');
        const progress = vi.spyOn(h.db.service, 'getProgress').mockResolvedValue({
            id: 'main', highestUnlockedIndex: 2, clearedIds: ['tiny-woods'], unlockedIds: ['tiny-woods', 'thunderwave-cave'], updatedAt: '',
        });
        if (what === 'progress') progress.mockRejectedValueOnce(failed);
        if (what === 'profile') vi.spyOn(TestBed.inject(SaveService), 'getProfile').mockRejectedValueOnce(failed);
        if (what === 'ledger') vi.spyOn(h.db.service, 'collections').mockRejectedValueOnce(failed);

        await h.service.flush();
        expect(h.posted).toEqual([]);
        expect(h.rows.map(row => row['kind'])).toEqual(['story-beat']);

        await h.service.flush();
        const baseline = h.posted[0].events.find(e => e.kind === 'baseline');
        expect(baseline?.snapshot).toMatchObject({ clearedIds: ['tiny-woods'], unlockedIds: ['tiny-woods', 'thunderwave-cave'] });
        expect(h.posted[0].events.map(e => e.kind)).toContain('story-beat');
    });

    it('marks accepted rows sent, so the next flush carries nothing', async () => {
        const h = build({ seedRows: [queuedRow('ev-aaaa-0001', '2026-09-02T00:00:00.000Z')] });

        await h.service.flush();
        expect(h.rows.every(row => row['status'] === 'sent')).toBe(true);

        const postsBefore = h.posted.length;
        await h.service.flush();
        expect(h.posted).toHaveLength(postsBefore);
    });

    it('re-queues anything the server did not name in `settled`', async () => {
        // A partial acceptance must be a retry, not a silent loss — the server
        // names what it durably holds and nothing else may be dequeued on it.
        const h = build({
            seedRows: [
                queuedRow('ev-aaaa-0001', '2026-09-02T00:00:00.000Z'),
                queuedRow('ev-bbbb-0002', '2026-09-03T00:00:00.000Z'),
            ],
        });
        h.setResponse({ accepted: 1, duplicates: 0, settled: ['ev-aaaa-0001'] });

        await h.service.flush();

        const byId = new Map(h.rows.map(row => [row['id'], row['status']]));
        expect(byId.get('ev-aaaa-0001')).toBe('sent');
        expect(byId.get('ev-bbbb-0002')).toBe('queued');
    });

    it('keeps every row when the server is unreachable', async () => {
        const h = build({ seedRows: [queuedRow('ev-aaaa-0001', '2026-09-02T00:00:00.000Z')] });
        h.goOffline();

        await expect(h.service.flush()).resolves.toBeUndefined();

        expect(h.rows.every(row => row['status'] === 'queued')).toBe(true);
    });

    it('keeps every row when the server answers with a shape we cannot read', async () => {
        const h = build({ seedRows: [queuedRow('ev-aaaa-0001', '2026-09-02T00:00:00.000Z')] });
        h.setResponse({ nonsense: true });

        await h.service.flush();

        expect(h.rows.every(row => row['status'] === 'queued')).toBe(true);
    });

    it('does nothing at all when signed out, and touches no row', async () => {
        const h = build({
            signedIn: false,
            seedRows: [queuedRow('ev-aaaa-0001', '2026-09-02T00:00:00.000Z')],
        });

        await h.service.flush();

        expect(h.posted).toEqual([]);
        expect(h.rows.every(row => row['status'] === 'queued')).toBe(true);
    });

    it('collapses concurrent callers into one drain, not one batch each', async () => {
        // A hub entry and a checkpoint push landing in the same tick would
        // otherwise both read the same queue and send the same rows twice.
        const h = build({ seedRows: [queuedRow('ev-aaaa-0001', '2026-09-02T00:00:00.000Z')] });

        await Promise.all([h.service.flush(), h.service.flush(), h.service.flush()]);

        expect(h.posted).toHaveLength(1);
    });

    it('settles a row this build cannot make sense of rather than retrying forever', async () => {
        // A row written by a LATER build with a kind this one has never heard
        // of would be refused by the server on every attempt. Retrying it
        // blocks the queue behind it; settling it costs one audit row.
        const h = build({
            seedRows: [
                {
                    ...queuedRow('ev-weird-0003', '2026-09-02T00:00:00.000Z'),
                    kind: 'something-from-the-future',
                },
            ],
        });

        await h.service.flush();

        const weird = h.rows.find(row => row['id'] === 'ev-weird-0003');
        expect(weird?.['status']).toBe('sent');
    });
});
