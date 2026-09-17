/** The emitter surface needed here; no Phaser runtime is required by tests. */
interface PromptEvents {
    on(event: string, listener: () => void): unknown;
    once(event: string, listener: () => void): unknown;
    off(event: string, listener: () => void): unknown;
}

interface PromptText extends PromptEvents {
    scene?: unknown;
    /** Frame.destroy() nulls source even though Text still holds the frame. */
    frame?: { source: unknown } | null;
}

/**
 * A prompt owns its frame listeners. Phaser preserves scene events on
 * shutdown, but destroys the Text's texture. Without explicit removal, a
 * restarted scene calls into the previous visit's Text during async create.
 *
 * Also guard callbacks already captured by an in-progress emit, and texture
 * teardown that happened without destroying the Text itself.
 */
export function bindPromptUpdates(
    events: PromptEvents,
    prompt: PromptText,
    callbacks: { update(): void; follow(): void; release(): void },
): void {
    let released = false;
    const release = (): void => {
        if (released) return;
        released = true;
        events.off('update', update);
        events.off('postupdate', follow);
        events.off('shutdown', release);
        events.off('destroy', release);
        prompt.off('destroy', release);
        callbacks.release();
    };
    const run = (callback: () => void): void => {
        if (released) return;
        if (!prompt.scene || !prompt.frame?.source) {
            release();
            return;
        }
        callback();
    };
    const update = (): void => run(callbacks.update);
    const follow = (): void => run(callbacks.follow);

    events.on('update', update);
    events.on('postupdate', follow);
    events.once('shutdown', release);
    events.once('destroy', release);
    prompt.once('destroy', release);
}
