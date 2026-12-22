import { Injectable, signal } from '@angular/core';
import { slotScopedKey } from '../../../core/services/save-slots/save-slot-pointer';
import { getRegion } from '../../../shared/config/regions/regions.config';

/** The region last set out to, as its bare id. Per save slot (`slotScopedKey`). */
export const WORLD_MAP_HERE_KEY = 'pmd.worldMap.here';

/** The stored region; null when there is none, it is not a region, or storage is absent or blocked. */
function readHere(): string | null {
    try {
        const stored = localStorage.getItem(slotScopedKey(WORLD_MAP_HERE_KEY));
        return stored && getRegion(stored) ? stored : null;
    } catch {
        return null;
    }
}

function writeHere(regionId: string): void {
    try {
        localStorage.setItem(slotScopedKey(WORLD_MAP_HERE_KEY), regionId);
    } catch {
        /* storage full or blocked: the marker lasts until the next reload */
    }
}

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
 * then, or when the stored region is one this save has not reached. Its own
 * file, not a field on `WorldMapService`, because the map reads it and that
 * service imports the gate the map lives in.
 */
@Injectable({ providedIn: 'root' })
export class WorldMapHereService {
    private readonly _region = signal<string | null>(readHere());
    /** The region the player last set out to, or null when it is not known yet. */
    readonly region = this._region.asReadonly();

    /** The player set out to `regionId`. Anything that is not a region (the Pit, a raid, nothing) leaves it as it was. */
    setOutTo(regionId: string | null | undefined): void {
        if (!regionId || !getRegion(regionId)) return;
        this._region.set(regionId);
        writeHere(regionId);
    }
}
