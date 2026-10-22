import type Phaser from 'phaser';
import { RENDER_SCALE_CHANGED, UNIT_RENDER_SCALE, renderScaleOf } from './device-pixel-canvas';
import type { RenderScale } from './device-pixel-canvas';

/**
 * World-space labels rendered on the Phaser canvas were noticeably blurrier
 * than the DOM dialogs: they fell back to Phaser's default Courier font, were
 * rasterised at 1× and then magnified by the camera zoom (2.5× in the hub),
 * and `pixelArt: true` forces NEAREST filtering on every texture — correct
 * for sprites, wrong for freshly rasterised vector text.
 *
 * This factory matches canvas text to the dialogs: same Pokemon-MD font,
 * rasterised densely enough for camera zoom × devicePixelRatio, and LINEAR
 * filtered so scaling stays smooth without giving up pixelArt for sprites.
 *
 * Vertical centering: Phaser measures ascent/descent from a generic test
 * string ('|MÉqgy'), so a label without descenders ("Bulletin Board")
 * reserves descender space it never inks and the text sits high inside its
 * padded background box. Measuring the label's OWN string keeps the box
 * hugging the ink, so the padding reads symmetric. setText re-measures for
 * the new string, and if the font is still loading the metrics refresh once
 * it lands (they'd otherwise be stuck on the fallback font's geometry).
 */

/** Camera zoom ceiling the raster density has to survive (hub runs at 2.5×, dev clamp is 5×). */
const MAX_CAMERA_ZOOM = 5;

/**
 * The only font size Pokemon-MD shapes cleanly at. Smaller sizes break its
 * advances ("Kec leon"), so every world label is rasterised at 16px and
 * SCALED to the size the map wants.
 */
export const RASTER_GRID_PX = 16;

/** What `worldTextRaster()` resolved a requested world-px size to. */
export interface WorldTextRaster {
    /** Phaser `Text.resolution` — texels per authored 16px-grid pixel. */
    resolution: number;
    /** `setScale()` x for the 16px raster. */
    scale: number;
    /**
     * `setScale()` y. Equal to `scale` unless the canvas's device box is not
     * exactly the game's aspect — it is snapped to whole device pixels on
     * each axis, so the two render scales can differ by one pixel's worth.
     */
    scaleY: number;
    /** The world-px size actually used (snapped — see below). */
    sizeWorldPx: number;
}

/**
 * Resolve the one number that decides whether world text is crisp or smeared:
 * how densely to rasterise a 16px-grid label so its texels land 1:1 on the
 * pixels of the SCREEN.
 *
 * One world px covers `zoom` game px (the camera), and one game px covers
 * `renderScale` device px (the canvas's backing store — `device-pixel-canvas.ts`,
 * R22). So `resolution = zoom × renderScale × (size / 16)`, and it must come
 * out an INTEGER — `Text.updateText()` does `canvas.width = w * resolution`
 * and the DOM truncates that to a whole number while `frame.setSize()` keeps
 * the fractional one, so a fractional resolution leaves the quad sampling past
 * the texture's last column forever. Rather than make that the caller's
 * problem, the requested size is SNAPPED to the nearest size that satisfies
 * it (render scale 1 shown; the rule is the same in device px):
 *
 * | zoom | requested | resolution | used  |
 * |------|-----------|-----------|-------|
 * | 4    | 8         | 2         | 8     |
 * | 3    | 8         | 2         | 10.67 |
 * | 5    | 8         | 3         | 9.6   |
 *
 * The used size is allowed to be fractional; only the raster has to be whole.
 * It never goes below one texel per 16px-grid pixel: a Pokemon-MD glyph under
 * 16 device px is broken whatever else is true, so on a very low-density
 * screen the label grows in world px instead.
 *
 * #302 left `renderScale` out on the grounds that the backing store was a
 * fixed 1920×1080 — true then, and exactly why the text still reached the
 * screen resampled (see `device-pixel-canvas.ts`). The canvas now has one
 * pixel per device pixel, so the device term is back, measured instead of
 * guessed from `devicePixelRatio`.
 */
