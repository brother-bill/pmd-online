import { TestBed } from '@angular/core/testing';
import { PmdSaveBlobSchema, hashString } from '@singularity/pmd-contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRxDatabase, type RxJsonSchema } from 'rxdb';
import { SaveService } from './save.service';
import { SyncService } from '../sync/sync.service';
import { DatabaseService } from '../database/database.service';
import { FakeCollection, withFakeLocal } from '../database/database.testing';
import { pmdRosterMigrations, pmdRosterSchema } from '../database/database.schema';
import { saveTestStorage, uniqueDbName } from '../database/save-database.testing';
import type { PmdProfile, PmdRosterEntry } from '../database/database.service';
import { spriteVariantFor } from '../../../shared/lib/sprites/sprite-variant';

/**
 * A Spinda's spot seed (schema v17, doc 94 §7): rolled once when a Spinda
 * joins, kept when the caller hands one over, and pinned before a seal
 * re-keys the entry, so its pattern never changes. Only Spinda carries one.
 */
const entry = (overrides: Partial<PmdRosterEntry> & { id: string }): PmdRosterEntry => ({
    species: 'Spinda',
    dexNo: 327,
    level: 12,
    xp: 0,
    moves: ['Tackle'],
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
    return { save: TestBed.inject(SaveService), collections };
}

afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
});

describe('SaveService.addToRoster — the spot seed', () => {
    it('rolls a seed for a Spinda, from crypto, and stores it', async () => {
        const { save } = setup([]);
        const roll = vi.spyOn(crypto, 'getRandomValues');
        const added = await save.addToRoster('Spinda', 5, { origin: 'wild' });
        expect(roll).toHaveBeenCalled();
        expect(Number.isInteger(added.spotSeed)).toBe(true);
        expect(added.spotSeed).toBeGreaterThanOrEqual(1);
        expect(added.spotSeed).toBeLessThanOrEqual(0xffffffff);
        expect((await save.getRoster())[0].spotSeed).toBe(added.spotSeed);
        expect(spriteVariantFor(added).spots).toBe(added.spotSeed);
    });

    it('rolls again on a 0, which is not a seed', async () => {
        const { save } = setup([]);
        const words = [0, 0, 0xc0ffee];
        vi.spyOn(crypto, 'getRandomValues').mockImplementation(<T extends ArrayBufferView | null>(array: T): T => {
            (array as unknown as Uint32Array)[0] = words.shift()!;
            return array;
        });
        expect((await save.addToRoster('Spinda', 5)).spotSeed).toBe(0xc0ffee);
    });

    it('gives each Spinda its own seed', async () => {
        const { save } = setup([]);
        const a = await save.addToRoster('Spinda', 5, { id: 'spinda-a' });
        const b = await save.addToRoster('Spinda', 5, { id: 'spinda-b' });
        expect(a.spotSeed).not.toBe(b.spotSeed);
    });

    it('rolls nothing for any other species', async () => {
        const { save } = setup([]);
        const roll = vi.spyOn(crypto, 'getRandomValues');
        const added = await save.addToRoster('Bulbasaur', 5, { spotSeed: 1234 });
        expect('spotSeed' in added).toBe(false);
        expect('spotSeed' in (await save.getRoster())[0]).toBe(false);
        expect(roll).not.toHaveBeenCalled();
    });

    it('keeps a seed the caller hands over, and rolls over one that is not a seed', async () => {
        const { save } = setup([]);
        const roll = vi.spyOn(crypto, 'getRandomValues');
        expect((await save.addToRoster('Spinda', 5, { id: 'kept', spotSeed: 0x12345678 })).spotSeed).toBe(0x12345678);
        expect(roll).not.toHaveBeenCalled();
        for (const bad of [0, -1, 1.5, 0x100000000, Number.NaN]) {
            const added = await save.addToRoster('Spinda', 5, { id: `bad-${bad}`, spotSeed: bad });
            expect(added.spotSeed).not.toBe(bad);
            expect(added.spotSeed).toBeGreaterThanOrEqual(1);
        }
    });

    it('re-adding an id it already holds keeps that entry and its seed', async () => {
        const { save } = setup([entry({ id: 'have', spotSeed: 77 })]);
        expect((await save.addToRoster('Spinda', 5, { id: 'have', spotSeed: 99 })).spotSeed).toBe(77);
    });
});

