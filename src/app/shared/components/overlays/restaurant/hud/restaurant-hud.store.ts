import { Injectable, signal } from '@angular/core';
import type { RestaurantHudFeed } from './restaurant-hud.model';

/**
 * The seam between the café scene and its DOM HUD (doc 45 §4.5): the scene
 * publishes what it just applied, the overlay reads it. Nothing else lives
 * here — every number the HUD shows is derived from `feed.state` by
 * `restaurant-hud.model.ts`, so there is no second copy of the kitchen to
 * drift from the machine.
 *
 * The scene publishes once per APPLIED tick (20 Hz at most), never per
 * render frame: the state object only changes on a tick, and a signal set to
 * the same state object is not a change.
 */
@Injectable({ providedIn: 'root' })
export class RestaurantHudStore {
    private readonly _feed = signal<RestaurantHudFeed | null>(null);
    readonly feed = this._feed.asReadonly();

    publish(feed: RestaurantHudFeed): void {
        this._feed.set(feed);
    }

    /** Doors closed or the scene gone: the HUD renders nothing. */
    clear(): void {
        this._feed.set(null);
    }
}
