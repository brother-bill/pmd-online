import { afterEach, describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { createSpeechBubble } from './speech-bubble';
import { clearanceBoxes, hudClearanceCount } from './hud-clearance';
import { snapToScreenPixel } from '../rendering/camera-pixel-grid';
import { addWorldText, worldTextRasterOf } from './canvas-text';
import { PMD_INFO } from '../../config/ui-colours.config';
import {
    RENDER_SCALE_CHANGED,
    installDevicePixelCanvas,
    renderScaleOf,
    subPixelOffset,
} from './device-pixel-canvas';
import { setCanvasTextScale } from './screen-text-size';
import { BALANCE } from '../../config/balance.config';
import { clearInkCache } from './ink-bounds';
import { EMOTE_PORTRAIT_SOURCE_PX, emotePortraitIcon } from '../../../features/multiplayer/lib/emote/emote-portrait';

/**
 * The bubble's geometry and raster, against a scene double (W7a).
 *
 * The owner's 2026-09-15 report was "the chat bubbles I am seeing are a little
 * blurry", and three separate things were smearing it — the raster density,
 * half-pixel frame geometry, and fractional anchor positions. `canvas-text.spec`
 * owns the first; this file owns the other two and the metrics readout the
 * Playwright probe measures the live square through.
 *
 * Deliberately a stub scene rather than the shared phaser mock: nothing here
 * needs a renderer, and `chat-bubbles.spec.ts` sets the precedent.
 */

interface DrawCall {
    op: string;
    args: number[];
}

function stubScene(
    options: {
        textures?: string[];
        camera?: {
            zoom: number;
            roundPixels: boolean;
            worldView?: { x: number; width: number };
        };
        game?: unknown;
        /** Unscaled Text height for a given string — how a wrap to N lines looks. */
        textHeight?: (value: string) => number;
        /** Unscaled Text width for a given string. */
        textWidth?: (value: string) => number;
        /**
         * The rows the Text's raster inks, in its unscaled px — a raster the
         * bubble can read (`ink-bounds.ts`). Omitted: no raster, the font box.
         */
        ink?: (value: string) => { top: number; bottom: number };
    } = {},
) {
    const draws: DrawCall[] = [];
    const tweens: Record<string, unknown>[] = [];
    const record = (op: string) => (...args: number[]) => void draws.push({ op, args });
    const graphics = {
        clear: () => void draws.splice(0, draws.length),
        fillStyle: record('fillStyle'),
        fillRect: record('fillRect'),
        lineStyle: record('lineStyle'),
        fillRoundedRect: record('fillRoundedRect'),
        strokeRoundedRect: record('strokeRoundedRect'),
        fillTriangle: record('fillTriangle'),
        lineBetween: record('lineBetween'),
    };
    const container = {
        x: 0,
        y: 0,
        children: [] as unknown[],
        destroyed: false,
        scale: 1,
        setDepth: vi.fn(() => container),
        setScale: vi.fn((value: number) => {
            container.scale = value;
            return container;
        }),
        setPosition(x: number, y: number) {
            container.x = x;
            container.y = y;
            return container;
        },
        destroy: vi.fn(() => void (container.destroyed = true)),
        /** What the bubble asked to hear when its container is destroyed. */
        destroyListeners: [] as (() => void)[],
        once: vi.fn((event: string, fn: () => void) => {
            if (event === 'destroy') container.destroyListeners.push(fn);
            return container;
        }),
    };
    const nineSlices: Record<string, number>[] = [];

    /**
     * A Text double with ODD unscaled metrics on purpose: 33 x 19 is what
     * makes a half-pixel box width and a half-pixel box height possible, and
     * those are exactly the defects this file exists to catch.
     */
    const makeText = () => {
        const text = {
            width: 33,
            height: 19,
            x: 0,
            y: 0,
            scale: 1,
            scaleX: 1,
            scaleY: 1,
            active: true,
            style: { testString: '', update: vi.fn(), resolution: 0 },
            setScale(value: number, y: number = value) {
                text.scale = value;
                text.scaleX = value;
                text.scaleY = y;
                return text;
            },
            once: vi.fn(),
            /**
             * A world label's draw on Phaser 4.2, reduced to the corner that
             * decides the offset: the camera's combined matrix times the
             * quad's world corners (`TransformerImage`), then — when
             * `willRoundVertices` says so, per object by `vertexRoundMode` —
             * the top-left corner is rounded and the quad moved with it, size
             * kept (`addCrispText`'s corner-snapping Transformer). `world` is
             * set by the test.
             */
            world: { left: 0, top: 0 },
            vertexRoundMode: 'safeAuto',
            drawn: null as null | { left: number; top: number; width: number; height: number },
            draw(camera: { matrixCombined: { matrix: ArrayLike<number> }; roundPixels: boolean }) {
                const [a, , , d, e, f] = Array.from(camera.matrixCombined.matrix);
                const onlyTranslate = a === 1 && d === 1;
                const rounds =
                    text.vertexRoundMode === 'full' ||
                    (text.vertexRoundMode === 'fullAuto' && camera.roundPixels) ||
                    (text.vertexRoundMode === 'safe' && onlyTranslate) ||
                    (text.vertexRoundMode === 'safeAuto' && onlyTranslate && camera.roundPixels);
                const round = (v: number) => (rounds ? Math.round(v) : v);
                text.drawn = {
                    left: round(a * text.world.left + e),
                    top: round(d * text.world.top + f),
                    width: a * text.width * text.scaleX,
                    height: d * text.height * text.scaleY,
                };
            },
            setResolution: vi.fn((value: number) => {
                text.style.resolution = value;
                return text;
            }),
            setWordWrapWidth: vi.fn(() => text),
            setOrigin: vi.fn(() => text),
            setPosition(x: number, y: number) {
                text.x = x;
                text.y = y;
                return text;
            },
            setText: (value: string) => value,
        };
        return text;
    };

    const created: { style: Record<string, unknown>; text: ReturnType<typeof makeText> }[] = [];
    const textureKeys = new Set(options.textures ?? []);
    /** Every image the bubble added (a portrait icon), with its drawn size. */
    const images: { key: string; displayWidth: number; displayHeight: number }[] = [];
    const scene = {
        add: {
            image: (_x: number, _y: number, key: string) => {
                const image = {
                    key,
                    displayWidth: 0,
                    displayHeight: 0,
                    setOrigin: () => image,
                    setPosition: () => image,
                    setDisplaySize(width: number, height: number) {
                        image.displayWidth = width;
                        image.displayHeight = height;
                        return image;
                    },
                };
                images.push(image);
                return image;
            },
            text: (_x: number, _y: number, value: string, style: Record<string, unknown>) => {
                const text = makeText();
                if (options.textHeight) text.height = options.textHeight(value);
                if (options.textWidth) text.width = options.textWidth(value);
                text.style.resolution = style['resolution'] as number;
                if (options.ink) {
                    const ink = options.ink(value);
                    // One texel column, `height × resolution` rows, alpha on the inked ones.
                    Object.assign(text, {
                        text: value,
                        get canvas() {
                            const res = text.style.resolution || 1;
                            const rows = Math.round(text.height * res);
                            const data = new Uint8ClampedArray(rows * 4);
                            for (let y = Math.round(ink.top * res); y < Math.round(ink.bottom * res); y++) data[y * 4 + 3] = 255;
                            return { width: 1, height: rows, getContext: () => ({ getImageData: () => ({ data }) }) };
                        },
                    });
                }
                created.push({ style, text });
                return text;
            },
            graphics: () => graphics,
            container: (_x: number, _y: number, children: unknown[]) => {
                container.children = children;
                return container;
            },
            nineslice: (
                _x: number,
                y: number,
                key: string,
                _frame: unknown,
                width: number,
                height: number,
                left: number,
            ) => {
                const slice = { y, key, width, height, left, setOrigin: vi.fn(() => slice) };
                nineSlices.push(slice as unknown as Record<string, number>);
                return slice;
            },
        },
        textures: { exists: (key: string) => textureKeys.has(key) },
        ...(options.camera ? { cameras: { main: options.camera } } : {}),
        ...(options.game ? { game: options.game } : {}),
        tweens: { add: (config: Record<string, unknown>) => void tweens.push(config) },
    };

    return { scene: scene as unknown as Phaser.Scene, draws, tweens, container, created, nineSlices, images };
}


describe('createSpeechBubble — crisp by construction (doc 23 §3)', () => {
    it('rasterises at the camera zoom and reports one texel per canvas pixel', () => {
        for (const zoom of [3, 4, 5]) {
            const { scene, created } = stubScene();
            const bubble = createSpeechBubble(scene, 'hello', {
                zoom,
                textSizeWorldPx: 8,
                reducedMotion: true,
            });
            const metrics = bubble.metrics();

            // THE crispness rule. Anything else and NEAREST is either
            // dropping texel rows or stretching them.
            expect(metrics.rasterGlyphPx, `zoom ${zoom}`).toBeCloseTo(
                metrics.canvasGlyphPx,
                9,
            );
            expect(metrics.zoom).toBe(zoom);
            expect(Number.isInteger(metrics.resolution)).toBe(true);
            // ...and the Text was actually created on the 16px grid at that
            // density, not at some size the font cannot shape.
            expect(created[0].style['fontSize']).toBe('16px');
            expect(created[0].style['resolution']).toBe(metrics.resolution);
        }
    });

    it('drops the world-label stroke — 3 texels of halo read as fuzz', () => {
        const { scene, created } = stubScene();
        createSpeechBubble(scene, 'hello', { zoom: 4, textSizeWorldPx: 8, reducedMotion: true });
        expect(created[0].style['strokeThickness']).toBe(0);
        expect(created[0].style['color']).toBe('#1d1f3e');
    });

    it('draws every frame edge on a whole world pixel', () => {
        // The stub's text is 33 x 19 unscaled, so a naive `textW + 2 * 2.5`
        // box and a `-boxW / 2` centre both land on halves.
        const { scene, draws } = stubScene();
        const bubble = createSpeechBubble(scene, 'hello there', {
            zoom: 3,
            textSizeWorldPx: 8,
            reducedMotion: true,
        });
        const { boxW, boxH } = bubble.metrics();

        expect(Number.isInteger(boxW)).toBe(true);
        expect(Number.isInteger(boxH)).toBe(true);
        // Even, so the centred box's own left edge is whole too.
        expect(boxW % 2).toBe(0);

        const rectangles = draws.filter(d => d.op === 'fillRect');
        expect(rectangles.length).toBeGreaterThan(0);
        expect(rectangles.flatMap(d => d.args).every(Number.isInteger)).toBe(true);
    });

    it('rasterises enclosed light corners and an open body-to-tail join', () => {
        for (const zoom of [3, 4, 5]) {
            for (const lines of [1, 3]) {
                const { scene, draws } = stubScene({ textHeight: () => 19 * lines });
                const bubble = createSpeechBubble(scene, 'hello', {
                    zoom, textSizeWorldPx: 8, reducedMotion: true,
                });
                const { boxW, boxH } = bubble.metrics();
                const pixels = new Map<string, number>();
                let colour = 0;
                // Rasterise the actual Graphics commands into world pixels.
                // Unsupported drawing fails rather than silently omitting a
                // new stroke or curve from the image under test.
                for (const { op, args } of draws) {
                    if (op === 'fillStyle') colour = args[0];
                    else if (op === 'fillRect') {
                        const [left, top, width, height] = args;
                        for (let y = top; y < top + height; y++) {
                            for (let x = left; x < left + width; x++) pixels.set(`${x},${y}`, colour);
                        }
                    } else expect(op).toBe('lineStyle');
                }
                const at = (x: number, y: number) => pixels.get(`${x},${y}`);
                const ink = 0x1d1f3e;
                const fill = 0xfffbef;
                // Every light pixel has four opaque neighbours: no pale
                // fringe can escape the outline, including all four corners.
                for (const [key, value] of pixels) {
                    if (value !== fill) continue;
                    const [x, y] = key.split(',').map(Number);
                    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
                        expect(at(x + dx, y + dy), `exposed fill at ${key}`).toBeDefined();
                    }
                }
                for (const side of [-1, 1]) {
                    for (const bottom of [false, true]) {
                        const x = side === -1 ? -boxW / 2 : boxW / 2 - 1;
                        const y = bottom ? -5 : -4 - boxH;
                        const dy = bottom ? -1 : 1;
                        expect(at(x, y)).toBeUndefined();
                        expect(at(x - side, y)).toBeUndefined();
                        expect(at(x - 2 * side, y)).toBe(ink);
                        expect(at(x - side, y + dy)).toBe(ink);
                        expect(at(x, y + 2 * dy)).toBe(ink);
                        expect(at(x - 2 * side, y + 2 * dy)).toBe(fill);
                    }
                }
                // Both sides of the old horizontal seam are fill, while
                // the bottom border resumes to either side of the opening.
                for (const y of [-6, -5, -4, -3]) {
                    expect(at(-1, y)).toBe(fill);
                    expect(at(0, y)).toBe(fill);
                }
                expect(at(-4, -5)).toBe(ink);
                expect(at(3, -5)).toBe(ink);
                expect(at(-1, -1)).toBe(ink);
                expect(at(0, -1)).toBe(ink);
            }
        }
    });

    it('takes the anchor as it is, where the renderer draws the sprite it follows', () => {
        const { scene, container } = stubScene();
        const bubble = createSpeechBubble(scene, 'hi', {
            zoom: 4,
            textSizeWorldPx: 8,
            reducedMotion: true,
        });
        // 63.7 used to ROUND to 64 while the sprite drew at 63 (Phaser 3
        // floored sprites): the 2026-09-23 shake. Phaser 4 floors nothing, so
        // a floor here would be that gap again, the other way round.
        bubble.setPosition(120.4, 63.7);
        expect([container.x, container.y]).toEqual([120.4, 63.7]);
        expect([bubble.metrics().x, bubble.metrics().y]).toEqual([120.4, 63.7]);
    });

    it('grows a multi-line message UP from the tail, never down over the speaker', () => {
        // One 16px-grid line is 19 texels here; the wrap makes three.
        const lineH = 19;
        const bubbleFor = (text: string) => {
            const stub = stubScene({ textHeight: value => lineH * value.split('\n').length });
            const bubble = createSpeechBubble(stub.scene, text, {
                zoom: 4,
                textSizeWorldPx: 8,
                reducedMotion: true,
            });
            bubble.setPosition(200, 120);
            const { boxH } = bubble.metrics();
            return { box: { top: -4 - boxH, bottom: -4 }, stub, bubble };
        };
        const one = bubbleFor('hi');
        const three = bubbleFor('one\ntwo\nthree');

        // The tail tip is the anchor either way, so the head it points at is
        // exactly as clear under a paragraph as under a word…
        expect([three.stub.container.x, three.stub.container.y]).toEqual([200, 120]);
        expect(three.box.bottom).toBe(one.box.bottom);
        expect(three.box.bottom).toBeLessThan(0);
        // …and the text is pinned by its bottom edge, just over the tail.
        expect(three.stub.created[0].text.y).toBe(one.stub.created[0].text.y);
        expect(three.stub.created[0].text.setOrigin).toHaveBeenCalledWith(0.5, 1);
        // The extra lines went upwards: the box is taller only at the top.
        expect(three.bubble.metrics().boxH).toBeGreaterThan(one.bubble.metrics().boxH);
        expect(three.box.top).toBe(one.box.top - (three.bubble.metrics().boxH - one.bubble.metrics().boxH));
        // …and extent() is everything it covers above the tail tip, which is
        // what an emote particle is placed clear of.
        expect(three.bubble.extent()).toEqual({
            width: three.bubble.metrics().boxW,
            height: -three.box.top,
        });
        expect(one.bubble.extent().height).toBe(-one.box.top);
    });

    it('stops moving once destroyed', () => {
        const { scene, container } = stubScene();
        const bubble = createSpeechBubble(scene, 'hi', {
            zoom: 4,
            textSizeWorldPx: 8,
            reducedMotion: true,
        });
        bubble.destroy();
        bubble.setPosition(10, 10);
        expect(bubble.destroyed).toBe(true);
        expect(container.destroy).toHaveBeenCalledTimes(1);
        expect([container.x, container.y]).toEqual([0, 0]);
        bubble.destroy(); // idempotent — a late timer must not double-destroy
        expect(container.destroy).toHaveBeenCalledTimes(1);
    });

    it('skips the pop tween under the reduced-motion opt-out', () => {
        const quiet = stubScene();
        createSpeechBubble(quiet.scene, 'hi', {
            zoom: 4,
            textSizeWorldPx: 8,
            reducedMotion: true,
        });
        expect(quiet.tweens).toHaveLength(0);

        const lively = stubScene();
        createSpeechBubble(lively.scene, 'hi', { zoom: 4, textSizeWorldPx: 8 });
        expect(lively.tweens).toHaveLength(1);
        expect(lively.tweens[0]['scale']).toBe(1);
    });

    it('ends the pop-in on an exact 1.0 scale', () => {
        const { scene, tweens, container } = stubScene();
        const bubble = createSpeechBubble(scene, 'hi', { zoom: 4, textSizeWorldPx: 8 });
        expect(container.scale).toBe(0.6);
        // Leave the tween's last frame a float away from 1, then complete it
        container.scale = 1.0000000000000002;
        (tweens[0]['onComplete'] as () => void)();
        expect(container.scale).toBe(1);
        expect(bubble.metrics().scale).toBe(1);
    });

    it('fills the box opaquely — a see-through fill is a second texture behind the text', () => {
        const { scene, draws } = stubScene();
        createSpeechBubble(scene, 'hi', { zoom: 4, textSizeWorldPx: 8, reducedMotion: true });
        const fill = draws.find(d => d.op === 'fillStyle')!;
        expect(fill.args[1]).toBe(1);
    });
});

