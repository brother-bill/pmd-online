import { BALANCE } from '../../../../../shared/config/balance.config';
import type { KitchenGrid } from '../../../../../shared/lib/kitchen/kitchen-grid';
import type { KitchenState } from '../../../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenDir, KitchenIntent } from '../../../../../shared/lib/kitchen/kitchen-protocol';
import { chopFits } from '../../../../../shared/lib/kitchen/kitchen-recipes';
import type { StrokeDir } from '../../../../../shared/lib/kitchen/kitchen-work';
import { STROKE_GAP_MAX } from '../../../../../shared/lib/kitchen/kitchen-work';
import type { WorkMode } from './work-mode';

/**
 * Work presses → `wk` and `st` intents (doc 45 §16.2) — R13's half of the
 * kitchen's input, Phaser-free so `work-input.spec.ts` drives it frame by
 * frame against a real machine state. `KitchenInputMachine` (R4) owns the
 * interact edge and hands every Work reading to this.
 *
 * **Alternate** (the default, `work-mode.ts`) at a board: the first Work
 * press GRIPS the knife (`wk on: 2`); from then on each ↑ or ↓ (keys, d-pad,
 * stick past half-tilt, a vertical swipe on the board) is one stroke, a
 * repeat of the same direction is not sent (the machine would ignore it),
 * and each further Work press strokes too, alternating by itself — so a
 * one-handed player, a switch user and a touch player tapping the Work
 * button are never locked out (WCAG 2.5.1: the swipe has a tap alternative).
 * Interact lets go of the knife; left/right walks away, which the machine
 * reads as letting go. At a sink, washing is a hold in this mode.
 *
 * **Hold**: R4's rule — Work held at a workable board or sink sends `wk on: 1`,
 * letting go sends `wk on: 0`, re-asking at most every `WORK_RETRY_TICKS`.
 *
 * **Toggle**: a press starts (`wk on: 1`), the next press stops.
 *
 * Each stroke carries `g`, the gap since this client's previous stroke in
 * ticks BY ITS OWN CLOCK (the wall clock the driver passes in), because the
 * machine judges the groove on it and never on the host's arrival ticks.
 */

/** How often a held Work re-asks the machine, in ticks, while it is not working. */
export const WORK_RETRY_TICKS = 4;

/**
 * Ticks a sent grip is trusted before the state confirms it. Past this with
 * the chef not on the board (the machine refused, or the chop finished and
 * let go), the knife is put down client-side too.
 */
export const GRIP_GRACE_TICKS = 10;

/** One poll of Work, already edge-detected by the driver. */
export interface WorkFrame {
    /** Work (key, pad or touch button) held this poll. */
    held: boolean;
    /** Fresh Work presses since the last poll (keyboard, pad and touch taps; auto-repeats dropped). */
    presses: number;
    /** Stroke directions pressed since the last poll, in order (↑↓, d-pad, stick, swipe). */
    strokes: readonly StrokeDir[];
    /** Wall clock, ms — the sender's own clock for `g`. */
    nowMs: number;
}

/** Could a `wk on` at `cell` start? The machine's own `canWork`, read-only. */
export function workable(state: KitchenState, grid: KitchenGrid, cell: number): boolean {
    const at = grid.stationAt[cell] ?? -1;
    if (at < 0) return false;
    const station = grid.stations[at];
    const held = state.cells[at];
    if (!held) return false;
    if (station.kind === 'sink') return held.count > 0;
    if (station.kind !== 'board') return false;
    const item = state.items[held.holds[0]];
    return item?.kind === 'ing' && chopFits(state.menu, item.itemId ?? '', item.via ?? []);
}

export function isBoard(grid: KitchenGrid, cell: number): boolean {
    const at = grid.stationAt[cell] ?? -1;
    return at >= 0 && grid.stations[at].kind === 'board';
}

/**
 * The move a scene sends while this chef grips a knife: ↑ and ↓ are strokes
 * now, so the vertical half of a direction is dropped (a diagonal keeps its
 * left/right, which walks off the board and lets go, §16.2).
 */
export function moveWhileGripping(dir: KitchenDir): KitchenDir {
    switch (dir) {
        case 1:
        case 5:
            return 0;
        case 2:
        case 4:
            return 3;
        case 6:
        case 8:
            return 7;
        default:
            return dir;
    }
}

export class KitchenWorkMachine {
    /** Work must be seen UP once before a HOLD counts — the same arrival rule as interact. */
    private armed = false;
    /** The `wk on` last sent (hold / toggle / a sink), and the tick it was sent on; null = off. */
    private working: { cell: number; tick: number } | null = null;
    /** The knife in hand (alternate): the board, when the grip was sent, the last stroke. */
    private grip: { cell: number; tick: number; d: 0 | StrokeDir; lastMs: number } | null = null;

    constructor(
        private readonly self: number,
        readonly mode: WorkMode = 'alternate',
    ) {}

    /** Is the local chef gripping a knife — are ↑↓ strokes rather than steps right now? */
    gripping(): boolean {
        return this.grip !== null;
    }

    /** The board the knife is gripped at, or -1 (where a swipe must start). */
    gripCell(): number {
        return this.grip?.cell ?? -1;
    }

