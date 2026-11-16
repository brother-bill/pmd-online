import { TestBed } from '@angular/core/testing';
import { SaveService } from './save.service';
import { DatabaseService } from '../database/database.service';
import { TownRecordsService } from '../../../features/town/services/town-records.service';
import { FakeCollection } from '../database/database.testing';
import type { PmdProfile, PmdTownRecords } from '../database/database.service';
import type { QueuedRegistration } from '../../../shared/lib/registry/registry-types';
import { getDojoBout } from '../../../features/town/config/dojo.config';
import { BALANCE } from '../../../shared/config/balance.config';

/**
 * `pmdTownRecords` is ONE document shared by six town features, and until
 * this spec existed it had two whole-document read-modify-write facades over
 * it — one on DatabaseService, one on SaveService — with an `await` between
 * every read and its write and no revision check.
 *
 * The failure that made it a bug rather than a smell: a dojo bout ends and
 * reads the doc; while it awaits, the registry finishes a mint and writes
 * `pendingRegistrations: []`; the dojo's upsert lands last and restores the
 * old queue. `SaveService.importBlob` documents replaying a stale mint queue
 * as the thing that "would seal Pokémon this save never had". The mirror
 * case loses the player's belt.
 *
 * Collapsing to one facade would not have fixed it — a lost update is still
 * a lost update from one copy — so every write goes through
 * `SaveService.mutateTownRecords`, which serialises on a promise chain and
 * hands the mutator the document as it is INSIDE the lock.
 *
 * Every test below starts two writers without awaiting the first and asserts
 * that neither one's effect is missing at the end. Against a read-then-write
 * facade each of them fails.
 */

/**
 * A collection whose reads and writes take several microtasks, so a second
 * writer genuinely gets to run between another's read and its upsert. With
 * an instant double the race is real but rarely lands, and a test that only
 * sometimes reproduces a bug is not a guard.
 */
class SlowCollection<T extends Record<string, unknown>> extends FakeCollection<T> {
    private static async yieldTurns(): Promise<void> {
        for (let i = 0; i < 8; i++) await Promise.resolve();
    }

    override findOne(id: string) {
        const inner = super.findOne(id);
        return {
            ...inner,
            exec: async () => {
                await SlowCollection.yieldTurns();
                return inner.exec();
            },
        };
    }

    override async upsert(row: T): Promise<void> {
        await SlowCollection.yieldTurns();
        return super.upsert(row);
    }

    override async insert(row: T): Promise<void> {
        await SlowCollection.yieldTurns();
        return super.insert(row);
    }
}

const queued = (key: string): QueuedRegistration => ({
    idempotencyKey: key,
    queuedAt: '2026-09-11T00:00:00.000Z',
    body: {
        localId: key,
        species: 'Pikachu',
        dexNo: 25,
        level: 5,
        origin: 'wild',
        shiny: false,
        recruitedAt: '2026-09-11T00:00:00.000Z',
    },
});

/** `null` is a fresh save: no town-records doc at all. */
function setup(seed: Partial<PmdTownRecords> | null = {}) {
    const town = new SlowCollection<PmdTownRecords & Record<string, unknown>>(
        'id',
        seed === null
            ? []
            : [
                  {
                      id: 'main',
                      pendingRegistrations: [],
                      pendingReleases: [],
                      pendingRunReports: [],
                      pendingPrizes: [],
                      collectedIds: [],
                      updatedAt: '2026-09-11T00:00:00.000Z',
                      ...seed,
                  } as PmdTownRecords & Record<string, unknown>,
              ],
    );
    const collections = {
        pmdRoster: new FakeCollection('id', []),
        pmdProfile: new FakeCollection<PmdProfile & Record<string, unknown>>('id', []),
        pmdBag: new FakeCollection('itemId', []),
        pmdStorage: new FakeCollection('itemId', []),
        pmdMissions: new FakeCollection('id', []),
        pmdTownRecords: town,
    };
    TestBed.configureTestingModule({
        providers: [
            {
                provide: DatabaseService,
                useValue: { collections: async () => collections, listRunStates: async () => [] },
            },
        ],
    });
    return {
        save: TestBed.inject(SaveService),
        records: TestBed.inject(TownRecordsService),
        town,
        stored: () => town.rows[0] as unknown as PmdTownRecords,
    };
}