export function worldTextRaster(
    zoom: number,
    requestedSizeWorldPx: number,
    renderScale: RenderScale = UNIT_RENDER_SCALE,
): WorldTextRaster {
    const densityX = zoom * renderScale.x;
    const resolution = Math.max(1, Math.round((densityX * requestedSizeWorldPx) / RASTER_GRID_PX));
    const scale = resolution / densityX;
    const scaleY = resolution / (zoom * renderScale.y);
    return { resolution, scale, scaleY, sizeWorldPx: RASTER_GRID_PX * scale };
}

/**
 * Device pixels per text texel for a raster drawn under `zoom` on a canvas at
 * `renderScale`: `scale × zoom × renderScale / resolution`, per axis.
 * `worldTextRaster` exists to make both exactly 1 — one texel on one pixel of
 * the screen — and the speech bubble's metrics report it so a probe can
 * assert it rather than re-derive it.
 */
export function textureScreenScale(
    raster: WorldTextRaster,
    zoom: number,
    renderScale: RenderScale = UNIT_RENDER_SCALE,
): number {
    return (raster.scale * zoom * renderScale.x) / raster.resolution;
}

/** `textureScreenScale` on the y axis. */
export function textureScreenScaleY(
    raster: WorldTextRaster,
    zoom: number,
    renderScale: RenderScale = UNIT_RENDER_SCALE,
): number {
    return (raster.scaleY * zoom * renderScale.y) / raster.resolution;
}

/** The game a scene (or a spec's scene double) belongs to, if any. */
export function gameOf(scene: Phaser.Scene): unknown {
    const s = scene as unknown as { game?: unknown; sys?: { game?: unknown } };
    return s.game ?? s.sys?.game;
}

interface GameEventsLike {
    events?: {
        on(event: string, fn: (...args: unknown[]) => void): unknown;
        off(event: string, fn: (...args: unknown[]) => void): unknown;
    };
}

/**
 * Decides the world-px size a label is rastered at, from the size its scene
 * asked for, the zoom it is drawn under and its game's render scale. A label
 * with none is drawn at the size asked for; `screen-text-size.ts`'s
 * `makeWorldTextReadable` installs the one that holds it to an on-screen
 * floor.
 */
export type WorldTextSizer = (
    requestedWorldPx: number,
    zoom: number,
    renderScale: RenderScale,
    game: unknown,
) => number;

/**
 * Emitted on a world label whenever its raster SIZE moved (not merely its
 * density), with the label: whatever is laid out around it — the next line
 * of a sign, a wrap width — re-measures off `displayHeight` then.
 */
export const WORLD_TEXT_RESIZED = 'pmd-world-text-resized';

/** What a world label was asked for, and the raster it is drawn at now. */
interface WorldTextState {
    zoom: number;
    /** The size the scene asked for; a sizer may draw it bigger. */
    sizeWorldPx: number;
    raster: WorldTextRaster;
    game: unknown;
    sizer?: WorldTextSizer;
}

/**
 * Every label `addWorldText` made — what the R22 probe measures, and how it
 * tells a label at rest (its scale IS the raster scale) from one a caller is
 * pulsing or popping in.
 */
const worldTextStates = new WeakMap<object, WorldTextState>();

export function isWorldText(object: unknown): boolean {
    return !!object && typeof object === 'object' && worldTextStates.has(object);
}

/** The raster a world label is drawn at right now; null for any other object. */
export function worldTextRasterOf(object: unknown): WorldTextRaster | null {
    if (!object || typeof object !== 'object') return null;
    return worldTextStates.get(object)?.raster ?? null;
}

/**
 * A caller that re-rasters its own label (the speech bubble follows the LIVE
 * camera zoom) records what it applied, so the render-scale follower below
 * re-rasters from the same zoom and size rather than the creation-time ones.
 */
