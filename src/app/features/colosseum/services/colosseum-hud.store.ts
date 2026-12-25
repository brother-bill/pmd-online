import { Injectable, computed, signal } from '@angular/core';
import type { ColosseumSide, ConsumableId } from '../lib/colosseum-types';
import type { ArmyRecruitChoice, ArmySettled } from '../lib/colosseum-army-receipt';
import type { HopReach } from '../lib/colosseum-hop-in';
import type { Direction8 } from '../../../shared/types/grid';
import type { ColosseumLogLine } from '../ui/colosseum-log.model';
import type { TopDamage } from '../ui/colosseum-top-damage';
import { FINAL_BOUT } from '../lib/colosseum-opponents';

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
    /** Panels follow the run's phase (start, recruit, Spoils, stall, the next bout). */
    | 'ready'
    /**
     * The player is placing their army (doc 64 v2 §2.1); the placement
     * overlay has the controls and the HUD's panels stand down.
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
    /** The player's side, or null in an exhibition, where neither is. */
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
    /** Its number on the field's marks while the player chooses (1-based). */
    n?: number;
    species: string;
    /** The log's label ("Machop #2" when the side has several). */
    label: string;
    hp: number;
    maxHp: number;
}

export interface HopTargetView extends HopFighterView {
    reach: HopReach;
    distance: number;
    /** The facing straight at it from the pilot (where a tap of the face control turns). */
    face: Direction8;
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
 * What the hop-in asks of the player right now (doc 64 §3.6): which of the
 * army's fighters to take (or switch to), or the pilot's order for
 * this turn. The bout is paused on it until the HUD answers.
 */
export type ColosseumHopPrompt =
    | {
          phase: 'pick';
          turn: number;
          fighters: HopFighterView[];
          /** The fighter under control now (a switch), or null. */
          current: string | null;
      }
    | {
          phase: 'order';
          turn: number;
          pilot: HopFighterView;
          moves: HopMoveView[];
          /** Where the pilot faces now (the order's aim starts here). */
          facing: Direction8;
          /** Other standing fighters on its side it could switch to. */
          canSwitch: boolean;
      };

/** The pick: a fighter's id, hand control back to the AI, or back out (null). */
export type HopPickChoice = string | 'release' | null;

/**
 * The pilot's order: a move on a target (indices into the prompt), a move
 * aimed where it faces, wait, switch to another fighter, or hand back.
 */
export type HopOrderChoice =
    | { move: number; target: number | null }
    | { move: number; aim: Direction8 }
    | 'wait'
    | 'switch'
    | 'release';

/**
 * Control while the bout plays (doc 64 §3.6): whether the player may take
 * a fighter, who they have, and a request waiting for the next turn.
 */
export interface ColosseumControl {
    /** The player can take (or has) a fighter: from turn 1 of every bout. */
    open: boolean;
    /** The fighter under control, or null (the AI has the side). */
    pilot: HopFighterView | null;
    /** What happens at the next turn: take a fighter, or hand back. */
    pending: 'take' | 'release' | null;
}

/** A target the item panel offers: a fighter, and for an orb how many bodies its square reaches centred there. */
export interface ItemTargetView extends HopFighterView {
    /** An orb's square centred on this fighter's tile: the bodies it would reach. */
    reach?: number;
}

/**
 * What the item panel asks right now (doc 64 §4.3 S5): which token from the
 * pouch, then where it goes. The bout is paused on it, at a turn boundary,
 * until the HUD answers.
 */
export type ColosseumItemPrompt =
    | {
          phase: 'pouch';
          /** The turn the use is saved for: 0 is the bell, n the boundary before turn n. */
          turn: number;
          /** The stacks in the pouch, in pouch order. */
          stacks: readonly { item: ConsumableId; count: number }[];
          /** Used this bout so far, and the cap (`itemsPerBout`). */
          used: number;
          cap: number;
      }
    | {
          phase: 'target';
          turn: number;
          item: ConsumableId;
          /**
           * The fighters it may go on (a seed), or centre on (an orb's square),
           * numbered as the field marks them.
           */
          targets: readonly ItemTargetView[];
      };

/** The pouch's answer: a token, or none this turn. */
export type ItemPouchChoice = ConsumableId | null;

/** The target's answer: a fighter's id, back to the pouch, or none this turn. */
export type ItemTargetChoice = string | 'back' | null;

/**
 * Seeds and orbs while the bout plays: whether one can still be used, a
 * request waiting for the next turn boundary, and the count against the cap.
 */
export interface ColosseumItems {
    /** A token is in the pouch and the cap is not reached. */
    available: boolean;
    /** A use is asked for at the next turn boundary. */
    pending: boolean;
    used: number;
    cap: number;
}

/** The side panels the HUD can open over the stands. */
export type ColosseumPanel = 'kit' | 'log';

export interface ColosseumHudActions {
    /** Start a run: pay the entry fee, and see the starter offers. */
    start(): Promise<boolean>;
    /** Take today's Daily Card (doc 64 §16): the same fee, on the day's seed. */
    startDaily(): Promise<boolean>;
    /** Take starter offer `index`, before bout 1. */
    starter(index: number): Promise<boolean>;
    /** Take the bout's new Pokémon. */
    recruit(choice: ArmyRecruitChoice): Promise<boolean>;
    /** One of the player's own Pokémon takes the pick, starter or recruit, by its roster id (doc 64 §15). */
    own(rosterId: string): Promise<boolean>;
    spoils(pick: number, replace?: number): Promise<boolean>;
    buyStall(pick: number, replace?: number): Promise<boolean>;
    /** Take the Spoils pouch (replacing pouch stack `replace` when it is full). */
    spoilsPouch(replace?: number): Promise<boolean>;
    /** Buy stall stack `pick` (replacing pouch stack `replace` when it is full). */
    buyStallStack(pick: number, replace?: number): Promise<boolean>;
    leaveStall(): Promise<boolean>;
    /**
     * To the sand: the army walks out, the placement opens, and its Start
     * seals the bout (and on the Final, the bet). False when the player
     * stepped back, or the seal was refused.
     */
    toSand(): Promise<boolean>;
    cashOut(): Promise<boolean>;
    continueAfterSettle(): void;
    setSpeed(speed: 1 | 2 | 3): void;
    /**
     * Pause or resume the bout playing (owner 2026-10-27). Only while one
     * plays; the panels, the hop-in and control stay live while paused.
     */
    setPaused(paused: boolean): void;
    leave(): void;
    /** A press while the arena holds on the winners (`holding`): straight to the result. */
    skipHold(): void;
    /** Hop-in: take (or switch to) fighter `id`, hand back, or back out. */
    hopPick(choice: HopPickChoice): void;
    /** Hop-in: the pilot's order for this turn. */
    hopOrder(choice: HopOrderChoice): void;
    /** Hop-in: take control, or hand it back, at the next turn (the control key). */
    hopToggle(): void;
    /**
     * Hop-in: the fighters the HUD is pointing at, for the marks on the sand
     * (numbered as the panel lists them), the one under the cursor, and the
     * pilot's aim (a facing, or null).
     */
    hopPreview(marks: readonly { id: string; kind: 'hit' | 'step' | 'blocked' | 'pick'; n?: number }[], selected: string | null, aim?: Direction8 | null): void;
    /** Hop-in: the fighters a move aimed this way would reach (ids). */
    hopAimHits(move: number, aim: Direction8): readonly string[];
    /** Items: ask for the item panel at the next turn boundary, or call the request off (the item key). */
    itemToggle(): void;
    /** Items: the token picked from the pouch, or none this turn. */
    itemPick(choice: ItemPouchChoice): void;
    /** Items: the fighter the token goes on (an orb: centres on), back to the pouch, or none this turn. */
    itemTarget(choice: ItemTargetChoice): void;
    /**
     * Items: the targets marked on the field (numbered as the panel lists
     * them) and the one under the cursor; for an orb the scene draws its
     * square round that one.
     */
    itemPreview(marks: readonly { id: string; n?: number }[], selected: string | null): void;
}

/** Lines kept per bout: a 30v30 Finale writes about two thousand. */
const LOG_CAP = 4000;

@Injectable({ providedIn: 'root' })
export class ColosseumHudStore {
    private readonly _active = signal(false);
    private readonly _stage = signal<ColosseumStage>('loading');
    private readonly _watch = signal<ColosseumWatch | null>(null);
    private readonly _settled = signal<ArmySettled | null>(null);
    private readonly _topDamage = signal<TopDamage | null>(null);
    private readonly _busy = signal(false);
    private readonly _log = signal<readonly ColosseumLogLine[]>([]);
    private readonly _backed = signal<ColosseumSide | null>(null);
    private readonly _hop = signal<ColosseumHopPrompt | null>(null);
    private readonly _control = signal<ColosseumControl | null>(null);
    private readonly _panel = signal<ColosseumPanel | null>(null);
    private readonly _west = signal<ColosseumSide>('red');
    private readonly _paused = signal(false);
    private readonly _holding = signal(false);
    private readonly _item = signal<ColosseumItemPrompt | null>(null);
    private readonly _items = signal<ColosseumItems | null>(null);
    private actions: ColosseumHudActions | null = null;

