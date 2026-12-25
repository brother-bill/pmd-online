import { TestBed } from '@angular/core/testing';
import { CAMP_PICKED_FLAG, HomeTerrainService } from './home-terrain.service';
import { HomeService } from './home.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { StoryStateService } from '../../story/services/story-state.service';
import { CAMPS, CAMP_IDS, nearestCamp, RETIRED_CAMPS } from '../../../shared/config/terrain-registry';
import { FRIEND_AREA_SLUGS } from '../../../shared/lib/camp-housing/camps.config';

/**
 * The tier-0 tent follows the ORIGINAL hero's line (ticket #1583, part 4):
 * `cast().original.hero` → species → theme, re-read on every `load()`.
 */
describe('HomeTerrainService — the starter tent', () => {
    let heroSpecies: string | null;
    let castFails: boolean;
    let terrain: string | undefined;
    let patches: Record<string, unknown>[];
    let flags: Record<string, boolean>;
    let service: HomeTerrainService;

    beforeEach(() => {
        terrain = undefined;
        patches = [];
        flags = {};
        heroSpecies = 'Charizard';
        castFails = false;
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: SaveService,
                    useValue: { getHome: async () => ({ id: 'main', tier: 0, house: 'house', terrain }),
                        updateHome: async (patch: { terrain: string }) => { patches.push(patch); terrain = patch.terrain; },
                        getStoryFlag: async (flag: string) => flags[flag] === true,
                        setStoryFlag: async (flag: string, value = true) => { flags[flag] = value; } },
                },
                { provide: SyncService, useValue: { markDirty: () => {} } },
                { provide: HomeService, useValue: { markDirty: () => {} } },
                {
                    provide: StoryStateService,
                    useValue: {
                        cast: async () => {
                            if (castFails) throw new Error('unreadable');
                            if (!heroSpecies) return null;
                            const member = { species: heroSpecies };
                            // The party leader is NOT who the tent follows.
                            return {
                                original: { hero: member, partner: { species: 'Eevee' } },
                                current: { hero: { species: 'Eevee' }, partner: member },
                            };
                        },
                    },
                },
            ],
        });
        service = TestBed.inject(HomeTerrainService);
    });

    it('offers exactly the four camps, for the first pick and Change of Ground alike', () => {
        expect(service.options()).toBe(CAMPS);
        expect(service.options().map(terrain => terrain.id)).toEqual([...CAMP_IDS]);
        expect(service.options()).toHaveLength(4);
        for (const id of FRIEND_AREA_SLUGS) expect(service.options().some(terrain => (terrain.id as string) === id)).toBe(false);
    });

    it.each(CAMP_IDS)('chooses, persists and reloads %s as itself', async id => {
        expect(await service.choose(id)).toBe(id);
        expect(terrain).toBe(id);
        expect(await service.load()).toBe(id);
        expect(service.terrain()).toBe(id);
        expect(service.def().id).toBe(id);
        expect(service.def().descriptor.zoom).toBe(3);
        expect(service.chosen()).toBe(true);
        expect(service.stale()).toBe(false);
    });

    it('a save that has never picked is not stale, and stands on the forest', async () => {
        expect(await service.load()).toBe('forest');
        expect(service.chosen()).toBe(false);
        expect(service.stale()).toBe(false);
    });

    it.each(FRIEND_AREA_SLUGS)('an old save on %s loads onto the nearest camp and owes one free re-pick', async id => {
        terrain = id;
        const camp = nearestCamp(id)!;
        expect(CAMP_IDS).toContain(camp);
        expect(await service.load()).toBe(camp);
        expect(service.terrain()).toBe(camp);
        expect(service.def().id).toBe(camp);
        expect(service.chosen()).toBe(true);
        expect(service.stale()).toBe(true);
        // Reading it does not rewrite it: the zone in the save IS the owed offer.
        expect(patches).toEqual([]);

        expect(await service.pickOwed()).toBe(true);

        // Keeping the camp it stands on writes that camp, and nothing else.
        await service.choose(camp);
        expect(patches).toEqual([{ terrain: camp }]);
        expect(service.stale()).toBe(false);
        // …so the next visit asks nothing.
        expect(await service.load()).toBe(camp);
        expect(service.stale()).toBe(false);
        expect(await service.pickOwed()).toBe(false);
    });

    it.each(Object.entries(RETIRED_CAMPS))('a save on the removed %s camp loads onto %s and owes one free re-pick', async (id, camp) => {
        terrain = id;
        expect(CAMP_IDS).not.toContain(id);
        expect(await service.load()).toBe(camp);
        expect(service.stale()).toBe(true);
        expect(patches).toEqual([]);
        await service.choose(camp);
        expect(patches).toEqual([{ terrain: camp }]);
        expect(await service.load()).toBe(camp);
        expect(service.stale()).toBe(false);
    });

    it('asks every save once which camp it wants, a new one and one that lives on a camp alike', async () => {
        for (const saved of [undefined, 'cliff']) {
            terrain = saved;
            flags = {};
            await service.load();
            expect(await service.pickOwed(), String(saved)).toBe(true);
            await service.choose('cliff');
            expect(await service.pickOwed(), String(saved)).toBe(false);
        }
        expect(flags).toEqual({ [CAMP_PICKED_FLAG]: true });
    });

    it('has written the answer before the camp on screen can change', async () => {
        await service.load();
        const seen: string[] = [];
        const save = TestBed.inject(SaveService);
        vi.spyOn(save, 'setStoryFlag').mockImplementation(async () => { seen.push(service.terrain()); });
        await service.choose('spring');
        expect(seen).toEqual(['forest']);
        expect(service.terrain()).toBe('spring');
    });

    it('moves the base even where the answer cannot be written: it is asked once more', async () => {
        await service.load();
        vi.spyOn(TestBed.inject(SaveService), 'setStoryFlag').mockRejectedValue(new Error('no write'));
        expect(await service.choose('spring')).toBe('spring');
        expect(await service.pickOwed()).toBe(true);
    });

    it('picking during the offer spends it on the pick', async () => {
        terrain = 'mt-cleft';
        await service.load();
        expect(service.stale()).toBe(true);
        expect(await service.choose('spring')).toBe('spring');
        expect(service.stale()).toBe(false);
        expect(patches).toEqual([{ terrain: 'spring' }]);
        expect(await service.load()).toBe('spring');
        expect(service.stale()).toBe(false);
    });

    it('a value no build draws stands on the forest and is offered a free pick too', async () => {
        // A zone that is no friend area at all (a boss arena) has no habitat.
        terrain = 'magma-cavern';
        expect(await service.load()).toBe('forest');
        expect(service.stale()).toBe(true);
        terrain = '../../etc/passwd';
        expect(await service.load()).toBe('forest');
        expect(service.stale()).toBe(true);
    });

    it('stands the plain tent before anything has been read', () => {
        expect(service.structureFor(0).id).toBe('tent');
    });

    it('a Charizard hero lives in the Charmander tent', async () => {
        await service.load();
        expect(service.heroTent()).toBe('tent_charmander');
        expect(service.structureFor(0).id).toBe('tent_charmander');
        // …and the deed puts up the Charmander line's house (#2474).
        expect(service.structureFor(1).id).toBe('h1s02');
    });

    it('stands the hero\'s house from the deed on, whoever leads today and on every camp', async () => {
        await service.load();
        expect(service.heroTheme()).toBe('charmander');
        for (const tier of [1, 2, 3, 4]) expect(service.structureFor(tier).id).toBe('h1s02');
        for (const id of CAMP_IDS) {
            await service.choose(id);
            await service.load();
            expect(service.terrain()).toBe(id);
            expect(service.structureFor(1).id).toBe('h1s02');
        }
        // Choosing ground wrote the ground and nothing else.
        expect(patches.every(patch => Object.keys(patch).join() === 'terrain')).toBe(true);
    });

    it('stands the plain house for a hero on no starter line, or no cast', async () => {
        heroSpecies = 'Eevee';
        await service.load();
        expect(service.heroTheme()).toBeUndefined();
        expect(service.structureFor(1).id).toBe('house');
        heroSpecies = null;
        await service.load();
        expect(service.structureFor(2).id).toBe('house');
        castFails = true;
        await service.load();
        expect(service.structureFor(3).id).toBe('house');
    });

    it('a hero on no starter line gets the plain tent', async () => {
        heroSpecies = 'Eevee';
        await service.load();
        expect(service.structureFor(0).id).toBe('tent');
    });

    it('no cast yet, or an unreadable one, is the plain tent and still a load', async () => {
        heroSpecies = null;
        await expect(service.load()).resolves.toBeDefined();
        expect(service.structureFor(0).id).toBe('tent');
        castFails = true;
        await expect(service.load()).resolves.toBeDefined();
        expect(service.structureFor(0).id).toBe('tent');
    });

    it('re-reads the hero on every load: an evolution keeps the tent, a new hero moves it', async () => {
        heroSpecies = 'Mudkip';
        await service.load();
        expect(service.structureFor(0).id).toBe('tent_mudkip');
        heroSpecies = 'Swampert';
        await service.load();
        expect(service.structureFor(0).id).toBe('tent_mudkip');
        heroSpecies = 'Luxray';
        await service.load();
        expect(service.structureFor(0).id).toBe('tent_shinx');
    });
});

