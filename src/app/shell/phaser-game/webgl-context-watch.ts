import { BALANCE } from '../../shared/config/balance.config';
import { BROWSER_HOST, type LoopWatchHost } from './game-loop-watch';
import { hasUnbuiltResources } from './webgl-resource-guard';
import { contextLostOf } from './webgl-wrapper-guard';

/** The members of `Phaser.Game` the watch reads. */
export interface ContextWatchedGame {
    /** A `WebGLRenderer`: `contextLost` stays set until a restore has run to its end. */
    readonly renderer?: object | null;
    readonly loop?: { readonly running: boolean };
    readonly canvas?: { readonly style: { readonly visibility: string } } | null;
}

export interface ContextWatchHandlers {
    /** The game has had no graphics for `lostMs` with the player looking. Once per loss. */
    stayedLost(lostMs: number): void;
    /** They came back after `stayedLost`. */
    recovered(): void;
}

export interface ContextWatchOptions {
    stayedLostAfterMs: number;
    checkEveryMs: number;
}

/** No usable graphics: the context is lost, its restore has not finished, or it left something unbuilt. */
export function graphicsLost(renderer: object | null | undefined): boolean {
    if (!renderer) return false;
    return (
        (renderer as { contextLost?: boolean }).contextLost === true ||
        contextLostOf(renderer) ||
        hasUnbuiltResources(renderer)
    );
}

/** A 3D view has the screen: it parked the loop, or hid the canvas it draws in place of (`PhaserLoopPark`). */
function covered(game: ContextWatchedGame): boolean {
    return game.loop?.running === false || game.canvas?.style.visibility === 'hidden';
}

/**
 * Watch for a lost WebGL context that does not come back. The game goes on
 * stepping with its renderer switched off, so the player has a frozen or
 * black picture and nothing saying so. Browsers usually restore a context
 * within a second or two, and Phaser then rebuilds everything; only a loss
 * of `stayedLostAfterMs` is told to `handlers.stayedLost`, and one that
 * ends later still to `handlers.recovered`.
 *
 * Time with the tab hidden (a phone takes the context of a backgrounded page
 * and gives it back on return) or with a 3D view over the canvas is not
 * counted: each starts the count again. Returns the way to stop watching.
 */
export function watchLostContext(
    game: ContextWatchedGame,
    handlers: ContextWatchHandlers,
    options: ContextWatchOptions = BALANCE.contextLoss,
    host: LoopWatchHost = BROWSER_HOST,
): () => void {
    let lostSince: number | null = null;
    let told = false;

    const check = () => {
        if (!graphicsLost(game.renderer)) {
            lostSince = null;
            if (told) {
                told = false;
                handlers.recovered();
            }
            return;
        }
        if (told) return;
        if (host.hidden() || covered(game)) {
            lostSince = null;
            return;
        }
        const now = host.now();
        lostSince ??= now;
        const lostMs = now - lostSince;
        if (lostMs < options.stayedLostAfterMs) return;
        told = true;
        handlers.stayedLost(lostMs);
    };

    const handle = host.setInterval(check, options.checkEveryMs);
    return () => host.clearInterval(handle);
}
