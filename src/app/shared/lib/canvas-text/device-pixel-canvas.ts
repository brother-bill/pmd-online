import type Phaser from 'phaser';

/**
 * The game canvas's backing store, one pixel per DEVICE pixel (R22).
 *
 * **Why #302 was not enough.** #302 made one text texel cover exactly one
 * pixel of the canvas's backing store — and that store was a fixed
 * 1920×1080 (`scale: { width: 1920, height: 1080, mode: FIT }`). Phaser's
 * ScaleManager never reads `devicePixelRatio`; it sizes the canvas's CSS box
 * to the container and leaves the browser to stretch 1920×1080 onto however
 * many device pixels that box covers. With `pixelArt: true` the canvas also
 * carries `image-rendering: pixelated`, so that stretch is nearest-neighbour
 * at a NON-INTEGER factor on almost every real screen:
 *
 * | canvas CSS box            | DPR  | device px per canvas px |
 * |----------------------------|------|-------------------------|
 * | 1280×720                   | 1    | 0.667 — rows dropped    |
 * | 1280×720                   | 1.25 | 0.833                   |
 * | 1280×720                   | 1.5  | 1.000 — the lucky one   |
 * | 1280×720                   | 2    | 1.333 — every 3rd doubled |
 * | 390×180 phone (2338 game)  | 3    | 0.500                   |
 *
 * So a glyph that is perfect in the backing store reaches the screen with
 * some texel columns one device pixel wide and others two (or none): the
 * owner's "pixelated / rough-edged and grainy". Nothing inside the text
 * raster can fix that, because the damage happens after Phaser is done.
 *
 * **The fix is the backing store itself.** This module sizes `canvas.width`
 * / `canvas.height` to the device pixels the canvas's CSS box actually
 * covers (`ResizeObserver`'s `device-pixel-content-box`, which is the
 * snapped box the browser paints into), and resizes Phaser's WebGL renderer
 * to match. The GAME keeps its size: `game.scale.gameSize`, every camera's
 * `x/y/width/height`, input's pointer maths and every scene's layout stay in
 * the 1920×1080 space they were written in. Only the camera's render matrix
 * gains one factor — the render scale, device px per game px — and only for
 * the duration of that camera's draw (`preRenderCamera` → `postRenderCamera`),
 * so `getWorldPoint` and friends never see it.
 *
 * Consequences, each relied on elsewhere:
 * - world text asks for `resolution = zoom × renderScale × size / 16`
 *   (`worldTextRaster`), and one texel covers one device pixel;
 * - `roundPixels` rounds in DEVICE pixels, because rounding happens after the
 *   camera matrix (`TransformMatrix.setQuad`) — so a text quad's top-left
 *   lands on a whole device pixel (`addCrispText` asks for that rounding on
 *   text even when the zoom × scale product is fractional);
 * - the canvas CSS is never touched: the HUD's `--ui-scale` model reads the
 *   container, and the container is unchanged.
 *
 * The Canvas renderer (no WebGL) is left exactly as it was: render scale 1.
 *
 * State is scoped to the game (a WeakMap on the `Phaser.Game`), never to the
 * module — a spec's fake scene or a second game reads its own scale, 1 by
 * default.
 */

/** Device px per game px, per axis. The axes differ by at most one device px of snapping. */
export interface RenderScale {
    readonly x: number;
    readonly y: number;
}

export const UNIT_RENDER_SCALE: RenderScale = Object.freeze({ x: 1, y: 1 });

/** Emitted on `game.events` with the new `RenderScale` whenever it changes. */
export const RENDER_SCALE_CHANGED = 'pmd-render-scale-changed';

/**
 * The largest backing store allocated, in pixels: a 4K screen. Phaser's
 * pipelines keep full-frame render targets at the renderer's size, so this
 * bounds the GPU memory the fix can cost. A bigger box renders at the capped
 * density and lets the browser do the (then small) remaining stretch.
 */
export const MAX_BACKING_PIXELS = 3840 * 2160;

const scales = new WeakMap<object, RenderScale>();

/** The render scale of the game a scene belongs to; 1 when not installed. */
export function renderScaleOf(game: unknown): RenderScale {
    if (!game || typeof game !== 'object') return UNIT_RENDER_SCALE;
    return scales.get(game) ?? UNIT_RENDER_SCALE;
}

export interface BackingStore {
    width: number;
    height: number;
    scale: RenderScale;
}

