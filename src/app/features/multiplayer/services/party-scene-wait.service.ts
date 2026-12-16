import { Injectable, signal } from '@angular/core';
import type { SceneWaitNotice } from '../lib/scene-sync';

/**
 * "Waiting for Ana to finish the scene" (owner report 2026-11-28: a guest
 * who skipped Bidoof's lines could not move, and nothing said why).
 *
 * One notice at a time, for whatever is waiting on another player: a guest
 * held at a story-scene gate until the host's stream gets there, the host
 * holding the fight for a teammate still reading, a link down mid-scene.
 * The waiting code owns the bound and the words (`sceneWaitNotice`); this
 * only carries them to `PartySceneWaitComponent` and its one action,
 * Return to town, back to whoever registered it.
 */
@Injectable({ providedIn: 'root' })
export class PartySceneWaitService {
    private readonly _notice = signal<SceneWaitNotice | null>(null);
    /** What the notice shows, or null with nothing waiting. */
    readonly notice = this._notice.asReadonly();
    private leave: (() => void) | null = null;
    private owner: object | null = null;

    /**
     * Show (or update) the notice. `owner` names the wait, so a later
     * `clear` from a wait that already ended cannot take down a newer one.
     * `onLeave` is what Return to town does once the notice offers it.
     */
    show(owner: object, notice: SceneWaitNotice, onLeave: () => void): void {
        const current = this._notice();
        this.owner = owner;
        this.leave = onLeave;
        if (
            current?.messageKey !== notice.messageKey ||
            current.names !== notice.names ||
            current.canLeave !== notice.canLeave ||
            current.leaveKey !== notice.leaveKey
        ) {
            this._notice.set({ ...notice });
        }
    }

    clear(owner: object): void {
        if (this.owner !== owner) return;
        this.owner = null;
        this.leave = null;
        this._notice.set(null);
    }

    /** Return to town, pressed. Only while the notice offers it. */
    leaveToTown(): void {
        if (!this._notice()?.canLeave) return;
        const leave = this.leave;
        if (this.owner) this.clear(this.owner);
        leave?.();
    }
}