/**
 * Change of Ground onto a camp that holds a smaller yard (#6142): the move
 * writes the terrain alone, and `savedYard` is what the picker measures.
 */
describe('HomeTerrainService — the saved yard', () => {
    let home: Record<string, unknown>;
    let patches: Record<string, unknown>[];
    let service: HomeTerrainService;

    beforeEach(() => {
        patches = [];
        home = { id: 'main', tier: 2, house: 'house', terrain: 'cliff', rooms: [] };
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: SaveService,
                    useValue: {
                        getHome: async () => home,
                        updateHome: async (patch: Record<string, unknown>) => { patches.push(patch); home = { ...home, ...patch }; },
                        setStoryFlag: async () => undefined,
                    },
                },
                { provide: SyncService, useValue: { markDirty: () => {} } },
                { provide: HomeService, useValue: { markDirty: () => {} } },
                { provide: StoryStateService, useValue: { cast: async () => null } },
            ],
        });
        service = TestBed.inject(HomeTerrainService);
    });

    it('reads a 19×19 yard and its pieces as saved, dropping a row it cannot place', async () => {
        const pot = { instanceId: 'pot-1', furnitureId: 'pot', x: 0, y: 0, rot: 0, layer: 'object' };
        home['rooms'] = [{ id: 'yard', w: 19, h: 19, placed: [pot, { furnitureId: 'pot' }, 'junk'] }];
        expect(await service.savedYard()).toEqual({ w: 19, h: 19, placed: [pot] });
    });

    it('reads the tier\'s own yard when none is saved', async () => {
        const yard = await service.savedYard();
        expect(yard.placed).toEqual([]);
        expect(yard.w).toBe(yard.h);
        expect(yard.w % 2).toBe(1);
    });

    it('moves the base without touching the yard: nothing is deleted', async () => {
        const rooms = [{ id: 'yard', w: 19, h: 19, placed: [{ instanceId: 'pot-1', furnitureId: 'pot', x: 0, y: 0 }] }];
        home['rooms'] = rooms;
        await service.choose('forest');
        expect(patches).toEqual([{ terrain: 'forest' }]);
        expect(home['rooms']).toBe(rooms);
    });
});