describe('SaveService.adoptRegisteredId — the spot seed', () => {
    it('keeps a stored seed when the id changes', async () => {
        const { save } = setup([entry({ id: 'spinda-local', spotSeed: 4242 })]);
        const adopted = await save.adoptRegisteredId('spinda-local', 'uuid-spinda', '2026-12-21T00:00:00.000Z');
        expect(adopted?.spotSeed).toBe(4242);
        expect((await save.getRoster())[0]).toMatchObject({ id: 'uuid-spinda', spotSeed: 4242 });
    });

    it('pins the seed an unseeded Spinda derived from its OLD id, so sealing never changes its pattern', async () => {
        const { save } = setup([entry({ id: 'spinda-local' })]);
        const before = spriteVariantFor((await save.getRoster())[0]).spots;
        expect(before).toBe(hashString('spinda-local') || 1);
        const adopted = await save.adoptRegisteredId('spinda-local', 'uuid-spinda', '2026-12-21T00:00:00.000Z');
        expect(adopted?.spotSeed).toBe(before);
        const stored = (await save.getRoster())[0];
        expect(stored).toMatchObject({ id: 'uuid-spinda', spotSeed: before });
        expect(spriteVariantFor(stored).spots).toBe(before);
    });

    it('pins nothing on another species, nor when the id stays the same', async () => {
        const { save } = setup([
            entry({ id: 'bulb-local', species: 'Bulbasaur', dexNo: 1 }),
            entry({ id: 'same-id' }),
        ]);
        expect('spotSeed' in (await save.adoptRegisteredId('bulb-local', 'uuid-bulb', '2026-12-21T00:00:00.000Z'))!).toBe(false);
        // Same id: nothing re-keys, so the derived seed is still the one it draws.
        const same = await save.adoptRegisteredId('same-id', 'same-id', '2026-12-21T00:00:00.000Z');
        expect('spotSeed' in same!).toBe(false);
        expect(spriteVariantFor(same!).spots).toBe(hashString('same-id') || 1);
    });
});

describe('the spot seed in a real save', () => {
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

    it('travels with the save blob, cloud or file, and an import keeps it', async () => {
        quiet();
        const { db, save, close } = await boot(uniqueDbName('spot-seed-blob'));
        try {
            await (await db.collections()).pmdRoster.insert(entry({ id: 'spinda', partySlot: 0, spotSeed: 0xdeadbeef }));
            const exported = await TestBed.inject(SyncService).buildSaveBlob();
            const wire = PmdSaveBlobSchema.parse(JSON.parse(JSON.stringify(exported)));
            expect(wire.roster.find(r => r.id === 'spinda')?.spotSeed).toBe(0xdeadbeef);

            await save.importBlob(wire);
            expect((await save.getRoster())[0].spotSeed).toBe(0xdeadbeef);

            // The contract also takes a 0, which this save's schema refuses:
            // an import leaves it off rather than stopping halfway.
            const zero = { ...wire, roster: wire.roster.map(r => ({ ...r, spotSeed: 0 })) };
            await save.importBlob(zero);
            const restored = (await save.getRoster())[0];
            expect(restored.id).toBe('spinda');
            expect('spotSeed' in restored).toBe(false);
        } finally {
            await close();
        }
    });

    it('the save refuses a seed outside 1..0xFFFFFFFF', async () => {
        const db = await createRxDatabase({ name: uniqueDbName('spot-seed-bound'), storage: saveTestStorage() });
        try {
            const { pmdRoster } = await db.addCollections({
                pmdRoster: {
                    schema: pmdRosterSchema as RxJsonSchema<PmdRosterEntry>,
                    migrationStrategies: pmdRosterMigrations,
                },
            });
            await pmdRoster.insert(entry({ id: 'one', spotSeed: 1 }));
            await pmdRoster.insert(entry({ id: 'max', spotSeed: 0xffffffff }));
            await expect(pmdRoster.insert(entry({ id: 'zero', spotSeed: 0 }))).rejects.toThrow();
            await expect(pmdRoster.insert(entry({ id: 'over', spotSeed: 0x100000000 }))).rejects.toThrow();
            await expect(pmdRoster.insert(entry({ id: 'half', spotSeed: 1.5 }))).rejects.toThrow();
        } finally {
            await db.remove();
        }
    });
});
