import { Injectable, signal, type Signal } from '@angular/core';

/**
 * A move out of PP picked on the move wheel, waiting for the restore page
 * (#6373 part 2, option A).
 *
 * The wheel is a canvas sibling (mounted in `shell/phaser-game`) with no way
 * into the HUD overlay, which owns the ground menu, and it keeps input
 * captured (`DungeonTurnStore.moveWheelOpen`) until its trigger or Q is
 * released. So a dry spoke only records the move here and hides the wheel;
 * the overlay takes the request once the wheel has let input go and calls
 * the ground menu's `offerMoveRestore`. One request at most: a later pick
 * replaces an earlier one, and taking it clears it.
 */
@Injectable({ providedIn: 'root' })
export class MoveRestoreRequestService {
    private readonly pending = signal<string | null>(null);

    /** The move waiting for its restore page, or null. */
    readonly requested: Signal<string | null> = this.pending.asReadonly();

    /** Ask for `moveName`'s restore page, opened once the wheel is released. */
    request(moveName: string): void {
        this.pending.set(moveName);
    }

    /** The waiting move, cleared: the caller opens its page (or drops it). */
    take(): string | null {
        const moveName = this.pending();
        if (moveName !== null) this.pending.set(null);
        return moveName;
    }
}
