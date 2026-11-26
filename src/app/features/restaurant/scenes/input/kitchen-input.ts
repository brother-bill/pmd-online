import { InteractEdge } from '../../../../shared/lib/input/interact-edge';
import type { KitchenGrid } from '../../lib/kitchen/kitchen-grid';
import type { KitchenState } from '../../lib/kitchen/kitchen-machine';
import type { KitchenIntent } from '../../lib/kitchen/kitchen-protocol';
import type { StrokeDir } from '../../lib/kitchen/kitchen-work';
import { facingTarget } from './kitchen-target';
import { KitchenWorkMachine } from './work/work-input';
import type { WorkMode } from './work/work-mode';

export { WORK_RETRY_TICKS, workable } from './work/work-input';

/**
 * Presses → the local chef's `ia`, `wk` and `st` intents (doc 45 §3.3, §6.1).
 *
 * Phaser-free, so `kitchen-input.spec.ts` can drive it frame by frame with a
 * real machine state: the driver (`index.ts`) reads the keyboard and the pad
 * into a `KitchenButtonsFrame` and sends whatever this returns.
 *
 * **Interact** goes through `InteractEdge` (§6.1): the press that closed the
 * start dialog, or is still held from the lobby, cannot also grab the first
 * crate. A pad/touch A arms on its first released poll; a keyboard E ignores
 * OS auto-repeat. One `ia` per press, at the cell `facingTarget` picks, and
 * the driver plays the reach on that cell at once — the machine may still
 * refuse it a tick later (a bonk), and the button never feels dead either
 * way. Interactions are never predicted (§3.5).
 *
 * **Work** is R13's (`work/work-input.ts`): the up-down chop, and the
 * hold / toggle / alternate assist. A machine built without a mode keeps
 * R4's plain HOLD — Space / X / B held at a board or sink sends `wk on`,
 * letting go sends `wk off` — which is what this file's own spec pins; the
 * driver passes the player's assist (`work/work-mode.ts`).
 */

/** One poll of the two verbs. */
export interface KitchenButtonsFrame {
    /** Fresh keyboard interact presses since the last frame (auto-repeats already dropped). */
    interactKeyPresses: number;
    /** The pad's (or touch deck's) interact button, held this poll. */
    interactPad: boolean;
    /** Keyboard work key held. */
    workKey: boolean;
    /** The pad's (or touch deck's) work button held. */
    workPad: boolean;
    /** A dialog / the Tab menu holds input: nothing reaches the kitchen. */
    captured: boolean;
    /** Fresh Work presses since the last frame, any device (R13's alternate / toggle). */
    workPresses?: number;
    /** Chop strokes pressed since the last frame, in order: ↑↓, d-pad, stick, swipe (R13). */
    strokes?: readonly StrokeDir[];
    /** Wall clock, ms — a stroke's gap is measured on it. */
    nowMs?: number;
    /** A click or tap used a station (`KitchenPointer.interact`): one Interact, at `aimAt`. */
    pointerInteract?: boolean;
    /**
     * The station a click or tap is pressing (`KitchenPointer`), -1 or absent
     * for none: the frame's presses aim THERE rather than at the faced cell,
     * because the turn the walk stopped with lands a tick after them.
     */
    aimAt?: number;
}

export interface KitchenInputResult {
    intents: KitchenIntent[];
    /** The cell an interact was just pressed at — the reach animation's target. */
    reach: number | null;
    /** The cell a press would hit right now — the outline. -1 before the chef exists. */
    target: number;
}

export class KitchenInputMachine {
    private readonly edge = new InteractEdge();
    private readonly work: KitchenWorkMachine;

    constructor(
        private readonly self: number,
        mode: WorkMode = 'hold',
    ) {
        this.work = new KitchenWorkMachine(self, mode);
    }

    /** The Work assist this machine plays. */
    get mode(): WorkMode {
        return this.work.mode;
    }

    /** Are ↑↓ chop strokes right now (the scene drops them from the walk)? */
    gripping(): boolean {
        return this.work.gripping();
    }

    /** The board the knife is gripped at, or -1. */
    gripCell(): number {
        return this.work.gripCell();
    }

    step(frame: KitchenButtonsFrame, state: KitchenState, grid: KitchenGrid): KitchenInputResult {
        // The pad edge is fed every frame, captured or not, so a press made
        // inside a dialog is not read as a fresh one the frame it closes.
        const padEdge = this.edge.pad(frame.interactPad);
        const intents: KitchenIntent[] = [];
        const chef = state.chefs[this.self];
        if (!chef) return { intents, reach: null, target: -1 };
        const aimed = frame.aimAt ?? -1;
        const target = aimed >= 0 ? aimed : facingTarget(grid, chef);
        const live = !frame.captured && !chef.parked && state.phase !== 'countdown' && state.phase !== 'ended';

        let reach: number | null = null;
        if (live && (frame.interactKeyPresses > 0 || padEdge || frame.pointerInteract === true)) {
            intents.push({ kind: 'ia', c: target });
            reach = target;
        }

        intents.push(
            ...this.work.step(
                {
                    held: frame.workKey || frame.workPad,
                    presses: frame.workPresses ?? 0,
                    strokes: frame.strokes ?? [],
                    nowMs: frame.nowMs ?? 0,
                },
                state,
                grid,
                target,
                live,
                reach !== null,
            ),
        );
        return { intents, reach, target };
    }
}
