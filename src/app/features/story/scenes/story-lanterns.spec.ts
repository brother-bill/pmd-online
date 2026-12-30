import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { LANTERN_ART, blankLanternPixels, peekLanternArt } from './story-lantern-art';
import { BLEND_ADD, LANTERN, setLanterns } from './story-lanterns';
import { lanternFlicker } from '../lib/lantern-flame';
import { STORY_LIGHT_DEPTH } from './story-staging';

/**
 * The festival lanterns (owner, R14 point 30): the paper lantern's art,
 * its reflection and a soft glow that flickers like a candle, the shapes
 * where the art does not come, the `settled` set the afterglow uses, and
 * reduced motion keeping every one still.
 */

interface FakeObject {
    kind: string;
    x: number;
    y: number;
    args: unknown[];
    alpha: number;
    scale: number;
    tint?: number;
    flipY?: boolean;
    depth?: number;
    blendMode?: number;
    destroy: ReturnType<typeof vi.fn>;
    [method: string]: unknown;
}

/** A scene double that records what is drawn, every tween, and its `update` listeners; tweens finish at once. */
function fakeScene(opts: { art?: boolean } = {}) {
    const objects: FakeObject[] = [];
    const tweens: Record<string, unknown>[] = [];
    const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
    const make = (kind: string) => (x = 0, y = 0, ...args: unknown[]) => {
        const obj: FakeObject = { kind, x, y, args, alpha: 1, scale: 1, scaleX: 1, destroy: vi.fn() };
        for (const method of ['setScrollFactor', 'setOrigin']) obj[method] = () => obj;
        obj['setDepth'] = (depth: number) => ((obj.depth = depth), obj);
        obj['setAlpha'] = (alpha: number) => ((obj.alpha = alpha), obj);
        obj['setScale'] = (scale: number) => ((obj.scale = scale), (obj['scaleX'] = scale), obj);
        obj['setDisplaySize'] = (w: number) => ((obj.scale = w / LANTERN_ART.glowSize), (obj['scaleX'] = obj.scale), obj);
        obj['setTint'] = (tint: number) => ((obj.tint = tint), obj);
        obj['setFlipY'] = (flip: boolean) => ((obj.flipY = flip), obj);
        obj['setBlendMode'] = (mode: number) => ((obj.blendMode = mode), obj);
        objects.push(obj);
        return obj;
    };
    const keys = new Set<string>(opts.art ? [LANTERN_ART.texture, LANTERN_ART.blankTexture, LANTERN_ART.glowTexture] : []);
    const frames = new Set<string>();
    const sheet = {
        has: (frame: string) => frames.has(frame),
        add: vi.fn((frame: string) => frames.add(frame)),
        getSourceImage: () => ({}),
    };
    const scene = {
        cameras: { main: { width: 640, height: 360, zoom: 3 } },
        add: {
            rectangle: make('rectangle'),
            circle: make('circle'),
            ellipse: make('ellipse'),
            container: make('container'),
            image: make('image'),
        },
        tweens: {
            add: (config: { onComplete?: () => void } & Record<string, unknown>) => {
                tweens.push(config);
                if (config['repeat'] !== -1) config.onComplete?.();
            },
            killTweensOf: vi.fn(),
        },
        events: {
            on: (event: string, fn: (...args: unknown[]) => void) => {
                if (!listeners.has(event)) listeners.set(event, new Set());
                listeners.get(event)!.add(fn);
            },
            once: (event: string, fn: (...args: unknown[]) => void) => {
                if (!listeners.has(event)) listeners.set(event, new Set());
                listeners.get(event)!.add(fn);
            },
            off: (event: string, fn: (...args: unknown[]) => void) => listeners.get(event)?.delete(fn),
        },
        time: { delayedCall: (_ms: number, fn: () => void) => fn() },
        ...(opts.art
            ? {
                  assetUrl: (path: string) => `https://cdn.test/${path}`,
                  load: {},
                  textures: { exists: (key: string) => keys.has(key), get: () => sheet, addCanvas: vi.fn() },
              }
            : {}),
    } as unknown as Phaser.Scene;
    const emit = (event: string, ...args: unknown[]) => {
        for (const fn of [...(listeners.get(event) ?? [])]) fn(...args);
    };
    return { scene, objects, tweens, listeners, emit, sheet };
}

