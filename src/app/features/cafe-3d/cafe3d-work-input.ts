import type { KitchenGrid } from '../../shared/lib/kitchen/kitchen-grid';
import type { KitchenState } from '../../shared/lib/kitchen/kitchen-machine';
import type { KitchenIntent } from '../../shared/lib/kitchen/kitchen-protocol';
import { KitchenWorkMachine } from '../../core/scenes/restaurant/input/work/work-input';
import type { WorkMode } from '../../core/scenes/restaurant/input/work/work-mode';

export type Cafe3dWorkDevice = 'keyboard' | 'gamepad' | 'touch';

/**
 * Device edges for the shared kitchen work rules. This owns input edges only;
 * KitchenWorkMachine still produces the existing `wk`/`st` intents and the
 * restaurant session remains the sole simulation authority.
 */
export class Cafe3dWorkInput {
    private readonly machine: KitchenWorkMachine;
    private readonly held = new Set<Cafe3dWorkDevice>();
    private presses = 0;
    private pulse = false;

    constructor(mode: WorkMode) {
        this.machine = new KitchenWorkMachine(0, mode);
    }

    press(device: Cafe3dWorkDevice): void {
        if (this.held.has(device)) return;
        this.held.add(device);
        this.presses += 1;
        this.pulse = true;
    }

    tap(device: Cafe3dWorkDevice): void {
        this.press(device);
        this.release(device);
    }

    release(device: Cafe3dWorkDevice): void {
        this.held.delete(device);
    }

    releaseAll(): void {
        this.held.clear();
        this.presses = 0;
        this.pulse = false;
    }

    setHeld(device: Cafe3dWorkDevice, down: boolean): void {
        if (down) this.press(device);
        else this.release(device);
    }

    step(
        state: KitchenState,
        grid: KitchenGrid,
        target: number,
        nowMs: number,
        interacted = false,
    ): KitchenIntent[] {
        const frame = {
            held: !interacted && (this.held.size > 0 || this.pulse),
            presses: this.presses,
            strokes: [],
            nowMs,
        };
        this.presses = 0;
        this.pulse = false;
        const live = state.phase === 'service' || state.phase === 'lastOrders';
        return this.machine.step(frame, state, grid, target, live, interacted);
    }
}
