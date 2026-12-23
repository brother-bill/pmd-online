import { Injectable, signal } from '@angular/core';

/**
 * Can the leader fish from where they stand (doc 27 §2.3)? The dungeon scene
 * keeps `here` current every frame, and the ground menu lists its Fish row
 * while it is true.
 *
 * A service of its own rather than a member of `DungeonActionService`, whose
 * hand-built spec stubs would each need it.
 */
@Injectable({ providedIn: 'root' })
export class DungeonFishingSpotService {
    private readonly _here = signal(false);
    readonly here = this._here.asReadonly();

    /** The scene's frame read; false once it has left the floor. */
    setHere(here: boolean): void {
        this._here.set(here);
    }
}
