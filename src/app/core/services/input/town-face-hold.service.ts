import { Injectable, computed, signal } from '@angular/core';

/**
 * Whether the town map we stand on turns its walker in place while the
 * pad's Ⓨ is held (`faceInPlaceRoutes`), for the touch deck, whose Y button
 * says "Hold: turn" while that is what it does, as it does on a dungeon
 * floor. Keyed by the map that raised it, like `HubMenuService`'s gates and
 * for the same handoff reason: the outgoing map's shutdown must not clear
 * what the incoming one has already said.
 */
@Injectable({ providedIn: 'root' })
export class TownFaceHoldService {
    private readonly owner = signal<object | null>(null);
    readonly padHolds = computed(() => this.owner() !== null);

    set(owner: object, holds: boolean): void {
        if (holds) this.owner.set(owner);
        else if (this.owner() === owner) this.owner.set(null);
    }
}