    readonly active = this._active.asReadonly();
    readonly stage = this._stage.asReadonly();
    readonly watch = this._watch.asReadonly();
    readonly settled = this._settled.asReadonly();
    /** Who on the army did the most damage in the settled bout; null when nobody did any. */
    readonly topDamage = this._topDamage.asReadonly();
    /**
     * The Final is won and its ending is up (doc 64 polish, finding 3): the
     * Champion screen in the result box's place, and the arena framed on the
     * gong and the crowd over it.
     */
    readonly champion = computed(() => {
        const s = this._settled();
        return this._stage() === 'settled' && s?.bout === FINAL_BOUT && s.outcome === 'win';
    });
    readonly busy = this._busy.asReadonly();
    /** The current (or last) bout's battle log, oldest first. */
    readonly log = this._log.asReadonly();
    /**
     * The player's side in the bout the log is of (null: an exhibition). It
     * outlives the scoreboard, as the log does, so the log's lines keep
     * their names once the bout is over.
     */
    readonly backed = this._backed.asReadonly();
    readonly hop = this._hop.asReadonly();
    /** Control during the bout (null outside one, or when it never opens). */
    readonly control = this._control.asReadonly();
    /** The open side panel (kit or log), which the camera keeps clear of. */
    readonly panel = this._panel.asReadonly();
    /** The bout's playback is paused (the scene's word: it freezes the field). */
    readonly paused = this._paused.asReadonly();
    /**
     * The last blow has landed and the arena stays on the winners until the
     * result shows. The stage is still `watching`; the next press only skips
     * the hold (`ColosseumHudActions.skipHold`).
     */
    readonly holding = this._holding.asReadonly();
    /** The item panel's prompt while the bout waits on it (doc 64 §4.3 S5). */
    readonly item = this._item.asReadonly();
    /** Seeds and orbs during a run's bout (null outside one). */
    readonly items = this._items.asReadonly();
    /**
     * The side standing at the WEST gate (screen left), as the presenter
     * staged it (`westSideOf`). The scoreboard lays itself out by it, so it
     * always matches the field.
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
            this.setSettled(null);
            this._busy.set(false);
            this._log.set([]);
            this._backed.set(null);
            this._hop.set(null);
            this._control.set(null);
            this._panel.set(null);
            this._west.set('red');
            this._paused.set(false);
            this._holding.set(false);
            this._item.set(null);
            this._items.set(null);
        };
    }

    /**
     * A new bout: an empty log, and nothing of the last bout's scoreboard
     * or control status. The scene publishes control again as the
     * fighters walk in and the scoreboard once they stand on the sand.
     */
    startBout(): void {
        this._log.set([]);
        this._watch.set(null);
        this._control.set(null);
    }