/**
 * The 2026-09-23 report: "blurry and shakes while moving". What decides where
 * a thing lands on the canvas is Phaser 4.2's renderer, so it is modelled
 * here exactly as it behaves with `camera.roundPixels` on:
 *
 *   - a Sprite, a Text and a Container child are all drawn at the object's
 *     own world x — Phaser 4 floors none of them (Phaser 3's `batchSprite`
 *     did, and the bubble used to copy that floor);
 *   - the camera matrix is `translate(W/2) · zoom · translate(-W/2 - scroll)`;
 *   - the sprite lands on the device pixel its corner rounds to (NEAREST at
 *     an integer texel scale), and so does the bubble's text (its corner is
 *     rounded, `addCrispText`).
 *
 * and the two scroll grids this app actually runs are both covered: a
 * district's (continuous on Phaser 4) and the dungeon's screen-pixel snap
 * (`camera-pixel-grid.ts`).
 *
 * There is no UI-scale axis here: the magnification setting is DOM-only
 * (`--ui-magnification`, `ui-scale.config.ts`) and never reaches the Phaser
 * camera. The canvas-to-window FIT stretch used to be left out for the same
 * reason — "the browser's, applied after Phaser has drawn" — and that was the
 * hole R22 fell through: it is the next describe block's whole subject.
 */
