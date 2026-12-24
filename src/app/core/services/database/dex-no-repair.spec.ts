import { TestBed } from '@angular/core/testing';
import { ACQUISITION_CATALOG, SPECIES_CATALOG, giftSpecies, registerDexNo } from '@singularity/pmd-contracts';
import type { RxStorage } from 'rxdb';
import { MISSING_SPRITE_DEX_NOS } from '../../../shared/config/sprite-coverage';
import { getPMDSpecies } from '../../../shared/lib/pokemon-data';
import { iqGroupFor } from '../../../shared/lib/pokemon-data/pmd-iq';
import { ownDexNo } from '../../../shared/lib/roster/roster-dex-no';
import { CrashReportService } from '../crash-report/crash-report.service';
import { rosterEntryDoc } from '../save/roster-entry-doc';
import { DatabaseService, type PmdRosterEntry } from './database.service';
import { FakeCollection } from './database.testing';
import { repairDexNumbers, type DexNoCollections } from './dex-no-repair';
import { saveTestStorage, uniqueDbName } from './save-database.testing';

/**
 * Roster rows an older build saved with dex number 0, because it read the
 * number off the sprite id of a species with no sprite (a recruited
 * Tranquill, seen 2026-12-24). The write is `save.sprite-less-dex-no.spec.ts`;
 * the sync half is `sync/sync.dex-no-repair.spec.ts`.
 */

function row(overrides: Partial<PmdRosterEntry> & { id: string }): PmdRosterEntry {
    return {
        species: 'Tranquill',
        dexNo: 0,
        level: 24,
        xp: 9000,
        moves: ['Gust', 'Quick Attack'],
        heldItem: null,
        partySlot: -1,
        isBossRecruit: false,
        recruitedAt: '2026-12-01T00:00:00.000Z',
        ...overrides,
    };
}

function fakeRoster(rows: PmdRosterEntry[]) {
    const pmdRoster = new FakeCollection<PmdRosterEntry & Record<string, unknown>>(
        'id',
        rows as (PmdRosterEntry & Record<string, unknown>)[],
    );
    return { pmdRoster, collections: { pmdRoster } as unknown as DexNoCollections };
}

/** Every species and forme the CDN has no sprite of. */
const SPRITE_LESS = SPECIES_CATALOG.filter(entry => MISSING_SPRITE_DEX_NOS.has(entry.dexNo));

describe('ownDexNo', () => {
    it('names every sprite-less species, formes included, as the dex does', () => {
        expect(new Set(SPRITE_LESS.map(entry => entry.dexNo))).toEqual(new Set(MISSING_SPRITE_DEX_NOS));
        for (const { name, dexNo, battleOnly } of SPRITE_LESS) {
            expect(ownDexNo({ species: name, dexNo: 0 }), name).toBe(dexNo);
            if (!battleOnly) expect(getPMDSpecies(name)?.num, name).toBe(dexNo);
        }
    });

    it('names a species that has a sprite today and had none when it was saved', () => {
        // Off the missing list on 2026-12-18.
        expect(MISSING_SPRITE_DEX_NOS.has(734)).toBe(false);
        expect(ownDexNo({ species: 'Yungoos', dexNo: 0 })).toBe(734);
    });

    it('keeps any number but 0, and has none for a name that is no species', () => {
        expect(ownDexNo({ species: 'Tranquill', dexNo: 520 })).toBe(520);
        expect(ownDexNo({ species: 'Tranquill', dexNo: 25 })).toBe(25);
        expect(ownDexNo({ species: 'constructor', dexNo: 0 })).toBe(0);
    });

    it('is the number the register seals a Pokémon under', () => {
        // api-time refuses a save whose number is neither 0 nor the sealed
        // row's (`immutableMismatch`), so a mended one has to be the row's.
        const caught = new Map(Object.entries(ACQUISITION_CATALOG.species).map(([name, entry]) => [name, entry.dexNo]));
        let sealable = 0;
        for (const { name } of SPECIES_CATALOG) {
            const mended = ownDexNo({ species: name, dexNo: 0 });
            for (const sealed of [caught.get(name), giftSpecies(name)?.dexNo, registerDexNo(name)]) {
                if (sealed === undefined || sealed === null) continue;
                sealable++;
                expect(mended, name).toBe(sealed);
            }
        }
        expect(sealable).toBeGreaterThan(1000);
    });
});

