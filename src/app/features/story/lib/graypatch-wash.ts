import Phaser from 'phaser';
import { clamp01 } from '../../../shared/lib/util/clamp';

/**
 * The graypatch, drawn (doc 15 A1-5/A1-9): the story's visual sign that a
 * place is forgetting itself.
 *
 * It used to be a flat `0x9aa0a8` rectangle at 40% over the screen, which on
 * Mt. Thunder's gray rock was nearly invisible (owner playtest 2026-11-03:
 * "didn't notice this happening"). This is a real desaturation instead: a
 * Phaser 4 camera ColorMatrix filter set to grayscale, blended in by its
 * `alpha` (0 = all original colour, 1 = all gray), plus a faint cool
 * vignette so the edges of the view close in a little.
 *
 * Two shapes:
 *  - the whole view (no `region`): ColorMatrix + Vignette on the main
 *    camera's internal filter list;
 *  - a world-space `region` (an ellipse, soft edged): the camera's input is
 *    split with ParallelFilters, the top branch is desaturated and masked to
 *    the region, and NORMAL-blended back over the untouched bottom branch, so
 *    only that patch of the map loses its colour (the Landing's pond).
 *
 * Without WebGL camera filters (the Canvas renderer, or the jsdom Phaser mock
 * in specs) it falls back to the old wash: a `0x9aa0a8` shape whose alpha is
 * `0.4 × amount`, full-screen or the region's ellipse.
 *
 * Pure presentation: nothing here touches state, saves or the network.
 */

/** The old flat wash's colour — the fallback, and `FORGOTTEN_TINT`'s twin. */
export const GRAYPATCH_WASH_COLOR = 0x9aa0a8;
/** Fallback overlay alpha at amount 1 (the old rectangle's 0.4). */
const OVERLAY_ALPHA_AT_FULL = 0.4;
/**
 * Vignette at amount 1. The shader colours a pixel by sin(d/radius·π·strength)
 * inside `radius` and fully outside it, so the radius must reach the corners
 * (√0.5 ≈ 0.71) and the strength stays small: ~0.33 at the corners, ~0.23 at
 * the edge midpoints, nothing in the middle.
 */
const VIGNETTE_RADIUS = 0.8;
const VIGNETTE_STRENGTH_AT_FULL = 0.12;
/** A cool, dark slate — the colour the edges of a forgetting view go. */
const VIGNETTE_COLOR = 0x1c2433;
/** The gray is a touch darker than the colour it replaces. */
const GRAY_BRIGHTNESS = 0.92;
/** Feather rings drawn for a region's soft edge (mask or fallback). */
const FEATHER_RINGS = 6;
/** Inner ellipse of the feather, as a fraction of the region's radii. */
const FEATHER_INNER = 0.65;
const DEFAULT_OVERLAY_DEPTH = 8990;

/** A world-space ellipse the wash is limited to. */
export interface GraypatchWashRegion {
    x: number;
    y: number;
    radiusX: number;
    radiusY: number;
}

export interface GraypatchWashOptions {
    /** Limit the wash to this patch of the map; omitted = the whole view. */
    region?: GraypatchWashRegion;
    /** The cool vignette; defaults on for the whole view, off for a region. */
    vignette?: boolean;
    /** Depth of the fallback overlay (filters do not need one). */
    overlayDepth?: number;
    /**
     * The reveal cue (`GRAYPATCH_REVEAL_SFX`), fired once as a `heal` starts
     * giving the color back. Omitted = every heal is silent.
     */
    revealCue?: () => void;
}

export interface GraypatchHealOptions {
    /**
     * Give the color back without the reveal cue: the gray only stepping
     * aside (a leader leaving the memory room before the child is found),
     * not a place remembering itself.
     */
    silent?: boolean;
}

type FilterList = Phaser.GameObjects.Components.FilterList;
type Overlay = Phaser.GameObjects.Rectangle | Phaser.GameObjects.Graphics;

/** What the diagnostics report: primitives only. */
export interface GraypatchWashSnapshot {
    active: boolean;
    amount: number;
    mode: 'filter' | 'overlay';
    region: boolean;
}

/**
 * The main camera's internal filter list, when filters will actually render
 * (WebGL). Canvas Phaser still builds `camera.filters` and simply never draws
 * them, so the renderer is the real test.
 */
