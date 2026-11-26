import { effect, untracked } from '@angular/core';
import type { Injector } from '@angular/core';
import type { SceneCatalog } from '../../core/scenes/scene-catalog';
import { BALANCE } from '../../shared/config/balance.config';
import { Scenes } from '../../shared/enums/scenes';
import { whenIdle } from './when-idle';
import type { IdleHost } from './when-idle';

/**
 * The front door: the scenes the game host builds before any handoff
 * (`PhaserGameComponent.ngOnInit`). The warm-up waits until the player has
 * walked through it.
 */
const FRONT_DOOR: ReadonlySet<string> = new Set([
    Scenes.Boot, Scenes.Preloader, Scenes.Intro, Scenes.Title, Scenes.MainMenu,
]);

/**
 * Warm the dungeon's chunk once, at idle, after the first scene past the
 * front door is current (#4924). The dungeon is a lazy scene
 * (`shell/game-scenes.ts`), and the tutorial is every new player's first door
 * into it: by the time the beach's plea is answered the chunk is already in,
 * so that door is a cut to black and not a wait.
 *
 * Past the front door, not "a world scene" (`WORLD_SCENES`): a new player
 * goes main menu → quiz → beach → tutorial, and neither the quiz nor the
 * beach is a world scene, so waiting for one would warm the chunk only after
 * the very door it is for. The title and main menu are excluded, so the
 * fetch never competes with the boot itself; and a dynamic import from here
 * is outside main.ts's initial set, so `scripts/boot-js.mjs` rightly does
 * not count it. A failed warm-up costs nothing: the door fetches again under
 * its curtain, which has Retry.
 *
 * Returns a cancel for the idle wait (the game host's `ngOnDestroy`).
 */
export function warmDungeonAtIdle(
    currentSceneKey: () => string | undefined,
    catalog: Pick<SceneCatalog, 'prefetch'>,
    injector: Injector,
    host?: IdleHost,
): () => void {
    let cancel: (() => void) | undefined;
    const watch = effect(() => {
        const key = currentSceneKey();
        if (cancel || !key || FRONT_DOOR.has(key)) return;
        untracked(() => {
            cancel = whenIdle(
                () => void catalog.prefetch(Scenes.Dungeon),
                BALANCE.sceneLoading.prefetchIdleTimeoutMs,
                host,
            );
        });
    }, { injector });
    return () => {
        watch.destroy();
        cancel?.();
    };
}
