import { signal } from '@angular/core';

/**
 * Whether a full-view surface is up, and the one way to put it up or take it
 * down — the `DialogRef` job for a surface that is not a CDK dialog.
 *
 * A full-view surface covers the game canvas from `phaser-game.component.html`
 * (screen space, a sibling of the canvas) instead of sitting in a pane: the
 * owner asked for it twice on 2026-09-27, once for Whiscash Pond ("it should
 * cover the game canvas so it's in full view") and once for the 3D café ("the
 * entire 3D game is in a dialog again"; the café has been 2D only since
 * 2026-10-07). There is no ref to hand the scene
 * that opened it, so the scene awaits `open()` instead and holds its walker
 * until it resolves. The surface's chrome is `FullViewComponent`.
 *
 * Each surface is a root service that extends this (`PondOverlayService`,
 * `Home3dOverlayService`): the template mounts its overlay while `isOpen()`.
 */
export class FullViewHost {
    private readonly _open = signal(false);
    /** True from `open()` until the overlay is closed. */
    readonly isOpen = this._open.asReadonly();

    private waiters: (() => void)[] = [];
    /** True once the mounted view has reported its first drawn frame (`reportDrawn`), since the last `open()`. */
    private drawn = false;
    private drawnWaiters: (() => void)[] = [];
    /** Mounted overlays; see `attach`. */
    private mounted = 0;
    private unmountWaiters: (() => void)[] = [];

    /**
     * Put the surface up. Resolves once it has been closed AND its view has
     * gone — so a 3D view has disposed its renderer and woken Phaser before
     * the caller hands the walker back. A second call while it is up joins
     * the first.
     */
    open(): Promise<void> {
        const closed = new Promise<void>(resolve => this.waiters.push(resolve));
        if (!this._open()) this.drawn = false;
        this._open.set(true);
        return closed;
    }

    /**
     * Take it down (Leave, Escape, the pad's B, a reset). Resolves once the
     * overlay's view has been destroyed, or at once when nothing was mounted.
     */
    close(): Promise<void> {
        // Nothing will be drawn now: whoever waits on a first frame (a door's
        // curtain, `whenDrawn`) stops waiting, and the 2D picture shows.
        this.releaseDrawn();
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
     * not inside `close()`, and a 3D view wakes Phaser's loop on its way out —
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

    /**
     * The mounted view has drawn its first frame (doc 66's door curtain, the
     * 3D handover): whoever is holding a cover over the canvas may lift it.
     */
    reportDrawn(): void {
        if (!this._open()) return;
        this.drawn = true;
        this.releaseDrawn();
    }

    /**
     * Resolves once the view that is up (or about to come up) has drawn a
     * frame, or the surface has been closed (a lost context, a toggle, a
     * leave) — never left hanging on a view that will not draw. A caller
     * that does not expect a view to open should not ask: this waits for the
     * next `reportDrawn` or `close`, and holds its own time limit.
     */
    whenDrawn(): Promise<void> {
        if (this.drawn && this._open()) return Promise.resolve();
        return new Promise<void>(resolve => this.drawnWaiters.push(resolve));
    }

    private releaseDrawn(): void {
        const waiters = this.drawnWaiters;
        this.drawnWaiters = [];
        for (const resolve of waiters) resolve();
    }

    private unmounted(): Promise<void> {
        if (this.mounted === 0) return Promise.resolve();
        return new Promise<void>(resolve => this.unmountWaiters.push(resolve));
    }
}
