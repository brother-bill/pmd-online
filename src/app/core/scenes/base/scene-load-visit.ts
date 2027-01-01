import Phaser from 'phaser';
import { SceneLoadCancelled } from './scene-load-cancelled';
import { capQueuedFileTimeouts, queuedTimedFiles } from '../../boot/boot-file-retry';
import { BALANCE } from '../../../shared/config/balance.config';

export { SceneLoadCancelled } from './scene-load-cancelled';

/**
 * How a batch ended: every file was answered one way or the other, or nothing
 * at all was heard for the batch's quiet limit and what was left of it was dropped.
 */
export type SceneLoadEnd = 'settled' | 'quiet';

/** How many times a quiet limit is checked before it runs out. */
const QUIET_CHECKS = 10;

/** Capture shutdown before the first await, including work before load.start(). */
export class SceneLoadVisit {
    private readonly controller = new AbortController();
    readonly signal = this.controller.signal;
    private readonly cancel = () => this.controller.abort();

    constructor(private readonly scene: Phaser.Scene) {
        scene.events.on('shutdown', this.cancel);
        scene.events.on('destroy', this.cancel);
        if (scene.load.state >= Phaser.Loader.LOADER_SHUTDOWN) this.cancel();
    }

    check(): void {
        if (this.signal.aborted) throw new SceneLoadCancelled();
    }

    /** A cancelled visit settles even if the underlying operation never does. */
    wait<T>(work: Promise<T>): Promise<T> {
        return new Promise<T>((resolve, reject) => {
            const cancel = () => {
                this.signal.removeEventListener('abort', cancel);
                reject(new SceneLoadCancelled());
            };
            this.signal.addEventListener('abort', cancel, { once: true });
            if (this.signal.aborted) cancel();
            void work.then(
                value => {
                    this.signal.removeEventListener('abort', cancel);
                    if (this.signal.aborted) cancel();
                    else resolve(value);
                },
                error => {
                    this.signal.removeEventListener('abort', cancel);
                    reject(error);
                },
            );
        });
    }

    /**
     * Loader completion belongs to this visit, never a later restart's batch.
     *
     * Every file queued for the batch gets the scene's request bound
     * (`BALANCE.sceneLoading.fileTimeoutMs`) first. Phaser gives each file
     * `timeout: 0`, and `BaseScene.preload` only bounds what was queued
     * before an async `onPreload`'s first await, so a mid-scene batch (the
     * dungeon's tileset, at entry and at every floor change) had no bound:
     * one hung request held COMPLETE, and the floor stayed black for good
     * (iPhone audit F5). A timed-out file is a load error, as in preload.
     * The queue is read through `queuedTimedFiles`, so a list of any other
     * shape caps nothing and the loader's own start error still surfaces.
     *
     * `quietLimitMs` is for a batch the scene can do without: when not one
     * byte of it has come for that long, what is left of it fails at once,
     * with no retry, and this answers `quiet`. It is silence that is bounded,
     * never the whole download, so such a batch gets no request bound: the
     * bound ends a request that is still delivering, and Phaser then asks for
     * the file again from its first byte.
     */
    start(quietLimitMs?: number): Promise<SceneLoadEnd> {
        this.check();
        const queued = (this.scene.load as Partial<Phaser.Loader.LoaderPlugin>).list;
        const files = queuedTimedFiles(queued);
        if (quietLimitMs === undefined) capQueuedFileTimeouts(files, BALANCE.sceneLoading.fileTimeoutMs);
        return new Promise<SceneLoadEnd>((resolve, reject) => {
            const quiet = quietLimitMs === undefined
                ? null
                : watchForQuiet(this.scene.load, files as unknown as Phaser.Loader.File[], quietLimitMs);
            const cleanup = () => {
                quiet?.stop();
                this.scene.load.off('complete', complete);
                this.signal.removeEventListener('abort', cancel);
            };
            const complete = () => { cleanup(); resolve(quiet?.gaveUp() ? 'quiet' : 'settled'); };
            const cancel = () => { cleanup(); reject(new SceneLoadCancelled()); };
            this.scene.load.once('complete', complete);
            this.signal.addEventListener('abort', cancel, { once: true });
            try { this.scene.load.start(); }
            catch (error) { cleanup(); reject(error); }
        });
    }

    close(): void {
        this.scene.events.off('shutdown', this.cancel);
        this.scene.events.off('destroy', this.cancel);
    }
}

/**
 * Ends a batch nothing is heard of for `limitMs`.
 *
 * Silence is counted in checks, not read off a clock: a phone that was locked,
 * or a main thread that was blocked, runs no checks, so neither reads as a
 * link that went quiet. A file that has arrived and is being decoded is not
 * waited for here.
 */
function watchForQuiet(load: Phaser.Loader.LoaderPlugin, files: readonly Phaser.Loader.File[], limitMs: number) {
    let silentChecks = 0;
    let gaveUp = false;
    const heard = () => { silentChecks = 0; };
    // Phaser binds `onProgress` to the request as it sends it, and its own
    // progress event is skipped for a file of unknown length.
    for (const file of files) {
        const onProgress = file.onProgress;
        file.onProgress = function (event) { heard(); onProgress.call(this, event); };
    }
    load.on('load', heard);
    load.on('loaderror', heard);
    const timer = setInterval(() => {
        const waiting = files.filter(file => file.state === Phaser.Loader.FILE_LOADING);
        silentChecks = waiting.length > 0 ? silentChecks + 1 : 0;
        if (silentChecks < QUIET_CHECKS) return;
        stop();
        gaveUp = true;
        // Not sent yet: it would only wait its own turn on the same silence.
        for (const file of files) load.list.delete(file);
        for (const file of waiting) {
            const request = file.xhrLoader;
            file.retryAttempts = 0;
            // The loader hears a failed file; an abort alone tells it nothing.
            file.onError(request as XMLHttpRequest, {} as ProgressEvent);
            request?.abort();
        }
    }, limitMs / QUIET_CHECKS);
    function stop(): void {
        clearInterval(timer);
        load.off('load', heard);
        load.off('loaderror', heard);
    }
    return { stop, gaveUp: () => gaveUp };
}
