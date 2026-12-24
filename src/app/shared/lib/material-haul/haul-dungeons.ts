/**
 * Which dungeons bring a material home (the crafting window's "Get it" line,
 * owner 2026-12-23: "I am not seeing which dungeons to get materials from").
 *
 * Nothing here is a list of its own: a dungeon gives what `haulPool` says it
 * gives, and that is the pool `haulFor` draws a clear's haul from, over the
 * same `BALANCE.crafting.haul.table` the handbook's haul table prints.
 */
import { DUNGEON_REGISTRY, type DungeonDef } from '../../config/dungeon-registry';
import { haulPool } from './material-haul';

/** Material id to the dungeons whose clears can pay it, in registry order: nearest to the start first. */
const DUNGEONS_BY_MATERIAL: ReadonlyMap<string, readonly DungeonDef[]> = (() => {
    const byMaterial = new Map<string, DungeonDef[]>();
    for (const dungeon of [...DUNGEON_REGISTRY].sort((a, b) => a.index - b.index)) {
        for (const { itemId } of haulPool(dungeon.themeTags)) {
            const row = byMaterial.get(itemId);
            if (row) row.push(dungeon);
            else byMaterial.set(itemId, [dungeon]);
        }
    }
    return byMaterial;
})();

/** Every dungeon a clear of which can pay `itemId`, nearest to the start first; empty for one no haul has. */
export function dungeonsGiving(itemId: string): readonly DungeonDef[] {
    return DUNGEONS_BY_MATERIAL.get(itemId) ?? [];
}

export interface HaulPlaces {
    /** The ones this player may enter, nearest to the start first. */
    readonly open: readonly DungeonDef[];
    /** How many more there are. A count only: a place not found yet is never named. */
    readonly locked: number;
}

/** Where this player can go for `itemId`, and how many places are still to be found. */
export function haulPlaces(itemId: string, unlocked: ReadonlySet<string>): HaulPlaces {
    const all = dungeonsGiving(itemId);
    const open = all.filter(dungeon => unlocked.has(dungeon.id));
    return { open, locked: all.length - open.length };
}