function cameraFilters(scene: Phaser.Scene): FilterList | null {
    const renderer = (scene as { renderer?: { gl?: unknown } }).renderer;
    const internal = scene.cameras?.main?.filters?.internal;
    if (!renderer?.gl || !internal || typeof internal.addColorMatrix !== 'function') return null;
    return internal;
}

/** Concentric ellipses whose stacked alpha feathers the edge to nothing. */
function drawFeatheredEllipse(
    graphics: Phaser.GameObjects.Graphics,
    region: GraypatchWashRegion,
    color: number,
    ringAlpha: number,
): void {
    graphics.clear();
    for (let ring = 0; ring < FEATHER_RINGS; ring++) {
        const t = FEATHER_INNER + ((1 - FEATHER_INNER) * (FEATHER_RINGS - 1 - ring)) / (FEATHER_RINGS - 1);
        graphics.fillStyle(color, ringAlpha);
        graphics.fillEllipse(region.x, region.y, region.radiusX * 2 * t, region.radiusY * 2 * t);
    }
}

export class GraypatchWash {
    /** The tween's target — the diagnostics recognise it among the scene's tweens. */
    readonly tweenTarget = { value: 0 };
    readonly mode: 'filter' | 'overlay';

    private readonly filters: FilterList | null;
    private readonly region?: GraypatchWashRegion;
    private readonly useVignette: boolean;
    private readonly overlayDepth: number;
    private readonly revealCue?: () => void;

    private colorMatrix?: Phaser.Filters.ColorMatrix;
    private vignette?: Phaser.Filters.Vignette;
    private parallel?: Phaser.Filters.ParallelFilters;
    private maskObject?: Phaser.GameObjects.Graphics;
    private overlay?: Overlay;

    private tween?: Phaser.Tweens.Tween;
    /** Where the last `wash` was headed: 0 while a heal is under way. */
    private heading = 0;
    private settlePending?: () => void;
    private destroyed = false;
    private readonly onShutdown = (): void => this.destroy();

    constructor(
        private readonly scene: Phaser.Scene,
        options: GraypatchWashOptions = {},
    ) {
        this.filters = cameraFilters(scene);
        this.mode = this.filters ? 'filter' : 'overlay';
        this.region = options.region;
        this.useVignette = options.vignette ?? !options.region;
        this.overlayDepth = options.overlayDepth ?? DEFAULT_OVERLAY_DEPTH;
        this.revealCue = options.revealCue;
        scene.events?.once(Phaser.Scenes.Events.SHUTDOWN, this.onShutdown);
    }

    /** 0 (full colour) … 1 (fully gray). */
    get amount(): number {
        return this.tweenTarget.value;
    }

    /** Something is on screen (a filter or the fallback overlay). */
    get active(): boolean {
        return !this.destroyed && (this.colorMatrix !== undefined || this.overlay !== undefined);
    }

    snapshot(): GraypatchWashSnapshot {
        return { active: this.active, amount: this.amount, mode: this.mode, region: !!this.region };
    }

    /**
     * Tween the wash to `amount` over `ms`. A new call supersedes a running
     * one (whose promise resolves at once). Resolves when the tween lands.
     */
    wash(amount: number, ms = 350): Promise<void> {
        if (this.destroyed) return Promise.resolve();
        const target = clamp01(amount);
        this.heading = target;
        this.stopTween();
        if (target > 0) this.mount();
        if (ms <= 0) {
            this.land(target);
            return Promise.resolve();
        }
        return new Promise<void>(resolve => {
            this.settlePending = resolve;
            let landed = false;
            // `let`, not `const`: onComplete may run inside `add` itself
            let tween: Phaser.Tweens.Tween | undefined = undefined;
            tween = this.scene.tweens.add({
                targets: this.tweenTarget,
                value: target,
                duration: ms,
                ease: 'Sine.easeInOut',
                onUpdate: () => this.apply(this.tweenTarget.value),
                onComplete: () => {
                    landed = true;
                    if (this.tween === tween) this.tween = undefined;
                    this.land(target);
                },
            });
            // A tween that completed inside `add` (a zero-length frame, a
            // stub) is already landed: never keep a handle to it
            if (!landed) this.tween = tween;
        });
    }

