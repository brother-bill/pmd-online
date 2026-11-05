import { Injectable, signal } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';

/**
 * "Loading scene…" while a cutscene waits on its assets (owner playtest
 * 2026-11-04: on a slow link the party stood frozen for ~15 s before a
 * Keeper's intro, and nothing on screen said why).
 *
 * A scene wraps each wait on the network in `track` (its speakers'
 * portraits, the Keeper's sprite, a cast member's). The cue shows only once
 * something has been waited on for `BALANCE.cutsceneAssets.cueAfterMs`
 * without a break, so a fast link never sees it, and it goes the moment
 * nothing is pending. `clear` takes it down at once and forgets every
 * pending wait: the scene calls it as its first line is said, so the cue is
 * never up over the dialogue, and when it ends.
 *
 * `CutsceneLoadingCueComponent` draws it in the dungeon HUD and says it
 * once through the HUD's live region. Input is not touched here: a cutscene
 * owns the player's input as it always has.
 */
@Injectable({ providedIn: 'root' })
export class CutsceneLoadingCueService {
    private readonly _visible = signal(false);
    /** Whether the cue is on screen. */
    readonly visible = this._visible.asReadonly();

    private pending = 0;
    /** Bumped by `clear`, so a wait tracked before it cannot touch the count after. */
    private generation = 0;
    private timer: ReturnType<typeof setTimeout> | undefined;

    /** Count `work` as a wait on assets until it settles; resolves (or rejects) as `work` does. */
    track<T>(work: Promise<T>): Promise<T> {
        const generation = this.generation;
        this.pending++;
        if (this.pending === 1 && !this._visible()) this.arm();
        return work.finally(() => {
            if (generation !== this.generation) return;
            this.pending = Math.max(0, this.pending - 1);
            if (this.pending === 0) this.hide();
        });
    }

    /** Take the cue down now and forget every pending wait. */
    clear(): void {
        this.generation++;
        this.pending = 0;
        this.hide();
    }

    private arm(): void {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => {
            this.timer = undefined;
            if (this.pending > 0) this._visible.set(true);
        }, BALANCE.cutsceneAssets.cueAfterMs);
    }

    private hide(): void {
        clearTimeout(this.timer);
        this.timer = undefined;
        this._visible.set(false);
    }
}