    /**
     * One poll. `live` is false in a dialog, the countdown, the results or
     * while parked; `interacted` is true on a poll that sent an `ia`.
     */
    step(
        frame: WorkFrame,
        state: KitchenState,
        grid: KitchenGrid,
        target: number,
        live: boolean,
        interacted: boolean,
    ): KitchenIntent[] {
        const intents: KitchenIntent[] = [];
        const chef = state.chefs[this.self];
        if (!frame.held) this.armed = true;
        if (!chef) return intents;

        this.expireGrip(state, target, live, interacted, intents);

        const board = isBoard(grid, target);
        if (this.mode === 'alternate' && board) {
            this.letGo(intents);
            if (live) this.alternate(frame, state, grid, target, intents);
            return intents;
        }
        if (this.mode === 'toggle') {
            this.toggle(frame, state, grid, target, live, intents);
            return intents;
        }
        this.hold(frame, state, grid, target, live, intents);
        return intents;
    }

    // ─── alternate ───

    private alternate(
        frame: WorkFrame,
        state: KitchenState,
        grid: KitchenGrid,
        target: number,
        intents: KitchenIntent[],
    ): void {
        const chef = state.chefs[this.self];
        let presses = frame.presses;
        if (!this.grip) {
            // The first press grips; ↑↓ before that are walking, not chopping.
            if (presses === 0 || chef.move !== 0 || !workable(state, grid, target)) return;
            intents.push({ kind: 'wk', on: 2, c: target });
            this.grip = { cell: target, tick: state.tick, d: 0, lastMs: frame.nowMs };
            presses -= 1;
        }
        const grip = this.grip;
        const stroke = (d: StrokeDir) => {
            if (d === grip.d) return;
            const g =
                grip.d === 0
                    ? 0
                    : Math.min(
                          STROKE_GAP_MAX,
                          Math.max(0, Math.round(((frame.nowMs - grip.lastMs) * BALANCE.restaurant.tickHz) / 1000)),
                      );
            intents.push({ kind: 'st', c: grip.cell, d, g });
            grip.d = d;
            grip.lastMs = frame.nowMs;
        };
        for (const d of frame.strokes) stroke(d);
        // A Work press strokes too, alternating by itself: the knife starts up.
        for (let i = 0; i < presses; i++) stroke(grip.d === 1 ? 5 : 1);
    }

    /** Drop the grip once the machine has let go (a refusal, the chop done), or the player did. */
    private expireGrip(
        state: KitchenState,
        target: number,
        live: boolean,
        interacted: boolean,
        intents: KitchenIntent[],
    ): void {
        const grip = this.grip;
        if (!grip) return;
        const chef = state.chefs[this.self];
        const confirmed = chef.work === grip.cell;
        const pending = state.tick - grip.tick <= GRIP_GRACE_TICKS;
        if (!live || interacted || target !== grip.cell) {
            // Interact, a dialog or turning away puts the knife down (§16.2).
            if (confirmed || pending) intents.push({ kind: 'wk', on: 0, c: grip.cell });
            this.grip = null;
            return;
        }
        if (!confirmed && !pending) this.grip = null;
    }

    // ─── hold (R4's rule) and toggle ───

    private hold(
        frame: WorkFrame,
        state: KitchenState,
        grid: KitchenGrid,
        target: number,
        live: boolean,
        intents: KitchenIntent[],
    ): void {
        const chef = state.chefs[this.self];
        const holding = live && frame.held && this.armed;
        if (this.working && (!holding || this.working.cell !== target)) this.letGo(intents);
        if (holding && chef.move === 0 && chef.work !== target && workable(state, grid, target)) {
            const due = !this.working || state.tick - this.working.tick >= WORK_RETRY_TICKS;
            if (due) {
                intents.push({ kind: 'wk', on: 1, c: target });
                this.working = { cell: target, tick: state.tick };
            }
        } else if (holding && chef.work === target && !this.working) {
            // Working already (a retry landed): remember it, so letting go says so.
            this.working = { cell: target, tick: state.tick };
        }
    }

    private toggle(
        frame: WorkFrame,
        state: KitchenState,
        grid: KitchenGrid,
        target: number,
        live: boolean,
        intents: KitchenIntent[],
    ): void {
        const chef = state.chefs[this.self];
        const working = this.working;
        if (working) {
            // Stopped by the machine (the chop done, the sink empty, a step away): off here too.
            const lapsed = chef.work !== working.cell && state.tick - working.tick > GRIP_GRACE_TICKS;
            if (!live || working.cell !== target || lapsed) {
                if (!lapsed) this.letGo(intents);
                this.working = null;
            }
        }
        if (!live || frame.presses % 2 === 0) return;
        if (this.working) {
            this.letGo(intents);
        } else if (chef.move === 0 && workable(state, grid, target)) {
            intents.push({ kind: 'wk', on: 1, c: target });
            this.working = { cell: target, tick: state.tick };
        }
    }

    private letGo(intents: KitchenIntent[]): void {
        if (!this.working) return;
        intents.push({ kind: 'wk', on: 0, c: this.working.cell });
        this.working = null;
    }
}