    /**
     * Give the colour back over `ms`, then take every filter down. The reveal
     * cue fires as the colour starts coming back, unless `silent`, and only
     * when there is gray on screen to lift: a heal of a clear view, of a
     * destroyed wash, or of one already healing says nothing.
     */
    heal(ms = 900, options: GraypatchHealOptions = {}): Promise<void> {
        if (!options.silent && this.active && this.heading > 0) this.revealCue?.();
        return this.wash(0, ms);
    }

    /** Remove the filters/overlay at once; the wash is inert afterwards. */
    destroy(): void {
        if (this.destroyed) return;
        this.stopTween();
        this.unmount();
        this.tweenTarget.value = 0;
        this.destroyed = true;
        this.scene.events?.off(Phaser.Scenes.Events.SHUTDOWN, this.onShutdown);
    }

    // ─── internals ───

    private land(target: number): void {
        this.apply(target);
        if (target === 0) this.unmount();
        const settle = this.settlePending;
        this.settlePending = undefined;
        settle?.();
    }

    private stopTween(): void {
        const tween = this.tween;
        this.tween = undefined;
        tween?.stop();
        // A superseded wash is "done" from its caller's point of view
        const settle = this.settlePending;
        this.settlePending = undefined;
        settle?.();
    }

    private apply(value: number): void {
        this.tweenTarget.value = value;
        if (this.colorMatrix) this.colorMatrix.colorMatrix.alpha = value;
        if (this.vignette) this.vignette.strength = value * VIGNETTE_STRENGTH_AT_FULL;
        this.overlay?.setAlpha(value * OVERLAY_ALPHA_AT_FULL);
    }

    private mount(): void {
        if (this.colorMatrix || this.overlay) return;
        if (this.filters) this.mountFilters(this.filters);
        else this.mountOverlay();
        this.apply(this.tweenTarget.value);
    }

    private mountFilters(filters: FilterList): void {
        let list = filters;
        if (this.region) {
            // Split the view: the top branch goes gray inside the region and
            // transparent outside it, then lands back over the untouched bottom.
            this.parallel = filters.addParallelFilters();
            list = this.parallel.top;
        }
        this.colorMatrix = list.addColorMatrix();
        this.colorMatrix.colorMatrix.grayscale(1).brightness(GRAY_BRIGHTNESS, true);
        if (this.region) {
            this.maskObject = this.scene.make.graphics({}, false);
            drawFeatheredEllipse(this.maskObject, this.region, 0xffffff, 0.4);
            list.addMask(this.maskObject);
        }
        if (this.useVignette) {
            this.vignette = filters.addVignette(0.5, 0.5, VIGNETTE_RADIUS, 0, VIGNETTE_COLOR);
        }
    }

    private mountOverlay(): void {
        if (this.region) {
            const graphics = this.scene.add.graphics();
            // Ring alpha so the stacked centre comes out at the flat wash's 1.0
            drawFeatheredEllipse(graphics, this.region, GRAYPATCH_WASH_COLOR, 0.35);
            this.overlay = graphics.setDepth(this.overlayDepth);
            return;
        }
        const camera = this.scene.cameras.main;
        this.overlay = this.scene.add
            .rectangle(camera.width / 2, camera.height / 2, camera.width * 2, camera.height * 2, GRAYPATCH_WASH_COLOR)
            .setScrollFactor(0)
            .setDepth(this.overlayDepth);
    }

    private unmount(): void {
        const filters = this.filters;
        // A camera torn down first (scene shutdown order) has a null list
        const live = (list: FilterList | null | undefined): list is FilterList =>
            !!list && Array.isArray((list as { list?: unknown }).list);
        if (this.parallel) {
            // ParallelFilters has no destroy of its own: its branches (the
            // ColorMatrix, and the Mask's dynamic texture) go first
            this.parallel.top.clear();
            this.parallel.bottom.clear();
            this.parallel.blend.destroy();
            if (live(filters)) filters.remove(this.parallel);
        } else if (this.colorMatrix && live(filters)) {
            filters.remove(this.colorMatrix);
        }
        if (this.vignette && live(filters)) filters.remove(this.vignette);
        this.maskObject?.destroy();
        this.overlay?.destroy();
        this.colorMatrix = undefined;
        this.vignette = undefined;
        this.parallel = undefined;
        this.maskObject = undefined;
        this.overlay = undefined;
    }
}
