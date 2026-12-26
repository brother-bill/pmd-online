import { describe, expect, it } from 'vitest';
import { floorLootKey, floorLootPool, isFloorTreasure } from '../lib/items/floor-loot-pool';
import { DUNGEON_REGISTRY, dungeonLevel, getDungeonById } from './dungeon-registry';
import type { DungeonDef } from './dungeon-registry';
import { EOS_SIGNATURE_LOOT } from './eos-signature-loot.generated';
import { ITEM_REGISTRY } from './item-registry';
import { LATE_SIGNATURE_ITEMS, LATE_SIGNATURE_LOOT, SIGNATURE_LOOT } from './late-signature-loot.config';

/**
 * Our own signature items (docs/audit/spawn-variety.md §3.2, #7680): which
 * dungeons have them, and what may never be one.
 */

/** The late game, #53 to the last dungeon. */
const LATE = DUNGEON_REGISTRY.filter(def => def.index >= 53);

function poolOf(def: DungeonDef): readonly string[] {
    return floorLootPool(
        floorLootKey({ themeTags: def.themeTags, dungeonId: def.id, dungeonLevel: dungeonLevel(def.index), floor: 1 }),
    );
}

describe('LATE_SIGNATURE_ITEMS', () => {
    it('covers exactly the late dungeons Explorers of Sky has no list for, in quest order', () => {
        const eos = new Set(EOS_SIGNATURE_LOOT.map(row => row.dungeonId));
        const plain = LATE.filter(def => !eos.has(def.id)).sort((a, b) => a.index - b.index);
        expect(Object.keys(LATE_SIGNATURE_ITEMS)).toEqual(plain.map(def => def.id));
        expect(plain).toHaveLength(30);
    });

    it('gives each three different non-treasure floor items', () => {
        for (const [dungeonId, items] of Object.entries(LATE_SIGNATURE_ITEMS)) {
            expect(new Set(items).size, dungeonId).toBe(3);
            for (const itemId of items) {
                expect(ITEM_REGISTRY[itemId]?.floorLoot, `${dungeonId} ${itemId}`).toBe(true);
                expect(isFloorTreasure(itemId), `${dungeonId} ${itemId}`).toBe(false);
            }
        }
    });

    it('has no Golden, Joy, Life or Reviver Seed and no vitamin', () => {
        const kept = ['golden_seed', 'joy_seed', 'life_seed', 'reviver_seed', 'protein', 'iron', 'calcium', 'zinc'];
        for (const id of kept) expect(ITEM_REGISTRY[id], id).toBeDefined();
        expect(LATE_SIGNATURE_LOOT.filter(row => kept.includes(row.itemId))).toEqual([]);
    });

    it('covers every floor of its dungeon, and joins the Explorers of Sky rows', () => {
        for (const row of LATE_SIGNATURE_LOOT) {
            expect(row.fromFloor).toBe(1);
            expect(row.toFloor).toBeGreaterThanOrEqual(getDungeonById(row.dungeonId)!.floors);
        }
        expect(SIGNATURE_LOOT).toEqual([...EOS_SIGNATURE_LOOT, ...LATE_SIGNATURE_LOOT]);
    });

    it('gives each of the 30 a pool no other late dungeon has', () => {
        const owners = new Map<string, string[]>();
        for (const def of LATE) {
            const pool = poolOf(def).join(',');
            owners.set(pool, [...(owners.get(pool) ?? []), def.id]);
        }
        const shared = [...owners.values()].filter(ids => ids.length > 1 && ids.some(id => id in LATE_SIGNATURE_ITEMS));
        expect(shared).toEqual([]);
    });
});