describe('the festival lanterns: art', () => {
    it('draws each lantern as the paper lantern’s body, its reflection under it, over a soft additive glow', async () => {
        const { scene, objects, sheet } = fakeScene({ art: true });
        // No sky bands (rectangles of their own) in this one.
        const water = setLanterns(scene, { reducedMotion: true, sky: false });
        await water.launch([{ x: 10, y: 20 }, { x: 40, y: 20, blank: true }]);
        // The hook and handle are cut off: the body is its own frame.
        expect(sheet.add).toHaveBeenCalledWith(LANTERN_ART.frame, 0, LANTERN_ART.body.x, LANTERN_ART.body.y, LANTERN_ART.body.width, LANTERN_ART.body.height);
        const images = objects.filter(obj => obj.kind === 'image');
        const glows = images.filter(obj => obj.args[0] === LANTERN_ART.glowTexture);
        expect(glows).toHaveLength(2);
        for (const glow of glows) {
            expect(glow.blendMode).toBe(BLEND_ADD);
            expect(glow.tint).toBe(LANTERN.glow);
        }
        const papers = images.filter(obj => obj.args[0] !== LANTERN_ART.glowTexture && !obj.flipY);
        const reflections = images.filter(obj => obj.flipY);
        // The named one is the red paper; the blank one the white bake.
        expect(papers.map(obj => obj.args)).toEqual([
            [LANTERN_ART.texture, LANTERN_ART.frame],
            [LANTERN_ART.blankTexture, undefined],
        ]);
        expect(reflections).toHaveLength(2);
        for (const reflection of reflections) {
            expect(reflection.y).toBeGreaterThan(0);
            expect(reflection.alpha).toBe(LANTERN.reflectionAlpha);
        }
        for (const paper of papers) expect(paper.scale).toBe(LANTERN.scale);
        // No rectangle lantern and no flat disc where the art came.
        expect(objects.some(obj => obj.kind === 'rectangle' || obj.kind === 'circle')).toBe(false);
        water.destroy();
    });

    it("draws the glow in the place's own color where it is given one", async () => {
        const { scene, objects } = fakeScene({ art: true });
        await setLanterns(scene, { reducedMotion: true, sky: false, glowColor: 0xff4a28 }).launch([{ x: 10, y: 20 }]);
        expect(objects.filter(obj => obj.args[0] === LANTERN_ART.glowTexture).map(obj => obj.tint)).toEqual([0xff4a28]);
    });

    it('falls back to the paper shapes over a plain glow where the art does not come', async () => {
        const { scene, objects } = fakeScene();
        const water = setLanterns(scene, { reducedMotion: true });
        await water.launch([{ x: 0, y: 0 }]);
        expect(objects.filter(obj => obj.kind === 'rectangle').length).toBeGreaterThan(0);
        expect(objects.filter(obj => obj.kind === 'circle')).toHaveLength(1);
        expect(peekLanternArt(scene)).toBeNull();
        water.destroy();
    });

    it("bakes the stand-in's red paper white and leaves its gold cap, its candle and its outline alone", () => {
        const px = (r: number, g: number, b: number, a = 255) => [r, g, b, a];
        // Paper, its shadow, the gold cap, the candle's light, the outline, a clear pixel.
        const source = new Uint8ClampedArray([
            ...px(201, 41, 36), ...px(158, 32, 45), ...px(196, 133, 77), ...px(247, 184, 77), ...px(11, 4, 2), ...px(201, 41, 36, 0),
        ]);
        const out = blankLanternPixels(source);
        const at = (i: number) => [...out.slice(i * 4, i * 4 + 4)];
        const [paperR, paperG, paperB] = at(0);
        // White paper, warm: every channel high and close together.
        expect(Math.min(paperR, paperG, paperB)).toBeGreaterThan(180);
        expect(paperR - paperB).toBeLessThan(50);
        // The shadow stays darker than the paper.
        expect(at(1)[0]).toBeLessThan(paperR);
        for (const i of [2, 3, 4, 5]) expect(at(i)).toEqual([...source.slice(i * 4, i * 4 + 4)]);
    });
});