/**
 * The backing store for a game of `gameW×gameH` shown in a box of
 * `deviceW×deviceH` device pixels: the box itself (whole pixels), capped at
 * `MAX_BACKING_PIXELS`. A zero box (hidden canvas) keeps the game size.
 */
export function backingStoreFor(
    gameW: number,
    gameH: number,
    deviceW: number,
    deviceH: number,
): BackingStore {
    let width = Math.round(deviceW);
    let height = Math.round(deviceH);
    if (!(width > 0 && height > 0) || !(gameW > 0 && gameH > 0)) {
        width = Math.max(1, Math.round(gameW));
        height = Math.max(1, Math.round(gameH));
    }
    if (width * height > MAX_BACKING_PIXELS) {
        const k = Math.sqrt(MAX_BACKING_PIXELS / (width * height));
        width = Math.floor(width * k);
        height = Math.floor(height * k);
    }
    return { width, height, scale: { x: width / gameW, y: height / gameH } };
}

/** Whole to float noise — `4 × 1.25` is exact, `3 × (2560/1920)` is not. */
export function isWholePixel(value: number): boolean {
    return Math.abs(value - Math.round(value)) < 1e-6;
}

/**
 * Where a quad's top-left corner lands in device pixels after the renderer's
 * rounding — the number the R22 probe reports as "offset". `rounds` is
 * `camera.renderRoundPixels` for the draw (Phaser rounds with
 * `Math.floor(x + 0.5)`, see `TransformMatrix.setQuad`).
 */
export function renderedCorner(backingPx: number, rounds: boolean): number {
    return rounds ? Math.floor(backingPx + 0.5) : backingPx;
}

/** Sub-pixel distance from the nearest whole device pixel, in [0, 0.5]. */
export function subPixelOffset(devicePx: number): number {
    const f = devicePx - Math.floor(devicePx);
    return Math.min(f, 1 - f);
}

// ─── the renderer seam ───

/** The slice of Phaser's WebGLRenderer this module drives. */
interface WebGLRendererLike {
    type: number;
    gl?: unknown;
    width: number;
    height: number;
    isBooted?: boolean;
    resize(width: number, height: number): unknown;
    onResize: (...args: unknown[]) => unknown;
    preRenderCamera(camera: CameraLike): void;
    postRenderCamera(camera: CameraLike): void;
    pushScissor(x: number, y: number, w: number, h: number, dbh?: number): unknown;
    pipelines?: { MULTI_PIPELINE?: FillRectPipeline | null };
}

interface FillRectPipeline {
    drawFillRect(x: number, y: number, w: number, h: number, ...rest: unknown[]): unknown;
}

interface CameraLike {
    matrix: { matrix: Float32Array | number[] };
    zoomX: number;
    zoomY: number;
    roundPixels: boolean;
    renderRoundPixels: boolean;
}

/** Phaser.WEBGL — not imported, so this file stays loadable in a spec. */
const WEBGL = 2;

/**
 * Put `game`'s canvas on device pixels. Installed once, next to
 * `patchPhaserGamepadPlugin()`; returns the uninstaller. Safe to call before
 * the renderer has booted (it waits for the game's READY).
 */
export function installDevicePixelCanvas(game: Phaser.Game): () => void {
    if (typeof window === 'undefined') return () => undefined;
    let release: () => void = () => undefined;
    let cancelled = false;
    const start = (): void => {
        if (!cancelled) release = attach(game);
    };
    const renderer = game.renderer as unknown as WebGLRendererLike | null;
    if (renderer?.isBooted) start();
    else game.events.once('ready', start);
    return () => {
        cancelled = true;
        game.events.off('ready', start);
        release();
    };
}

