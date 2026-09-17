import { describe, expect, it } from 'vitest';
import NORTH from '../../../../../public/maps/north.json';
import SOUTH from '../../../../../public/maps/south.json';
import MANIFEST from '../../../../testing/fixtures/objects-manifest.json';
import { readDistrictMap, type DistrictObject, type TiledMapJson } from './district-map';
import { ambientNpcPlacements, facingFor, objectSheetFor } from './district-props';
import { NORTH_DESCRIPTOR, NORTH_STATIONS } from './guild-grounds-stations';
import { SOUTH_STATIONS } from './landing-stations';
import { BALANCE } from '../../../shared/config/balance.config';
import { chebyshev } from '../../../shared/lib/dungeon/grid-util';
import { mapReach } from '../../../../testing/station-reach';
import { ANIMATED_OBJECTS } from '../../../shared/config/animated-objects.config';

/**
 * A district's set dressing, decided offline (doc 32 §2, H2).
 *
 * PMDO placed the Guild Grounds' flower beds, stump furniture and 29
 * townsfolk as ENTITIES, not into the painting, so the map ships a hole in
 * the obstacle layer where each one stands and the grounds look deserted
 * until something draws them. None of that can fail loudly at runtime — a
 * missing sheet is a lawn with one less flower on it — which is exactly the
 * class of bug `hub-ambient-props.spec.ts` exists to catch on the square, so
 * the district's three decisions get the same treatment here:
 *
 *  1. the Decorations layer names sheets the shipped `objects/` manifest
 *     actually has (a typo would be a silently empty lawn);
 *  2. the townsfolk who are dropped are dropped for a reason — standing on a
 *     station's keeper, or outside sprite coverage;
 *  3. PMDO's facing indices land on the driver's own direction order.
 */

const MAP = readDistrictMap(NORTH as unknown as TiledMapJson);

/** The `SheetLoaderService` slice `objectSheetFor` needs, over the fixture. */
const SHEETS = new Set(MANIFEST.sheets.map(sheet => sheet.key));
const loader = {
    exists: (_category: 'objects', key: string) => SHEETS.has(key),
} as unknown as Parameters<typeof objectSheetFor>[0];

