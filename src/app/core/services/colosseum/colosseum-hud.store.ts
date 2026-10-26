import { Injectable, signal } from '@angular/core';
import type { ColosseumSide } from '../../../shared/lib/colosseum/colosseum-types';
import type { ColosseumSettled } from '../../../shared/lib/colosseum/colosseum-receipt';

/**
 * The seam between `ColosseumScene` and its DOM overlay (the café's
 * `RestaurantHudStore` pattern). The scene publishes what is on the sand;
 * the overlay reads the money and the run from `ColosseumRunService` and
 * asks the scene to act through `actions`, so every Poké step goes through
 * the scene, which keeps the arena in step with the receipt.
 */

export type ColosseumStage =
    /** The scene is building the arena or loading the book. */
    | 'loading'
    /** Panels follow the run's phase (buy-in, bet, spoils, stall, Finale offer). */
    | 'ready'
    /** A bout is playing; only the speed control and the scoreboard show. */
    | 'watching'
    /** The bout just settled: the result card, until Continue. */
    | 'settled';

export interface ColosseumSideSummary {
    standing: number;
    total: number;
    hp: number;
    maxHp: number;
}

export interface ColosseumWatch {
    title: string;
    turn: number;
    turnLimit: number;
    backed: ColosseumSide | null;
    red: ColosseumSideSummary;
    blue: ColosseumSideSummary;
    speed: 1 | 2 | 3;
    /** A preview bout: no Poké on it. */
    exhibition: boolean;
}

export interface ColosseumHudActions {
    buyIn(amount: number): Promise<boolean>;
    bet(side: ColosseumSide, stake: number): Promise<boolean>;
    spoils(pick: number, replace?: number): Promise<boolean>;
    buyStall(pick: number, replace?: number): Promise<boolean>;
    leaveStall(): Promise<boolean>;
    acceptFinale(): Promise<boolean>;
    cashOut(): Promise<boolean>;
    continueAfterSettle(): void;
    setSpeed(speed: 1 | 2 | 3): void;
    leave(): void;
}

@Injectable({ providedIn: 'root' })
export class ColosseumHudStore {
    private readonly _active = signal(false);
    private readonly _stage = signal<ColosseumStage>('loading');
    private readonly _watch = signal<ColosseumWatch | null>(null);
    private readonly _settled = signal<ColosseumSettled | null>(null);
    private readonly _busy = signal(false);
    private actions: ColosseumHudActions | null = null;

    readonly active = this._active.asReadonly();
    readonly stage = this._stage.asReadonly();
    readonly watch = this._watch.asReadonly();
    readonly settled = this._settled.asReadonly();
    readonly busy = this._busy.asReadonly();

    /** The scene mounts its actions; the returned function unmounts them. */
    bind(actions: ColosseumHudActions): () => void {
        this.actions = actions;
        this._active.set(true);
        return () => {
            if (this.actions !== actions) return;
            this.actions = null;
            this._active.set(false);
            this._stage.set('loading');
            this._watch.set(null);
            this._settled.set(null);
            this._busy.set(false);
        };
    }

    setStage(stage: ColosseumStage): void {
        this._stage.set(stage);
    }

    setWatch(watch: ColosseumWatch | null): void {
        this._watch.set(watch);
    }

    setSettled(settled: ColosseumSettled | null): void {
        this._settled.set(settled);
    }

    /** The scene's handle for the overlay; null when no Colosseum is up. */
    act(): ColosseumHudActions | null {
        return this.actions;
    }

    /** Run one action with the overlay's controls disabled meanwhile. */
    async run<T>(fn: (actions: ColosseumHudActions) => Promise<T> | T): Promise<T | null> {
        const actions = this.actions;
        if (!actions || this._busy()) return null;
        this._busy.set(true);
        try {
            return await fn(actions);
        } finally {
            this._busy.set(false);
        }
    }
}
