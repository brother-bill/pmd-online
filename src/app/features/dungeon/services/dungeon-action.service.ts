import { Injectable, signal } from '@angular/core';
import { Subject } from 'rxjs';
import type { Observable } from 'rxjs';
import type { EntityAction } from '../lib/turn-system';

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

    /**
     * Co-op (doc 55 §4.6): set by the dungeon scene while it owns a floor.
     * True REFUSES the pick before it reaches a prompt or the buffer — the
     * floor would drop it on the way to the host, so nothing may be spent on
     * it here. The gate says why itself. Null lets everything through.
     */
    private inputGate: ((action: EntityAction) => boolean) | null = null;

    /** Install (or, with null, remove) the scene's refusal gate. */
    setInputGate(gate: ((action: EntityAction) => boolean) | null): void {
        this.inputGate = gate;
    }

    private readonly _stairsHere = signal(false);
    /**
     * The leader stands on a staircase that would ask its question again
     * (#5511 part 2): the ground menu's Stairs row shows while this is true.
     * The dungeon scene keeps it current every frame.
     */
    readonly stairsHere = this._stairsHere.asReadonly();
    private stairsOffer: (() => void) | null = null;

    /**
     * Install (or, with null, remove) the scene's "ask the stairs again". It
     * is not a turn action: asking spends no turn, so it never goes through
     * `submitAction`, the gate or the buffer. Removing it clears `stairsHere`.
     */
    setStairsOffer(offer: (() => void) | null): void {
        this.stairsOffer = offer;
        if (!offer) this._stairsHere.set(false);
    }

    /** The scene's frame read of `stairsHere`. */
    setStairsHere(here: boolean): void {
        this._stairsHere.set(here && this.stairsOffer !== null);
    }

    /** Ask the stairs question again (the ground menu's Stairs row). False when nothing would ask. */
    offerStairs(): boolean {
        if (!this.stairsOffer || !this._stairsHere()) return false;
        this.stairsOffer();
        return true;
    }

    /** Hand a menu pick to the turn loop. False when the input gate refused it. */
    submitAction(action: EntityAction): boolean {
        if (this.inputGate?.(action)) return false;
        this.pendingAction$.next(action);
        return true;
    }

    get actions$(): Observable<EntityAction> {
        return this.pendingAction$.asObservable();
    }

    /**
     * Hold `action` for the next prompt. A newer pick replaces an older one;
     * any other input cancels it (`BufferedActionCancel`).
     */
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
     * The player took the buffered action back: Esc, pad B, the HUD chip, or
     * any other input while it waited (`BufferedActionCancel`, owner
     * 2026-12-06). Returns what was canceled, or null when the prompt had
     * already taken it (it runs) or there was nothing to cancel. Costs
     * nothing: no turn was spent on it. The scene says it in the combat log
     * from `cancelled`.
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
