import type { KitchenState } from '../../shared/lib/kitchen/kitchen-machine';
import type { KitchenDir, KitchenIntent } from '../../shared/lib/kitchen/kitchen-protocol';
import { cafe3dFrameOf, type Cafe3dFrame, type Cafe3dInterpolationSource } from './cafe-3d-interpolation';

/** The renderer-local part of the café session; no presentation data crosses the wire. */
export interface Cafe3dKitchenPort {
    current(): KitchenState | null;
    /** The last two applied ticks and the clock's fraction into the next (`KitchenSession.interpolation`). */
    interpolation?(): Cafe3dInterpolationSource | null;
    move(direction: KitchenDir): void;
    interact(cell: number): void;
    work(on: 0 | 1, cell: number): void;
    submit(intent: KitchenIntent): void;
}

/**
 * Input/rendering adapter for the existing restaurant session.
 *
 * The adapter deliberately has no kitchen state of its own. Three.js reads
 * the same integer snapshot as the 2D scene and sends the same intents; its
 * camera, lighting and renderer choice stay local to the view.
 */
export class Cafe3dSessionAdapter {
    constructor(private readonly kitchen: Cafe3dKitchenPort) {}

    state(): KitchenState | null {
        return this.kitchen.current();
    }

    /**
     * What to draw this animation frame (`Cafe3dFrame`): the current tick,
     * the one before it and how far the clock is between them. Read, never
     * stepped — the session's own loop ticks the machine.
     */
    frame(): Cafe3dFrame | null {
        const state = this.kitchen.current();
        if (!state) return null;
        return cafe3dFrameOf(this.kitchen.interpolation?.() ?? null, state);
    }

    move(direction: KitchenDir): void {
        this.kitchen.move(direction);
    }

    interact(cell: number): void {
        this.kitchen.interact(cell);
    }

    work(on: 0 | 1, cell: number): void {
        this.kitchen.work(on, cell);
    }

    submit(intent: KitchenIntent): void {
        this.kitchen.submit(intent);
    }
}
