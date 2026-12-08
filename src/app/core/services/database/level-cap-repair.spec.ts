import { TestBed } from '@angular/core/testing';
import type { RxStorage } from 'rxdb';
import { pmdXpForLevel } from '@singularity/pmd-contracts';
import { MAX_LEVEL } from '../../../shared/types/pokemon';
import { CrashReportService } from '../crash-report/crash-report.service';
import { DatabaseService, type PmdRosterEntry, type PmdRunState } from './database.service';
import { FakeCollection } from './database.testing';
import {
    LEVEL_CAP_REPAIR_REPORT,
    cappedPitParty,
    repairLevelsOverCap,
    repairedAny,
    type LevelCapCollections,
} from './level-cap-repair';
import { saveTestStorage, uniqueDbName } from './save-database.testing';

/**
 * Saves holding a Pokémon above level 100 (Discord report, relayed by the
 * owner 2026-12-07: a Golden Seed at 100 went on raising the level). One
 * such row fails the save contract and stops the whole save uploading, so
 * the open mends it before anything reads the save. The cloud half (the
 * mended save builds a valid blob and is pushed) is
 * `sync/sync.level-cap-repair.spec.ts`.
 */

const CAP_XP = pmdXpForLevel(MAX_LEVEL);

function rosterRow(overrides: Partial<PmdRosterEntry> & { id: string }): PmdRosterEntry {
    return {
        species: 'Tentacool',
        dexNo: 72,
        level: 50,
        xp: pmdXpForLevel(50),
        moves: ['Acid', 'Wrap', 'Bubble Beam', 'Supersonic'],
        heldItem: null,
        partySlot: -1,
        isBossRecruit: false,
        recruitedAt: '2026-11-01T00:00:00.000Z',
        ...overrides,
    };
}

function pitRun(pitParty: { level: number; xp: number }[]): Omit<PmdRunState, 'updatedAt'> & { updatedAt: string } {
    return {
        id: 'the-pit',
        dungeonId: 'the-pit',
        runSeed: 7,
        floorNumber: 3,
        belly: 80,
        inventory: [],
        status: 'active',
        mode: 'pit',
        pitParty: pitParty.map((copy, i) => ({
            rosterId: `r${i}`,
            species: 'Tentacool',
            dexNo: 72,
            moves: ['Acid'],
            heldItem: null,
            ...copy,
        })),
        updatedAt: '2026-12-06T00:00:00.000Z',
    };
}

/** The repair's view of two in-memory collections. */
function fakeCollections(roster: PmdRosterEntry[], runs: PmdRunState[] = []) {
    const pmdRoster = new FakeCollection<PmdRosterEntry & Record<string, unknown>>(
        'id',
        roster as (PmdRosterEntry & Record<string, unknown>)[],
    );
    const pmdRunState = new FakeCollection<PmdRunState & Record<string, unknown>>(
        'id',
        runs as (PmdRunState & Record<string, unknown>)[],
    );
    return { pmdRoster, pmdRunState, collections: { pmdRoster, pmdRunState } as unknown as LevelCapCollections };
}