describe('repairDexNumbers', () => {
    it('gives every sprite-less row its own number and changes nothing else on it', async () => {
        const rows = SPRITE_LESS.map(({ name }, i) => row({ id: `mon-${i}`, species: name, partySlot: i === 0 ? 0 : -1 }));
        const { pmdRoster, collections } = fakeRoster(rows);

        expect(await repairDexNumbers(collections)).toEqual({ rosterIds: rows.map(entry => entry.id) });

        expect(pmdRoster.rows).toEqual(rows.map((entry, i) => ({ ...entry, dexNo: SPRITE_LESS[i].dexNo })));
    });

    it('keeps a sealed row’s id, seal and date, and leaves a numbered row alone', async () => {
        const sealed = row({
            id: '11111111-1111-4111-8111-111111111111',
            registered: true,
            registeredAt: '2026-12-02T00:00:00.000Z',
            iq: 120,
        });
        const evolved = row({ id: 'evolved', dexNo: 520 });
        const { pmdRoster, collections } = fakeRoster([sealed, evolved]);

        expect(await repairDexNumbers(collections)).toEqual({ rosterIds: [sealed.id] });

        expect(pmdRoster.rows).toEqual([{ ...sealed, dexNo: 520 }, evolved]);
    });

    it('finds nothing on a second pass, or for a name it does not know', async () => {
        const { collections } = fakeRoster([row({ id: 'a' }), row({ id: 'b', species: 'Missingno' })]);
        expect(await repairDexNumbers(collections)).toEqual({ rosterIds: ['a'] });
        expect(await repairDexNumbers(collections)).toEqual({ rosterIds: [] });
    });

    it('gives a legendary its own IQ group back', () => {
        const eggGroups = getPMDSpecies('Wo-Chien')!.eggGroups;
        expect(iqGroupFor(ownDexNo({ species: 'Wo-Chien', dexNo: 0 }), eggGroups)).not.toBe(iqGroupFor(0, eggGroups));
    });
});

describe('rosterEntryDoc: a row from a cloud copy, a save file or another device', () => {
    it('arrives with its own number', () => {
        expect(rosterEntryDoc(row({ id: 'a' })).dexNo).toBe(520);
        expect(rosterEntryDoc(row({ id: 'a', species: 'Pikachu', dexNo: 25 })).dexNo).toBe(25);
    });
});

describe('DatabaseService: the open mends dex numbers before `ready`', () => {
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

    it('a row saved with 0 reads 520 once `ready` resolves, beside a row over the level cap', async () => {
        const name = uniqueDbName('dex-no-repair');
        const first = await make(name);
        expect(await first.internals.initDatabase()).toBe(true);
        const collections = await first.db.collections();
        await collections.pmdRoster.insert(row({ id: 'both', level: 105 }));
        expect(first.db.dexNoRepair()).toEqual({ rosterIds: [] });
        await first.internals.database!.close();

        vi.spyOn(TestBed.inject(CrashReportService), 'captureDegradation').mockImplementation(() => undefined);
        const second = await make(name);
        expect(await second.internals.initDatabase()).toBe(true);
        await second.db.ready;

        const mended = await (await second.db.collections()).pmdRoster.findOne('both').exec();
        expect(mended?.toJSON()).toEqual(expect.objectContaining({ species: 'Tranquill', dexNo: 520, level: 100 }));
        expect(second.db.dexNoRepair()).toEqual({ rosterIds: ['both'] });
        await second.internals.database!.close();
    });
});