describe('createSpeechBubble — glued to its sprite on whole screen pixels', () => {
    const WIDTH = 1920;
    const project = (worldX: number, scrollX: number, zoom: number) =>
        (worldX - scrollX - WIDTH / 2) * zoom + WIDTH / 2;
    const grids = {
        'district (continuous scroll)': (scroll: number) => scroll,
        'dungeon (screen-pixel scroll)': (scroll: number, zoom: number) =>
            snapToScreenPixel(scroll, zoom),
    };

    for (const zoom of [2, 3, 4, 5]) {
        for (const [grid, snapScroll] of Object.entries(grids)) {
            it(`zoom ${zoom}, ${grid}: texel scale 1, and the bubble moves with the sprite`, () => {
                const camera = { zoom, roundPixels: true };
                const { scene, container } = stubScene({ camera });
                const bubble = createSpeechBubble(scene, 'On my way!', {
                    zoom,
                    textSizeWorldPx: 8,
                    reducedMotion: true,
                });
                expect(bubble.metrics().screenScale).toBe(1);
                expect(container.scale).toBe(1);

                // A walk: sub-pixel steps under a lerping camera, the fraction
                // crossing every rounding boundary along the way.
                let scroll = -300;
                for (let step = 0; step < 200; step++) {
                    const spriteX = 500 + step * 0.617;
                    const spriteY = 300 + step * 0.371;
                    scroll = snapScroll(scroll + (spriteX - 960 - scroll) * 0.1, zoom);
                    bubble.setPosition(spriteX, spriteY - 26);

                    // Glued: the same device pixel as the sprite, every frame
                    const bubblePx = Math.round(project(container.x, scroll, zoom));
                    const spritePx = Math.round(project(spriteX, scroll, zoom));
                    expect(bubblePx, `step ${step}`).toBe(spritePx);
                    expect(container.y - spriteY).toBeCloseTo(-26, 9);
                }
            });
        }
    }

    it('re-rasters for a zoom that moved under it, instead of resampling', () => {
        const camera = { zoom: 5, roundPixels: true };
        const { scene, created, draws } = stubScene({ camera });
        const bubble = createSpeechBubble(scene, 'Wait up', {
            zoom: 5,
            textSizeWorldPx: 8,
            reducedMotion: true,
        });
        const text = created[0].text;
        expect(bubble.metrics().resolution).toBe(3);

        // Dungeon wheel: 5 → 3
        camera.zoom = 3;
        bubble.setPosition(40, 40);
        const metrics = bubble.metrics();
        expect(metrics.zoom).toBe(3);
        expect(metrics.resolution).toBe(2);
        expect(metrics.screenScale).toBe(1);
        expect(text.setResolution).toHaveBeenCalledWith(2);
        expect(text.scale).toBeCloseTo(2 / 3, 12);
        expect(text.setWordWrapWidth).toHaveBeenLastCalledWith(110 / (2 / 3));
        // The frame was re-measured and redrawn on the whole-pixel grid
        expect(Number.isInteger(metrics.boxW) && metrics.boxW % 2 === 0).toBe(true);
        expect(draws.some(d => d.op === 'fillRect')).toBe(true);

        // An unchanged zoom does not re-render the text canvas
        text.setResolution.mockClear();
        text.setWordWrapWidth.mockClear();
        bubble.setPosition(41, 40);
        expect(text.setResolution).not.toHaveBeenCalled();
        expect(text.setWordWrapWidth).not.toHaveBeenCalled();
    });
});

/**
 * doc 31 §7's frame, once the operator uploads one. Until then every bubble
 * takes the drawn path — which is why both branches are pinned: the fallback
 * is what ships today, and the nine-slice is what must not arrive fractional.
 */
describe('createSpeechBubble — the doc 31 §7 nine-patch seam', () => {
    it('draws its own frame while the texture is absent', () => {
        const { scene, draws, nineSlices } = stubScene();
        const bubble = createSpeechBubble(scene, 'hi', {
            zoom: 4,
            textSizeWorldPx: 8,
            reducedMotion: true,
            frame: { key: 'ui-menu-border', corner: 8 },
        });
        expect(nineSlices).toHaveLength(0);
        expect(draws.some(d => d.op === 'fillRect')).toBe(true);
        expect(bubble.metrics().nineSlice).toBe(false);
    });

    it('uses the frame once it is loaded, at a whole-pixel source scale', () => {
        const { scene, draws, nineSlices } = stubScene({ textures: ['ui-menu-border'] });
        const bubble = createSpeechBubble(scene, 'hi', {
            zoom: 4,
            textSizeWorldPx: 8,
            reducedMotion: true,
            // A fractional scale is the blur this whole file removes — it is
            // floored, never honoured.
            frame: { key: 'ui-menu-border', corner: 8, scale: 1.7 },
        });
        const { boxW, boxH } = bubble.metrics();

        expect(bubble.metrics().nineSlice).toBe(true);
        expect(nineSlices).toHaveLength(1);
        expect(nineSlices[0]['left']).toBe(8); // floor(1.7) === 1
        expect(nineSlices[0]['width']).toBe(Math.max(boxW, 16));
        expect(nineSlices[0]['height']).toBe(Math.max(boxH, 16));
        // The drawn box steps aside; the TAIL is still drawn either way, from
        // the one outline: its rows under the box and the mouth over them,
        // nothing of the box above that.
        const { unit } = bubble.metrics();
        const rects = draws.filter(d => d.op === 'fillRect');
        expect(draws.some(d => d.op === 'fillRoundedRect')).toBe(false);
        expect(rects.some(d => d.args[1] === -unit && d.args[3] === unit)).toBe(true);
        expect(rects.every(d => d.args[1] >= -5 * unit)).toBe(true);
    });

    it('draws its own frame on the Canvas renderer, where a NineSlice renders nothing', () => {
        const { scene, draws, nineSlices } = stubScene({ textures: ['ui-menu-border'] });
        Object.assign(scene, { sys: { game: { renderer: { type: 1 } } } });
        const bubble = createSpeechBubble(scene, 'hi', {
            zoom: 4,
            textSizeWorldPx: 8,
            reducedMotion: true,
            frame: { key: 'ui-menu-border', corner: 8 },
        });
        expect(nineSlices).toHaveLength(0);
        expect(bubble.metrics().nineSlice).toBe(false);
        expect(draws.some(d => d.op === 'fillRect')).toBe(true);
    });
});

