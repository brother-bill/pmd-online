import Phaser from 'phaser';
import { SceneLoadCancelled } from './scene-load-cancelled';
import { capQueuedFileTimeouts, queuedTimedFiles } from '../../boot/boot-file-retry';
import { BALANCE } from '../../../shared/config/balance.config';

export { SceneLoadCancelled } from './scene-load-cancelled';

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
     */
    start(): Promise<void> {
        this.check();
        const queued = (this.scene.load as Partial<Phaser.Loader.LoaderPlugin>).list;
        capQueuedFileTimeouts(queuedTimedFiles(queued), BALANCE.sceneLoading.fileTimeoutMs);
        return new Promise<void>((resolve, reject) => {
            const cleanup = () => {
                this.scene.load.off('complete', complete);
                this.signal.removeEventListener('abort', cancel);
            };
            const complete = () => { cleanup(); resolve(); };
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