describe('pmdTownRecords — two writers, one document (audit F1)', () => {
    it('a dojo win and a registry flush both survive being interleaved', async () => {
        const { save, records, stored } = setup({ pendingRegistrations: [queued('pikachu')] });
        const bout = getDojoBout('marowak-first')!;

        // Both started before either finishes — this is the hub session the
        // audit describes, where the dojo and the register are one tab apart.
        const [, credit] = await Promise.all([
            // What RegistryService.drain does after a successful mint.
            save.mutateTownRecords(current => ({
                patch: {
                    pendingRegistrations: current.pendingRegistrations.filter(
                        q => q.idempotencyKey !== 'pikachu',
                    ),
                },
                result: null,
            })),
            records.recordDojoWin(bout),
        ]);

        // The mint queue stays drained: a restored queue is a replayed mint.
        expect(stored().pendingRegistrations).toEqual([]);
        // …and the belt and the tickets the player just won are still there.
        expect(credit.beltEarned).toBe('white');
        expect(stored().dojo?.belts).toEqual(['white']);
        expect(stored().dojo?.tickets).toBe(BALANCE.dojoTicketsPerWin);
    });

    it('the flush cannot drop a registration queued while it was in flight', async () => {
        const { save, stored } = setup({ pendingRegistrations: [queued('pikachu')] });

        await Promise.all([
            save.mutateTownRecords(current => ({
                patch: {
                    pendingRegistrations: current.pendingRegistrations.filter(
                        q => q.idempotencyKey !== 'pikachu',
                    ),
                },
                result: null,
            })),
            save.mutateTownRecords(current => ({
                patch: {
                    pendingRegistrations: [...current.pendingRegistrations, queued('eevee')],
                },
                result: null,
            })),
        ]);

        // Exactly one of the two orderings for a queue, and neither loses the
        // newcomer: the drain removes by key from whatever the queue is now.
        expect(stored().pendingRegistrations.map(q => q.idempotencyKey)).toEqual(['eevee']);
    });

    it('two dojo wins resolved at once both count', async () => {
        const { records, stored } = setup();
        const bout = getDojoBout('marowak-first')!;

        await Promise.all([records.recordDojoWin(bout), records.recordDojoWin(bout)]);

        expect(stored().dojo?.clears['marowak-first']).toBe(2);
        expect(stored().dojo?.tickets).toBe(BALANCE.dojoTicketsPerWin * 2);
        expect(stored().dojo?.ticketsToday).toBe(BALANCE.dojoTicketsPerWin * 2);
    });

    it('a yard table and a dojo win do not clobber each other', async () => {
        const { save, records, stored } = setup();
        const bout = getDojoBout('marowak-first')!;

        const [award] = await Promise.all([
            save.recordYardTable('gummi-drop', 'win', new Date()),
            records.recordDojoWin(bout),
        ]);

        expect(award.granted).toBe(BALANCE.yardTicketsPerWin);
        expect(stored().yard?.tickets).toBe(BALANCE.yardTicketsPerWin);
        expect(stored().dojo?.tickets).toBe(BALANCE.dojoTicketsPerWin);
    });

    it('an ack id claimed twice at once is claimed once', async () => {
        const { save, stored } = setup();

        // The shape `claimCollected` uses for a Trade Post hand-off: check
        // and claim inside one mutation, so two hand-offs racing the same ack
        // cannot both read "unclaimed" and both apply the goods.
        const claims = await Promise.all([
            save.mutateTownRecords(current => {
                const collected = current.collectedIds ?? [];
                if (collected.includes('7')) return { patch: {}, result: false };
                return { patch: { collectedIds: [...collected, '7'] }, result: true };
            }),
            save.mutateTownRecords(current => {
                const collected = current.collectedIds ?? [];
                if (collected.includes('7')) return { patch: {}, result: false };
                return { patch: { collectedIds: [...collected, '7'] }, result: true };
            }),
        ]);

        expect(claims).toEqual([true, false]);
        expect(stored().collectedIds).toEqual(['7']);
    });

    it('a failed write does not wedge the queue behind it', async () => {
        const { save, stored } = setup();

        await expect(
            save.mutateTownRecords(() => {
                throw new Error('disk on fire');
            }),
        ).rejects.toThrow('disk on fire');

        await save.updateTownRecords({ chatOptIn: true });
        expect(stored().chatOptIn).toBe(true);
    });

    it('a patch only ever moves the keys it names', async () => {
        const { save, stored } = setup({ pendingRegistrations: [queued('pikachu')] });
        // A patch derived from a snapshot taken BEFORE a sibling wrote is
        // still safe: the merge happens against a fresh read inside the lock.
        const snapshot = await save.getTownRecords();
        await save.updateTownRecords({ pendingRegistrations: [] });
        await save.updateTownRecords({ chatOptIn: snapshot.chatOptIn !== true });

        expect(stored().pendingRegistrations).toEqual([]);
        expect(stored().chatOptIn).toBe(true);
    });

    it('two plain reads on a fresh save do not both insert it (audit S3)', async () => {
        const { save, town } = setup(null);

        // `getTownRecords` is find-or-INSERT, and its read-only callers
        // (`hasCollected`, `getYardRecords`, the fishing log) all miss on a
        // fresh save. Unqueued, both inserted `main` and the second took a
        // CONFLICT — here, FakeCollection's duplicate-key throw.
        const [a, b] = await Promise.all([save.getTownRecords(), save.getTownRecords()]);

        expect(town.rows).toHaveLength(1);
        expect(a.id).toBe('main');
        expect(b).toEqual(a);
    });

    it('a read and a write on a fresh save agree on one document', async () => {
        const { save, town, stored } = setup(null);

        const [read] = await Promise.all([
            save.getTownRecords(),
            save.mutateTownRecords(current => ({
                patch: { collectedIds: [...(current.collectedIds ?? []), '7'] },
                result: null,
            })),
        ]);

        expect(town.rows).toHaveLength(1);
        // The read may see the doc before or after the mutation; what it may
        // not do is create a second `main` for the mutation to lose.
        expect([[], ['7']]).toContainEqual(read.collectedIds);
        expect(stored().collectedIds).toEqual(['7']);
    });
});