    appendLog(lines: readonly ColosseumLogLine[]): void {
        if (lines.length === 0) return;
        const next = [...this._log(), ...lines];
        this._log.set(next.length > LOG_CAP ? next.slice(next.length - LOG_CAP) : next);
    }

    setHop(prompt: ColosseumHopPrompt | null): void {
        this._hop.set(prompt);
    }

    setControl(control: ColosseumControl | null): void {
        this._control.set(control);
    }

    setItem(prompt: ColosseumItemPrompt | null): void {
        this._item.set(prompt);
    }

    setItems(items: ColosseumItems | null): void {
        this._items.set(items);
    }

    /** Open a side panel, or close it (null, or the open one again). */
    togglePanel(panel: ColosseumPanel | null): void {
        this._panel.set(panel === null || this._panel() === panel ? null : panel);
    }

    setWest(side: ColosseumSide): void {
        this._west.set(side);
    }

    setPaused(paused: boolean): void {
        this._paused.set(paused);
    }

    setHolding(holding: boolean): void {
        this._holding.set(holding);
    }

    setStage(stage: ColosseumStage): void {
        this._stage.set(stage);
    }

    setWatch(watch: ColosseumWatch | null): void {
        this._watch.set(watch);
        if (watch) this._backed.set(watch.backed);
    }

    setSettled(settled: ArmySettled | null, top: TopDamage | null = null): void {
        this._settled.set(settled);
        this._topDamage.set(top);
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
