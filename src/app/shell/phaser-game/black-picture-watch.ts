import { BALANCE } from '../../shared/config/balance.config';
import { cameraShut, pictureIsBlack, type ShuttableCamera } from '../../shared/lib/rendering/black-picture';
import { PHASER_POST_RENDER, type GameRenderEvents } from '../../shared/lib/rendering/phaser-park';
import { BROWSER_HOST, type LoopWatchHost } from './game-loop-watch';
import { graphicsLost, type ContextWatchedGame } from './webgl-context-watch';

/** The members of `Phaser.Game` the watch reads. */
export interface PictureWatchedGame extends ContextWatchedGame {
    readonly events?: GameRenderEvents;
}

/** The scene on screen, as the watch asks it. */
export interface PictureWatchedScene {
    readonly cameras?: { readonly main?: ShuttableCamera };
    /** The player should be looking at this scene's own picture right now (`BaseScene.pictureDue`). */
    pictureDue?(): boolean;
}

/** What was tried to get the picture back, in the order it is tried. */
export type PictureRemedy = 'open-camera' | 'rebuild-graphics' | 'give-up';

export interface PictureWatchHandlers {
    /** The picture has been black for `blackMs` and this is the next thing to try. */
    remedy(step: PictureRemedy, blackMs: number): void;
}

export interface PictureWatchOptions {
    blackAfterMs: number;
    checkEveryMs: number;
    sampleEveryMs: number;
}

/**
 * Watch for a town map that is ready for the player and shows only black,
 * whatever the cause. Two things are read:
 *
 * - the camera: left at alpha 0 or under a fade nobody lifted. Opened again.
 * - the pixels (`pictureIsBlack`), at every check until the picture has been
 *   seen once, and after a restored context, then every `sampleEveryMs`:
 *   textures or draws the GPU lost in silence. The graphics are built afresh
 *   once, and a picture still black after that goes to `give-up`.
 *
 * Nothing is counted while the scene says no picture is due (loading, a
 * story, a dialog, a road out), the tab is hidden, a 3D view has the screen,
 * or the context is lost, which `watchLostContext` answers. Each of those
 * starts the count again. Returns the way to stop watching.
 */
export function watchBlackPicture(
    game: PictureWatchedGame,
    sceneNow: () => PictureWatchedScene | null | undefined,
    handlers: PictureWatchHandlers,
    options: PictureWatchOptions = BALANCE.blackPicture,
    host: LoopWatchHost = BROWSER_HOST,
    readBlack: (renderer: object | null | undefined) => boolean | null = pictureIsBlack,
): () => void {
    let scene: PictureWatchedScene | null = null;
    let blackSince: number | null = null;
    let rebuilt = false;
    let gaveUp = false;
    /** The last answer off the GPU, and when; null asks at the next frame. */
    let sample: { black: boolean; at: number } | null = null;
    let asking = false;

    const onRender = (renderer: unknown): void => {
        if (!asking || !renderer) return;
        asking = false;
        const black = readBlack(renderer);
        sample = { black: black === true, at: host.now() };
    };

    const startOver = (): void => {
        blackSince = null;
        sample = null;
        asking = false;
    };

    const check = (): void => {
        const now = host.now();
        const live = sceneNow() ?? null;
        if (live !== scene) {
            scene = live;
            startOver();
        }
        const covered = game.loop?.running === false || game.canvas?.style.visibility === 'hidden';
        if (gaveUp || !live?.pictureDue?.() || host.hidden() || covered || graphicsLost(game.renderer)) {
            startOver();
            return;
        }
        const shut = cameraShut(live.cameras?.main);
        if (!sample || sample.black || now - sample.at >= options.sampleEveryMs) asking = true;
        if (!shut && !sample?.black) {
            blackSince = null;
            // Seen whole after a rebuild: a later fault gets its own.
            if (sample) rebuilt = false;
            return;
        }
        blackSince ??= now;
        const blackMs = now - blackSince;
        if (blackMs < options.blackAfterMs) return;
        startOver();
        if (shut) {
            handlers.remedy('open-camera', blackMs);
        } else if (!rebuilt) {
            rebuilt = true;
            handlers.remedy('rebuild-graphics', blackMs);
        } else {
            gaveUp = true;
            handlers.remedy('give-up', blackMs);
        }
    };

    game.events?.on(PHASER_POST_RENDER, onRender);
    const handle = host.setInterval(check, options.checkEveryMs);
    return () => {
        host.clearInterval(handle);
        game.events?.off(PHASER_POST_RENDER, onRender);
    };
}

/** The slice of Phaser's `WebGLRenderer` a rebuild asks. */
interface LosableRenderer {
    readonly gl?: WebGLRenderingContext | null;
    once?(event: string, fn: () => void): unknown;
}

/** `Phaser.Renderer.Events.LOSE_WEBGL`, written out: no Phaser here. */
const LOSE_WEBGL = 'losewebgl';

/**
 * Build every texture, shader and framebuffer again: give the context up and
 * take it straight back, which is the path Phaser already has for a context
 * the browser took (`dispatchContextRestored`). False when the browser
 * cannot. One that never comes back is `watchLostContext`'s.
 */
export function rebuildGraphics(renderer: object | null | undefined): boolean {
    const target = renderer as LosableRenderer | null | undefined;
    try {
        const ext = target?.gl?.getExtension('WEBGL_lose_context');
        if (!ext || !target?.once) return false;
        // A task later: a context is only restorable once its lost event has been handled.
        target.once(LOSE_WEBGL, () => setTimeout(() => ext.restoreContext(), 0));
        ext.loseContext();
        return true;
    } catch {
        return false;
    }
}

/** The handled report of a black picture, one per remedy a page. */
export function blackPictureReport(
    step: PictureRemedy,
    facts: { blackMs: number; scene: string | null; gpu: string | null },
): { where: string; message: string; tags: Record<string, string> } {
    return {
        where: 'picture-black',
        message: `The town stayed black (${step})`,
        tags: {
            step,
            blackMs: String(Math.round(facts.blackMs)),
            scene: facts.scene ?? 'none',
            gpu_renderer: (facts.gpu ?? 'unknown').slice(0, 200),
        },
    };
}
