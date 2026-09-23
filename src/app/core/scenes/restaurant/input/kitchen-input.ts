import { InteractEdge } from '../../../../shared/lib/input/interact-edge';
import type { KitchenGrid } from '../../../../shared/lib/kitchen/kitchen-grid';
import type { KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenIntent } from '../../../../shared/lib/kitchen/kitchen-protocol';
import { chopFits } from '../../../../shared/lib/kitchen/kitchen-recipes';
import { facingTarget } from './kitchen-target';

/**
 * Presses → the local chef's `ia` and `wk` intents (doc 45 §3.3, §6.1).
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
 * **Work** is a plain HOLD here: Space / X / B held at a board or sink sends
 * `wk on`, letting go sends `wk off`. `wk` is superseded (only the newest
 * matters), so it goes out on a CHANGE, not every frame. This is the stand-in
 * that makes chopping and washing possible by hand today; R13 owns every work
 * input (doc 45 §16.2 — the up-down chop, the hold/toggle/alternate assist,
 * touch swipe and tap) and replaces this half from `input/work/`.
 *
 * The machine stops work on its own when the chef moves, the chop finishes
 * or the sink empties, and it refuses a `wk on` that cannot start. So a held
 * Work re-asks at most every `WORK_RETRY_TICKS` while the station in front
 * is workable and the chef is not on it — which is what lets a chef hold
 * Space, put a second berry on the board and keep chopping.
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
}

export interface KitchenInputResult {
    intents: KitchenIntent[];
    /** The cell an interact was just pressed at — the reach animation's target. */
    reach: number | null;
    /** The cell a press would hit right now — the outline. -1 before the chef exists. */
    target: number;
}

/** How often a held Work re-asks the machine, in ticks, while it is not working. */
export const WORK_RETRY_TICKS = 4;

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

export class KitchenInputMachine {
    private readonly edge = new InteractEdge();
    /** Work must be seen UP once before a hold counts — the same arrival rule as interact. */
    private workArmed = false;
    /** The `wk on` last sent, and the tick it was sent on; null = off. */
    private working: { cell: number; tick: number } | null = null;

    constructor(private readonly self: number) {}

    step(frame: KitchenButtonsFrame, state: KitchenState, grid: KitchenGrid): KitchenInputResult {
        // The pad edge is fed every frame, captured or not, so a press made
        // inside a dialog is not read as a fresh one the frame it closes.
        const padEdge = this.edge.pad(frame.interactPad);
        const intents: KitchenIntent[] = [];
        const chef = state.chefs[this.self];
        if (!chef) return { intents, reach: null, target: -1 };
        const target = facingTarget(grid, chef);
        const live = !frame.captured && !chef.parked && state.phase !== 'countdown' && state.phase !== 'ended';

        let reach: number | null = null;
        if (live && (frame.interactKeyPresses > 0 || padEdge)) {
            intents.push({ kind: 'ia', c: target });
            reach = target;
        }

        const held = frame.workKey || frame.workPad;
        if (!held) this.workArmed = true;
        const holding = live && held && this.workArmed;

        if (this.working && (!holding || this.working.cell !== target)) {
            intents.push({ kind: 'wk', on: 0, c: this.working.cell });
            this.working = null;
        }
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
        return { intents, reach, target };
    }
}
