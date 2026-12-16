import { WORLD_PUBLIC_ROOMS } from '@singularity/pmd-contracts';
import { describe, expect, it } from 'vitest';
import NORTH from '../../../../../public/maps/north.json';
import SOUTH from '../../../../../public/maps/south.json';
import { readDistrictMap, type TiledMapJson } from '../../../core/scenes/district-kit/district-map';
import { arrivalPoint } from '../../../core/scenes/district-kit/district-descriptor';
import { Scenes } from '../../../shared/enums/scenes';
import { CAMPS } from '../../../shared/config/terrain-registry';
import { HUB_DESCRIPTOR, SQUARE_ROADS } from '../scenes/hub-world/square-stations';
import { SQUARE_GUILD_STAIRS_ARRIVAL } from '../scenes/hub-world/square-guild-stairs';
import { NORTH_DESCRIPTOR } from '../scenes/district/guild-grounds-stations';
import { SOUTH_DESCRIPTOR } from '../scenes/district/landing-stations';
import { SQUARE_SPAWN_DEFAULT } from './town-arrivals';
import {
    TOWN_TRAVEL_STOPS,
    isTravelStopHere,
    townTravelStop,
    travelStopDetailKey,
    travelStopNameKey,
} from './town-travel';

const north = readDistrictMap(NORTH as unknown as TiledMapJson);
const south = readDistrictMap(SOUTH as unknown as TiledMapJson);

describe('TOWN_TRAVEL_STOPS', () => {
    it('lists each stop once, the square first', () => {
        const ids = TOWN_TRAVEL_STOPS.map(stop => stop.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids[0]).toBe('square');
        expect(ids).toEqual(['square', 'camp', 'grounds', 'guild', 'cafe', 'landing']);
    });

    it('lands every stop on an arrival its map already has: a road\'s or a door\'s, never a new point', () => {
        // The square's middle, as the main menu's Play lands.
        expect(townTravelStop('square')).toMatchObject({ scene: Scenes.HubWorld, from: 'plaza' });
        // The camp: the square's west road arrival, on every ground.
        const camp = townTravelStop('camp')!;
        for (const ground of CAMPS) expect(ground.descriptor.spawns?.[camp.from]).toBeDefined();
        // The guild: the top of its stairs in the square, as coming up out of the hall lands (doc 87 §3.2).
        const guild = townTravelStop('guild')!;
        expect(guild).toMatchObject({ scene: Scenes.HubWorld, from: Scenes.GuildHall });
        expect(HUB_DESCRIPTOR.spawnFallbacks?.[guild.from]).toEqual(SQUARE_GUILD_STAIRS_ARRIVAL);
        // The Guild Grounds: the north road's arrival, and the café's door.
        for (const id of ['grounds', 'cafe'] as const) {
            const stop = townTravelStop(id)!;
            expect(stop.scene).toBe(Scenes.DistrictNorth);
            const named = NORTH_DESCRIPTOR.spawns?.[stop.from];
            expect(named !== undefined || NORTH_DESCRIPTOR.spawnFallbacks?.[stop.from] !== undefined).toBe(true);
            const { spawn } = arrivalPoint(NORTH_DESCRIPTOR, north, stop.from);
            expect(spawn).not.toEqual(NORTH_DESCRIPTOR.spawnDefault);
        }
        // The Landing: the south road's arrival.
        const landing = townTravelStop('landing')!;
        expect(landing.scene).toBe(Scenes.DistrictSouth);
        expect(SOUTH_DESCRIPTOR.spawns?.[landing.from]).toBeDefined();
        expect(south.anchors.has(SOUTH_DESCRIPTOR.spawns![landing.from])).toBe(true);
    });

    it('stands the two Guild Grounds stops in two different places, each where its road or door lands', () => {
        const at = (id: 'grounds' | 'cafe') => arrivalPoint(NORTH_DESCRIPTOR, north, townTravelStop(id)!.from);
        expect(at('grounds')).toEqual(arrivalPoint(NORTH_DESCRIPTOR, north, 'hub'));
        expect(at('cafe')).toEqual(arrivalPoint(NORTH_DESCRIPTOR, north, Scenes.Restaurant));
        expect(at('grounds')).not.toEqual(at('cafe'));
    });

    it('gates a stop as its road or door is gated: the camp on the west road\'s beat, the café on its feature', () => {
        const westRoad = SQUARE_ROADS.find(road => road.exit.to === Scenes.Plot)!;
        expect(townTravelStop('camp')!.beat).toBe(westRoad.beat);
        expect(townTravelStop('cafe')!.feature).toBe('restaurant');
        // The north and south roads are never shut, so their stops are not.
        for (const id of ['square', 'grounds', 'guild', 'landing'] as const) {
            expect(townTravelStop(id)!.beat).toBeUndefined();
            expect(townTravelStop(id)!.feature).toBeUndefined();
        }
        expect(SQUARE_ROADS.filter(road => road.exit.to !== Scenes.Plot).every(road => !road.beat)).toBe(true);
    });

    it('says which stop the player stands at, the camp\'s house counting as the camp', () => {
        const here = (scene: Scenes) => TOWN_TRAVEL_STOPS.filter(stop => isTravelStopHere(stop, scene)).map(stop => stop.id);
        expect(here(Scenes.HubWorld)).toEqual(['square']);
        expect(here(Scenes.Plot)).toEqual(['camp']);
        expect(here(Scenes.HomeRoom)).toEqual(['camp']);
        expect(here(Scenes.DistrictNorth)).toEqual(['grounds']);
        expect(here(Scenes.GuildHall)).toEqual(['guild']);
        expect(here(Scenes.Restaurant)).toEqual(['cafe']);
        expect(here(Scenes.DistrictSouth)).toEqual(['landing']);
        expect(here(Scenes.Dungeon)).toEqual([]);
        expect(isTravelStopHere(TOWN_TRAVEL_STOPS[0], undefined)).toBe(false);
    });

    it('keys each stop\'s name and line under the town menu', () => {
        expect(travelStopNameKey('cafe')).toBe('story.hub_menu.travel_stop.cafe.name');
        expect(travelStopDetailKey('landing')).toBe('story.hub_menu.travel_stop.landing.detail');
        expect(townTravelStop('nowhere')).toBeUndefined();
        expect(SQUARE_SPAWN_DEFAULT).toEqual({ x: 300, y: 300 });
    });

    it('names the Zosma room each stop stands in, and none for the hall and the camp (#6462)', () => {
        // The Travel page's "N here" reads that room's population.
        for (const stop of TOWN_TRAVEL_STOPS) {
            if (stop.room !== undefined) expect(WORLD_PUBLIC_ROOMS).toContain(stop.room);
        }
        expect(Object.fromEntries(TOWN_TRAVEL_STOPS.map(stop => [stop.id, stop.room]))).toEqual({
            square: 'hub',
            camp: undefined,
            grounds: 'north',
            // The Guild Hall is a `zone` presence, in no room.
            guild: undefined,
            cafe: 'restaurant',
            landing: 'south',
        });
    });
});
