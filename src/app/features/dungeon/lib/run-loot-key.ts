/**
 * The floor-loot pool key of a floor of the current run
 * (docs/audit/loot-pool-sources.md §8, "The pool key and the tables"), from
 * the same inputs `setMoneyLevel` reads beside each floor build: the run's
 * dungeon (its first theme tag and its id), its dungeon level and the floor.
 *
 * An inactive run has no dungeon, so it gets the neutral theme and no
 * signature rows, at DL 1. The Pit's band climbs with its DL, because
 * `DungeonRunService.dl()` is `pitDungeonLevel` there.
 */
import type { ThemeTag } from '../../../shared/config/dungeon-registry';
import { floorLootKey } from '../../../shared/lib/items/floor-loot-pool';
import type { FloorLootKey } from '../../../shared/lib/items/floor-loot-pool';

/** What the key reads off `DungeonRunService`. */
export interface LootKeyRun {
    dungeon(): { readonly id: string; readonly themeTags?: readonly ThemeTag[] } | null;
    isActive(): boolean;
    dl(): number;
}

/** The loot key of `floor` of `run`'s dungeon. */
export function runFloorLootKey(run: LootKeyRun, floor: number): FloorLootKey {
    const dungeon = run.dungeon();
    return floorLootKey({
        themeTags: dungeon?.themeTags,
        dungeonId: dungeon?.id ?? null,
        dungeonLevel: run.isActive() ? run.dl() : 1,
        floor,
    });
}
