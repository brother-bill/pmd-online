import { Injectable, signal } from '@angular/core';

/**
 * Whether Whiscash Pond is up, and the one way to put it up or take it down.
 *
 * The pond is a full-view, screen-space overlay rather than a CDK dialog
 * (owner playtest 2026-09-27: "it shouldn't open in a dialog; it should cover
 * the game canvas so it's in full view"), so there is no `DialogRef` to hand
 * the scene. This is that ref's job: `phaser-game.component.html` mounts
 * `PondOverlayComponent` while `isOpen()`, and the Landing holds its walker
 * until `open()` resolves.
 */
@Injectable({ providedIn: 'root' })
export class PondOverlayService {
    private readonly _open = signal(false);
    /** True from `open()` until the overlay is closed. */
    readonly isOpen = this._open.asReadonly();

    private waiters: (() => void)[] = [];
    /** Mounted overlays; see `attach`. */
    private mounted = 0;
    private unmountWaiters: (() => void)[] = [];

    /**
     * Put the pond up. Resolves once it has been closed AND its view has
     * gone — so the lake has disposed its renderer and woken Phaser before
     * the caller hands the walker back. A second call while it is up joins
     * the first.
     */
    open(): Promise<void> {
        const closed = new Promise<void>(resolve => this.waiters.push(resolve));
        this._open.set(true);
        return closed;
    }

    /**
     * Take it down (Leave, Escape, the pad's B, a reset). Resolves once the
     * overlay's view has been destroyed, or at once when nothing was mounted.
     */
    close(): Promise<void> {
        if (!this._open()) return this.unmounted();
        this._open.set(false);
        const settled = this.unmounted();
        void settled.then(() => {
            const waiters = this.waiters;
            this.waiters = [];
            for (const resolve of waiters) resolve();
        });
        return settled;
    }

    /**
     * The overlay reports itself mounted; the returned function reports it
     * gone. Signal-driven `@if` destroys a view on the NEXT change detection,
     * not inside `close()`, and the lake wakes Phaser's loop on its way out —
     * a caller that parks the loop straight after closing (the e2e reset)
     * has to wait for that, or the wake lands after its park.
     */
    attach(): () => void {
        this.mounted++;
        let attached = true;
        return () => {
            if (!attached) return;
            attached = false;
            this.mounted--;
            if (this.mounted > 0) return;
            const waiters = this.unmountWaiters;
            this.unmountWaiters = [];
            for (const resolve of waiters) resolve();
        };
    }

    private unmounted(): Promise<void> {
        if (this.mounted === 0) return Promise.resolve();
        return new Promise<void>(resolve => this.unmountWaiters.push(resolve));
    }
}