/**
 * R22 — "the text and chat bubbles are blurry / pixelated / rough-edged and
 * grainy" on the deployed build, AFTER the blocks above were green.
 *
 * Those blocks prove one texel per pixel of the canvas's BACKING STORE. That
 * store was a fixed 1920×1080 which the browser stretched, nearest-neighbour,
 * onto the canvas's device box — so the number that reached the screen was
 * `screenScale × deviceW / 1920`: 0.67 on the probe's 1280×720 at DPR 1, 1.33
 * at DPR 2. Here the real `installDevicePixelCanvas` is driven against a
 * WebGL-renderer double, and the text is drawn through the camera pass it
 * patches, so what is asserted is the quad that reaches the GPU:
 *
 *   texel → device px = (quad width in backing px / texels) × (device box / backing)
 *   offset            = the quad corner's distance from a whole device px
 *
 * and both must be exactly 1 and 0, for a chat bubble and a name label, at
 * every DPR the probe runs, at DPR 2 (which the probe no longer boots a
 * browser for, so this row is its only guard) and on the portrait phone.
 */
describe('R22 — one texel per DEVICE pixel, on a device pixel, at every DPR', () => {
    interface Handler { fn: (...args: unknown[]) => unknown; ctx?: unknown; once?: boolean }
    const emitter = () => {
        const handlers = new Map<string, Handler[]>();
        const api = {
            handlers,
            on(event: string, fn: Handler['fn'], ctx?: unknown) {
                handlers.set(event, [...(handlers.get(event) ?? []), { fn, ctx }]);
                return api;
            },
            once(event: string, fn: Handler['fn'], ctx?: unknown) {
                handlers.set(event, [...(handlers.get(event) ?? []), { fn, ctx, once: true }]);
                return api;
            },
            off(event: string, fn: Handler['fn'], ctx?: unknown) {
                handlers.set(
                    event,
                    (handlers.get(event) ?? []).filter(
                        h => h.fn !== fn || (ctx !== undefined && h.ctx !== ctx),
                    ),
                );
                return api;
            },
            emit(event: string, ...args: unknown[]) {
                const list = handlers.get(event) ?? [];
                handlers.set(event, list.filter(h => !h.once));
                for (const h of list) h.fn.apply(h.ctx, args);
                return list.length > 0;
            },
        };
        return api;
    };

    interface Screen {
        name: string;
        game: [number, number];
        /** The canvas's CSS box, as FIT sizes it. */
        css: [number, number];
        dpr: number;
    }

    const SCREENS: Screen[] = [
        { name: '1280x720 @1', game: [1920, 1080], css: [1280, 720], dpr: 1 },
        { name: '1280x720 @1.25', game: [1920, 1080], css: [1280, 720], dpr: 1.25 },
        { name: '1280x720 @1.5', game: [1920, 1080], css: [1280, 720], dpr: 1.5 },
        { name: '1280x720 @2', game: [1920, 1080], css: [1280, 720], dpr: 2 },
        // The portrait phone: its game is device-aspect (2338 wide), its
        // canvas a 390-wide strip.
        { name: 'phone 390x180 @3', game: [2338, 1080], css: [390, 180.15], dpr: 3 },
        { name: 'phone 390x180 @1', game: [2338, 1080], css: [390, 180.15], dpr: 1 },
    ];

    /** A camera pass's scene camera, reduced to what Phaser 4's `Camera` render node reads. */
    interface FakeCamera {
        _x: number;
        _y: number;
        _width: number;
        _height: number;
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
        zoom: number;
        zoomX: number;
        zoomY: number;
        roundPixels: boolean;
        renderRoundPixels: boolean;
        matrix: { matrix: Float32Array };
        matrixExternal: { matrix: Float32Array };
        matrixCombined: { matrix: Float32Array };
    }

    function fakeGame(screen: Screen) {
        const scissors: number[][] = [];
        const fills: number[][] = [];
        interface FakeRenderer {
            type: number;
            isBooted: boolean;
            width: number;
            height: number;
            resize(w: number, h: number): void;
            onResize: (...args: unknown[]) => unknown;
            on: (...args: unknown[]) => unknown;
            off: (...args: unknown[]) => unknown;
            render(scene: unknown, children: { draw(c: FakeCamera): void }[], camera: FakeCamera): void;
        }
        const renderer: FakeRenderer = {
            type: 2,
            isBooted: true,
            width: screen.game[0],
            height: screen.game[1],
            resize(w: number, h: number) {
                renderer.width = w;
                renderer.height = h;
            },
            onResize: vi.fn(),
            on: vi.fn(),
            off: vi.fn(),
            // Phaser 4's `Camera` render node, as `renderer.render` enters
            // it: scissor and background from the camera's own x/y/width/
            // height, the children through the camera's matrices, then the
            // fade/flash rect the same way as the background.
            render(_scene, children, camera) {
                scissors.push([camera.x, camera.y, camera.width, camera.height]);
                fills.push([camera.x, camera.y, camera.width, camera.height]);
                for (const child of children) child.draw(camera);
                fills.push([camera.x, camera.y, camera.width, camera.height]);
            },
        };
        const scale = { ...emitter(), gameSize: { width: screen.game[0], height: screen.game[1] } };
        scale.on('resize', renderer.onResize, renderer);
        const canvas = {
            width: screen.game[0],
            height: screen.game[1],
            getBoundingClientRect: () => ({ width: screen.css[0], height: screen.css[1] }),
        };
        const game = { renderer, canvas, scale, events: emitter() };
        return { game, renderer, canvas, scale, scissors, fills };
    }

    /**
     * A camera over the square: zoom 4 about the viewport's centre, at a
     * whole-pixel scroll. Phaser 4's `matrix` carries the scroll, and with
     * the camera at (0, 0) the combined matrix is the same numbers.
     */
    function squareCamera(gameW: number, gameH: number, zoom: number, scrollX: number, scrollY: number): FakeCamera {
        const e = (-scrollX - gameW / 2) * zoom + gameW / 2;
        const f = (-scrollY - gameH / 2) * zoom + gameH / 2;
        return {
            _x: 0,
            _y: 0,
            _width: gameW,
            _height: gameH,
            get x() {
                return this._x;
            },
            get y() {
                return this._y;
            },
            get width() {
                return this._width;
            },
            get height() {
                return this._height;
            },
            zoom,
            zoomX: zoom,
            zoomY: zoom,
            roundPixels: true,
            renderRoundPixels: Number.isInteger(zoom),
            matrix: { matrix: new Float32Array([zoom, 0, 0, zoom, e, f]) },
            matrixExternal: { matrix: new Float32Array([1, 0, 0, 1, 0, 0]) },
            matrixCombined: { matrix: new Float32Array([zoom, 0, 0, zoom, e, f]) },
        };
    }

    let restoreDpr: (() => void) | null = null;
    const setDpr = (dpr: number) => {
        const before = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
        Object.defineProperty(window, 'devicePixelRatio', { value: dpr, configurable: true });
        restoreDpr = () => {
            if (before) Object.defineProperty(window, 'devicePixelRatio', before);
            else delete (window as { devicePixelRatio?: number }).devicePixelRatio;
        };
    };
    afterEach(() => {
        restoreDpr?.();
        restoreDpr = null;
    });

    /** What the probe reads off one drawn text: the two R22 numbers, per axis. */
    function measure(
        text: { drawn: { left: number; top: number; width: number; height: number } | null;
            width: number; height: number; style: { resolution: number } },
        canvas: { width: number; height: number },
        deviceBox: [number, number],
    ) {
        const drawn = text.drawn!;
        const devicePerBackingX = deviceBox[0] / canvas.width;
        const devicePerBackingY = deviceBox[1] / canvas.height;
        return {
            texelToDeviceX: (drawn.width / (text.width * text.style.resolution)) * devicePerBackingX,
            texelToDeviceY: (drawn.height / (text.height * text.style.resolution)) * devicePerBackingY,
            offsetX: subPixelOffset(drawn.left * devicePerBackingX),
            offsetY: subPixelOffset(drawn.top * devicePerBackingY),
        };
    }

    for (const screen of SCREENS) {
        it(`${screen.name}: bubble and name label draw at scale 1.0, offset 0`, () => {
            setDpr(screen.dpr);
            const rig = fakeGame(screen);
            const release = installDevicePixelCanvas(rig.game as unknown as Phaser.Game);
            const deviceBox: [number, number] = [
                Math.round(screen.css[0] * screen.dpr),
                Math.round(screen.css[1] * screen.dpr),
            ];

            // The backing store IS the device box, and Phaser's own
            // game-size resize listener is out of the way.
            expect([rig.canvas.width, rig.canvas.height]).toEqual(deviceBox);
            expect([rig.renderer.width, rig.renderer.height]).toEqual(deviceBox);
            expect(rig.scale.handlers.get('resize')!.some(h => h.fn === rig.renderer.onResize)).toBe(
                false,
            );
            const scale = renderScaleOf(rig.game);
            expect(scale.x).toBeCloseTo(deviceBox[0] / screen.game[0], 12);

            const zoom = 4;
            const camera = squareCamera(...screen.game, zoom, 431, 207);
            const { scene, created, container } = stubScene({ camera, game: rig.game });

            // The chat bubble, over a sprite mid-walk…
            const bubble = createSpeechBubble(scene, 'On my way!', {
                zoom,
                textSizeWorldPx: 8,
                reducedMotion: true,
            });
            bubble.setPosition(583.72, 318.4 - 26);
            const bubbleText = created[0].text;
            bubbleText.world = {
                left: container.x - (bubbleText.width * bubbleText.scaleX) / 2,
                top: container.y + bubbleText.y - bubbleText.height * bubbleText.scaleY,
            };
            // …and a name label, at the sprite's own (fractional) x.
            const label = addWorldText(scene, zoom, 583.72, 318.4 - 26, 'Pikachu', 8, {
                color: PMD_INFO,
            }) as unknown as typeof bubbleText;
            label.world = {
                left: 583.72 - (label.width * label.scaleX) / 2,
                top: 318.4 - 26 - (label.height * label.scaleY) / 2,
            };

            // One camera pass, the way CameraManager.render runs it.
            const unscaled = [camera.matrix, camera.matrixExternal, camera.matrixCombined].map(m =>
                Array.from(m.matrix),
            );
            rig.renderer.render({}, [bubbleText, label], camera);

            for (const [what, text] of [
                ['bubble', bubbleText],
                ['name label', label],
            ] as const) {
                const m = measure(text, rig.canvas, deviceBox);
                const where = `${screen.name} ${what}`;
                // To float32: Phaser's camera matrix is a Float32Array, so a
                // 100-texel label is out by ~2e-6 px end to end.
                expect(m.texelToDeviceX, where).toBeCloseTo(1, 6);
                expect(m.texelToDeviceY, where).toBeCloseTo(1, 6);
                expect(m.offsetX, where).toBe(0);
                expect(m.offsetY, where).toBe(0);
            }
            expect(bubble.metrics().screenScale).toBeCloseTo(1, 12);
            expect(bubble.metrics().screenScaleY).toBeCloseTo(1, 12);

            // The camera's own chrome followed it onto device px, and the
            // matrices and viewport input reads between frames are back to
            // game px.
            expect(rig.scissors.at(-1)![2]).toBeCloseTo(deviceBox[0], 6);
            expect(rig.fills.every(([, , w]) => Math.abs(w - deviceBox[0]) < 1e-6)).toBe(true);
            expect([camera.matrix, camera.matrixExternal, camera.matrixCombined].map(m => Array.from(m.matrix))).toEqual(
                unscaled,
            );
            expect([camera.x, camera.y, camera.width, camera.height]).toEqual([0, 0, ...screen.game]);

            release();
            expect(renderScaleOf(rig.game).x).toBe(1);
            expect(rig.scale.handlers.get('resize')!.some(h => h.fn === rig.renderer.onResize)).toBe(
                true,
            );
        });
    }

    it('re-rasters a live bubble and a standing label when the screen changes under them', () => {
        const screen: Screen = { name: 'drag to a 2x monitor', game: [1920, 1080], css: [1280, 720], dpr: 1 };
        setDpr(1);
        const rig = fakeGame(screen);
        installDevicePixelCanvas(rig.game as unknown as Phaser.Game);
        const camera = squareCamera(1920, 1080, 4, 0, 0);
        const { scene, created } = stubScene({ camera, game: rig.game });
        const bubble = createSpeechBubble(scene, 'Hi', { zoom: 4, textSizeWorldPx: 8, reducedMotion: true });
        const label = addWorldText(scene, 4, 10, 10, 'Eevee', 8) as unknown as (typeof created)[0]['text'];
        // 1280 of 1920: 4 × 2/3 × 8/16 rounds to one texel per grid px
        expect(bubble.metrics().resolution).toBe(1);
        expect(label.style.resolution).toBe(1);

        const heard = vi.fn();
        rig.game.events.on(RENDER_SCALE_CHANGED, heard);
        setDpr(2);
        rig.scale.emit('resize');
        expect(heard).toHaveBeenCalledTimes(1);
        expect(rig.canvas.width).toBe(2560);

        // The label follows on the event; the bubble on its next position.
        expect(label.style.resolution).toBe(3);
        expect(label.scaleX * 4 * (2560 / 1920)).toBeCloseTo(3, 12);
        bubble.setPosition(20, 20);
        expect(bubble.metrics().resolution).toBe(3);
        expect(bubble.metrics().screenScale).toBeCloseTo(1, 12);
        expect(created[0].text.setResolution).toHaveBeenLastCalledWith(3);
        // …and both are on record at the raster they draw at, so the probe
        // counts them as at rest rather than mid-animation.
        expect(worldTextRasterOf(created[0].text)!.resolution).toBe(3);
        expect(worldTextRasterOf(label)!.resolution).toBe(3);

        // Nothing changed → nothing re-rendered.
        heard.mockClear();
        rig.scale.emit('resize');
        expect(heard).not.toHaveBeenCalled();
    });

    it('leaves a Canvas-renderer game on the game-size backing store', () => {
        setDpr(2);
        const rig = fakeGame({ name: 'canvas', game: [1920, 1080], css: [1280, 720], dpr: 2 });
        rig.renderer.type = 1;
        installDevicePixelCanvas(rig.game as unknown as Phaser.Game);
        expect(rig.canvas.width).toBe(1920);
        expect(renderScaleOf(rig.game)).toEqual({ x: 1, y: 1 });
    });
});

