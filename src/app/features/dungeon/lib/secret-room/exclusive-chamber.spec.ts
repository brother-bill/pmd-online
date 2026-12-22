import { describe, expect, it } from 'vitest';
import { TerrainType } from '../../../../shared/lib/floor-generator';
import { chamberPlacements } from '../../../../shared/config/exclusive-items/exclusive-chamber-placements';
import { EXCLUSIVE_ITEMS_TABLE } from '../../../../shared/config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import { EXCLUSIVE_EFFECT_KINDS_WIRED } from '../../../../shared/config/exclusive-items/exclusive-items.tracking';
import { getItemDef } from '../../../../shared/config/item-registry';
import { DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';
import { sealedChamberShape } from '../../../../shared/lib/dungeon-detour/dungeon-detour';
import { floorSeedFrom, randInt, seedGameplayRng } from '../../../../shared/lib/util/rng';
import { exclusiveChamberItems, exclusiveChamberTiles } from './exclusive-chamber';
import { buildSecretRoom } from './secret-room-builder';

/**
 * Doc 88 §5.1, EX-3b and EX-5: the type Silks and the built legend items lie
 * in a sealed chamber at a fixed floor. What is built is read off the table
 * and the wired kinds, never counted here, so an EX-6 wave edits nothing.
 */

const rowOf = new Map(EXCLUSIVE_ITEMS_TABLE.map(row => [row.name, row]));
const isWired = (item: string) => EXCLUSIVE_EFFECT_KINDS_WIRED.has(rowOf.get(item)!.effect.kind);
const placements = chamberPlacements();
const silks = placements.filter(entry => rowOf.get(entry.item)?.group === 'type');
const legends = placements.filter(entry => rowOf.get(entry.item)?.group === 'legend');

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

    it('lays every legend whose effect works from the bag on its own floor, and it has a registry row', () => {
        for (const { item, dungeonId, floor } of legends.filter(entry => isWired(entry.item))) {
            expect(exclusiveChamberItems(dungeonId, floor), item).toContain(exclusiveItemId(item));
            expect(getItemDef(exclusiveItemId(item)), item).toBeDefined();
        }
    });

    it('puts two legends on the floors that hold two', () => {
        expect(exclusiveChamberItems('future-temporal-tower', 17)).toEqual(['havoc_robe', 'life_ring']);
        expect(exclusiveChamberItems('water-maze', 3)).toEqual(['seabed_veil', 'air_blade']);
    });

    it('gives nothing anywhere else in the game, so a legend whose effect waits is on no floor', () => {
        const found: string[] = [];
        for (const def of DUNGEON_REGISTRY) {
            // Every floor of a dungeon that has a placement, the first of the rest.
            const last = placements.some(entry => entry.dungeonId === def.id) ? def.floors + 1 : 1;
            for (let floor = 1; floor <= last; floor++) {
                found.push(...exclusiveChamberItems(def.id, floor));
            }
        }
        const wired = placements.filter(entry => isWired(entry.item)).map(entry => exclusiveItemId(entry.item));
        expect(found.sort()).toEqual(wired.sort());
        for (const { item } of legends.filter(entry => !isWired(entry.item))) {
            expect(found, item).not.toContain(exclusiveItemId(item));
        }
    });

    it('answers nothing for a dungeon the registry does not have', () => {
        expect(exclusiveChamberItems('nowhere', 15)).toEqual([]);
    });
});

describe('exclusiveChamberTiles', () => {
    it('has room for the fullest floor once every legend is built, over many seeds', () => {
        const perFloor = new Map<string, string[]>();
        for (const { item, dungeonId, floor } of placements) {
            const at = `${dungeonId} B${floor}F`;
            perFloor.set(at, [...(perFloor.get(at) ?? []), item]);
        }
        const fullest = Math.max(...[...perFloor.values()].map(items => items.length));
        expect(perFloor.get('future-temporal-tower B15F')).toHaveLength(fullest);
        expect(fullest).toBe(6);
        for (let run = 0; run < 300; run++) {
            const room = buildSecretRoom(floorSeedFrom(run, 15), sealedChamberShape());
            const at = exclusiveChamberTiles(room, fullest);
            expect(at).toHaveLength(fullest);
            expect(new Set(at.map(({ x, y }) => `${x},${y}`)).size).toBe(fullest);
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
