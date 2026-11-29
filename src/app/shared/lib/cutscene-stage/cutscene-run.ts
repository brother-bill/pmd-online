import type Phaser from 'phaser';
import { SceneLoadCancelled, quietOnCancel } from '../../../core/scenes/base/scene-load-cancelled';

/**
 * A cutscene step was asked of a scene that has shut down (Sentry
 * PMD-ONLINE-S/T/V/W, 2026-11-29): the scene changed under the scene
 * (the story browser jumped, the floor was left, the party pulled the player
 * on). The script stops at the step it reached. Nothing after it plays,
 * and the beat it belonged to is not recorded.
 *
 * It IS a `SceneLoadCancelled`, so every place that already reads "this
 * visit was cancelled" (the plot's staging, `BaseScene`'s lifecycle) takes
 * it the same way, and the crash reporter drops it (`CrashReportService`):
 * a cancelled scene is not a fault.
 */
export class CutsceneCancelledError extends SceneLoadCancelled {
    constructor() {
        super();
        this.name = 'CutsceneCancelledError';
        this.message = 'Cutscene cancelled: its scene shut down';
    }
}

export function isCutsceneCancelled(error: unknown): error is CutsceneCancelledError {
    return error instanceof CutsceneCancelledError;
}

/**
 * `Phaser.Scenes.SHUTDOWN`. A literal so a spec's phaser stub needs no
 * constant table; `cutscene-run.spec.ts` holds it to the real bundle.
 */
export const SCENE_STATUS_SHUTDOWN = 8;

/** What a run reads off its scene: the two lifecycle events and its status. Fakes may lack either. */
type RunScene = Pick<Phaser.Scene, 'events'> & { sys?: { settings?: { status?: number } } };

/**
 * One scene run's cancel: aborted when the Phaser scene it was made in shuts
 * down or is destroyed. Every `CutsceneDirector` and `CutsceneStage` made
 * during one visit of a scene shares it (`cutsceneRunFor`). Each awaited step
 * checks it on entry (`check`) and settles through it (`wait`), so a step
 * whose tween, timer or camera event will never fire, because the scene took
 * them down, still settles, as a `CutsceneCancelledError`.
 */
export class CutsceneRun {
    private readonly controller = new AbortController();
    readonly signal: AbortSignal = this.controller.signal;
    private readonly onEnd = (): void => this.cancel();

    constructor(private readonly scene: RunScene) {
        const events = scene.events as Partial<Phaser.Events.EventEmitter> | undefined;
        events?.once?.('shutdown', this.onEnd);
        events?.once?.('destroy', this.onEnd);
        if (sceneEnded(scene)) this.cancel();
    }

    get cancelled(): boolean {
        return this.signal.aborted;
    }

    /** End the run now (its scene went; a camera it needed is gone). Idempotent. */
    cancel(): void {
        if (this.signal.aborted) return;
        const events = this.scene.events as Partial<Phaser.Events.EventEmitter> | undefined;
        events?.off?.('shutdown', this.onEnd);
        events?.off?.('destroy', this.onEnd);
        this.controller.abort();
    }

    /** Throws `CutsceneCancelledError` once the run is over: the check between two steps. */
    check(): void {
        if (this.signal.aborted) throw new CutsceneCancelledError();
    }

    /**
     * `work`, unless the run ends first: then a `CutsceneCancelledError`,
     * whether or not `work` ever settles. A step that finished in the same
     * tick its scene went is cancelled too: what comes after it would run on
     * the dead scene. The cancellation is pre-handled (`quietOnCancel`): an
     * awaiting script stops on it, a step left running is not an unhandled
     * rejection.
     */
    wait<T>(work: Promise<T>): Promise<T> {
        return quietOnCancel(new Promise<T>((resolve, reject) => {
            const cancel = (): void => reject(new CutsceneCancelledError());
            if (this.signal.aborted) {
                cancel();
                // The work still settles somewhere; never as an orphan rejection.
                work.catch(() => undefined);
                return;
            }
            this.signal.addEventListener('abort', cancel, { once: true });
            work.then(
                value => {
                    this.signal.removeEventListener('abort', cancel);
                    if (this.signal.aborted) cancel();
                    else resolve(value);
                },
                (error: unknown) => {
                    this.signal.removeEventListener('abort', cancel);
                    reject(this.signal.aborted ? new CutsceneCancelledError() : error);
                },
            );
        }));
    }

    /**
     * One awaited step: checked on entry, `body` run, and settled through
     * `wait`. A synchronous throw from `body` rejects the step like an
     * asynchronous one would.
     */
    step<T>(body: () => Promise<T>): Promise<T> {
        let work: Promise<T>;
        try {
            this.check();
            work = body();
        } catch (error) {
            work = Promise.reject(error);
        }
        return this.wait(work);
    }

    /**
     * `work`, or nothing once the run ends: resolves either way, never
     * rejects with the cancellation. For a decoration (an emote glyph, a
     * sparkle) whose callers often do not await it: it stops drawing with
     * its scene and the script's next real step is the one that stops.
     */
    until(work: Promise<void>): Promise<void> {
        return this.wait(work).catch((error: unknown) => {
            if (!(error instanceof SceneLoadCancelled)) throw error;
        });
    }
}

const runs = new WeakMap<object, CutsceneRun>();

/**
 * The run of `scene`'s current visit: the same object for every director
 * and stage made in it, and a new one once the scene runs again after a
 * shutdown. One listener pair per visit, however many directors (the lake
 * makes one per bite). A scene that has already shut down gets the ended
 * run, so a step asked of it later is cancelled at once.
 */
export function cutsceneRunFor(scene: RunScene): CutsceneRun {
    const current = runs.get(scene);
    if (current && (!current.cancelled || sceneEnded(scene))) return current;
    const run = new CutsceneRun(scene);
    runs.set(scene, run);
    return run;
}

function sceneEnded(scene: RunScene): boolean {
    const status = scene.sys?.settings?.status;
    return typeof status === 'number' && status >= SCENE_STATUS_SHUTDOWN;
}
