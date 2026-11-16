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
    private readonly _compact = signal(false);
    /**
     * The café's camera is close (a phone, `room/cafe-camera.ts`): the HUD
     * folds into its compact bar. The scene sets it; the HUD only reads it,
     * so the bar and the camera can never disagree about which screen this is.
     */
    readonly compact = this._compact.asReadonly();
    private readonly _glance = signal(false);
    /** The compact bar's Glance is on: the close camera shows the whole room. */
    readonly glance = this._glance.asReadonly();

    private readonly _facing = signal<string | null>(null);
    /**
     * The station the local chef faces, by name, while the bar is up: on a
     * phone the bar says it rather than a label over the art, which a phone's
     * text size would spread over its neighbours and the chef.
     */
    readonly facing = this._facing.asReadonly();
    private readonly _facingPrompt = signal<string | null>(null);
    /** What a press would do at that station ("[A] Take", "✓ Plate up"), beside its name. */
    readonly facingPrompt = this._facingPrompt.asReadonly();

    setCompact(compact: boolean): void {
        this._compact.set(compact);
        if (!compact) {
            this._glance.set(false);
            this._facing.set(null);
            this._facingPrompt.set(null);
        }
    }

    setFacing(name: string | null): void {
        this._facing.set(name);
    }

    setFacingPrompt(prompt: string | null): void {
        this._facingPrompt.set(prompt);
    }

    toggleGlance(): void {
        this._glance.update(on => !on);
    }

    private menuRequested = false;

    /** The HUD's menu button was pressed: the scene opens the pause on its next frame, if it may. */
    requestMenu(): void {
        this.menuRequested = true;
    }

    /** The scene's read of that press — true once per press, then forgotten. */
    takeMenuRequest(): boolean {
        const requested = this.menuRequested;
        this.menuRequested = false;
        return requested;
    }

    publish(feed: RestaurantHudFeed): void {
        this._feed.set(feed);
    }

    /** Doors closed or the scene gone: the HUD renders nothing. */
    clear(): void {
        this._feed.set(null);
        this._glance.set(false);
        this._facing.set(null);
        this._facingPrompt.set(null);
    }
}