describe('Guild Grounds set dressing (doc 32 §2)', () => {
    it('every Decorations name resolves to a real objects/ sheet', () => {
        const names = [...new Set(MAP.decorations.map(decoration => decoration.name))];
        expect(names.sort()).toEqual(['Flowers_Town_1', 'Flowers_Town_2', 'Stump_Chair']);
        for (const name of names) {
            expect(objectSheetFor(loader, name), name).not.toBeNull();
        }
        // The two flower strips animate and the stump chair does not — which
        // is what decides whether the prop gets a phase or holds frame 0.
        expect(ANIMATED_OBJECTS[objectSheetFor(loader, 'Flowers_Town_1')!]).toBeDefined();
        expect(ANIMATED_OBJECTS[objectSheetFor(loader, 'Stump_Chair')!]).toBeUndefined();
    });

    it('the stump tables the map marks have art to draw them with', () => {
        // The two `stump_table` points are a hole in the obstacle layer with
        // nothing painted in it: without this sheet the picnic ground is two
        // invisible walls.
        expect(objectSheetFor(loader, 'Stump_Table')).toBe('Stump_Table.None');
        expect(MAP.stations.filter(station => station.name === 'stump_table')).toHaveLength(2);
    });

    it('an unknown decoration resolves to nothing rather than a guess', () => {
        expect(objectSheetFor(loader, 'Not_A_Sheet')).toBeNull();
        expect(objectSheetFor(loader, '')).toBeNull();
    });

    it('drops only the townsfolk who would stand on a station keeper', () => {
        const stations = NORTH_STATIONS.map(station => {
            const anchor = MAP.anchors.get(station.anchor);
            expect(anchor, station.anchor).toBeDefined();
            return anchor!;
        });
        const drawn = ambientNpcPlacements(MAP.npcs, stations, {
            hasSprite: () => true,
            minStationDistance: 24,
        });
        expect(MAP.npcs).toHaveLength(29);
        // Exactly one placement collides with a station: PMDO's own Kecleon
        // behind the market stall, which doc 32 §3 hands the mega stones to —
        // the station draws that Kecleon itself, 8px away.
        const dropped = MAP.npcs.filter(npc => !drawn.includes(npc));
        expect(dropped.map(npc => npc.name)).toEqual(['Shop_Owner']);
    });

    it('drops a species with no sprite rather than drawing a Substitute doll', () => {
        const drawn = ambientNpcPlacements(MAP.npcs, [], {
            hasSprite: species => species !== 'haxorus',
            minStationDistance: 24,
        });
        expect(drawn.some(npc => npc.props['species'] === 'haxorus')).toBe(false);
        expect(drawn).toHaveLength(28);
    });

    it('keeps Nosepass and Kricketune on separate reachable ground, off the counter', () => {
        const reach = mapReach(
            {
                mapWidth: MAP.widthPx,
                mapHeight: MAP.heightPx,
                colliders: MAP.colliders,
            },
            NORTH_DESCRIPTOR.spawnDefault,
        );
        const pair = MAP.npcs.filter(npc =>
            ['nosepass', 'kricketune'].includes(String(npc.props['species'])),
        );
        expect(pair).toHaveLength(2);
        for (const npc of pair) expect(reach.standable(npc), npc.name).toBe(true);
        expect(chebyshev(pair[0], pair[1])).toBeGreaterThanOrEqual(BALANCE.ambientNpcSpacingPx);
    });

    for (const [name, json, definitions] of [
        ['north', NORTH, NORTH_STATIONS],
        ['south', SOUTH, SOUTH_STATIONS],
    ] as const) {
        it(`${name} has no overlapping authored or rendered ambient pair`, () => {
            const map = readDistrictMap(json as unknown as TiledMapJson);
            const stations = definitions.map(station => map.anchors.get(station.anchor) ?? station);
            const drawn = ambientNpcPlacements(map.npcs, stations, {
                hasSprite: () => true,
                minStationDistance: 24,
            });
            // Check source data too: the runtime guard should not hide a bad
            // placement in either shipped map.
            for (const npcs of [map.npcs, drawn]) {
                for (const [index, npc] of npcs.entries()) {
                    for (const other of npcs.slice(index + 1)) {
                        expect(
                            chebyshev(npc, other),
                            `${npc.name} / ${other.name}`,
                        ).toBeGreaterThanOrEqual(BALANCE.ambientNpcSpacingPx);
                    }
                }
            }
        });
    }

    it('reserves footprints in map order, including duplicates and diagonal overlaps', () => {
        const npc = (name: string, x: number, y: number): DistrictObject => ({
            name,
            x,
            y,
            props: { species: name },
        });
        const spacing = BALANCE.ambientNpcSpacingPx;
        const first = npc('nosepass', 23, 23);
        const neighbor = npc('shuckle', first.x + spacing, first.y);
        const drawn = ambientNpcPlacements(
            [
                npc('unsupported', first.x, first.y),
                first,
                npc('duplicate', first.x, first.y),
                // Across the tile boundary, with Euclidean distance > spacing:
                // still overlaps the square sprite footprint on both axes.
                npc('diagonal', first.x + spacing - 1, first.y + spacing - 1),
                neighbor,
            ],
            [],
            { hasSprite: species => species !== 'unsupported', minStationDistance: 24 },
        );
        expect(drawn).toEqual([first, neighbor]);
    });

    it('a station-rejected NPC does not reserve an ambient footprint', () => {
        const npcs: DistrictObject[] = [
            { name: 'keeper overlap', x: 0, y: 0, props: { species: 'nosepass' } },
            { name: 'neighbor', x: 20, y: 0, props: { species: 'kricketune' } },
        ];
        expect(
            ambientNpcPlacements(npcs, [{ x: -10, y: 0 }], {
                hasSprite: () => true,
                minStationDistance: 24,
            }),
        ).toEqual([npcs[1]]);
    });

    it('reads PMDO facing indices in the driver s own order', () => {
        expect(facingFor(0)).toBe('down');
        expect(facingFor(2)).toBe('right');
        expect(facingFor(4)).toBe('up');
        expect(facingFor(6)).toBe('left');
        // Anything the converter could not read faces the camera.
        expect(facingFor(undefined)).toBe('down');
        expect(facingFor(99)).toBe('down');
        expect(facingFor('left')).toBe('down');
    });
});
