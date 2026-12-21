import { TestBed } from '@angular/core/testing';
import { PmdRosterEntrySchema, PmdSaveBlobSchema } from '@singularity/pmd-contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRxDatabase, type RxJsonSchema } from 'rxdb';
import { SaveService } from './save.service';
import { RosterIdentityService, type RosterIdentityChange } from './roster-identity.service';
import { SyncService } from '../sync/sync.service';
import { DatabaseService } from '../database/database.service';
import { FakeCollection, withFakeLocal } from '../database/database.testing';
import { pmdRosterMigrations, pmdRosterSchema } from '../database/database.schema';
import { saveTestStorage, uniqueDbName } from '../database/save-database.testing';
import type { PmdProfile, PmdRosterEntry } from '../database/database.service';
import { spriteVariantFor } from '../../../shared/lib/sprites/sprite-variant';

/**
 * The look (schema v16): alt n of a Pokémon's SpriteCollab alternate colors,
 * picked at Chansey, absent for its usual colors. Through the real
 * `SaveService` it is a whole number or no key at all; through a REAL RxDB
 * it survives a reload. The cloud contract does not declare it yet, so it
 * stays on the device.
 */
const entry = (overrides: Partial<PmdRosterEntry> & { id: string }): PmdRosterEntry => ({
    species: 'Bulbasaur',
    dexNo: 1,
    level: 12,
    xp: 0,
    moves: ['Tackle', 'Vine Whip'],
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

describe('SaveService.setLook', () => {
    it('gives that Pokémon the look, and only that one', async () => {
        const { save } = setup([entry({ id: 'a' }), entry({ id: 'b' })]);
        expect(await save.setLook('a', 1)).toBe(true);
        const roster = await save.getRoster();
        expect(roster.find(r => r.id === 'a')?.look).toBe(1);
        expect('look' in roster.find(r => r.id === 'b')!).toBe(false);
    });

    it('goes back to the usual colors by deleting the key, for null and anything out of range', async () => {
        const { save } = setup([entry({ id: 'a', look: 1 })]);
        expect(await save.setLook('a', null)).toBe(true);
        expect('look' in (await save.getRoster())[0]).toBe(false);
        for (const bad of [0, -1, 1.5, 10, Number.NaN]) {
            await save.setLook('a', 1);
            expect(await save.setLook('a', bad)).toBe(true);
            expect('look' in (await save.getRoster())[0]).toBe(false);
        }
    });

    it('keeps everything else the Pokémon carries', async () => {
        const { save } = setup([entry({ id: 'a', nickname: 'Bulby', favorite: true, shiny: true })]);
        await save.setLook('a', 1);
        expect((await save.getRoster())[0]).toMatchObject({
            nickname: 'Bulby',
            favorite: true,
            shiny: true,
            level: 12,
            look: 1,
        });
    });

    it('says false when the Pokémon is gone', async () => {
        const { save } = setup([]);
        expect(await save.setLook('nobody', 1)).toBe(false);
    });

    it('announces a changed look on RosterIdentityService, and only a change', async () => {
        const { save } = setup([entry({ id: 'a', partySlot: 0 })]);
        const changes: RosterIdentityChange[] = [];
        const sub = TestBed.inject(RosterIdentityService).changes.subscribe(change => changes.push(change));
        await save.setLook('a', 1);
        expect(changes).toHaveLength(1);
        expect(changes[0].after).toMatchObject({ id: 'a', look: 1 });
        await save.setLook('a', 1);
        expect(changes).toHaveLength(1);
        await save.setLook('a', null);
        expect(changes).toHaveLength(2);
        sub.unsubscribe();
    });
});

describe('the look in a real save', () => {
    interface Internals {
        DB_NAME: string;
        storage: ReturnType<typeof saveTestStorage>;
        database: { close(): Promise<unknown> } | null;
        initDatabase(): Promise<boolean>;
    }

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

    it('round-trips: survives a reload, draws its alt, and going back to the usual colors survives too', async () => {
        quiet();
        const name = uniqueDbName('look-reload');
        const first = await boot(name);
        await (await first.db.collections()).pmdRoster.insert(entry({ id: 'bulb', partySlot: 0 }));
        expect(await first.save.setLook('bulb', 1)).toBe(true);
        await first.close();

        const second = await boot(name);
        const reloaded = (await second.save.getRoster())[0];
        expect(reloaded).toMatchObject({ id: 'bulb', look: 1 });
        // What the reloaded row draws: Bulbasaur's altcolor, form 0001.
        expect(spriteVariantFor(reloaded).look).toBe('0001');
        await second.save.setLook('bulb', null);
        await second.close();

        const third = await boot(name);
        const usual = (await third.save.getRoster())[0];
        expect('look' in usual).toBe(false);
        expect(spriteVariantFor(usual).look).toBeUndefined();
        await third.close();
    });

    it('stays on this device for now: the save blob, cloud or file, does not carry it', async () => {
        quiet();
        const { db, save, close } = await boot(uniqueDbName('look-blob'));
        try {
            await (await db.collections()).pmdRoster.insert(entry({ id: 'bulb', partySlot: 0 }));
            await save.setLook('bulb', 1);
            // Local for now, like `iqSkillsOff`: `PmdRosterEntrySchema`
            // (pmd-contracts) does not declare `look`, and the blob holds what
            // the contract does. When it declares it, this flips and the look
            // travels with the cloud save; until then a restore elsewhere shows
            // the usual colors, and never a malformed save.
            expect(PmdRosterEntrySchema.shape).not.toHaveProperty('look');
            const exported = await TestBed.inject(SyncService).buildSaveBlob();
            const wire = PmdSaveBlobSchema.parse(JSON.parse(JSON.stringify(exported)));
            expect(wire.roster.find(r => r.id === 'bulb')).not.toHaveProperty('look');
            // The device's own save still has it.
            expect((await save.getRoster())[0].look).toBe(1);
        } finally {
            await close();
        }
    });

    it('the save refuses a look outside 1..9', async () => {
        const db = await createRxDatabase({ name: uniqueDbName('look-bound'), storage: saveTestStorage() });
        try {
            const { pmdRoster } = await db.addCollections({
                pmdRoster: {
                    schema: pmdRosterSchema as RxJsonSchema<PmdRosterEntry>,
                    migrationStrategies: pmdRosterMigrations,
                },
            });
            await pmdRoster.insert(entry({ id: 'nine', look: 9 }));
            await expect(pmdRoster.insert(entry({ id: 'zero', look: 0 }))).rejects.toThrow();
            await expect(pmdRoster.insert(entry({ id: 'ten', look: 10 }))).rejects.toThrow();
        } finally {
            await db.remove();
        }
    });
});