export function noteWorldTextRaster(
    label: Phaser.GameObjects.Text,
    zoom: number,
    sizeWorldPx: number,
    raster: WorldTextRaster,
): void {
    const state = worldTextStates.get(label);
    if (!state) return;
    state.zoom = zoom;
    state.sizeWorldPx = sizeWorldPx;
    state.raster = raster;
}

/**
 * Keep a world label 1:1 with the screen when the canvas's render scale moves
 * (a window resize, a browser zoom, a drag to another monitor): re-raster at
 * the new density and rescale, preserving any multiplier the caller applied
 * on top of the raster scale.
 */
function followRenderScale(label: Phaser.GameObjects.Text, state: WorldTextState): void {
    worldTextStates.set(label, state);
    const events = (state.game as GameEventsLike | undefined)?.events;
    if (!events || typeof label.once !== 'function') return;
    const onScale = (...args: unknown[]): void => {
        if (!label.active) return;
        applyWorldTextRaster(label, state, args[0] as RenderScale);
    };
    events.on(RENDER_SCALE_CHANGED, onScale);
    label.once('destroy', () => events.off(RENDER_SCALE_CHANGED, onScale));
}

/** Re-raster at a new base world zoom, preserving an authored pulse/scale. */
export function refreshWorldTextZoom(label: Phaser.GameObjects.Text, zoom: number, game: unknown): void {
    const state = worldTextStates.get(label);
    if (!state || !label.active || state.zoom === zoom) return;
    state.zoom = zoom;
    applyWorldTextRaster(label, state, renderScaleOf(game));
}

/**
 * Size a world label by `sizer` from now on (and re-raster it at once). The
 * sizer is asked again on every render-scale change and base-zoom change,
 * and by `refreshWorldText` for anything else it reads.
 */
export function setWorldTextSizer(label: Phaser.GameObjects.Text, sizer: WorldTextSizer | undefined): void {
    const state = worldTextStates.get(label);
    if (!state) return;
    state.sizer = sizer;
    applyWorldTextRaster(label, state, renderScaleOf(state.game));
}

/** Ask a world label's sizer again — something it reads moved that no event here sees. */
export function refreshWorldText(label: Phaser.GameObjects.Text): void {
    const state = worldTextStates.get(label);
    if (!state || !label.active) return;
    applyWorldTextRaster(label, state, renderScaleOf(state.game));
}

/** The game a world label was made in (its scene's), or undefined for any other object. */
export function worldTextGameOf(object: unknown): unknown {
    if (!object || typeof object !== 'object') return undefined;
    return worldTextStates.get(object)?.game;
}

/** The world-px size a label's raster draws at now, or null for any other object. */
export function worldTextSizeOf(object: unknown): number | null {
    return worldTextRasterOf(object)?.sizeWorldPx ?? null;
}

/** The size the scene asked a world label for, before any sizer; null for any other object. */
export function requestedWorldTextSizeOf(object: unknown): number | null {
    if (!object || typeof object !== 'object') return null;
    return worldTextStates.get(object)?.sizeWorldPx ?? null;
}

function applyWorldTextRaster(label: Phaser.GameObjects.Text, state: WorldTextState, scale: RenderScale): void {
    const size = state.sizer ? state.sizer(state.sizeWorldPx, state.zoom, scale, state.game) : state.sizeWorldPx;
    const next = worldTextRaster(state.zoom, size, scale);
    const now = state.raster;
    // Nothing moved (a resize that kept the density, a readable label whose
    // floor did not bind): leave the label, and whatever scale a caller put
    // on it, alone.
    if (next.resolution === now.resolution && next.scale === now.scale && next.scaleY === now.scaleY) return;
    const kx = label.scaleX / state.raster.scale;
    const ky = label.scaleY / state.raster.scaleY;
    if (label.style.resolution !== next.resolution) label.setResolution(next.resolution);
    label.setScale(next.scale * kx, next.scaleY * ky);
    const resized = Math.abs(next.sizeWorldPx - state.raster.sizeWorldPx) > 1e-9;
    state.raster = next;
    if (resized && typeof label.emit === 'function') label.emit(WORLD_TEXT_RESIZED, label);
}

