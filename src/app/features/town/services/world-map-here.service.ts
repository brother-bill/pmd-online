import { Injectable, signal } from '@angular/core';
import { slotScopedKey } from '../../../core/services/save-slots/save-slot-pointer';
import { getRegion, placementFor } from '../../../shared/config/regions/regions.config';

/** The region last set out to, as its bare id. Per save slot (`slotScopedKey`). */
export const WORLD_MAP_HERE_KEY = 'pmd.worldMap.here';
/** The dungeon last entered, as its bare id. Per save slot (`slotScopedKey`). */
export const LAST_DUNGEON_KEY = 'pmd.worldMap.lastDungeon';

/** The stored id; null when there is none, `known` does not know it, or storage is absent or blocked. */
function readId(key: string, known: (id: string) => boolean): string | null {
    try {
        const stored = localStorage.getItem(slotScopedKey(key));
        return stored && known(stored) ? stored : null;
    } catch {
        return null;
    }
}

function writeId(key: string, id: string): void {
    try {
        localStorage.setItem(slotScopedKey(key), id);
    } catch {
        /* storage full or blocked: it lasts until the next reload */
    }
}

const isRegion = (id: string): boolean => getRegion(id) !== undefined;
const isPlaced = (id: string): boolean => placementFor(id) !== undefined;

/**
 * Where the player is on the world map: the region they last set out to,
 * by a visit to its map or a run in a place on it (doc 41 §9 W4's "real you
 * are here"). The gate stamps its answer (`WorldMapService`), and the square
 * stamps every run it launches (`HubWorldScene.changeScene`), so a run
 * followed, rejoined or resumed counts too. The gate map marks it "You are
 * here" (`worldMapCurrentRegion`), so a player replaying an early region is
 * shown there rather than at the furthest region the save has reached.
 *
 * Kept in localStorage, per device and per save slot, not in the save and
 * not synced: it survives a reload. It is null until the slot's first
 * set-out on this device, and the map falls back to the furthest region
 * then, or when the stored region is one this save has not reached.
 *
 * It holds the dungeon last entered too (owner 2026-12-23), the same way:
 * the gate opens with that dungeon selected (`WorldMapService.openGate`).
 *
 * Its own file, not a field on `WorldMapService`, because the map reads it
 * and that service imports the gate the map lives in.
 */
@Injectable({ providedIn: 'root' })
export class WorldMapHereService {
    private readonly _region = signal<string | null>(readId(WORLD_MAP_HERE_KEY, isRegion));
    /** The region the player last set out to, or null when it is not known yet. */
    readonly region = this._region.asReadonly();

    private readonly _dungeon = signal<string | null>(readId(LAST_DUNGEON_KEY, isPlaced));
    /** The dungeon the player last entered, or null when it is not known yet. */
    readonly dungeon = this._dungeon.asReadonly();

    /** The player set out to `regionId`. Anything that is not a region (the Pit, a raid, nothing) leaves it as it was. */
    setOutTo(regionId: string | null | undefined): void {
        if (!regionId || !getRegion(regionId)) return;
        this._region.set(regionId);
        writeId(WORLD_MAP_HERE_KEY, regionId);
    }

    /**
     * A run into `dungeonId` is starting: the player is in its region, and it
     * is the dungeon last entered. Anything that stands on no region (the
     * Pit, a raid, a seeded or a story run) leaves both as they were.
     */
    enterDungeon(dungeonId: string | null | undefined): void {
        const placement = dungeonId ? placementFor(dungeonId) : undefined;
        if (!dungeonId || !placement) return;
        this.setOutTo(placement.regionId);
        this._dungeon.set(dungeonId);
        writeId(LAST_DUNGEON_KEY, dungeonId);
    }
}
