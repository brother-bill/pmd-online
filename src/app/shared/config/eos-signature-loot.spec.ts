import { describe, expect, it } from 'vitest';
import { isFloorTreasure } from '../lib/items/floor-loot-pool';
import { dungeonLevel, getDungeonById } from './dungeon-registry';
import type { DungeonDef } from './dungeon-registry';
import { EOS_SIGNATURE_LOOT } from './eos-signature-loot.generated';
import type { EosSignatureLootRow } from './eos-signature-loot.generated';
import { ITEM_REGISTRY } from './item-registry';

/**
 * The EoS signature-loot table (docs/audit/loot-pool-sources.md §8, step 2),
 * filled by hand from ticket #6021. These hold the rule's fixed parts, so a
 * refill from a newer operator summary cannot slip a row past them: a real
 * dungeon and a real non-treasure floor item, a range on our floor count,
 * the ratio threshold and the top five, and the two seed gates.
 */

const where = (row: EosSignatureLootRow): string =>
    `${row.dungeonId} ${row.itemId} ${row.fromFloor}-${row.toFloor}F`;

function defOf(row: EosSignatureLootRow): DungeonDef {
    const def = getDungeonById(row.dungeonId);
    if (!def) throw new Error(`no registry dungeon: ${where(row)}`);
    return def;
}

describe('EOS_SIGNATURE_LOOT', () => {
    it('names a registry dungeon and a non-treasure floorLoot item on every row', () => {
        for (const row of EOS_SIGNATURE_LOOT) {
            expect(getDungeonById(row.dungeonId), where(row)).toBeDefined();
            expect(ITEM_REGISTRY[row.itemId]?.floorLoot, where(row)).toBe(true);
            expect(isFloorTreasure(row.itemId), where(row)).toBe(false);
        }
    });

    it("keeps every range inside that dungeon's floors", () => {
        for (const row of EOS_SIGNATURE_LOOT) {
            const def = defOf(row);
            expect(Number.isInteger(row.fromFloor) && Number.isInteger(row.toFloor), where(row)).toBe(true);
            expect(row.fromFloor, where(row)).toBeGreaterThanOrEqual(1);
            expect(row.toFloor, where(row)).toBeGreaterThanOrEqual(row.fromFloor);
            expect(row.toFloor, where(row)).toBeLessThanOrEqual(def.floors);
        }
    });

    it('has no Golden Seed anywhere', () => {
        expect(EOS_SIGNATURE_LOOT.filter(row => row.itemId === 'golden_seed').map(where)).toEqual([]);
    });

    it('has no Joy Seed on a row below DL 15', () => {
        const gated = EOS_SIGNATURE_LOOT.filter(
            row => row.itemId === 'joy_seed' && dungeonLevel(defOf(row).index) < 15,
        );
        expect(gated.map(where)).toEqual([]);
    });

    it('keeps only ratios of at least 2, and at most five items per range', () => {
        const perRange = new Map<string, number>();
        for (const row of EOS_SIGNATURE_LOOT) {
            expect(row.ratio, where(row)).toBeGreaterThanOrEqual(2);
            // Grouped by the range as written: two EoS ranges laid onto fewer
            // floors can share a boundary floor, so a per-floor count may not.
            const range = `${row.dungeonId} ${row.fromFloor}-${row.toFloor}F`;
            perRange.set(range, (perRange.get(range) ?? 0) + 1);
        }
        for (const [range, items] of perRange) expect(items, range).toBeLessThanOrEqual(5);
    });
});