/**
 * Crisp world-space text at a fixed camera zoom — the one world-label factory
 * (the hub's `addHubText` and the plot's `addPlotText` were literal twins, and
 * `district-plumbing.ts` re-exports this under the name they were merged to).
 *
 * It lives here rather than beside the district plumbing because the chat
 * speech bubble needs the same rule and `shared/` may not import `core/`.
 */
export function addWorldText(
    scene: Phaser.Scene,
    zoom: number,
    x: number,
    y: number,
    text: string,
    sizeWorldPx: number,
    overrides: Phaser.Types.GameObjects.Text.TextStyle = {},
): Phaser.GameObjects.Text {
    const game = gameOf(scene);
    const raster = worldTextRaster(zoom, sizeWorldPx, renderScaleOf(game));
    const label = addCrispText(scene, x, y, text, {
        fontSize: `${RASTER_GRID_PX}px`,
        resolution: raster.resolution,
        stroke: '#1d1f3e',
        strokeThickness: 3,
        ...overrides,
    }).setScale(raster.scale, raster.scaleY);
    followRenderScale(label, { zoom, sizeWorldPx, raster, game });
    return label;
}

/**
 * Land a text quad's top-left corner on a whole device pixel whenever the
 * camera rounds at all (`roundPixels`), not only when the text is unscaled —
 * and move the rest of the quad WITH it, so its size is never rounded.
 *
 * Phaser 4 decides vertex rounding per object (`vertexRoundMode`), and its
 * default, `safeAuto`, rounds only a quad the camera neither scales nor
 * rotates — the right call for TILES, which are rounded one by one and would
 * part by a pixel at a fractional scale. World text is ALWAYS scaled (a dense
 * raster drawn at `1 / resolution`, under a zoomed camera), so the default
 * would never round it, and a 1:1 raster at a fractional device offset has
 * every texel straddling two pixels. A text quad is on its own, so rounding
 * it cannot open a seam. With the backing store on device pixels
 * (`device-pixel-canvas.ts`) the rounding is in device px, which is the case
 * that matters. Instance-level, so only world text is touched.
 *
 * The WHETHER is Phaser's own: `vertexRoundMode = 'fullAuto'` (round whenever
 * the camera rounds). The HOW is not. Phaser 4 rounds all four vertices on
 * their own, which is exact for a label at its raster zoom (a whole number of
 * device px wide) but lets a label drawn at any other zoom — the square at
 * zoom 2, a pinch — come out a pixel wider or narrower than its texels
 * (0.4943 texel/device px where 0.5 was asked; the P4-1 `square-z2` frame).
 * Phaser 3's `TransformMatrix#setQuad` rounded the top-left corner and
 * shifted the other three by the same amount, and that is what the
 * Transformer below does: Phaser's `TransformerImage` computes the quad
 * unrounded, then the corner is snapped and the size kept.
 *
 * (Phaser 3 took the decision off `camera.renderRoundPixels`, which this
 * used to force on per draw by wrapping `renderWebGL`. Phaser 4 snapshots
 * `renderWebGL` into the object's render steps at construction, so a wrap on
 * the instance would never run.)
 */
export const WORLD_TEXT_VERTEX_ROUND_MODE = 'fullAuto';

/** The slice of a Phaser 4 Transformer render node a Submitter drives. */
interface TransformerNode {
    name: string;
    readonly quad: Float32Array | number[];
    run(drawingContext: { camera: unknown }, gameObject: RoundingObject, ...rest: unknown[]): void;
}

interface RoundingObject {
    vertexRoundMode: string;
    willRoundVertices(camera: unknown, onlyTranslated: boolean): boolean;
}

