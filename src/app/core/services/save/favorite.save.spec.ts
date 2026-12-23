import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { createRxDatabase, type RxJsonSchema } from 'rxdb';
import { SaveService } from './save.service';
import { DatabaseService } from '../database/database.service';
import { FakeCollection, withFakeLocal } from '../database/database.testing';
import { pmdRosterMigrations, pmdRosterSchema } from '../database/database.schema';
import { saveTestStorage, uniqueDbName } from '../database/save-database.testing';
import type { PmdProfile, PmdRosterEntry } from '../database/database.service';
import {
    buildRosterSelector,
    defaultRosterFilters,
    ROSTER_SORTS,
    rosterMangoSort,
} from '../../../shared/lib/roster/roster-query';

/**
 * Favorites (schema v13, owner 2026-12-06): starred at Chansey, first in the
 * box under every sort. Through the real `SaveService` the star is `true` or
 * no key at all, and through a REAL RxDB the mango sort puts the starred
 * first, which is the half `FakeCollection`'s sort double cannot prove.
 */
const entry = (overrides: Partial<PmdRosterEntry> & { id: string }): PmdRosterEntry => ({
    species: 'Pikachu',
    dexNo: 25,
    level: 5,
    xp: 0,
    moves: [],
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

afterEach(() => TestBed.resetTestingModule());

describe('SaveService.setFavorite', () => {
    it('stars that Pokémon only', async () => {
        const { save } = setup([entry({ id: 'a' }), entry({ id: 'b', species: 'Eevee' })]);
        expect(await save.setFavorite('a', true)).toBe(true);
        const roster = await save.getRoster();
        expect(roster.find(r => r.id === 'a')?.favorite).toBe(true);
        expect('favorite' in roster.find(r => r.id === 'b')!).toBe(false);
    });

    it('unstars by deleting the key, never by writing false', async () => {
        const { save } = setup([entry({ id: 'a', favorite: true })]);
        expect(await save.setFavorite('a', false)).toBe(true);
        expect('favorite' in (await save.getRoster())[0]).toBe(false);
        // Unstarring an unstarred Pokémon leaves it as it was.
        expect(await save.setFavorite('a', false)).toBe(true);
        expect('favorite' in (await save.getRoster())[0]).toBe(false);
    });

    it('keeps everything else the Pokémon carries', async () => {
        const { save } = setup([entry({ id: 'a', nickname: 'Sparky', registered: true, level: 30 })]);
        await save.setFavorite('a', true);
        expect((await save.getRoster())[0]).toMatchObject({
            nickname: 'Sparky',
            registered: true,
            level: 30,
            favorite: true,
        });
    });

    it('says false when the Pokémon is gone', async () => {
        const { save } = setup([]);
        expect(await save.setFavorite('nobody', true)).toBe(false);
    });

    it('puts a new favorite at the front of the storage shelf', async () => {
        const roster = Array.from({ length: 12 }, (_, i) =>
            entry({
                id: `mon-${String(i).padStart(2, '0')}`,
                level: i + 1,
                recruitedAt: new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString(),
            }),
        );
        const { save } = setup(roster);
        await save.setFavorite('mon-03', true);
        const page = await save.queryRoster({
            page: 0,
            pageSize: 5,
            sort: 'level-desc',
            filters: { ...defaultRosterFilters(), shelf: 'storage' },
        });
        expect(page.rows.map(r => r.id)).toEqual(['mon-03', 'mon-11', 'mon-10', 'mon-09', 'mon-08']);
    });
});

describe('favorites in a real RxDB', () => {
    it('sort first under every sort, and filter to the starred alone', async () => {
        const db = await createRxDatabase({ name: uniqueDbName('favorites'), storage: saveTestStorage() });
        try {
            const { pmdRoster } = await db.addCollections({
                pmdRoster: {
                    schema: pmdRosterSchema as RxJsonSchema<PmdRosterEntry>,
                    migrationStrategies: pmdRosterMigrations,
                },
            });
            const rows = Array.from({ length: 20 }, (_, i) =>
                entry({
                    id: `mon-${String(i).padStart(2, '0')}`,
                    dexNo: 100 - i,
                    level: (i * 7) % 50 + 1,
                    species: ['Pikachu', 'Eevee', 'Bulbasaur'][i % 3],
                    recruitedAt: new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString(),
                    ...(i % 4 === 0 ? { registered: true } : {}),
                    ...(i % 6 === 1 ? { favorite: true as const } : {}),
                }),
            );
            await pmdRoster.bulkInsert(rows);
            const starred = rows.filter(r => r.favorite === true).map(r => r.id).sort();
            expect(starred.length).toBe(4);
            for (const sort of ROSTER_SORTS) {
                const docs = await pmdRoster
                    .find({ selector: {}, sort: rosterMangoSort(sort) as never })
                    .exec();
                const ids = docs.map(d => d.id);
                expect([...ids.slice(0, starred.length)].sort()).toEqual(starred);
            }
            const only = await pmdRoster
                .find({
                    selector: buildRosterSelector({ ...defaultRosterFilters(), favorite: true }) as never,
                })
                .exec();
            expect(only.map(d => d.id).sort()).toEqual(starred);
        } finally {
            await db.remove();
        }
    });
});
