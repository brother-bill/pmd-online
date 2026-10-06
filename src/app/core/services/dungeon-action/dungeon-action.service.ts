import { Injectable, signal } from '@angular/core';
import { Subject } from 'rxjs';
import type { Observable } from 'rxjs';
import type { EntityAction } from '../../../shared/lib/dungeon/turn-system';

/**
 * Where a menu pick enters the turn loop, and where it waits when no prompt
 * is open to take it (the BUFFERED action, co-op ticket 2026-10-06).
 *
 * The buffer used to be a private field on `PlayerEntityAdapter`, which is
 * why nobody could see it: a pick made while the round was still resolving
 * sat there invisibly until the next prompt, and the player had no way to
 * know it was queued, let alone take it back. It lives here now so the HUD
 * reads the same slot the prompt takes from.
 *
 * Every read-and-clear is one synchronous call (`takeBuffered`,
 * `cancelBuffered`), so the prompt opening and the player cancelling can
 * never both win: whichever runs first empties the slot, and the other
 * finds nothing. That is the whole of the cancel race's guarantee.
 */
@Injectable({ providedIn: 'root' })
export class DungeonActionService {
    private readonly pendingAction$ = new Subject<EntityAction>();
    private readonly _buffered = signal<EntityAction | null>(null);
    private readonly _cancelled = signal<{ action: EntityAction; seq: number } | null>(null);
    private cancelSeq = 0;

    /** The action waiting for the next prompt, or null. */
    readonly buffered = this._buffered.asReadonly();
    /**
     * The last action the PLAYER took back (`cancelBuffered`), numbered so
     * the HUD can tell a fresh cancel from an old one. A clear the game made
     * itself (`clearBuffered`) is not here: its log line says it.
     */
    readonly cancelled = this._cancelled.asReadonly();

    submitAction(action: EntityAction): void {
        this.pendingAction$.next(action);
    }

    get actions$(): Observable<EntityAction> {
        return this.pendingAction$.asObservable();
    }

    /** Hold `action` for the next prompt. A newer pick replaces an older one. */
    park(action: EntityAction): void {
        this._buffered.set(action);
    }

    /**
     * Take the buffered action for a prompt that is opening, if `accept`
     * allows it; otherwise leave it where it is. Null when there is none.
     */
    takeBuffered(accept: (action: EntityAction) => boolean = () => true): EntityAction | null {
        const action = this._buffered();
        if (!action || !accept(action)) return null;
        this._buffered.set(null);
        return action;
    }

    /**
     * The player took the buffered action back (the HUD's cancel). Returns
     * what was cancelled, or null when the prompt had already taken it (it
     * runs) or there was nothing to cancel. Costs nothing and logs nothing:
     * no turn was spent on it.
     */
    cancelBuffered(): EntityAction | null {
        const action = this.clearBuffered();
        if (action) this._cancelled.set({ action, seq: ++this.cancelSeq });
        return action;
    }

    /**
     * The game dropped the buffered action without running it (a floor
     * change, Unstuck). Returns what was dropped, so the caller can say so.
     */
    clearBuffered(): EntityAction | null {
        const action = this._buffered();
        this._buffered.set(null);
        return action;
    }
}
