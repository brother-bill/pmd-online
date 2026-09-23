import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { createSpeechBubble, snapBubbleAnchor } from './speech-bubble';
import { snapToScreenPixel } from '../rendering/camera-pixel-grid';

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
    options: { textures?: string[]; camera?: { zoom: number; roundPixels: boolean } } = {},
) {
    const draws: DrawCall[] = [];
    const tweens: Record<string, unknown>[] = [];
    const record = (op: string) => (...args: number[]) => void draws.push({ op, args });
    const graphics = {
        clear: () => void draws.splice(0, draws.length),
        fillStyle: record('fillStyle'),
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
            active: true,
            style: { testString: '', update: vi.fn(), resolution: 0 },
            setScale(value: number) {
                text.scale = value;
                return text;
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
    const scene = {
        add: {
            text: (_x: number, _y: number, _value: string, style: Record<string, unknown>) => {
                const text = makeText();
                text.style.resolution = style['resolution'] as number;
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
        tweens: { add: (config: Record<string, unknown>) => void tweens.push(config) },
    };

    return { scene: scene as unknown as Phaser.Scene, draws, tweens, container, created, nineSlices };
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

        // The fill and the tail sit on integers; the STROKE path is the one
        // deliberate half — a 1px line is centred on its path, so a path on
        // the integer would straddle two world pixels.
        const stroke = draws.find(d => d.op === 'strokeRoundedRect')!;
        expect(stroke.args.slice(0, 2).every(v => Math.abs(v % 1) === 0.5)).toBe(true);
        const nonStroke = draws.filter(
            d => d.op !== 'strokeRoundedRect' && d.op !== 'fillStyle' && d.op !== 'lineStyle',
        );
        expect(nonStroke.flatMap(d => d.args).every(Number.isInteger)).toBe(true);
        // The inset stroke covers exactly the box: 0.5 in on each side.
        expect(stroke.args[2]).toBe(boxW - 1);
        expect(stroke.args[3]).toBe(boxH - 1);
    });

    it('floors the anchor, as the renderer floors the sprite it follows', () => {
        const { scene, container } = stubScene();
        const bubble = createSpeechBubble(scene, 'hi', {
            zoom: 4,
            textSizeWorldPx: 8,
            reducedMotion: true,
        });
        // 63.7 used to ROUND to 64 while the sprite drew at 63: the 2026-09-23
        // shake, one world px (four screen px) whenever the fraction crossed .5.
        bubble.setPosition(120.4, 63.7);
        expect([container.x, container.y]).toEqual([120, 63]);
        expect([bubble.metrics().x, bubble.metrics().y]).toEqual([120, 63]);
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
 * a thing lands on the canvas is Phaser 3.90's renderer, so it is modelled
 * here exactly as it behaves with `camera.roundPixels` on:
 *
 *   - `batchSprite` / `batchTexture` FLOOR a Sprite's or a Text's world x;
 *   - a Container's renderer does NOT — it applies `container.x` as is;
 *   - the camera matrix is `translate(W/2) · zoom · translate(-W/2)`, and each
 *     object subtracts `scrollX` at batch time.
 *
 * and the two scroll grids this app actually runs are both covered: a
 * district's (Phaser's own world-pixel floor) and the dungeon's screen-pixel
 * snap (`camera-pixel-grid.ts`).
 *
 * There is no UI-scale axis here, deliberately: the magnification setting is
 * DOM-only (`--ui-magnification`, `ui-scale.config.ts`) and never reaches the
 * Phaser camera, and the canvas-to-window FIT stretch is the browser's, applied
 * after Phaser has drawn. Neither is an input to anything below.
 */
describe('createSpeechBubble — glued to its sprite on whole screen pixels', () => {
    const WIDTH = 1920;
    const project = (worldX: number, scrollX: number, zoom: number, floored: boolean) =>
        ((floored ? Math.floor(worldX) : worldX) - scrollX - WIDTH / 2) * zoom + WIDTH / 2;
    const grids = {
        'district (world-pixel scroll)': (scroll: number) => Math.floor(scroll),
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

                    const bubbleScreen = project(container.x, scroll, zoom, false);
                    const spriteScreen = project(spriteX, scroll, zoom, true);
                    expect(Number.isInteger(container.x)).toBe(true);
                    expect(Number.isInteger(container.y)).toBe(true);
                    expect(bubbleScreen, `step ${step}`).toBeCloseTo(Math.round(bubbleScreen), 9);
                    // Glued: the same screen x as the sprite, every frame
                    expect(bubbleScreen, `step ${step}`).toBeCloseTo(spriteScreen, 9);
                    expect(container.y - Math.floor(spriteY)).toBe(-26);
                }
            });
        }
    }

    it('passes a fractional anchor through when the camera does not round', () => {
        // With roundPixels off Phaser draws the sprite fractionally too, and a
        // bubble snapped away from it would be the wobble all over again.
        expect(snapBubbleAnchor(10.6, false)).toBe(10.6);
        expect(snapBubbleAnchor(10.6, true)).toBe(10);
        expect(snapBubbleAnchor(-0.4, true)).toBe(-1);
    });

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
        expect(draws.filter(d => d.op === 'fillRoundedRect')).toHaveLength(1);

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
        expect(draws.some(d => d.op === 'fillRoundedRect')).toBe(true);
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
        // The drawn rect steps aside; the TAIL is still drawn either way.
        expect(draws.some(d => d.op === 'fillRoundedRect')).toBe(false);
        expect(draws.some(d => d.op === 'fillTriangle')).toBe(true);
    });
});