describe('repairLevelsOverCap', () => {
    it('brings every roster row above 100 down to it, party and storage, and keeps everything else', async () => {
        const leader = rosterRow({
            id: 'leader',
            level: 105,
            xp: pmdXpForLevel(105),
            partySlot: 0,
            moves: ['Hydro Pump', 'Sludge Bomb', 'Wrap', 'Barrier'],
            pp: [3, 8, 20, 30],
            moveLinks: [true, true, false, false],
            heldItem: 'power_band',
            heldItemSticky: true,
            iq: 240,
            statBoosts: { atk: 6, maxHp: 10 },
            nickname: 'Jelly',
        });
        const stored = rosterRow({ id: 'stored', level: 130, xp: pmdXpForLevel(130), partySlot: -1 });
        const atCap = rosterRow({ id: 'at-cap', level: MAX_LEVEL, xp: CAP_XP + 999 });
        const low = rosterRow({ id: 'low', level: 12, xp: pmdXpForLevel(12) });
        const { pmdRoster, collections } = fakeCollections([leader, stored, atCap, low]);

        const repair = await repairLevelsOverCap(collections);

        expect(repair).toEqual({ roster: 2, pitCopies: 0 });
        const rows = new Map(pmdRoster.rows.map(row => [row.id, row as PmdRosterEntry]));
        expect(rows.get('leader')).toEqual({ ...leader, level: MAX_LEVEL, xp: CAP_XP });
        expect(rows.get('stored')).toEqual({ ...stored, level: MAX_LEVEL, xp: CAP_XP });
        // At the cap already, or below it: untouched (its XP past the cap too).
        expect(rows.get('at-cap')).toEqual(atCap);
        expect(rows.get('low')).toEqual(low);
    });

    it('brings a parked Pit run’s copies down to the cap, leaving the rest of the run as it was', async () => {
        const run = pitRun([
            { level: 104, xp: pmdXpForLevel(104) },
            { level: 40, xp: pmdXpForLevel(40) },
        ]) as PmdRunState;
        const { pmdRunState, collections } = fakeCollections([], [run]);

        expect(await repairLevelsOverCap(collections)).toEqual({ roster: 0, pitCopies: 1 });

        const after = pmdRunState.rows[0] as PmdRunState;
        expect(after.pitParty![0]).toEqual({ ...run.pitParty![0], level: MAX_LEVEL, xp: CAP_XP });
        expect(after.pitParty![1]).toEqual(run.pitParty![1]);
        expect({ ...after, pitParty: undefined }).toEqual({ ...run, pitParty: undefined });
    });

    it('is idempotent: a second pass finds nothing and writes nothing', async () => {
        const { pmdRoster, collections } = fakeCollections(
            [rosterRow({ id: 'a', level: 105, xp: pmdXpForLevel(105) })],
            [pitRun([{ level: 101, xp: pmdXpForLevel(101) }]) as PmdRunState],
        );
        expect(repairedAny(await repairLevelsOverCap(collections))).toBe(true);
        const once = JSON.stringify(pmdRoster.rows);

        const again = await repairLevelsOverCap(collections);

        expect(again).toEqual({ roster: 0, pitCopies: 0 });
        expect(repairedAny(again)).toBe(false);
        expect(JSON.stringify(pmdRoster.rows)).toBe(once);
    });

    it('cappedPitParty is null for a run with nothing over the cap, or no Pit party', () => {
        expect(cappedPitParty(undefined)).toBeNull();
        expect(cappedPitParty([{ level: MAX_LEVEL, xp: CAP_XP }])).toBeNull();
    });
});

