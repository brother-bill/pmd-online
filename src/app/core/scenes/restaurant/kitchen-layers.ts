import type Phaser from 'phaser';
import type { KitchenGrid } from '../../../shared/lib/kitchen/kitchen-grid';
import type { KitchenState } from '../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenDir, KitchenIntent } from '../../../shared/lib/kitchen/kitchen-protocol';
import type { RestaurantLayout } from './restaurant-map';

/**
 * The two layer SLOTS the restaurant scene exposes (doc 45 §4.1), so the
 * tickets that draw into the kitchen never edit the scene:
 *
 * - `stations/index.ts` — R4: every station from primitives plus the real
 *   sprites, what each one holds, progress rings, burning; held items over
 *   the chefs; and the `input/` that turns presses into `ia` / `wk`.
 * - `customers/index.ts` — R5: customers as state-driven stage actors, the
 *   wave, the order bubble, patience, eating, coins and dirty plates.
 *
 * Each slot exports one `KitchenLayerFactory`. The scene builds both when a
 * service starts and destroys them when it ends; between the two it calls
 * `render` once a frame with the last two applied ticks, so a layer can
 * interpolate exactly as the chefs do. A layer READS the state and never
 * writes it — a press goes out through `submit`, which is the same path
 * `__pmdTestApi.restaurantIntent` takes, and lands a tick later.
 */
export interface KitchenLayerContext {
    scene: Phaser.Scene;
    /** The service's compiled grid (stations, tables, crates for this menu). */
    grid: KitchenGrid;
    /** The room the grid is drawn in: cell size, origin, the unit conversion. */
    layout: RestaurantLayout;
    /** The local chef's roster index. */
    self: number;
    reducedMotion: boolean;
    /** Crisp world text at the room's zoom. */
    text: (
        x: number,
        y: number,
        text: string,
        sizeWorldPx: number,
        overrides?: Phaser.Types.GameObjects.Text.TextStyle,
    ) => Phaser.GameObjects.Text;
    /** An i18n line, resolved. */
    storyText: (key: string, params?: Record<string, string>) => string;
    /** Send one of the local chef's intents, as a press would. */
    submit: (intent: KitchenIntent) => void;
    /** Is a dialog / the Tab menu holding input right now? */
    inputCaptured: () => boolean;
}

export interface KitchenLayer {
    /** Once a frame. `alpha` is how far into the next tick the wall clock is, 0…1. */
    render(state: KitchenState, prev: KitchenState, alpha: number): void;
    /**
     * The scene's walk direction, before it goes out as `mv`: a layer that
     * has repurposed some of it (R13 — ↑↓ are chop strokes while the chef
     * grips a knife, doc 45 §16.2) hands back what is still a step.
     */
    filterMove?(dir: KitchenDir): KitchenDir;
    destroy(): void;
}

export type KitchenLayerFactory = (context: KitchenLayerContext) => KitchenLayer;

/** What an unfilled slot draws: nothing, and costs nothing. */
export const EMPTY_KITCHEN_LAYER: KitchenLayer = {
    render: () => undefined,
    destroy: () => undefined,
};
