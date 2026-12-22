import { describe, expect, it } from 'vitest';
import { TerrainType } from '../../../../shared/lib/floor-generator';
import { chamberPlacements } from '../../../../shared/config/exclusive-items/exclusive-chamber-placements';
import { EXCLUSIVE_ITEMS_TABLE } from '../../../../shared/config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import { getItemDef } from '../../../../shared/config/item-registry';
import { DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';
import { sealedChamberShape } from '../../../../shared/lib/dungeon-detour/dungeon-detour';
import { floorSeedFrom, randInt, seedGameplayRng } from '../../../../shared/lib/util/rng';
import { exclusiveChamberItems, exclusiveChamberTiles } from './exclusive-chamber';
import { buildSecretRoom } from './secret-room-builder';

/** Doc 88 §5.1, EX-3b: the type Silks lie in a sealed chamber at a fixed floor. */

const groupOf = new Map(EXCLUSIVE_ITEMS_TABLE.map(row => [row.name, row.group]));
const placements = chamberPlacements();
const silks = placements.filter(entry => groupOf.get(entry.item) === 'type');
const key = (dungeonId: string, floor: number) => `${dungeonId} B${floor}F`;

describe('exclusiveChamberItems', () => {
    it('places all 18 type Silks, each on the floor the placement table gives', () => {
        expect(silks).toHaveLength(18);
        for (const { item, dungeonId, floor } of silks) {
            expect(exclusiveChamberItems(dungeonId, floor), item).toContain(exclusiveItemId(item));
            expect(getItemDef(exclusiveItemId(item)), item).toBeDefined();
        }
    });

    it('agrees with doc 88 §5.1 on the floors it names', () => {
        expect(exclusiveChamberItems('side-path', 40)).toEqual(['white_silk']);
        expect(exclusiveChamberItems('side-path', 15)).toEqual(['pixie_silk']);
        expect(exclusiveChamberItems('uproar-forest', 15)).toEqual(['grass_silk']);
    });

    it('gives nothing on any other floor of the game, a legend-only floor included', () => {
        const silkFloors = new Set(silks.map(entry => key(entry.dungeonId, entry.floor)));
        const legendOnly = placements.filter(entry => !silkFloors.has(key(entry.dungeonId, entry.floor)));
        expect(legendOnly.length).toBeGreaterThan(0);
        for (const { item, dungeonId, floor } of legendOnly) {
            expect(exclusiveChamberItems(dungeonId, floor), item).toEqual([]);
        }
        const found: string[] = [];
        for (const def of DUNGEON_REGISTRY) {
            // Every floor of a dungeon that has a Silk, the first of the rest.
            const last = silks.some(entry => entry.dungeonId === def.id) ? def.floors + 1 : 1;
            for (let floor = 1; floor <= last; floor++) {
                found.push(...exclusiveChamberItems(def.id, floor));
            }
        }
        expect(found.sort()).toEqual(silks.map(entry => exclusiveItemId(entry.item)).sort());
    });

    it('answers nothing for a dungeon the registry does not have', () => {
        expect(exclusiveChamberItems('nowhere', 15)).toEqual([]);
    });
});

describe('exclusiveChamberTiles', () => {
    it('gives distinct free floor tiles, over many seeds and for several items', () => {
        for (let run = 0; run < 300; run++) {
            const room = buildSecretRoom(floorSeedFrom(run, 15), sealedChamberShape());
            const at = exclusiveChamberTiles(room, 6);
            expect(at).toHaveLength(6);
            expect(new Set(at.map(({ x, y }) => `${x},${y}`)).size).toBe(6);
            for (const { x, y } of at) {
                const tile = room.tiles[x][y];
                expect(tile.terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_NORMAL);
                expect(tile.spawn_or_visibility_flags.f_item).toBe(false);
                expect(tile.spawn_or_visibility_flags.f_stairs).toBe(false);
                expect({ x, y }).not.toEqual(room.spawn);
                expect({ x, y }).not.toEqual(room.stairs);
                expect({ x, y }).not.toEqual(room.treasure);
            }
        }
    });

    it('gives no more tiles than the room has free', () => {
        const shape = { ...sealedChamberShape(), width: 5, height: 3 };
        // Three interior tiles: the entry, the exit and one between, which
        // the builder deals to an item.
        const room = buildSecretRoom(1, { ...shape, items: 1 });
        expect(room.treasure).toBeNull();
        expect(exclusiveChamberTiles(room, 2)).toEqual([]);
        expect(exclusiveChamberTiles(buildSecretRoom(1, { ...shape, items: 0 }), 0)).toEqual([]);
    });

    it('spends no gameplay draw and leaves the room as it was built', () => {
        const room = buildSecretRoom(0x51de, sealedChamberShape());
        const before = JSON.stringify(room);
        seedGameplayRng(7);
        const untouched = randInt(1_000_000);
        seedGameplayRng(7);
        const first = exclusiveChamberTiles(room, 3);
        expect(randInt(1_000_000)).toBe(untouched);
        expect(exclusiveChamberTiles(room, 3)).toEqual(first);
        expect(JSON.stringify(room)).toBe(before);
    });
});
