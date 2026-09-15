import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { createSpeechBubble } from './speech-bubble';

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

function stubScene(options: { textures?: string[] } = {}) {
    const draws: DrawCall[] = [];
    const tweens: Record<string, unknown>[] = [];
    const record = (op: string) => (...args: number[]) => void draws.push({ op, args });
    const graphics = {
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
        setDepth: vi.fn(() => container),
        setScale: vi.fn(() => container),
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
            style: { testString: '', update: vi.fn() },
            setScale(value: number) {
                text.scale = value;
                return text;
            },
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

    const created: { style: Record<string, unknown> }[] = [];
    const textureKeys = new Set(options.textures ?? []);
    const scene = {
        add: {
            text: (_x: number, _y: number, _value: string, style: Record<string, unknown>) => {
                created.push({ style });
                return makeText();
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

    it('rounds the anchor — the sprite it follows is mid-tween', () => {
        const { scene, container } = stubScene();
        const bubble = createSpeechBubble(scene, 'hi', {
            zoom: 4,
            textSizeWorldPx: 8,
            reducedMotion: true,
        });
        bubble.setPosition(120.4, 63.7);
        expect([container.x, container.y]).toEqual([120, 64]);
        expect([bubble.metrics().x, bubble.metrics().y]).toEqual([120, 64]);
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
