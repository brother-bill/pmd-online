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
 * the 1920×1080 space they were written in. Only the camera's render
 * matrices (and the viewport its render pass scissors and fills) gain one
 * factor — the render scale, device px per game px — and only for the
 * duration of that camera's draw (`renderer.render`, Phaser 4's per-camera
 * entry into its `Camera` render node), so `getWorldPoint` and friends never
 * see it.
 *
 * Consequences, each relied on elsewhere:
 * - world text asks for `resolution = zoom × renderScale × size / 16`
 *   (`worldTextRaster`), and one texel covers one device pixel;
 * - vertex rounding happens in DEVICE pixels, because Phaser 4 rounds the
 *   quad after the camera matrix (`TransformerImage`, per object by
 *   `vertexRoundMode`) — so a text quad's corners land on whole device
 *   pixels (`addCrispText` asks for that rounding on text even when the
 *   zoom × scale product is fractional);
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
 * drawing contexts (the base one, and any pooled framebuffer a camera or a
 * filter composites through) are sized from the renderer, so this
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

/** Sub-pixel distance from the nearest whole device pixel, in [0, 0.5]. */
export function subPixelOffset(devicePx: number): number {
    const f = devicePx - Math.floor(devicePx);
    return Math.min(f, 1 - f);
}

// ─── the renderer seam ───

/** The slice of Phaser's WebGLRenderer this module drives. */
interface WebGLRendererLike {
    type: number;
    width: number;
    height: number;
    isBooted?: boolean;
    resize(width: number, height: number): unknown;
    onResize: (...args: unknown[]) => unknown;
    /** One scene camera's pass: `CameraManager.render` calls it per visible camera. */
    render(scene: unknown, children: unknown, camera: CameraLike): void;
    on(event: string, fn: () => void): unknown;
    off(event: string, fn: () => void): unknown;
}

/** A 2D affine matrix as Phaser stores it: `[a, b, c, d, e, f]`. */
interface MatrixLike {
    matrix: Float32Array | number[];
}

/**
 * The camera fields a v4 camera pass reads in GAME px. The four underscored
 * ones are the storage behind `x/y/width/height` — the public setters call
 * `updateSystem()`, which a per-frame swap has no business doing.
 */
interface CameraLike {
    matrix: MatrixLike;
    matrixExternal: MatrixLike;
    matrixCombined: MatrixLike;
    _x: number;
    _y: number;
    _width: number;
    _height: number;
    zoomX: number;
    zoomY: number;
    roundPixels: boolean;
    renderRoundPixels: boolean;
}

/** `S × m` for `S = scale(sx, sy)` — m's output lands in device px. */
function scaleRows(m: Float32Array | number[], sx: number, sy: number): void {
    m[0] *= sx;
    m[2] *= sx;
    m[4] *= sx;
    m[1] *= sy;
    m[3] *= sy;
    m[5] *= sy;
}

/** `Phaser.Renderer.Events.RESTORE_WEBGL`: Phaser has rebuilt everything after a lost context. */
const RESTORE_WEBGL = 'restorewebgl';

/** Phaser.WEBGL — not imported, so this file stays loadable in a spec. */
const WEBGL = 2;

/**
 * Put `game`'s canvas on device pixels. Installed once, next to
 * `scopeGameKeyboardCapture()`; returns the uninstaller. Safe to call before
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
    // So does its restore after a lost context, on the way out: the game came
    // back drawn 1920×1080 into the device box, cropped to a corner for the
    // rest of the session (2026-12-25).
    renderer.on(RESTORE_WEBGL, apply);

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
    // Phaser 4's camera pass is the `Camera` render node, entered once per
    // scene camera through `renderer.render`. For the length of that call the
    // camera is a DEVICE-px camera: its three matrices map into device px,
    // and its viewport (`x/y/width/height`, from which the node takes its
    // scissor, its framebuffer size and the background / flash / fade rects)
    // is scaled with them. Afterwards every field is put back, so
    // `getWorldPoint`, input and every scene's layout never see it.
    //
    // Why this entry and not the render node itself: a game object with
    // filters (the title's masked shine) runs a NESTED camera pass through
    // the same node, with its own filter camera and a parent transform built
    // from ours — already in device px. Scaling there would scale it twice.
    const baseRender = renderer.render;
    renderer.render = function (scene, children, camera) {
        if (scale.x === 1 && scale.y === 1) {
            baseRender.call(this, scene, children, camera);
            return;
        }
        const m = camera.matrix.matrix;
        const e = camera.matrixExternal.matrix;
        const c = camera.matrixCombined.matrix;
        const saved = [Array.from(m), Array.from(e), Array.from(c)];
        const { _x, _y, _width, _height } = camera;
        // The view (scroll, zoom, rotation) and the combined matrix take the
        // scale on their output; the external one is the camera's screen
        // POSITION only, which moves to device px but must not re-scale the
        // (already device-sized) framebuffer quad it places.
        scaleRows(m, scale.x, scale.y);
        scaleRows(c, scale.x, scale.y);
        e[4] *= scale.x;
        e[5] *= scale.y;
        camera._x = _x * scale.x;
        camera._y = _y * scale.y;
        camera._width = _width * scale.x;
        camera._height = _height * scale.y;
        // Phaser would call a quad roundable when one world px is a whole
        // screen px (integer zoom). The screen is now device px, so the test
        // is on zoom × scale — see `snapWorldTextToDevicePixels` for text.
        camera.renderRoundPixels =
            camera.roundPixels &&
            isWholePixel(camera.zoomX * scale.x) &&
            isWholePixel(camera.zoomY * scale.y);
        try {
            baseRender.call(this, scene, children, camera);
        } finally {
            for (let i = 0; i < 6; i++) {
                m[i] = saved[0][i];
                e[i] = saved[1][i];
                c[i] = saved[2][i];
            }
            camera._x = _x;
            camera._y = _y;
            camera._width = _width;
            camera._height = _height;
        }
    };

    apply();

    return () => {
        observer?.disconnect();
        game.scale.off('resize', apply);
        renderer.off(RESTORE_WEBGL, apply);
        game.scale.on('resize', phaserOnResize, renderer);
        renderer.render = baseRender;
        scales.delete(game);
    };
}