describe('createSpeechBubble — readable on a small phone (owner 2026-10-05)', () => {
    /**
     * A game double the bubble can measure: Phaser's `displayScale` is game px
     * per canvas CSS px. 1280×720 shows the 1920 game at 1.5; a 390×844
     * portrait phone shows a 2338 game in 390 CSS px.
     */
    const DESKTOP_DISPLAY_SCALE = 1920 / 1280;
    const PHONE_DISPLAY_SCALE = 2338 / 390;
    const ZOOM = 4;

    function onScreen(
        displayScale: number,
        worldView?: { x: number; width: number },
        textWidth?: number,
    ) {
        const game = { scale: { displayScale: { x: displayScale, y: displayScale } } };
        const stub = stubScene({
            game,
            camera: { zoom: ZOOM, roundPixels: true, worldView },
            ...(textWidth ? { textWidth: () => textWidth } : {}),
        });
        return { ...stub, game };
    }

    const bubbleIn = (scene: Phaser.Scene, maxWidthPx?: number) =>
        createSpeechBubble(scene, 'hello there', {
            zoom: ZOOM,
            textSizeWorldPx: 8,
            reducedMotion: true,
            ...(maxWidthPx ? { maxWidthPx } : {}),
        });

    it('keeps a 1280×720 desktop bubble exactly as an unmeasured one', () => {
        const desktop = onScreen(DESKTOP_DISPLAY_SCALE);
        const plain = stubScene({ camera: { zoom: ZOOM, roundPixels: true } });
        const measured = bubbleIn(desktop.scene);
        const unmeasured = bubbleIn(plain.scene);
        measured.setPosition(100, 100);
        unmeasured.setPosition(100, 100);
        const { cssGlyphPx, ...rest } = measured.metrics();
        const { cssGlyphPx: none, ...same } = unmeasured.metrics();
        expect(rest).toEqual(same);
        expect(none).toBeNull();
        expect(rest.textWorldPx).toBe(8);
        expect(rest.unit).toBe(1);
        // 8 world px × zoom 4 × 1280/1920 — above the floor already.
        expect(cssGlyphPx).toBeCloseTo((8 * ZOOM) / DESKTOP_DISPLAY_SCALE, 9);
        expect(desktop.draws).toEqual(plain.draws);
    });

    it('raises a 390×844 portrait bubble to the minimum, still one texel per pixel', () => {
        const phone = onScreen(PHONE_DISPLAY_SCALE);
        const bubble = bubbleIn(phone.scene);
        bubble.setPosition(100, 100);
        const metrics = bubble.metrics();

        expect(metrics.cssGlyphPx!).toBeGreaterThanOrEqual(BALANCE.canvasTextMinCssPx);
        // A bigger RASTER, not a stretched one.
        expect(metrics.screenScale).toBeCloseTo(1, 9);
        expect(metrics.rasterGlyphPx).toBeCloseTo(metrics.canvasGlyphPx, 9);
        expect(phone.created[0].style['fontSize']).toBe('16px');
        // The frame grows on its own whole-number grid…
        expect(metrics.unit).toBeGreaterThanOrEqual(2);
        expect(metrics.boxW % (2 * metrics.unit)).toBe(0);
        expect(metrics.boxH % metrics.unit).toBe(0);
        const rectangles = phone.draws.filter(d => d.op === 'fillRect');
        expect(rectangles.flatMap(d => d.args).every(Number.isInteger)).toBe(true);
        // …the tail grows with it, so extent() still covers everything…
        expect(bubble.extent().height).toBe(metrics.boxH + 4 * metrics.unit);
        // …and the wrap width grew with the text, so a line holds as many characters.
        expect(metrics.wrapWidthPx).toBeCloseTo(110 * (metrics.textWorldPx / 8), 6);
    });

    it('follows the text-size preference live', () => {
        const phone = onScreen(PHONE_DISPLAY_SCALE);
        const bubble = bubbleIn(phone.scene);
        bubble.setPosition(100, 100);
        const before = bubble.metrics();
        expect(before.textScale).toBe(1);

        setCanvasTextScale(phone.game, 2);
        bubble.setPosition(100, 100);
        const after = bubble.metrics();
        expect(after.textScale).toBe(2);
        expect(after.cssGlyphPx!).toBeGreaterThanOrEqual(2 * BALANCE.canvasTextMinCssPx);
        expect(after.screenScale).toBeCloseTo(1, 9);
        expect(phone.created[0].text.setResolution).toHaveBeenLastCalledWith(after.resolution);
        expect(after.boxW).toBeGreaterThan(before.boxW);
    });

    it('re-sizes on a rotation: phone portrait to landscape and back', () => {
        const phone = onScreen(PHONE_DISPLAY_SCALE);
        const bubble = bubbleIn(phone.scene);
        bubble.setPosition(100, 100);
        const portrait = bubble.metrics();
        // Landscape 844×390: the same 2338-wide game in 844 CSS px.
        phone.game.scale.displayScale.x = 2338 / 844;
        bubble.setPosition(100, 100);
        const landscape = bubble.metrics();
        expect(landscape.textWorldPx).toBeLessThan(portrait.textWorldPx);
        expect(landscape.cssGlyphPx!).toBeGreaterThanOrEqual(BALANCE.canvasTextMinCssPx);
        phone.game.scale.displayScale.x = PHONE_DISPLAY_SCALE;
        bubble.setPosition(100, 100);
        expect(bubble.metrics()).toEqual(portrait);
    });

    it('wraps inside a narrow view instead of running off it', () => {
        // 2338 game px at zoom 4: 584.5 world px across.
        const view = { x: 0, width: 2338 / ZOOM };
        const phone = onScreen(PHONE_DISPLAY_SCALE, view);
        const bubble = bubbleIn(phone.scene, 400);
        bubble.setPosition(292, 100);
        const metrics = bubble.metrics();
        expect(metrics.wrapWidthPx).toBeLessThan(400 * (metrics.textWorldPx / 8));
        expect(metrics.wrapWidthPx + 2 * 4 * metrics.unit).toBeLessThanOrEqual(
            view.width * BALANCE.chatBubbleMaxViewFraction + 1e-9,
        );
        // The Text was born with that wrap, in 16px-grid px.
        const wordWrap = phone.created[0].style['wordWrap'] as { width: number };
        expect(wordWrap.width * (metrics.textWorldPx / 16)).toBeCloseTo(metrics.wrapWidthPx, 6);
    });

    it('slides its box inside the camera while the tail stays on the speaker', () => {
        const view = { x: 1000, width: 2338 / ZOOM };
        // A long line's box, so there is room to slide before the tail leaves it.
        const phone = onScreen(PHONE_DISPLAY_SCALE, view, 300);
        const bubble = bubbleIn(phone.scene);
        bubble.setPosition(view.x + 300, 100);
        expect(bubble.metrics().shiftX).toBe(0);

        bubble.setPosition(view.x + 40, 100);
        const metrics = bubble.metrics();
        // The container (tail tip) is still exactly on the speaker…
        expect([phone.container.x, phone.container.y]).toEqual([view.x + 40, 100]);
        // …and the box has moved right, onto the frame grid, inside the view.
        expect(metrics.shiftX).toBeGreaterThan(0);
        expect(metrics.shiftX % metrics.unit).toBe(0);
        expect(view.x + 40 + metrics.shiftX - metrics.boxW / 2).toBeGreaterThanOrEqual(view.x);
        expect(phone.created[0].text.x).toBe(metrics.shiftX);
        // The tail's tip row is still drawn centred on the anchor.
        const unit = metrics.unit;
        const tipRow = phone.draws.filter(
            d => d.op === 'fillRect' && d.args[1] === -unit && d.args[3] === unit,
        );
        expect(tipRow.length).toBeGreaterThan(0);
        expect(tipRow[0].args[0] + tipRow[0].args[2] / 2).toBe(0);

        // Walking back into the middle undoes it.
        bubble.setPosition(view.x + 300, 100);
        expect(bubble.metrics().shiftX).toBe(0);
    });

    it('also slides inside its bounds, a painting narrower than the view', () => {
        const view = { x: -200, width: 2338 / ZOOM };
        const phone = onScreen(PHONE_DISPLAY_SCALE, view, 120);
        const bubble = createSpeechBubble(phone.scene, 'hello there', {
            zoom: ZOOM,
            textSizeWorldPx: 8,
            reducedMotion: true,
            bounds: { left: 0, right: 320 },
        });
        // Well inside the view, but its box would cross the painting's left edge.
        bubble.setPosition(30, 100);
        const metrics = bubble.metrics();
        expect(30 - metrics.boxW / 2).toBeLessThan(0);
        expect(30 - metrics.boxW / 2).toBeGreaterThanOrEqual(view.x);
        expect(metrics.shiftX).toBeGreaterThan(0);
        expect(metrics.boxLeft).toBeGreaterThanOrEqual(0);
        expect([phone.container.x, phone.container.y]).toEqual([30, 100]);
        // And its right edge.
        bubble.setPosition(290, 100);
        expect(bubble.metrics().boxLeft + bubble.metrics().boxW).toBeLessThanOrEqual(320);
    });
});

