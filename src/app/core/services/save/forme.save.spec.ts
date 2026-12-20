import { TestBed } from '@angular/core/testing';
import { PmdRosterEntrySchema, PmdSaveBlobSchema } from '@singularity/pmd-contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRxDatabase, type RxJsonSchema, type RxStorage } from 'rxdb';
import { SaveService } from './save.service';
import { RosterIdentityService, type RosterIdentityChange } from './roster-identity.service';
import { SyncService } from '../sync/sync.service';
import { DatabaseService } from '../database/database.service';
import { FakeCollection, withFakeLocal } from '../database/database.testing';
import { pmdRosterMigrations, pmdRosterSchema } from '../database/database.schema';
import { saveTestStorage, uniqueDbName } from '../database/save-database.testing';
import type { PmdProfile, PmdRosterEntry } from '../database/database.service';

/**
 * The chosen forme (schema v14): the dex forme suffix a Pokémon is kept in
 * and enters dungeons in ('Pirouette' for a Meloetta), absent for its base.
 * Through the real `SaveService` it is a string or no key at all; through a
 * REAL RxDB it survives a reload, and through the save blob (the cloud push
 * and the save file both build one) it survives an export and an import.
 */
const entry = (overrides: Partial<PmdRosterEntry> & { id: string }): PmdRosterEntry => ({
    species: 'Meloetta',
    dexNo: 648,
    level: 30,
    xp: 0,
    moves: ['Relic Song', 'Psychic'],
    heldItem: null,
    partySlot: -1,
    isBossRecruit: false,
    recruitedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
});

function setup(roster: PmdRosterEntry[]) {
    const profile = {
        id: 'main',
        teamName: 'Rescue Team',
        money: 0,
        rankPoints: 0,
        storyFlags: {},
        updatedAt: '2026-11-01T00:00:00.000Z',
    } as PmdProfile;
    const collections = withFakeLocal({
        pmdRoster: new FakeCollection<PmdRosterEntry & Record<string, unknown>>(
            'id',
            roster as (PmdRosterEntry & Record<string, unknown>)[],
        ),
        pmdProfile: new FakeCollection<PmdProfile & Record<string, unknown>>('id', [
            profile as PmdProfile & Record<string, unknown>,
        ]),
        pmdBag: new FakeCollection('itemId', []),
        pmdStorage: new FakeCollection('itemId', []),
        pmdMissions: new FakeCollection('id', []),
        pmdTownRecords: new FakeCollection('id', []),
        pmdUnlockLedger: new FakeCollection('id', []),
    });
    TestBed.configureTestingModule({
        providers: [
            {
                provide: DatabaseService,
                useValue: { collections: async () => collections, listRunStates: async () => [] },
            },
        ],
    });
    return { save: TestBed.inject(SaveService) };
}

afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
});

describe('SaveService.setForme', () => {
    it('keeps that Pokémon in the forme, and only that one', async () => {
        const { save } = setup([entry({ id: 'a' }), entry({ id: 'b' })]);
        expect(await save.setForme('a', 'Pirouette')).toBe(true);
        const roster = await save.getRoster();
        expect(roster.find(r => r.id === 'a')?.forme).toBe('Pirouette');
        expect('forme' in roster.find(r => r.id === 'b')!).toBe(false);
    });

    it('goes back to the base by deleting the key, null or empty alike', async () => {
        const { save } = setup([entry({ id: 'a', forme: 'Pirouette' })]);
        expect(await save.setForme('a', null)).toBe(true);
        expect('forme' in (await save.getRoster())[0]).toBe(false);
        await save.setForme('a', 'Pirouette');
        expect(await save.setForme('a', '')).toBe(true);
        expect('forme' in (await save.getRoster())[0]).toBe(false);
        // The base for a Pokémon already in its base leaves it as it was.
        expect(await save.setForme('a', null)).toBe(true);
        expect('forme' in (await save.getRoster())[0]).toBe(false);
    });

    it('keeps everything else the Pokémon carries', async () => {
        const { save } = setup([entry({ id: 'a', nickname: 'Muse', favorite: true, registered: true })]);
        await save.setForme('a', 'Pirouette');
        expect((await save.getRoster())[0]).toMatchObject({
            nickname: 'Muse',
            favorite: true,
            registered: true,
            level: 30,
            forme: 'Pirouette',
        });
    });

    it('says false when the Pokémon is gone', async () => {
        const { save } = setup([]);
        expect(await save.setForme('nobody', 'Pirouette')).toBe(false);
    });

    // The forme is how it looks in town too, so a switch is announced the
    // way an evolution is: the walker repaints while the Register is open
    // (owner playtest 2026-12-10).
    it('announces a changed forme on RosterIdentityService, and only a change', async () => {
        const { save } = setup([entry({ id: 'a', partySlot: 0 })]);
        const changes: RosterIdentityChange[] = [];
        const sub = TestBed.inject(RosterIdentityService).changes.subscribe(change => changes.push(change));
        await save.setForme('a', 'Pirouette');
        expect(changes).toHaveLength(1);
        expect('forme' in changes[0].before).toBe(false);
        expect(changes[0].after).toMatchObject({ id: 'a', partySlot: 0, forme: 'Pirouette' });
        await save.setForme('a', 'Pirouette');
        expect(changes).toHaveLength(1);
        await save.setForme('a', null);
        expect(changes).toHaveLength(2);
        expect('forme' in changes[1].after).toBe(false);
        sub.unsubscribe();
    });
});

