import type Phaser from 'phaser';
import { isWorldText, worldTextRasterOf } from './canvas-text';
import { renderScaleOf, subPixelOffset } from './device-pixel-canvas';
import type { RenderScale } from './device-pixel-canvas';

/**
 * The R22 probe (`__pmdTestApi.worldTextPixelGrid()`): for every world label
 * and bubble text the active scene is drawing, the two numbers that decide
 * whether it reaches the screen crisp — read off the quad Phaser actually
 * handed the GPU on the next frame, not re-derived from the model.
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

/** Phaser's MultiPipeline keeps the last text quad in `_tempMatrix3.quad`. */
interface QuadPipeline {
    _tempMatrix3?: { quad: ArrayLike<number> };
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
        const own = Object.prototype.hasOwnProperty.call(text, 'renderWebGL');
        const base = (text as unknown as { renderWebGL: (...a: unknown[]) => unknown }).renderWebGL;
        (text as unknown as { renderWebGL: (...a: unknown[]) => unknown }).renderWebGL = function (
            this: unknown,
            ...args: unknown[]
        ) {
            const result = base.apply(this, args);
            const quad = (text.pipeline as unknown as QuadPipeline)?._tempMatrix3?.quad;
            if (quad) drawn.set(text, Array.from(quad));
            return result;
        };
        restore.push(() => {
            if (own) (text as unknown as { renderWebGL: unknown }).renderWebGL = base;
            else delete (text as unknown as { renderWebGL?: unknown }).renderWebGL;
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
