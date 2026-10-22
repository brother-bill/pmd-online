import type Phaser from 'phaser';
import { BALANCE } from '../../config/balance.config';
import { isWorldText, requestedWorldTextSizeOf, worldTextRasterOf } from './canvas-text';
import { renderScaleOf, subPixelOffset } from './device-pixel-canvas';
import type { RenderScale } from './device-pixel-canvas';
import { canvasTextScaleOf, cssPxPerGamePx, isReadableWorldText } from './screen-text-size';

/**
 * The R22 probe (`__pmdTestApi.worldTextPixelGrid()`): for every world label
 * and bubble text the active scene is drawing, the two numbers that decide
 * whether it reaches the screen crisp — read off the quad Phaser actually
 * handed the GPU on the next frame (its `Transformer` render node's output,
 * after vertex rounding), not re-derived from the model.
 *
 * - `texelToDevice` — device px per text texel. Exactly 1, or NEAREST is
 *   doubling some texel columns and dropping others.
 * - `offset` — the quad corner's distance from a whole device pixel, in
 *   [0, 0.5]. 0, or every texel straddles two pixels.
 *
 * Device px per backing-store px comes from the canvas's
 * `device-pixel-content-box` (the snapped box the browser paints the canvas
 * into), so the probe is honest about the browser's own stretch — the thing
 * #302 could not see.
 */
export interface WorldTextGrid {
    text: string;
    resolution: number;
    /**
     * Drawn at its raster scale — not mid pop-in, not pulsed by a caller, not
     * inside a scaled container. Only a resting label is held to 1 and 0; the
     * others are resampled on purpose for as long as they move.
     */
    resting: boolean;
    texelToDeviceX: number;
    texelToDeviceY: number;
    offsetX: number;
    offsetY: number;
}

export interface WorldTextGridReport {
    dpr: number;
    /** The canvas's device box and its backing store. */
    device: { width: number; height: number };
    backing: { width: number; height: number };
    renderScale: RenderScale;
    texts: WorldTextGrid[];
}

/**
 * The render-node slice the probe reads. A Text's `Transformer` node (Phaser
 * 4's `TransformerImage`, shared by every image-like object) keeps the quad
 * it last computed — rounded, in the drawing context's px — in `quad`, and a
 * Text draws through it synchronously from its last render step.
 */
interface TransformerLike {
    quad?: ArrayLike<number>;
}
interface RenderStepsLike {
    _renderSteps?: ((...args: unknown[]) => unknown)[];
    customRenderNodes?: { Transformer?: TransformerLike };
    defaultRenderNodes?: { Transformer?: TransformerLike };
}

function worldTexts(list: readonly Phaser.GameObjects.GameObject[]): Phaser.GameObjects.Text[] {
    const out: Phaser.GameObjects.Text[] = [];
    for (const child of list) {
        const container = child as Phaser.GameObjects.Container;
        if (Array.isArray(container.list)) out.push(...worldTexts(container.list));
        else if (isWorldText(child)) out.push(child as Phaser.GameObjects.Text);
    }
    return out;
}

/** The text's own scale times every parent container's, per axis. */
function worldScale(text: Phaser.GameObjects.Text): { x: number; y: number } {
    let x = text.scaleX;
    let y = text.scaleY;
    for (let parent = text.parentContainer; parent; parent = parent.parentContainer) {
        x *= parent.scaleX;
        y *= parent.scaleY;
    }
    return { x, y };
}

function deviceBox(canvas: HTMLCanvasElement): Promise<{ width: number; height: number }> {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const fallback = { width: Math.round(rect.width * dpr), height: Math.round(rect.height * dpr) };
    if (typeof ResizeObserver === 'undefined') return Promise.resolve(fallback);
    return new Promise(resolve => {
        const observer = new ResizeObserver(entries => {
            observer.disconnect();
            const box = entries[0]?.devicePixelContentBoxSize?.[0];
            resolve(box ? { width: box.inlineSize, height: box.blockSize } : fallback);
        });
        try {
            observer.observe(canvas, { box: 'device-pixel-content-box' });
        } catch {
            observer.disconnect();
            resolve(fallback);
        }
    });
}