describe('the forme in a real save', () => {
    interface Internals {
        DB_NAME: string;
        storage: RxStorage<unknown, unknown>;
        database: { close(): Promise<unknown> } | null;
        initDatabase(): Promise<boolean>;
    }

    /**
     * One boot: the real `DatabaseService` (its constructor's own open fails
     * in jsdom, which has no IndexedDB), pointed at a named save on the
     * test storage and opened, with the real `SaveService` over it.
     */
    async function boot(name: string) {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
        const db = TestBed.inject(DatabaseService);
        await vi.waitFor(() => expect(db.openFailure()).not.toBeNull());
        const internals = db as unknown as Internals;
        internals.DB_NAME = name;
        internals.storage = saveTestStorage();
        expect(await internals.initDatabase()).toBe(true);
        await db.ready;
        return { db, save: TestBed.inject(SaveService), close: () => internals.database!.close() };
    }

    function quiet() {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.spyOn(console, 'info').mockImplementation(() => undefined);
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
    }

    it('survives a reload, and so does going back to the base', async () => {
        quiet();
        const name = uniqueDbName('forme-reload');
        const first = await boot(name);
        await (await first.db.collections()).pmdRoster.insert(entry({ id: 'muse' }));
        expect(await first.save.setForme('muse', 'Pirouette')).toBe(true);
        await first.close();

        const second = await boot(name);
        expect((await second.save.getRoster())[0]).toMatchObject({ id: 'muse', forme: 'Pirouette' });
        await second.save.setForme('muse', null);
        await second.close();

        const third = await boot(name);
        expect('forme' in (await third.save.getRoster())[0]).toBe(false);
        await third.close();
    });

    it('survives an export and an import (the blob the cloud and the save file share)', async () => {
        quiet();
        const { db, save, close } = await boot(uniqueDbName('forme-blob'));
        try {
            const collections = await db.collections();
            await collections.pmdRoster.insert(entry({ id: 'muse', partySlot: 0 }));
            await collections.pmdRoster.insert(entry({ id: 'aria', partySlot: 1 }));
            await save.setForme('muse', 'Pirouette');

            const exported = await TestBed.inject(SyncService).buildSaveBlob();
            expect(exported.roster.find(r => r.id === 'muse')?.forme).toBe('Pirouette');
            const wire = PmdSaveBlobSchema.parse(JSON.parse(JSON.stringify(exported)));

            // The device moves on before the import lands.
            await save.setForme('muse', null);
            await save.setForme('aria', 'Pirouette');

            await save.importBlob(wire);
            const roster = await save.getRoster();
            expect(roster.find(r => r.id === 'muse')?.forme).toBe('Pirouette');
            expect('forme' in roster.find(r => r.id === 'aria')!).toBe(false);
        } finally {
            await close();
        }
    });

    it('the save refuses a forme longer than the contract allows', async () => {
        const db = await createRxDatabase({ name: uniqueDbName('forme-bound'), storage: saveTestStorage() });
        try {
            const { pmdRoster } = await db.addCollections({
                pmdRoster: {
                    schema: pmdRosterSchema as RxJsonSchema<PmdRosterEntry>,
                    migrationStrategies: pmdRosterMigrations,
                },
            });
            await pmdRoster.insert(entry({ id: 'longest', forme: 'Rapid-Strike-Gmax' }));
            await expect(pmdRoster.insert(entry({ id: 'too-long', forme: 'x'.repeat(25) }))).rejects.toThrow();
            // The contract draws the same line.
            expect(PmdRosterEntrySchema.shape.forme.safeParse('x'.repeat(25)).success).toBe(false);
            expect(PmdRosterEntrySchema.shape.forme.safeParse('x'.repeat(24)).success).toBe(true);
        } finally {
            await db.remove();
        }
    });
});
