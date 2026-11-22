import { TestBed } from '@angular/core/testing';
import { CampsService } from './camps.service';
import { HomeResidentsService } from './home-residents.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import { FakeCollection } from '../../../core/services/database/database.testing';
import { campOwnedFlag } from '../../../shared/lib/camp-housing/camp-housing';
import { friendAreaPrice } from '../../../shared/lib/camp-housing/camps.config';
import type { PmdProfile, PmdRosterEntry } from '../../../core/services/database/database.service';

const entry = (overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry => ({
    id: 'pikachu-1',
    species: 'Pikachu',
    dexNo: 25,
    level: 12,
    xp: 0,
    moves: [],
    heldItem: null,
    partySlot: -1,
    isBossRecruit: false,
    recruitedAt: '2026-09-01T00:00:00.000Z',
    ...overrides,
});

const profile = (overrides: Partial<PmdProfile> = {}): PmdProfile => ({
    id: 'main',
    teamName: 'Rescue Team',
    money: 0,
    rankPoints: 0,
    storyFlags: {},
    updatedAt: '2026-09-01T00:00:00.000Z',
    ...overrides,
});

// FakeCollection's `find()` answers in insertion order, so a tie the sort
// leaves alone comes out oldest first — the order Mystic Lake's sign read
// wrong in singularity job 5068.
function setup(roster: PmdRosterEntry[], p: PmdProfile = profile()) {
    const collections = {
        pmdRoster: new FakeCollection<PmdRosterEntry & Record<string, unknown>>('id', roster as (PmdRosterEntry & Record<string, unknown>)[]),
        pmdProfile: new FakeCollection<PmdProfile & Record<string, unknown>>('id', [p as PmdProfile & Record<string, unknown>]),
        pmdBag: new FakeCollection('itemId', []),
        pmdStorage: new FakeCollection('itemId', []),
        pmdMissions: new FakeCollection('id', []),
        pmdTownRecords: new FakeCollection('id', []),
    };
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: { collections: async () => collections, listRunStates: async () => [] } },
            { provide: SyncService, useValue: { markDirty: () => undefined } },
            { provide: HomeResidentsService, useValue: { residentIds: async () => [] } },
        ],
    });
    return { save: TestBed.inject(SaveService), camps: TestBed.inject(CampsService) };
}

const hero = () => entry({ id: 'hero', species: 'Pikachu', partySlot: 0, origin: 'quiz' });
const LAKE = 'mystic-lake';
const NOW = Date.parse('2026-11-06T12:00:00.000Z');

async function lakeResidents(camps: CampsService): Promise<string[]> {
    return (await camps.residentsOf(LAKE)).map(r => r.species);
}

describe('CampsService.views: residents newest first (doc 65)', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(NOW);
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('lists the newer recruit first when both are stamped in the same millisecond', async () => {
        const { save, camps } = setup([hero()], profile({ heroRosterId: 'hero', money: 5_000 }));
        await save.addToRoster('Lapras', 20, { origin: 'wild' });
        await save.addToRoster('Dratini', 12, { origin: 'wild' });
        expect(await save.buyCamp(LAKE, friendAreaPrice(LAKE))).toBe('bought');

        expect(await lakeResidents(camps)).toEqual(['Dratini', 'Lapras']);
    });

    it('lists the newer recruit first when the clock stepped back between them', async () => {
        const { save, camps } = setup([hero()], profile({ heroRosterId: 'hero', money: 5_000 }));
        await save.addToRoster('Lapras', 20, { origin: 'wild' });
        vi.setSystemTime(NOW - 5_000);
        await save.addToRoster('Dratini', 12, { origin: 'wild' });
        expect(await save.buyCamp(LAKE, friendAreaPrice(LAKE))).toBe('bought');

        expect(await lakeResidents(camps)).toEqual(['Dratini', 'Lapras']);
    });

    it('orders by recruitedAt, not by where the roster read put them', async () => {
        const owned = profile({ heroRosterId: 'hero', storyFlags: { [campOwnedFlag(LAKE)]: true } });
        const { camps } = setup(
            [
                hero(),
                entry({ id: 'dratini-old', species: 'Dratini', origin: 'wild', recruitedAt: '2026-10-01T00:00:00.000Z' }),
                entry({ id: 'lapras-new', species: 'Lapras', origin: 'wild', recruitedAt: '2026-10-02T00:00:00.000Z' }),
            ],
            owned,
        );
        expect(await lakeResidents(camps)).toEqual(['Lapras', 'Dratini']);
    });

    it('breaks a tie an older save already holds the same way whatever order the roster reads in', async () => {
        const owned = () => profile({ heroRosterId: 'hero', storyFlags: { [campOwnedFlag(LAKE)]: true } });
        const at = '2026-10-01T00:00:00.000Z';
        const lapras = () => entry({ id: 'lapras-1', species: 'Lapras', origin: 'wild', recruitedAt: at });
        const dratini = () => entry({ id: 'dratini-1', species: 'Dratini', origin: 'wild', recruitedAt: at });

        const first = setup([hero(), lapras(), dratini()], owned());
        const one = await lakeResidents(first.camps);
        TestBed.resetTestingModule();
        const second = setup([hero(), dratini(), lapras()], owned());
        expect(await lakeResidents(second.camps)).toEqual(one);
    });
});