describe('the festival lanterns: the flame', () => {
    it('flickers between 0 and 1, never in step for two lanterns, and is the same for the same time', () => {
        const samples = Array.from({ length: 400 }, (_, i) => lanternFlicker(i * 37, 1));
        expect(Math.min(...samples)).toBeGreaterThanOrEqual(0);
        expect(Math.max(...samples)).toBeLessThanOrEqual(1);
        expect(Math.max(...samples) - Math.min(...samples)).toBeGreaterThan(0.4);
        expect(lanternFlicker(1234, 3)).toBe(lanternFlicker(1234, 3));
        expect(lanternFlicker(1234, 3)).not.toBe(lanternFlicker(1234, 4));
    });

    it('moves each lit glow and warms its paper every frame with motion on', async () => {
        const { scene, objects, emit } = fakeScene({ art: true });
        const water = setLanterns(scene, {});
        await water.launch([{ x: 0, y: 0 }]);
        const glow = objects.find(obj => obj.args[0] === LANTERN_ART.glowTexture)!;
        const paper = objects.find(obj => obj.args[0] === LANTERN_ART.texture && !obj.flipY)!;
        const seen = new Set<number>();
        for (let t = 0; t < 2000; t += 97) {
            emit('update', t, 16);
            seen.add(glow.alpha);
        }
        expect(seen.size).toBeGreaterThan(5);
        expect(Math.max(...seen)).toBeLessThanOrEqual(LANTERN.flickerAlpha);
        expect(Math.min(...seen)).toBeGreaterThanOrEqual(LANTERN.glowAlpha * LANTERN.flickerLow - 1e-9);
        expect(paper.tint).toBeDefined();
        water.destroy();
    });

    it('under reduced motion: no tween, no flicker, every lantern lit where it rests', async () => {
        const { scene, objects, tweens, emit } = fakeScene({ art: true });
        const water = setLanterns(scene, { reducedMotion: true });
        await water.launch([{ x: 0, y: 0, drift: { x: 4, y: 20 } }]);
        expect(tweens).toEqual([]);
        const body = objects.find(obj => obj.kind === 'container')!;
        expect([body.x, body.y]).toEqual([4, 20]);
        const glow = objects.find(obj => obj.args[0] === LANTERN_ART.glowTexture)!;
        const before = glow.alpha;
        for (let t = 0; t < 2000; t += 97) emit('update', t, 16);
        expect(glow.alpha).toBe(before);
        water.destroy();
    });
});

