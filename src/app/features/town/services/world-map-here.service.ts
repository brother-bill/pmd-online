import { Injectable, signal } from '@angular/core';
import { getRegion } from '../../../shared/config/regions/regions.config';

/**
 * Where the player is on the world map: the region they last set out to
 * from the gate, by a place in it or a visit to its map (doc 41 §9 W4's
 * "real you are here"). The gate map marks it "You are here"
 * (`worldMapCurrentRegion`), so a player replaying an early region is shown
 * there rather than at the furthest region the save has reached.
 *
 * Kept for the session, not in the save: null after a boot until the first
 * set-out, and the map falls back to the furthest region then. Its own file,
 * not a field on `WorldMapService`, because the map reads it and that
 * service imports the gate the map lives in.
 */
@Injectable({ providedIn: 'root' })
export class WorldMapHereService {
    private readonly _region = signal<string | null>(null);
    /** The region the player last set out to, or null when it is not known yet. */
    readonly region = this._region.asReadonly();

    /** The player set out to `regionId`. Anything that is not a region (the Pit, a raid, nothing) leaves it as it was. */
    setOutTo(regionId: string | null | undefined): void {
        if (regionId && getRegion(regionId)) this._region.set(regionId);
    }
}
