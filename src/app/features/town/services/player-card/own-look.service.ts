import { Injectable, inject } from '@angular/core';
import { AppearanceService } from '../../../../core/services/appearance/appearance.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { WardrobeOwnershipService } from '../../../../core/services/wardrobe/wardrobe-ownership.service';

/** One look waiting to be written, and everyone waiting on it. */
interface PendingLook {
    rosterId: string;
    ids: string[];
    settle: ((saved: boolean) => void)[];
}

/**
 * Edit look's saves (the player's own card, #4561). Every piece put on or
 * taken off is saved at once, through the cosmetics service every other
 * surface saves through (`AppearanceService.set`, which refuses an earned
 * piece the player does not own). That write is what dresses the walker and
 * tells the room: the town map's appearance bind hears it, puts the pieces
 * on the leader's body and patches presence, so other players see the new
 * look on their next presence tick. A save also marks the cloud save dirty,
 * as the Wardrobe dialog's does.
 *
 * Saves are written one at a time. A change made while one is in flight
 * waits, and if the player changes again before it starts, only the newest
 * look is written: three quick taps are at most two writes, and the last
 * one written is always the last one chosen.
 *
 * The Wardrobe dialog writes the whole look, pieces and nudges, from what it
 * read as it opened. So the card waits for `settled()` before its Adjust
 * opens it, or its Save would put back the look from before the last piece
 * chosen here.
 */
@Injectable({ providedIn: 'root' })
export class OwnLookService {
    private readonly appearance = inject(AppearanceService);
    private readonly ownership = inject(WardrobeOwnershipService);
    private readonly sync = inject(SyncService);

    /** The newest look waiting for each roster member, in the order they were first asked for. */
    private readonly pending = new Map<string, PendingLook>();
    /** The run writing the queue, until it is empty; null with nothing to write. */
    private draining: Promise<void> | null = null;

    /** The earned pieces this player owns, read fresh from the save and the player card (free pieces are everyone's). */
    owned(): Promise<ReadonlySet<string>> {
        return this.ownership.load({ askCard: true });
    }

    /**
     * Save `ids` as what `rosterId` wears. Resolves true once that look (or
     * a newer one that replaced it in the queue) is written, false when the
     * write failed. Never rejects.
     */
    wear(rosterId: string, ids: readonly string[]): Promise<boolean> {
        return new Promise<boolean>(settle => {
            const waiting = this.pending.get(rosterId)?.settle ?? [];
            this.pending.set(rosterId, { rosterId, ids: [...ids], settle: [...waiting, settle] });
            this.draining ??= this.drain();
        });
    }

    /** Resolves once every look asked for so far, and any asked for meanwhile, is written or has failed. */
    settled(): Promise<void> {
        return this.draining ?? Promise.resolve();
    }

    private async drain(): Promise<void> {
        try {
            for (let look = this.next(); look; look = this.next()) {
                let saved = true;
                try {
                    await this.appearance.set(look.rosterId, look.ids);
                    this.sync.markDirty();
                } catch {
                    saved = false;
                }
                for (const settle of look.settle) settle(saved);
            }
        } finally {
            this.draining = null;
        }
    }

    private next(): PendingLook | undefined {
        const look = this.pending.values().next().value;
        if (look) this.pending.delete(look.rosterId);
        return look;
    }
}