function attach(game: Phaser.Game): () => void {
    const renderer = game.renderer as unknown as WebGLRendererLike | null;
    const canvas = game.canvas;
    if (!renderer || renderer.type !== WEBGL || !canvas) return () => undefined;

    // Measured device box; 0 until the ResizeObserver has spoken, and for
    // good on a browser without `device-pixel-content-box` (Safari), where
    // every apply estimates from the CSS box × devicePixelRatio instead.
    let deviceW = 0;
    let deviceH = 0;
    let scale: RenderScale = UNIT_RENDER_SCALE;

    const estimate = (): { w: number; h: number } => {
        const rect = canvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        return { w: Math.round(rect.width * dpr), h: Math.round(rect.height * dpr) };
    };

    const apply = (): void => {
        const size = game.scale.gameSize;
        const box = deviceW > 0 ? { w: deviceW, h: deviceH } : estimate();
        const store = backingStoreFor(size.width, size.height, box.w, box.h);
        // Assigning canvas.width clears the drawing buffer even when the value
        // is unchanged, so only on a real change.
        if (canvas.width !== store.width) canvas.width = store.width;
        if (canvas.height !== store.height) canvas.height = store.height;
        if (renderer.width !== store.width || renderer.height !== store.height) {
            renderer.resize(store.width, store.height);
        }
        const changed = store.scale.x !== scale.x || store.scale.y !== scale.y;
        scale = store.scale;
        scales.set(game, scale);
        if (changed) game.events.emit(RENDER_SCALE_CHANGED, scale);
    };

    // Phaser's own listener resizes the renderer to the GAME size on every
    // scale refresh (and `setGameSize` resets canvas.width with it); ours
    // resizes to the device box instead.
    const phaserOnResize = renderer.onResize;
    game.scale.off('resize', phaserOnResize, renderer);
    game.scale.on('resize', apply);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(entries => {
            const entry = entries[entries.length - 1];
            const box = entry?.devicePixelContentBoxSize?.[0];
            if (box) {
                deviceW = box.inlineSize;
                deviceH = box.blockSize;
            }
            apply();
        });
        try {
            observer.observe(canvas, { box: 'device-pixel-content-box' });
        } catch {
            observer.observe(canvas);
        }
    }

    // ─── the camera pass ───
    // Between preRenderCamera and postRenderCamera the camera's matrix maps
    // game px → device px; its scissor, background fill and fade/flash rects
    // (all drawn from camera.x/y/width/height, in game px) are scaled with it.
    const basePre = renderer.preRenderCamera;
    const basePost = renderer.postRenderCamera;
    const basePushScissor = renderer.pushScissor;
    let chrome = false;
    let saved: number[] | null = null;
    let patchedPipeline: FillRectPipeline | null = null;
    let baseFillRect: FillRectPipeline['drawFillRect'] | null = null;

    const patchFillRect = (): void => {
        const pipeline = renderer.pipelines?.MULTI_PIPELINE ?? null;
        if (!pipeline || pipeline === patchedPipeline) return;
        patchedPipeline = pipeline;
        baseFillRect = pipeline.drawFillRect;
        const own = baseFillRect;
        pipeline.drawFillRect = function (x, y, w, h, ...rest) {
            return chrome
                ? own.call(this, x * scale.x, y * scale.y, w * scale.x, h * scale.y, ...rest)
                : own.call(this, x, y, w, h, ...rest);
        };
    };

    renderer.pushScissor = function (x, y, w, h, dbh) {
        return chrome
            ? basePushScissor.call(this, x * scale.x, y * scale.y, w * scale.x, h * scale.y, dbh)
            : basePushScissor.call(this, x, y, w, h, dbh);
    };

    renderer.preRenderCamera = function (camera) {
        patchFillRect();
        const m = camera.matrix.matrix;
        saved = [m[0], m[1], m[2], m[3], m[4], m[5]];
        m[0] *= scale.x;
        m[2] *= scale.x;
        m[4] *= scale.x;
        m[1] *= scale.y;
        m[3] *= scale.y;
        m[5] *= scale.y;
        // Phaser rounds a quad only when a whole world px is a whole screen
        // px (integer zoom). The screen is now device px, so the test is on
        // zoom × scale — otherwise adjacent tiles, each rounded on its own,
        // would part by a pixel.
        camera.renderRoundPixels =
            camera.roundPixels &&
            isWholePixel(camera.zoomX * scale.x) &&
            isWholePixel(camera.zoomY * scale.y);
        chrome = true;
        try {
            basePre.call(this, camera);
        } finally {
            chrome = false;
        }
    };

    renderer.postRenderCamera = function (camera) {
        chrome = true;
        try {
            basePost.call(this, camera);
        } finally {
            chrome = false;
            if (saved) {
                const m = camera.matrix.matrix;
                for (let i = 0; i < 6; i++) m[i] = saved[i];
                saved = null;
            }
        }
    };

    apply();

    return () => {
        observer?.disconnect();
        game.scale.off('resize', apply);
        game.scale.on('resize', phaserOnResize, renderer);
        renderer.preRenderCamera = basePre;
        renderer.postRenderCamera = basePost;
        renderer.pushScissor = basePushScissor;
        if (patchedPipeline && baseFillRect) patchedPipeline.drawFillRect = baseFillRect;
        scales.delete(game);
    };
}
