import { Injectable, computed, signal } from '@angular/core';
import type { ColosseumSide } from '../../../shared/lib/colosseum/colosseum-types';
import type { ColosseumSettled } from '../../../shared/lib/colosseum/colosseum-receipt';
import type { HopReach } from '../../../shared/lib/colosseum/colosseum-hop-in';
import type { ColosseumLogLine } from '../../../shared/components/overlays/colosseum/colosseum-log.model';
import type { StrengthSample } from '../../../shared/components/overlays/colosseum/colosseum-hud.model';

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
    /**
     * The player is placing the side they backed (doc 64 §1.6); the
     * placement overlay has the controls and the HUD's panels stand down.
     */
    | 'placing'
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

/** A fighter as the hop-in lists it. */
export interface HopFighterView {
    id: string;
    species: string;
    /** The log's label ("Machop #2" when the side has several). */
    label: string;
    hp: number;
    maxHp: number;
}

export interface HopTargetView extends HopFighterView {
    reach: HopReach;
    distance: number;
}

export interface HopMoveView {
    move: string;
    usable: boolean;
    /** PP left, 0..1, when known. */
    pp?: number;
    /** A move with no target to pick (used where the fighter stands). */
    self: boolean;
    targets: HopTargetView[];
}

/**
 * What the hop-in asks of the player right now (doc 64 §3.6): which
 * fighter to take at the bell, or the pilot's order for this turn. The
 * bout is paused on it until the HUD answers.
 */
export type ColosseumHopPrompt =
    | { phase: 'claim'; turn: number; left: number; fighters: HopFighterView[] }
    | { phase: 'order'; turn: number; pilot: HopFighterView; moves: HopMoveView[] };

/** The pilot's order: a move on a target (indices into the prompt), wait, or the AI. */
export type HopOrderChoice = { move: number; target: number | null } | 'wait' | 'auto';

/** The side panels the HUD can open over the stands. */
export type ColosseumPanel = 'kit' | 'log';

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
    /** Hop-in: take fighter `id` (null: no thanks). */
    hopClaim(id: string | null): void;
    /** Hop-in: the pilot's order for this turn. */
    hopOrder(choice: HopOrderChoice): void;
    /** Hop-in: the fighters the HUD is pointing at, for the marks on the sand. */
    hopPreview(marks: readonly { id: string; kind: 'hit' | 'step' | 'blocked' | 'pick' }[], selected: string | null): void;
}

/** Lines kept per bout: a 30v30 Finale writes about two thousand. */
const LOG_CAP = 4000;

@Injectable({ providedIn: 'root' })
export class ColosseumHudStore {
    private readonly _active = signal(false);
    private readonly _stage = signal<ColosseumStage>('loading');
    private readonly _watch = signal<ColosseumWatch | null>(null);
    private readonly _settled = signal<ColosseumSettled | null>(null);
    private readonly _busy = signal(false);
    private readonly _log = signal<readonly ColosseumLogLine[]>([]);
    private readonly _samples = signal<readonly StrengthSample[]>([]);
    private readonly _hop = signal<ColosseumHopPrompt | null>(null);
    private readonly _panel = signal<ColosseumPanel | null>(null);
    private readonly _west = signal<ColosseumSide>('red');
    private actions: ColosseumHudActions | null = null;

    readonly active = this._active.asReadonly();
    readonly stage = this._stage.asReadonly();
    readonly watch = this._watch.asReadonly();
    readonly settled = this._settled.asReadonly();
    readonly busy = this._busy.asReadonly();
    /** The current (or last) bout's battle log, oldest first. */
    readonly log = this._log.asReadonly();
    /** One strength snapshot per played turn, for the momentum readout. */
    readonly samples = this._samples.asReadonly();
    readonly hop = this._hop.asReadonly();
    /** The open side panel (kit or log), which the camera keeps clear of. */
    readonly panel = this._panel.asReadonly();
    /**
     * The side standing at the WEST gate (screen left), as the presenter
     * staged it (`westSideOf`). The scoreboard and the bet's side cards lay
     * themselves out by it, so they always match the field.
     */
    readonly west = this._west.asReadonly();
    /** [screen left, screen right]. */
    readonly screenSides = computed<readonly [ColosseumSide, ColosseumSide]>(() =>
        this._west() === 'red' ? ['red', 'blue'] : ['blue', 'red'],
    );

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
            this._log.set([]);
            this._samples.set([]);
            this._hop.set(null);
            this._panel.set(null);
            this._west.set('red');
        };
    }

    /** A new bout: an empty log and no samples. */
    startBout(): void {
        this._log.set([]);
        this._samples.set([]);
    }

    appendLog(lines: readonly ColosseumLogLine[]): void {
        if (lines.length === 0) return;
        const next = [...this._log(), ...lines];
        this._log.set(next.length > LOG_CAP ? next.slice(next.length - LOG_CAP) : next);
    }

    pushSample(sample: StrengthSample): void {
        this._samples.set([...this._samples(), sample]);
    }

    setHop(prompt: ColosseumHopPrompt | null): void {
        this._hop.set(prompt);
    }

    /** Open a side panel, or close it (null, or the open one again). */
    togglePanel(panel: ColosseumPanel | null): void {
        this._panel.set(panel === null || this._panel() === panel ? null : panel);
    }

    setWest(side: ColosseumSide): void {
        this._west.set(side);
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
