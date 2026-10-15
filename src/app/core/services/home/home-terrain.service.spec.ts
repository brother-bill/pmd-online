import { TestBed } from '@angular/core/testing';
import { HomeTerrainService } from './home-terrain.service';
import { HomeService } from './home.service';
import { SaveService } from '../save/save.service';
import { SyncService } from '../sync/sync.service';
import { StoryStateService } from '../story/story-state.service';
import { HOME_ZONE_IDS } from '../../../shared/config/terrain-registry';

/**
 * The tier-0 tent follows the ORIGINAL hero's line (ticket #1583, part 4):
 * `cast().original.hero` → species → theme, re-read on every `load()`.
 */
describe('HomeTerrainService — the starter tent', () => {
    let heroSpecies: string | null;
    let castFails: boolean;
    let terrain: string | undefined;
    let service: HomeTerrainService;

    beforeEach(() => {
        terrain = undefined;
        heroSpecies = 'Charizard';
        castFails = false;
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: SaveService,
                    useValue: { getHome: async () => ({ id: 'main', tier: 0, house: 'house', terrain }),
                        updateHome: async (patch: { terrain: string }) => { terrain = patch.terrain; } },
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

    it('persists and reloads an authored home zone through the existing string field', async () => {
        expect(await service.choose('safari')).toBe('safari');
        expect(terrain).toBe('safari');
        expect(await service.load()).toBe('safari');
        expect(service.def().descriptor.zoom).toBe(4);
        expect(service.chosen()).toBe(true);
        // A zone with no authored home (no partner's friend area) is not
        // ground this build can draw, so a save naming it stands on the default.
        terrain = 'waterfall-lake';
        expect(await service.load()).toBe('forest');
    });

    it.each(HOME_ZONE_IDS)('chooses, persists and reloads %s as itself', async id => {
        expect(await service.choose(id)).toBe(id);
        expect(terrain).toBe(id);
        expect(await service.load()).toBe(id);
        expect(service.terrain()).toBe(id);
        expect(service.def().id).toBe(id);
        expect(service.def().descriptor.zoom).toBe(4);
        expect(service.chosen()).toBe(true);
    });

    it('stands the plain tent before anything has been read', () => {
        expect(service.structureFor(0).id).toBe('tent');
    });

    it('a Charizard hero lives in the Charmander tent', async () => {
        await service.load();
        expect(service.heroTent()).toBe('tent_charmander');
        expect(service.structureFor(0).id).toBe('tent_charmander');
        // …and the deed still puts up the picked house.
        expect(service.structureFor(1).id).toBe('house');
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