describe('DatabaseService: the open mends the save before `ready`', () => {
    interface Internals {
        DB_NAME: string;
        storage: RxStorage<unknown, unknown>;
        database: { close(): Promise<unknown> } | null;
        initDatabase(): Promise<boolean>;
    }

    /** A service whose constructor's own open (jsdom has no IndexedDB) has failed and been forgotten. */
    async function make(name: string) {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const db = TestBed.runInInjectionContext(() => new DatabaseService());
        await vi.waitFor(() => expect(db.openFailure()).not.toBeNull());
        const internals = db as unknown as Internals;
        internals.DB_NAME = name;
        internals.storage = saveTestStorage();
        return { db, internals };
    }

    beforeEach(() => TestBed.configureTestingModule({}));

    afterEach(() => {
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    it('a level-105 save opens at 100, already mended when `ready` resolves, and the repair is reported', async () => {
        const name = uniqueDbName('level-cap-repair');
        const degradation = vi
            .spyOn(TestBed.inject(CrashReportService), 'captureDegradation')
            .mockImplementation(() => undefined);

        // Last session: a Golden Seed at 100 wrote 105, and a Pit copy 103.
        const first = await make(name);
        expect(await first.internals.initDatabase()).toBe(true);
        const firstCollections = await first.db.collections();
        await firstCollections.pmdRoster.insert(rosterRow({ id: 'hero', level: 105, xp: pmdXpForLevel(105), partySlot: 0, iq: 50 }));
        await first.db.saveRunState(pitRun([{ level: 103, xp: pmdXpForLevel(103) }]));
        expect(first.db.levelCapRepair()).toEqual({ roster: 0, pitCopies: 0 });
        await first.internals.database!.close();

        // This boot.
        const second = await make(name);
        let atReady: PmdRosterEntry | undefined;
        void second.db.ready.then(async () => {
            const collections = await second.db.collections();
            atReady = (await collections.pmdRoster.findOne('hero').exec())?.toJSON() as PmdRosterEntry;
        });
        expect(await second.internals.initDatabase()).toBe(true);
        await vi.waitFor(() => expect(atReady).toBeDefined());

        expect(atReady).toEqual(expect.objectContaining({ level: MAX_LEVEL, xp: CAP_XP, partySlot: 0, iq: 50 }));
        const pit = await second.db.getRunState('the-pit');
        expect(pit?.pitParty?.[0]).toEqual(expect.objectContaining({ level: MAX_LEVEL, xp: CAP_XP }));
        expect(second.db.levelCapRepair()).toEqual({ roster: 1, pitCopies: 1 });
        expect(degradation).toHaveBeenCalledWith(
            LEVEL_CAP_REPAIR_REPORT.where,
            LEVEL_CAP_REPAIR_REPORT.message,
            { roster: '1', pit_copies: '1' },
            'info',
        );
        await second.internals.database!.close();
    });

    it('a repair that throws is reported and the open still resolves `ready`', async () => {
        const reportRejection = vi.spyOn(TestBed.inject(CrashReportService), 'reportRejection');
        const { db, internals } = await make(uniqueDbName('level-cap-repair-throws'));
        const storage = internals.storage;
        // The roster's query fails; the open itself does not.
        internals.storage = {
            ...storage,
            createStorageInstance: async params => {
                const instance = await storage.createStorageInstance(params);
                if (params.collectionName === 'pmdRoster') instance.query = () => Promise.reject(new Error('query refused'));
                return instance;
            },
        };

        expect(await internals.initDatabase()).toBe(true);
        await db.ready;

        expect(reportRejection).toHaveBeenCalledWith('database/level-cap-repair');
        expect(db.levelCapRepair()).toBeNull();
        await internals.database!.close();
    });

    it('a save that closes under the repair still resolves `ready`, and the repair records what it found if it ends later', async () => {
        // Nightly 48027259741: the site's data cleared just after the open,
        // and the roster's query never answered, so neither did `ready`.
        const crashReports = TestBed.inject(CrashReportService);
        const reportRejection = vi.spyOn(crashReports, 'reportRejection');
        const reportSaveClosed = vi.spyOn(crashReports, 'reportSaveClosed').mockImplementation(() => undefined);
        const { db, internals } = await make(uniqueDbName('level-cap-repair-closed'));
        const storage = internals.storage;
        const closeUnderTheTab = () =>
            (db as unknown as { saveConnectionClosed(via: string, detail: object): void }).saveConnectionClosed('collection', {
                collection: 'pmdRoster',
            });
        // The repair's roster query, held unanswered until the test lets it go.
        let answer: (() => void) | null = null;
        internals.storage = {
            ...storage,
            createStorageInstance: async params => {
                const instance = await storage.createStorageInstance(params);
                if (params.collectionName === 'pmdRoster') {
                    const query = instance.query.bind(instance);
                    instance.query = preparedQuery => {
                        // The open's own reads answer; the repair's, after it, waits.
                        if (!internals.database || answer) return query(preparedQuery);
                        // The close is heard on a later task, as the browser's is.
                        setTimeout(closeUnderTheTab, 0);
                        return new Promise(resolve => (answer = () => resolve(query(preparedQuery))));
                    };
                }
                return instance;
            },
        };

        expect(await internals.initDatabase()).toBe(true);
        await db.ready;

        expect(answer).not.toBeNull();
        expect(reportSaveClosed).toHaveBeenCalledWith('collection', { collection: 'pmdRoster' });
        expect(db.levelCapRepair()).toBeNull();

        answer!();
        await vi.waitFor(() => expect(db.levelCapRepair()).toEqual({ roster: 0, pitCopies: 0 }));
        expect(reportRejection).not.toHaveBeenCalledWith('database/level-cap-repair');
        await internals.database!.close();
    });
});