describe('createSpeechBubble — the ink in the middle of the box (owner 2026-10-25)', () => {
    afterEach(() => clearInkCache());

    /** World-px rows of the box interior and of the label's ink, at rest. */
    const layoutOf = (text: string, ink: { top: number; bottom: number } | undefined, height = 19) => {
        const stub = stubScene({ textHeight: () => height, ...(ink ? { ink: () => ink } : {}) });
        const bubble = createSpeechBubble(stub.scene, text, { zoom: 4, textSizeWorldPx: 8, reducedMotion: true });
        bubble.setPosition(200, 120);
        const m = bubble.metrics();
        const label = stub.created[0].text;
        // Origin (0.5, 1): the label's top is its y less its scaled height.
        const labelTop = label.y - label.height * label.scaleY;
        const boxTop = m.boxTop - m.y;
        return {
            m,
            boxMiddle: boxTop + m.boxH / 2,
            inkMiddle: ink ? labelTop + ((ink.top + ink.bottom) / 2) * label.scaleY : labelTop + (label.height * label.scaleY) / 2,
            labelY: label.y,
        };
    };

    it("centres an emoji's ink, which its font box does not", () => {
        // A colour emoji's 19 px font box inked on rows 2..15 only: two
        // spare rows above, four below.
        const emoji = layoutOf('💤', { top: 2, bottom: 15 });
        expect(emoji.inkMiddle).toBe(emoji.boxMiddle);
        // The box hugs the ink: 13 px of ink at 0.5 is 6.5 world px, plus padding.
        expect(emoji.m.boxH).toBe(Math.ceil(6.5 + 6));
        // With no raster to read, the font box sizes it, as it always did.
        const byFontBox = layoutOf('💤', undefined);
        expect(byFontBox.m.boxH).toBe(Math.ceil(9.5 + 6));
    });

    it('leaves a plain line where it was when its ink is its font box', () => {
        // Pokemon-MD's box is its ink: an 8 px line, 4 world px at zoom 4.
        const read = layoutOf('Hello', { top: 0, bottom: 8 }, 8);
        const unread = layoutOf('Hello', undefined, 8);
        expect(read.labelY).toBe(unread.labelY);
        expect(read.m.boxH).toBe(unread.m.boxH);
        expect(read.inkMiddle).toBe(read.boxMiddle);
        // …and that is exactly where the bottom-pinned layout put it.
        expect(read.labelY).toBe(-(4 + 3));
    });

    it('centres a mixed text + emoji line on the union of its ink', () => {
        // 'gg 👍 wp': the emoji's ink sets the top, the descenders the bottom.
        const mixed = layoutOf('gg 👍 wp', { top: 1, bottom: 18 });
        expect(mixed.inkMiddle).toBe(mixed.boxMiddle);
    });
});

