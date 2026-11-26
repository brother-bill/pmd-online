import type Phaser from 'phaser';
import type { KitchenGrid } from '../lib/kitchen/kitchen-grid';
import type { KitchenState } from '../lib/kitchen/kitchen-machine';
import type { KitchenDir, KitchenIntent } from '../lib/kitchen/kitchen-protocol';
import type { RestaurantLayout } from './restaurant-map';
import type { KitchenPointer } from './input/kitchen-click-walk';

/**
 * The layers the restaurant scene draws the kitchen in (doc 45 §4.1, §17),
 * one subdirectory each, so the tickets that draw into the kitchen never
 * edited each other's code:
 *
 * - `stations/` — R4: every station from primitives plus the real sprites,
 *   what each one holds, progress rings, burning; held items over the chefs;
 *   the `input/` that turns presses into `ia` / `wk` / `st` (R13's `work/`)
 *   and R13's `prompts/`.
 * - `customers/` — R5: customers as state-driven stage actors, the wave, the
 *   order bubble, patience, eating, coins and dirty plates.
 * - `radio/` (R12), `planning/` (R11), `modifiers/` (R15), `fx/` (R8) and
 *   `cosmetics/` (R16).
 *
 * Each exports one factory. The scene builds them all, in ONE list
 * (`RestaurantScene.buildLayers`), when a service starts, rebuilds them on a
 * new grid, and destroys them when it ends; between the two it calls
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
    /**
     * The phone's compact view is up (`CafeCamera`'s close mode, Glance
     * included): world labels raised to a phone's legible size are wider
     * than their cells, so the stations' tags stand down and the faced
     * station's name goes to the compact bar instead (`announceFacing`).
     */
    compact: () => boolean;
    /**
     * The phone's Glance is on: the whole room at the zoom that fits it, where
     * a bubble or a count raised to a legible size covers its neighbours'
     * (the bar's chips list every order), so those stand down too.
     */
    glance: () => boolean;
    /** The name of the station the local chef faces, for the compact bar; null = none. */
    announceFacing: (name: string | null) => void;
    /** What a press would do there (`stations/prompts/`), for the compact bar; null = nothing. */
    announcePrompt: (prompt: string | null) => void;
    /**
     * What clicks and taps pressed (`input/kitchen-click-walk.ts`), and the
     * station under the pointer: the stations layer's input driver drains
     * it beside the keys, and its view outlines the hovered station. Absent
     * where nothing points (a spec's context).
     */
    pointer?: KitchenPointer;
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
    /**
     * One of the local chef's intents just went out through `submit` — the
     * press itself, a round trip before the state shows it. R8's FX layer
     * sounds a knife stroke here (doc 45 §3.5: "sound on the press").
     */
    submitted?(intent: KitchenIntent): void;
    destroy(): void;
}

export type KitchenLayerFactory = (context: KitchenLayerContext) => KitchenLayer;
