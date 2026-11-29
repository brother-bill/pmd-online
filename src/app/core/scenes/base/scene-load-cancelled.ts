/**
 * A scene visit was cancelled: its scene shut down before the work finished
 * (`SceneLoadVisit`). In a file of its own, with no Phaser import, so what
 * only needs to recognize a cancellation (the crash reporter, through
 * `CutsceneCancelledError`) does not pull the engine into its chunk.
 */
export class SceneLoadCancelled extends Error {
    constructor() { super('Scene load visit cancelled'); }
}

/**
 * `work`, as a promise whose rejection with a cancellation is already
 * handled: a caller that awaits it still gets the cancellation, and one that
 * left it running on purpose (`void actor.walkTo(...)`, `void bounded(pan)`)
 * is not reported an unhandled rejection because its scene went. Any other
 * rejection stays exactly as unhandled as it was, so a real fault still
 * reaches the crash reporter.
 */
export function quietOnCancel<T>(work: Promise<T>): Promise<T> {
    const mirrored: Promise<T> = new Promise<T>((resolve, reject) => {
        work.then(resolve, (error: unknown) => {
            // A handler attached before the rejection marks it handled.
            if (error instanceof SceneLoadCancelled) mirrored.catch(() => undefined);
            reject(error);
        });
    });
    return mirrored;
}
