import { effect, untracked, type EffectRef } from '@angular/core';
import type { SceneLoadingService } from '../../core/services/scene/scene-loading.service';

/**
 * Once Phaser's loop has stopped (`game-loop-watch.ts`), put the loading
 * card's own "stopped" state up over the scene that froze: its words and its
 * Reload, where there was a still picture and nothing to press. A curtain
 * that is down already says it, and one lifting off finishes first.
 *
 * `covered` is true while something else has the player: an open dialog or
 * full view, which still works and may hold words being typed, or the
 * render-failure page, which has its own way out. The card takes the focus,
 * so it comes up as that goes. Call it in an injection context.
 */
export function raiseStoppedLoopCard(
    loading: Pick<SceneLoadingService, 'stopped' | 'curtain' | 'showStopped'>,
    covered: () => boolean,
): EffectRef {
    return effect(() => {
        if (loading.stopped() && !loading.curtain() && !covered()) untracked(() => loading.showStopped());
    });
}