describe('the festival lanterns: settled on the water (the afterglow)', () => {
    it('sets each lit where it rests, at the depth asked, bobbing, with no sky and no light-up', async () => {
        const { scene, objects, tweens } = fakeScene({ art: true });
        const water = setLanterns(scene, { depth: 3.5, sky: false, pond: { x: 0, y: 0, radiusX: 10, radiusY: 5 }, expected: 2 });
        await water.launch([{ x: 0, y: 0, drift: { x: 2, y: 30 } }, { x: 20, y: 0, drift: { x: -2, y: 24 } }], { settled: true });
        const bodies = objects.filter(obj => obj.kind === 'container');
        expect(bodies.map(obj => [obj.x, obj.y])).toEqual([[2, 30], [18, 24]]);
        for (const body of bodies) expect(body.depth).toBe(3.5);
        // The pond's light one under the lanterns, and nothing over the view.
        // …a soft glow stretched over the water, never a flat ellipse.
        const pond = objects.find(obj => obj.depth === 2.5)!;
        expect(pond.kind).toBe('image');
        expect(pond.args[0]).toBe(LANTERN_ART.glowTexture);
        expect(pond.blendMode).toBe(BLEND_ADD);
        expect(pond.alpha).toBeCloseTo(0.22);
        expect(objects.some(obj => obj.kind === 'rectangle' || obj.kind === 'ellipse')).toBe(false);
        // Only the bob: no drift, no bloom.
        expect(tweens.length).toBe(2);
        for (const tween of tweens) expect(tween['repeat']).toBe(-1);
        const glows = objects.filter(obj => obj.args[0] === LANTERN_ART.glowTexture && obj !== pond);
        expect(glows).toHaveLength(2);
        for (const glow of glows) expect(glow.alpha).toBe(LANTERN.glowAlpha);
        water.destroy();
    });

    it("follows the town's light: a dim glow by day, the full one at night", async () => {
        const { scene, objects, emit } = fakeScene({ art: true });
        let level = 0.35;
        const water = setLanterns(scene, { reducedMotion: true, sky: false, glowLevel: () => level, pond: { x: 0, y: 0, radiusX: 10, radiusY: 5 } });
        await water.launch([{ x: 0, y: 0 }], { settled: true });
        const pond = objects.find(obj => obj.kind === 'image' && obj.depth !== undefined)!;
        const glow = objects.find(obj => obj.args[0] === LANTERN_ART.glowTexture && obj !== pond)!;
        expect(pond.alpha).toBeCloseTo(0.22 * 0.35);
        expect(glow.alpha).toBeCloseTo(LANTERN.glowAlpha * 0.35);
        level = 1;
        emit('update', 0, 16);
        expect(glow.alpha).toBeCloseTo(LANTERN.glowAlpha);
        expect(pond.alpha).toBeCloseTo(0.22);
        water.destroy();
    });

    it('defaults to the story depth, over the night tint', async () => {
        const { scene, objects } = fakeScene();
        const water = setLanterns(scene, { reducedMotion: true });
        await water.launch([{ x: 0, y: 0 }]);
        expect(objects.find(obj => obj.kind === 'container')!.depth).toBe(STORY_LIGHT_DEPTH + 2);
        water.destroy();
    });

    it("comes down with its scene's shutdown, and stops listening for frames", async () => {
        const { scene, objects, listeners, emit } = fakeScene({ art: true });
        const water = setLanterns(scene, {});
        await water.launch([{ x: 0, y: 0 }], { settled: true });
        expect(listeners.get('update')?.size).toBe(1);
        emit('shutdown');
        expect(listeners.get('update')?.size).toBe(0);
        for (const obj of objects) expect(obj.destroy).toHaveBeenCalled();
        // A second destroy is a no-op.
        water.destroy();
    });
});

describe('the festival lanterns: constants', () => {
    it("spells Phaser's ADD blend mode as Phaser numbers it", () => {
        const appRoot = [process.cwd(), join(process.cwd(), 'apps/pmd-online')]
            .find(root => existsSync(join(root, 'src/app/features/story')))!;
        const phaser = createRequire(join(appRoot, 'package.json')).resolve('phaser/package.json');
        const source = readFileSync(join(phaser, '..', 'src/renderer/BlendModes.js'), 'utf8');
        expect(Number(/\bADD:\s*(\d+)/.exec(source)?.[1])).toBe(BLEND_ADD);
    });

    it('draws the art body at the half-width the scenes space their lanterns by', () => {
        expect(LANTERN_ART.body.width * LANTERN.scale).toBe(LANTERN.radius * 2);
    });
});
