import { Injectable, signal } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import type { UnstuckReport } from '../../../shared/lib/dungeon/turn-system/unstuck';

/**
 * The tab menu's Unstuck entry (co-op ticket 2026-10-06), between the menu
 * that offers it and the dungeon scene that can carry it out.
 *
 * The scene registers the one runner while a floor is live (`register`), so
 * the entry exists only in a dungeon; the service owns the cooldown, so the
 * menu can say how long is left and no second press can slip in while a
 * run is still going (the third step can wait on the host for a while).
 */
@Injectable({ providedIn: 'root' })
export class UnstuckService {
    private runner: (() => Promise<UnstuckReport>) | null = null;
    private readonly _available = signal(false);
    private readonly _readyAt = signal(0);
    private readonly _running = signal(false);

    /** Is there a floor to unstick? */
    readonly available = this._available.asReadonly();
    /** Epoch ms the cooldown ends at (0 = never used). */
    readonly readyAt = this._readyAt.asReadonly();
    /** A run is in progress. */
    readonly running = this._running.asReadonly();

    /** Install the scene's runner; returns the call that removes it again. */
    register(runner: () => Promise<UnstuckReport>): () => void {
        this.runner = runner;
        this._available.set(true);
        return () => {
            if (this.runner !== runner) return;
            this.runner = null;
            this._available.set(false);
        };
    }

    /** Milliseconds of cooldown left at `now` (0 = ready). */
    cooldownLeftMs(now = Date.now()): number {
        return Math.max(0, this._readyAt() - now);
    }

    /**
     * Run Unstuck now. Null when it cannot run — no floor, the cooldown, a
     * run already going — so a caller never has to guess which.
     */
    async run(now = Date.now()): Promise<UnstuckReport | null> {
        const runner = this.runner;
        if (!runner || this._running() || this.cooldownLeftMs(now) > 0) return null;
        this._running.set(true);
        this._readyAt.set(now + BALANCE.unstuckCooldownMs);
        try {
            return await runner();
        } finally {
            this._running.set(false);
        }
    }
}