/**
 * A portrait reaction, a little smaller than its 1:1 (owner 2026-11-06), and
 * still on a whole or half device pixel per source pixel when the camera
 * moves under a live bubble (the dungeon's zoom wheel).
 */
describe('createSpeechBubble — a portrait icon sized for the live camera', () => {
    const KEY = 'emote-portrait-0025-Happy';
    const devicePerSource = (width: number, zoom: number) => (width * zoom) / EMOTE_PORTRAIT_SOURCE_PX;

    it('draws the portrait at the half step under its 1:1, and the box around it', () => {
        const camera = { zoom: 3, roundPixels: true };
        const { scene, images } = stubScene({ textures: [KEY], camera });
        const bubble = createSpeechBubble(scene, 'Happy', {
            zoom: 3,
            textSizeWorldPx: 8,
            reducedMotion: true,
            icon: emotePortraitIcon(KEY),
        });
        expect(images).toHaveLength(1);
        // 3 device px per source px at 1:1; 2.5 now (17% smaller).
        expect(devicePerSource(images[0].displayWidth, 3)).toBe(2.5);
        expect(images[0].displayHeight).toBe(images[0].displayWidth);
        // The frame still holds it, in whole world px.
        expect(bubble.metrics().boxW).toBeGreaterThanOrEqual(images[0].displayWidth);
        expect(Number.isInteger(bubble.metrics().boxW)).toBe(true);
    });

    it('re-sizes it when the camera zooms under a live bubble', () => {
        const camera = { zoom: 3, roundPixels: true };
        const { scene, images } = stubScene({ textures: [KEY], camera });
        const bubble = createSpeechBubble(scene, 'Happy', {
            zoom: 3,
            textSizeWorldPx: 8,
            reducedMotion: true,
            icon: emotePortraitIcon(KEY),
        });
        const before = bubble.metrics().boxW;
        camera.zoom = 2;
        bubble.setPosition(10, 10);
        // 2 at 1:1, 1.5 now (25% smaller).
        expect(devicePerSource(images[0].displayWidth, 2)).toBe(1.5);
        expect(bubble.metrics().boxW).not.toBe(before);
    });

    it('still takes a plain world-px size', () => {
        const { scene, images } = stubScene({ textures: [KEY], camera: { zoom: 3, roundPixels: true } });
        createSpeechBubble(scene, 'Happy', {
            zoom: 3,
            textSizeWorldPx: 8,
            reducedMotion: true,
            icon: { key: KEY, sizeWorldPx: 16 },
        });
        expect(images[0].displayWidth).toBe(16);
    });
});

describe('createSpeechBubble — the DOM HUD steps off it (owner 2026-11-06)', () => {
    /** 1920 game px drawn 480 CSS px wide: 4 game px a CSS px, canvas at the origin. */
    const game = () => ({
        scale: { displayScale: { x: 4, y: 4 } },
        canvas: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
    });
    const camera = { zoom: 4, roundPixels: true, worldView: { x: 0, y: 0, width: 480 } } as {
        zoom: number;
        roundPixels: boolean;
        worldView: { x: number; width: number };
    };

    it('claims its box on screen while it lives, the frame above the tail tip, and gives it back on destroy', () => {
        const g = game();
        const { scene } = stubScene({ game: g, camera });
        const bubble = createSpeechBubble(scene, 'hello', { zoom: 4, textSizeWorldPx: 8, reducedMotion: true });
        bubble.setPosition(200, 100);
        expect(hudClearanceCount(g)).toBe(1);
        const { width, height } = bubble.extent();
        const [box] = clearanceBoxes(g);
        // World px x zoom 4 / 4 game px a CSS px: one CSS px a world px here.
        expect(box.bottom).toBeCloseTo(100, 6);
        expect(box.top).toBeCloseTo(100 - height, 6);
        expect(box.right - box.left).toBeCloseTo(width, 6);
        expect((box.left + box.right) / 2).toBeCloseTo(200, 6);
        bubble.destroy();
        expect(hudClearanceCount(g)).toBe(0);
    });

    it('gives it back when its scene destroys the container without asking the bubble', () => {
        const g = game();
        const { scene, container } = stubScene({ game: g, camera });
        createSpeechBubble(scene, 'hello', { zoom: 4, textSizeWorldPx: 8, reducedMotion: true });
        expect(hudClearanceCount(g)).toBe(1);
        for (const listener of container.destroyListeners) listener();
        expect(hudClearanceCount(g)).toBe(0);
    });
});

