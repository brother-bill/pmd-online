import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PIT_ID, PIT_NAME } from '../../../shared/config/pit-config';
import { RAID_ID } from '../../../shared/config/raid-config';
import { REGIONS } from '../../../shared/config/regions/regions.config';
import { EVENSONG_PLACE_ID } from '../../../shared/config/regions/story-places';
import { GUILD_HALL_PLACE_KEY, dungeonNameFor, locationLabelFor, locationRegionIcon, type LocationTranslate } from './location-label';

/** Where a party member is, in words (doc 69 §8.1, ticket R1). */

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
interface Tree {
    [key: string]: Tree | string;
}
const EN = JSON.parse(readFileSync(join(nodeProcess?.cwd() ?? '', 'public/i18n/en.json'), 'utf8')) as Tree;

/** en.json with `{{name}}` interpolation; a missing key throws, so it fails here. */
const t: LocationTranslate = (key, params) => {
    let node: Tree | string = EN;
    for (const part of key.split('.')) {
        if (typeof node !== 'object') break;
        node = node[part];
    }
    if (typeof node !== 'string') throw new Error(`missing en.json key: ${key}`);
    return node.replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? ''));
};

describe('locationLabelFor', () => {
    it('names the dungeon and the floor when the peer says which dungeon', () => {
        expect(locationLabelFor({ location: 'dungeon', floor: 6, dungeonId: 'tiny-woods' }, t)).toBe('Tiny Woods B6F');
    });

    it('names the Pit and the raid by their run ids', () => {
        expect(locationLabelFor({ location: 'dungeon', floor: 12, dungeonId: PIT_ID }, t)).toBe(`${PIT_NAME} B12F`);
        expect(locationLabelFor({ location: 'dungeon', floor: 2, dungeonId: RAID_ID }, t)).toBe('Weekly Raid B2F');
    });

    it('falls back to the floor for an older build or an id this build does not know', () => {
        expect(locationLabelFor({ location: 'dungeon', floor: 3 }, t)).toBe('B3F');
        expect(locationLabelFor({ location: 'dungeon', floor: 3, dungeonId: '' }, t)).toBe('B3F');
        expect(locationLabelFor({ location: 'dungeon', floor: 3, dungeonId: 'a-newer-dungeon' }, t)).toBe('B3F');
        // No location at all is an older payload, which ghosts read as a floor too.
        expect(locationLabelFor({ floor: 5 }, t)).toBe('B5F');
    });

    it('names a town district by its location, as before', () => {
        expect(locationLabelFor({ location: 'hub', floor: 0 }, t)).toBe('Square');
        expect(locationLabelFor({ location: 'north', floor: 0 }, t)).toBe('Guild Grounds');
        expect(locationLabelFor({ location: 'restaurant', floor: 0 }, t)).toBe("Spinda's Café");
    });

    it('names a region map by its place key, over the coarse location', () => {
        for (const region of REGIONS) {
            expect(locationLabelFor({ location: 'zone', floor: 0, placeKey: region.id }, t)).toBe(
                t(`${region.keyBase}.name`),
            );
        }
        // An unknown key keeps the district's own name.
        expect(locationLabelFor({ location: 'south', floor: 0, placeKey: 'nowhere' }, t)).toBe('The Landing');
    });

    it('names Evensong by its place key, a story place no region names (#6491)', () => {
        expect(locationLabelFor({ location: 'zone', floor: 0, placeKey: EVENSONG_PLACE_ID }, t)).toBe('Evensong');
        expect(locationRegionIcon({ location: 'zone', floor: 0, placeKey: EVENSONG_PLACE_ID })).toBeNull();
    });

    it("names the guild hall by its place key, though its presence is a zone (R83)", () => {
        expect(locationLabelFor({ location: 'zone', floor: 0, placeKey: GUILD_HALL_PLACE_KEY }, t)).toBe("Lampkeepers' Guild");
        expect(locationRegionIcon({ location: 'zone', floor: 0, placeKey: GUILD_HALL_PLACE_KEY })).toBeNull();
        // A key of the table's prototype is no place.
        expect(locationLabelFor({ location: 'zone', floor: 0, placeKey: 'constructor' }, t)).toBe('Friend Area');
    });

    it('ignores a dungeon id above ground and a place key underground', () => {
        expect(locationLabelFor({ location: 'hub', floor: 0, dungeonId: 'tiny-woods' }, t)).toBe('Square');
        expect(
            locationLabelFor({ location: 'dungeon', floor: 1, dungeonId: 'tiny-woods', placeKey: REGIONS[0].id }, t),
        ).toBe('Tiny Woods B1F');
    });

    it('resolves dungeon names on their own for the HUD cards', () => {
        expect(dungeonNameFor('tiny-woods', t)).toBe('Tiny Woods');
        expect(dungeonNameFor(undefined, t)).toBeNull();
        expect(dungeonNameFor('nope', t)).toBeNull();
    });
});

describe('locationRegionIcon (R4)', () => {
    it("a dungeon's region, the Pit's and the raid's own icons, a region map's region, nothing in town", () => {
        expect(locationRegionIcon({ location: 'dungeon', floor: 3, dungeonId: 'tiny-woods' })).toBe('the-hometown-wilds');
        expect(locationRegionIcon({ location: 'dungeon', floor: 3, dungeonId: PIT_ID })).toBe('pit');
        expect(locationRegionIcon({ location: 'dungeon', floor: 3, dungeonId: RAID_ID })).toBe('raid');
        expect(locationRegionIcon({ location: 'dungeon', floor: 3 })).toBeNull();
        expect(locationRegionIcon({ location: 'hub', floor: 0, placeKey: REGIONS[1].id })).toBe(REGIONS[1].id);
        expect(locationRegionIcon({ location: 'hub', floor: 0 })).toBeNull();
        expect(locationRegionIcon({ location: 'hub', floor: 0, dungeonId: 'tiny-woods' })).toBeNull();
    });
});