/** One corner-snapping Transformer per render-node manager (i.e. per game). */
const cornerSnappers = new WeakMap<object, TransformerNode>();

function cornerSnappingTransformer(manager: { getNode(name: string): unknown }): TransformerNode | null {
    const known = cornerSnappers.get(manager);
    if (known) return known;
    const base = manager.getNode('TransformerImage') as TransformerNode | null;
    if (!base || typeof base.run !== 'function') return null;
    const node: TransformerNode = {
        name: 'PmdWorldTextTransformer',
        get quad() {
            return base.quad;
        },
        run(drawingContext, gameObject, ...rest) {
            const mode = gameObject.vertexRoundMode;
            gameObject.vertexRoundMode = 'off';
            try {
                base.run(drawingContext, gameObject, ...rest);
            } finally {
                gameObject.vertexRoundMode = mode;
            }
            if (!gameObject.willRoundVertices(drawingContext.camera, false)) return;
            const q = base.quad;
            const dx = Math.round(q[0]) - q[0];
            const dy = Math.round(q[1]) - q[1];
            for (let i = 0; i < 8; i += 2) {
                q[i] += dx;
                q[i + 1] += dy;
            }
        },
    };
    cornerSnappers.set(manager, node);
    return node;
}

/** `vertexRoundMode` and the corner-snapping Transformer, on one label. */
function snapTextToDevicePixels(scene: Phaser.Scene, label: Phaser.GameObjects.Text): void {
    // A plain write, not `setVertexRoundMode`: spec doubles need no method.
    label.vertexRoundMode = WORLD_TEXT_VERTEX_ROUND_MODE;
    const manager = (scene.sys?.renderer as { renderNodes?: { getNode(name: string): unknown } } | undefined)
        ?.renderNodes;
    const node = manager && cornerSnappingTransformer(manager);
    if (node && typeof label.setRenderNodeRole === 'function') {
        label.setRenderNodeRole('Transformer', node as unknown as Phaser.Renderer.WebGL.RenderNodes.RenderNode);
    }
}

export function addCrispText(
    scene: Phaser.Scene,
    x: number,
    y: number,
    text: string,
    style: Phaser.Types.GameObjects.Text.TextStyle,
): Phaser.GameObjects.Text {
    const label = scene.add.text(x, y, text, {
        fontFamily: '"Pokemon-MD", sans-serif',
        resolution: Math.ceil(MAX_CAMERA_ZOOM * Math.max(1, window.devicePixelRatio || 1)),
        // Measure the actual string, not Phaser's '|MÉqgy' probe (empty
        // text keeps the probe — zero-height metrics would clip later text)
        ...(text ? { testString: text } : {}),
        ...style,
    });
    // Crispness here comes entirely from `resolution` — the glyph is
    // rasterised dense enough that, magnified by camera zoom, it lands ~1:1
    // on-screen with no upscaling to smear. We deliberately do NOT force
    // LINEAR: the game runs `antialias: false`/`pixelArt: true`, so Phaser's
    // canvasToTexture hard-codes NEAREST for every Text raster regardless of
    // the source scaleMode (setFilter would be a silent no-op) — and NEAREST
    // on a resolution-matched raster is precisely the pixel-crisp look we want.
    snapTextToDevicePixels(scene, label);

    // Keep metrics honest across text changes (e.g. the hub interact prompt)
    const baseSetText = label.setText.bind(label);
    label.setText = (value: string | string[]): Phaser.GameObjects.Text => {
        const str = Array.isArray(value) ? value.join('\n') : String(value ?? '');
        if (str === label.text) return label;
        baseSetText(value);
        if (str) {
            label.style.testString = str;
            label.style.update(true);
        }
        return label;
    };

    // A pending font load means we measured the fallback font — re-measure
    // (and re-rasterise) once the real face is available
    if (typeof document !== 'undefined' && document.fonts?.status === 'loading') {
        void document.fonts.ready.then(() => {
            if (label.active) label.style.update(true);
        });
    }

    return label;
}