describe('createSpeechBubble — the tail joins the frame as one outline (owner 2026-11-21)', () => {
    /**
     * "The chat bubbles have the old arrow issue where the edge of the top
     * arrow line is appearing and the arrow doesn't flow with the container."
     * The box's bottom row used to open as wide as the tail's top row, so the
     * tail's first two wall pixels sat inside the opening, under fill: the two
     * ends of a line across the top of the arrow. These specs rasterise the
     * Graphics commands the bubble actually issues and read the join.
     */
    const INK = 0x1d1f3e;
    const FILL = 0xfffbef;
    const PHONE_DISPLAY_SCALE = 2338 / 390;

    /** World pixel → colour, from the bubble's own fillRect calls in draw order. */
    function worldImage(draws: DrawCall[]): Map<string, number> {
        const pixels = new Map<string, number>();
        let colour = 0;
        for (const { op, args } of draws) {
            if (op === 'fillStyle') colour = args[0];
            else if (op === 'fillRect') {
                const [left, top, width, height] = args;
                for (let y = top; y < top + height; y++) {
                    for (let x = left; x < left + width; x++) pixels.set(`${x},${y}`, colour);
                }
            } else expect(op, 'only whole-pixel rectangles draw the frame').toBe('lineStyle');
        }
        return pixels;
    }

    interface Case {
        name: string;
        draws: DrawCall[];
        unit: number;
        boxLeft: number;
        boxW: number;
    }

    /** Every bubble shape the game draws: town zooms, a phone, a slid box, a portrait. */
    function cases(): Case[] {
        const out: Case[] = [];
        const read = (name: string, stub: ReturnType<typeof stubScene>, bubble: ReturnType<typeof createSpeechBubble>) => {
            const { unit, boxLeft, boxW } = bubble.metrics();
            out.push({ name, draws: [...stub.draws], unit, boxLeft: boxLeft - bubble.metrics().x, boxW });
        };
        for (const zoom of [1, 3, 4, 5]) {
            for (const lines of [1, 3]) {
                const stub = stubScene({ textHeight: () => 19 * lines, camera: { zoom, roundPixels: true } });
                const bubble = createSpeechBubble(stub.scene, 'hello', { zoom, textSizeWorldPx: 8, reducedMotion: true });
                bubble.setPosition(0, 0);
                read(`zoom ${zoom}, ${lines} line(s)`, stub, bubble);
            }
        }
        // A 390×844 portrait phone: the frame on a grid of 2+ world px.
        const game = { scale: { displayScale: { x: PHONE_DISPLAY_SCALE, y: PHONE_DISPLAY_SCALE } } };
        const phone = stubScene({ game, camera: { zoom: 4, roundPixels: true } });
        const onPhone = createSpeechBubble(phone.scene, 'hello there', { zoom: 4, textSizeWorldPx: 8, reducedMotion: true });
        onPhone.setPosition(100, 100);
        expect(onPhone.metrics().unit).toBeGreaterThanOrEqual(2);
        read('phone', phone, onPhone);
        // Slid both ways at the edge of the view, as far as the tail allows.
        for (const side of [-1, 1]) {
            const view = { x: 0, width: 400 };
            const slid = stubScene({ camera: { zoom: 4, roundPixels: true, worldView: view }, textWidth: () => 300 });
            const bubble = createSpeechBubble(slid.scene, 'a long line', { zoom: 4, textSizeWorldPx: 8, reducedMotion: true });
            bubble.setPosition(side < 0 ? 2 : 398, 100);
            expect(bubble.metrics().shiftX * side).toBeLessThan(0);
            read(`slid ${side < 0 ? 'right' : 'left'}`, slid, bubble);
        }
        // A portrait reaction shares the frame.
        const KEY = 'emote-portrait-0025-Happy';
        const icon = stubScene({ textures: [KEY], camera: { zoom: 3, roundPixels: true } });
        const portrait = createSpeechBubble(icon.scene, 'Happy', {
            zoom: 3, textSizeWorldPx: 8, reducedMotion: true, icon: emotePortraitIcon(KEY),
        });
        portrait.setPosition(0, 0);
        read('portrait', icon, portrait);
        return out;
    }

    it('opens the box only over the tail, and turns its border straight down into the walls', () => {
        for (const c of cases()) {
            const image = worldImage(c.draws);
            // One frame px is `unit` world px; sample each at its corner.
            const at = (x: number, y: number) => image.get(`${x * c.unit},${y * c.unit}`);
            const left = c.boxLeft / c.unit;
            const right = left + c.boxW / c.unit;
            const columns = (y: number, colour: number) => {
                const xs: number[] = [];
                for (let x = left - 1; x <= right; x++) if (at(x, y) === colour) xs.push(x);
                return xs;
            };
            // Frame rows: the tail is -4..-1 above its tip, the box's bottom row -5.
            const mouth = columns(-5, FILL);
            const tailTop = columns(-4, FILL);
            // The opening IS the tail's fill: no column where the tail is
            // light under a dark border (the old seam), and no light column
            // over a tail wall (the stub ends of a line across the arrow).
            expect(mouth, `${c.name}: the mouth`).toEqual(tailTop);
            expect(mouth.length, `${c.name}: an opening`).toBeGreaterThan(0);
            // Each wall's top pixel has the border directly above it: the
            // outline turns down, four-connected, with no corner-only touch.
            const walls = columns(-4, INK);
            expect(walls, `${c.name}: two walls`).toEqual([mouth[0] - 1, mouth[mouth.length - 1] + 1]);
            for (const x of walls) expect(at(x, -5), `${c.name}: border over the wall at ${x}`).toBe(INK);
            // The border is unbroken from the rounded corner to the mouth on both sides.
            for (let x = left + 2; x < right - 2; x++) {
                if (x >= mouth[0] && x <= mouth[mouth.length - 1]) continue;
                expect(at(x, -5), `${c.name}: border at ${x}`).toBe(INK);
            }
            // The fill flows from the box into the tail: every light row of
            // the tail sits under light pixels, and no light pixel is exposed.
            for (const [key, value] of image) {
                if (value !== FILL) continue;
                const [x, y] = key.split(',').map(Number);
                for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
                    expect(image.get(`${x + dx},${y + dy}`), `${c.name}: exposed fill at ${key}`).toBeDefined();
                }
            }
            for (const x of columns(-3, FILL)) expect(at(x, -4), `${c.name}: tail fill at ${x}`).toBe(FILL);
            // The tip still points at the anchor.
            expect(columns(-1, INK), `${c.name}: tip`).toEqual([-1, 0]);
        }
    });

    it('reaches every device pixel as that pixel of the silhouette: 1x, 1.25x, 1.5x, 2x and a phone, off-grid', () => {
        // The GPU fills a pixel when its centre is inside a rectangle, and the
        // last rectangle drawn wins. So at any device px per world px, and with
        // the container on a fractional world position (it follows the sprite
        // unfloored), each device pixel must show exactly the world pixel under
        // its centre: no doubled line, no gap, no seam at either join.
        const renderScales = [1, 1.25, 1.5, 2];
        for (const c of cases()) {
            const image = worldImage(c.draws);
            const rects: { colour: number; x: number; y: number; w: number; h: number }[] = [];
            let colour = 0;
            for (const { op, args } of c.draws) {
                if (op === 'fillStyle') colour = args[0];
                else if (op === 'fillRect') rects.push({ colour, x: args[0], y: args[1], w: args[2], h: args[3] });
            }
            expect(Math.min(...rects.map(r => r.y)), `${c.name}: the box is above the band read`).toBeLessThan(-7 * c.unit);
            // A phone: zoom 4 over a 2338-wide game in 1170 device px (DPR 3).
            const scales = c.name === 'phone'
                ? [4 * (1170 / 2338)]
                : [3, 4].flatMap(zoom => renderScales.map(renderScale => zoom * renderScale));
            for (const s of scales) {
                const [ox, oy] = [120.37 * s, 63.61 * s];
                // Only the band around the tail and the bottom border.
                const y0 = Math.floor(-7 * c.unit * s + oy);
                const y1 = Math.ceil(oy) + 1;
                const x0 = Math.floor((c.boxLeft - 1) * s + ox);
                const x1 = Math.ceil((c.boxLeft + c.boxW + 1) * s + ox);
                let mismatches = 0;
                for (let py = y0; py < y1; py++) {
                    for (let px = x0; px < x1; px++) {
                        const cx = px + 0.5;
                        const cy = py + 0.5;
                        let drawn: number | undefined;
                        for (const r of rects) {
                            if (cx >= r.x * s + ox && cx < (r.x + r.w) * s + ox && cy >= r.y * s + oy && cy < (r.y + r.h) * s + oy) {
                                drawn = r.colour;
                            }
                        }
                        const wanted = image.get(`${Math.floor((cx - ox) / s)},${Math.floor((cy - oy) / s)}`);
                        if (drawn !== wanted) mismatches++;
                    }
                }
                expect(mismatches, `${c.name} at ${s} device px per world px`).toBe(0);
            }
        }
    });
});