export async function probeWorldTextGrid(scene: Phaser.Scene): Promise<WorldTextGridReport> {
    const game = scene.game;
    const canvas = game.canvas;
    const texts = worldTexts(scene.children.list).filter(t => t.visible && t.text);
    const drawn = new Map<Phaser.GameObjects.Text, number[]>();
    const restore: (() => void)[] = [];
    for (const text of texts) {
        // Phaser 4 copies `renderWebGL` into `_renderSteps` at construction
        // (filters prepend their own step), so the draw is the LAST step —
        // wrapping the instance's `renderWebGL` would never run.
        const own = text as unknown as RenderStepsLike;
        const steps = own._renderSteps;
        if (!steps?.length) continue;
        const base = steps[steps.length - 1];
        const probe = function (this: unknown, ...args: unknown[]): unknown {
            const result = base.apply(this, args);
            const transformer = own.customRenderNodes?.Transformer ?? own.defaultRenderNodes?.Transformer;
            if (transformer?.quad) drawn.set(text, Array.from(transformer.quad));
            return result;
        };
        steps[steps.length - 1] = probe;
        restore.push(() => {
            const at = steps.indexOf(probe);
            if (at >= 0) steps[at] = base;
        });
    }
    await new Promise<void>(resolve => game.events.once('postrender', () => resolve()));
    restore.forEach(undo => undo());

    const device = await deviceBox(canvas);
    const perBackingX = device.width / canvas.width;
    const perBackingY = device.height / canvas.height;
    const grids: WorldTextGrid[] = [];
    for (const [text, q] of drawn) {
        const frameW = text.frame.width;
        const frameH = text.frame.height;
        const raster = worldTextRasterOf(text);
        const scale = worldScale(text);
        grids.push({
            text: text.text,
            resolution: text.style.resolution,
            resting:
                !!raster &&
                Math.abs(scale.x - raster.scale) < 1e-9 &&
                Math.abs(scale.y - raster.scaleY) < 1e-9,
            texelToDeviceX: ((q[6] - q[0]) / frameW) * perBackingX,
            texelToDeviceY: ((q[3] - q[1]) / frameH) * perBackingY,
            offsetX: subPixelOffset(q[0] * perBackingX),
            offsetY: subPixelOffset(q[1] * perBackingY),
        });
    }
    return {
        dpr: window.devicePixelRatio || 1,
        device,
        backing: { width: canvas.width, height: canvas.height },
        renderScale: renderScaleOf(game),
        texts: grids,
    };
}

/**
 * The readable-text probe (`__pmdTestApi.worldTextSizes()`): every world
 * label the active scene holds, with the height its glyph box reaches the
 * screen at in CSS px — raster size × the label's own scale over its raster
 * scale × camera zoom × canvas CSS px per game px — and whether it is held to
 * the readable floor (`makeWorldTextReadable`).
 *
 * Hidden and empty labels are listed too: a walk-up prompt is rastered for
 * its size whether or not anything is in reach, so a probe can hold it to the
 * floor without walking to an NPC first.
 */
export interface WorldTextSize {
    text: string;
    visible: boolean;
    readable: boolean;
    /** The size the scene asked for, world px. */
    requestedWorldPx: number;
    /** The glyph box's on-screen height, CSS px; null when the canvas cannot be measured. */
    cssPx: number | null;
}

export interface WorldTextSizeReport {
    scene: string;
    zoom: number;
    cssPxPerGamePx: number | null;
    /** `BALANCE.canvasTextMinCssPx` × the player's text size: what a readable label must reach. */
    minCssPx: number;
    texts: WorldTextSize[];
}

export function probeWorldTextSizes(scene: Phaser.Scene): WorldTextSizeReport {
    const game = scene.game;
    const zoom = scene.cameras?.main?.zoom ?? 1;
    const css = cssPxPerGamePx(game);
    const texts: WorldTextSize[] = [];
    for (const text of worldTexts(scene.children.list)) {
        const raster = worldTextRasterOf(text);
        const requested = requestedWorldTextSizeOf(text);
        if (!raster || requested === null) continue;
        const own = worldScale(text).y / raster.scaleY;
        texts.push({
            text: text.text,
            visible: text.visible,
            readable: isReadableWorldText(text),
            requestedWorldPx: requested,
            cssPx: css === null ? null : raster.sizeWorldPx * own * zoom * css,
        });
    }
    return {
        scene: scene.scene.key,
        zoom,
        cssPxPerGamePx: css,
        minCssPx: BALANCE.canvasTextMinCssPx * canvasTextScaleOf(game),
        texts,
    };
}
