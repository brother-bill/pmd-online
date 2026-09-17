/** The emitter surface a walker owns; tests need no Phaser runtime. */
interface PlayerEvents {
    on(event: string, listener: (...args: any[]) => void): unknown;
    off(event: string, listener: (...args: any[]) => void): unknown;
}

/**
 * A scene keeps its emitter across visits. Bind before async loading starts,
 * so shutdown is terminal even if that load finishes on the next visit.
 */
export class PlayerLifetime {
    private released = false;
    private readonly listeners = new Set<() => void>();

    constructor(events: PlayerEvents, private readonly onRelease: () => void) {
        this.listen(events, 'shutdown', () => this.release());
        this.listen(events, 'destroy', () => this.release());
    }

    get active(): boolean {
        return !this.released;
    }

    listen<T extends unknown[]>(events: PlayerEvents, event: string, callback: (...args: T) => void): () => void {
        if (this.released) return () => undefined;
        let bound = true;
        const listener = (...args: T): void => {
            // off() cannot retract a listener captured by an in-progress emit.
            if (bound && !this.released) callback(...args);
        };
        const unbind = (): void => {
            bound = false;
            events.off(event, listener);
            this.listeners.delete(unbind);
        };
        this.listeners.add(unbind);
        events.on(event, listener);
        return unbind;
    }

    release(): void {
        if (this.released) return;
        this.released = true;
        for (const unbind of this.listeners) unbind();
        this.onRelease();
    }
}
