import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CAMP_IDS, TERRAINS } from '../terrain-registry';
import { FRIEND_AREA_SLUGS } from '../../lib/camp-housing/camps.config';
import { ZONE_REGISTRY } from '../zones/zone-registry';
import { MAP_KINDS, friendAreaOfMap, mapKind, mapsOfKind } from './map-kinds';
import type { MapFile } from './map-kinds';

/**
 * One kind per map (owner playtest 2026-11-21, audit
 * `records/audit/2026-11-21-base-camps-vs-friend-areas.md`): seven base camps a
 * player lives on, 57 Friend Areas their recruits live in, and the rest. The
 * table is written out by hand; these checks hold it to everything else
 * that knows a map, so the two words cannot drift apart again.
 */
describe('map kinds', () => {
    const onDisk = readdirSync('public/maps')
        .filter(file => file.endsWith('.json'))
        .map(file => file.slice(0, -'.json'.length))
        .sort();

    it('names every map file in public/maps exactly once', () => {
        expect(Object.keys(MAP_KINDS).sort()).toEqual(onDisk);
    });

    it('has seven base camps, and they are the base picker\'s camps in its order', () => {
        expect(mapsOfKind('base-camp')).toEqual([...CAMP_IDS]);
        expect(mapsOfKind('base-camp')).toHaveLength(7);
    });

    it('draws a house only on a base camp: every ground the plot can stand on is one', () => {
        for (const terrain of TERRAINS) {
            const file = terrain.descriptor.mapJson.replace(/^maps\//, '').replace(/\.json$/, '');
            expect(mapKind(file), terrain.id).toBe('base-camp');
        }
        expect(TERRAINS.map(terrain => terrain.id)).toEqual([...CAMP_IDS]);
    });

    it('has a map for every priced Friend Area, and no Friend Area that is not priced', () => {
        const friends = mapsOfKind('friend-area');
        expect(friends.map(file => friendAreaOfMap(file))).toEqual([...FRIEND_AREA_SLUGS]);
        expect(friends).toHaveLength(57);
        for (const slug of FRIEND_AREA_SLUGS) {
            expect(ZONE_REGISTRY.find(zone => zone.slug === slug)?.kind, slug).toBe('friend-area');
        }
    });

    it('calls every zone map a Friend Area, and nothing else one', () => {
        for (const file of Object.keys(MAP_KINDS) as MapFile[]) {
            expect(MAP_KINDS[file] === 'friend-area', file).toBe(file.startsWith('zone-'));
        }
    });

    it('answers a name that is not a map with undefined, and keeps the kinds apart', () => {
        expect(mapKind('nope')).toBeUndefined();
        expect(mapKind('toString')).toBeUndefined();
        expect(mapKind('peak')).toBe('other');
        expect(mapKind('square')).toBe('other');
        expect(mapKind('guild-hall')).toBe('interior');
        expect(mapKind('postoffice')).toBe('interior');
        expect(friendAreaOfMap('forest')).toBeNull();
        expect(friendAreaOfMap('zone-safari')).toBe('safari');
        const kinds = new Set(Object.values(MAP_KINDS));
        expect([...kinds].sort()).toEqual(['base-camp', 'friend-area', 'interior', 'other']);
    });
});
