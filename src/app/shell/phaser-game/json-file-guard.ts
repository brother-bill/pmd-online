/**
 * A JSON file that arrived cut off is a failed file (read from the error
 * reports 2026-12-23: "JSON.parse: expected ',' or '}'", thrown out of
 * Phaser's `JSONFile.onProcess`).
 *
 * The request itself succeeds, so Phaser 4.2.1 counts the file as loaded and
 * only then parses it. When that throws, `onProcess` marks the file errored
 * and lets the batch finish, but never emits `loaderror`, and rethrows from
 * inside the XHR's `onload` to the global handler. Whoever asked for the
 * file therefore saw a batch complete with no failure: the dungeon's tileset
 * loader recorded a tileset as loaded that has no atlas.
 *
 * So the file now fails as one whose connection dropped does (`File.onError`):
 * asked for again while the loader's `maxRetries` lasts, then `loaderror`
 * before the batch completes, and nothing thrown. What each caller does on
 * `loaderror` is its own, as for any other failed file.
 *
 * `JSONFile`'s prototype covers every atlas, tile map and manifest: Phaser
 * builds their JSON half from this class, or a subclass of it.
 *
 * No Phaser here: the class's prototype is passed in.
 */

/** The parts of a `Phaser.Loader.LoaderPlugin` this touches. */
interface LoaderLike {
    queue: { delete(file: unknown): unknown };
    inflight: { add(file: unknown): unknown };
    _deleteQueue: { add(file: unknown): unknown };
    totalComplete: number;
    totalFailed: number;
    emit(event: string, file: unknown): unknown;
}

/** The parts of a `Phaser.Loader.FileTypes.JSONFile` this touches. */
interface JsonFileLike {
    key: string;
    loader: LoaderLike;
    retryAttempts: number;
    load(): void;
}

interface JsonFilePrototype {
    onProcess?: (this: JsonFileLike) => void;
    onProcessError?: (this: JsonFileLike) => void;
}

/** `Phaser.Loader.Events.FILE_LOAD_ERROR`, by value. */
const FILE_LOAD_ERROR = 'loaderror';

/**
 * Install it on `Phaser.Loader.FileTypes.JSONFile.prototype`. Returns the
 * undo. A missing prototype or method (a spec's Phaser stub) is left alone.
 */
export function guardJsonFiles(filePrototype: object | null | undefined): () => void {
    const prototype = filePrototype as JsonFilePrototype | null | undefined;
    const process = prototype?.onProcess;
    // Inherited from `File`: the undo takes the override off again.
    const processError = prototype?.onProcessError;
    if (!prototype || !process || !processError) return () => undefined;
    const ownError = Object.prototype.hasOwnProperty.call(prototype, 'onProcessError');

    /** Files whose parse failure was answered here, until their `onProcess` unwinds. */
    const answered = new WeakSet<object>();

    const guardedError = function (this: JsonFileLike): void {
        answered.add(this);
        const loader = this.loader;
        // `nextFile` counted it as complete before the parse.
        loader.totalComplete--;
        if (this.retryAttempts > 0) {
            this.retryAttempts--;
            // Back in flight, so the batch cannot complete without it.
            loader.queue.delete(this);
            loader.inflight.add(this);
            this.load();
            return;
        }
        loader.totalFailed++;
        loader._deleteQueue.add(this);
        // Before Phaser's own handling, which may complete the batch.
        loader.emit(FILE_LOAD_ERROR, this);
        processError.call(this);
    };
    const guardedProcess = function (this: JsonFileLike): void {
        try {
            process.call(this);
        } catch (error) {
            // Anything but the parse (a listener's own throw) goes on as before.
            if (!answered.delete(this)) throw error;
        }
    };
    prototype.onProcess = guardedProcess;
    prototype.onProcessError = guardedError;
    return () => {
        if (prototype.onProcess === guardedProcess) prototype.onProcess = process;
        if (prototype.onProcessError !== guardedError) return;
        if (ownError) prototype.onProcessError = processError;
        else delete prototype.onProcessError;
    };
}
