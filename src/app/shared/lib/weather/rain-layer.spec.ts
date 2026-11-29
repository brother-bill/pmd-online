import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { mulberry32 } from '@singularity/pmd-contracts';
import { RainLayer, canvasRainPixelScale, type RainLayerOptions } from './rain-layer';
import { wrapInto } from './rain-field';
import { SQUARE_WEATHER_LOOK } from '../../../features/town/config/square-weather.config';
import { lightScene, STORY_LIGHT_DEPTH } from '../../../features/story/scenes/story-staging';

/**
 * The rain layer every rain shares (the dungeon's weather, the square's two
 * weathers, a story scene's rain): it is mounted already falling, so a scene
 * can fade in on it (owner playtest 2026-11-29: "it flashes over the scene
 * once it loads in"), and what it draws keeps to the world while the
 * graphics itself stays pinned to the camera.
 */

interface Line {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
}

function fakeScene() {
    const camera = { width: 1280, height: 720, zoom: 3, scrollX: 0, scrollY: 0 };
    const graphics = { lines: [] as Line[], rings: 0, draws: 0, x: 0, y: 0, scale: 1, scrollFactor: 1, alpha: 1, destroyed: false, name: '' };
    const g: Record<string, unknown> = {
        setScrollFactor: (v: number) => ((graphics.scrollFactor = v), g),
        setDepth: () => g,
        setAlpha: (v: number) => ((graphics.alpha = v), g),
        setName: (v: string) => ((graphics.name = v), g),
        setBlendMode: () => g,
        setPosition: (x: number, y: number) => ((graphics.x = x), (graphics.y = y), g),
        setScale: (v: number) => ((graphics.scale = v), g),
        clear: () => ((graphics.lines = []), (graphics.rings = 0), graphics.draws++, g),
        lineStyle: () => g,
        lineBetween: (x1: number, y1: number, x2: number, y2: number) => (graphics.lines.push({ x1, y1, x2, y2 }), g),
        strokeEllipse: () => (graphics.rings++, g),
        destroy: () => void (graphics.destroyed = true),
    };
    const listeners = new Map<string, Set<(time: number, delta: number) => void>>();
    const scene = {
        cameras: { main: camera },
        add: {
            graphics: () => g,
            rectangle: () => {
                const r: Record<string, unknown> = { setScrollFactor: () => r, setDepth: () => r, setAlpha: () => r, destroy: vi.fn() };
                return r;
            },
        },
        tweens: { killTweensOf: vi.fn() },
        events: {
            on: (event: string, fn: (time: number, delta: number) => void) => {
                if (!listeners.has(event)) listeners.set(event, new Set());
                listeners.get(event)!.add(fn);
            },
            off: (event: string, fn: (time: number, delta: number) => void) => listeners.get(event)?.delete(fn),
        },
    } as unknown as Phaser.Scene;
    return { scene, camera, graphics, listeners };
}

function options(overrides: Partial<RainLayerOptions> = {}): RainLayerOptions {
    return {
        // Every drop on the ground, so the camera's move is the one sum to check.
        profile: { ...SQUARE_WEATHER_LOOK.rain.profile, nearLayer: { share: 0, parallax: 1 } },
        velocity: SQUARE_WEATHER_LOOK.rain.velocity,
        pixelScale: 3,
        random: mulberry32(5),
        depth: 9005,
        alpha: 0.9,
        name: 'test:rain',
        ...overrides,
    };
}

describe('RainLayer', () => {
    it('is drawn the moment it is mounted, rings and all, pinned to the camera at 1 / zoom', () => {
        const { scene, graphics } = fakeScene();
        const layer = new RainLayer(scene, options());
        expect(graphics.lines.length).toBeGreaterThan(100);
        expect(graphics.rings).toBeGreaterThan(0);
        expect(layer.field.splashes.length).toBeGreaterThan(0);
        expect(graphics.scrollFactor).toBe(0);
        expect([graphics.x, graphics.y]).toEqual([640, 360]);
        expect(graphics.scale).toBeCloseTo(1 / 3);
        expect(graphics.alpha).toBe(0.9);
    });

    it('a drawn streak moves with the ground, not the camera, when the camera follows the leader', () => {
        const { scene, camera, graphics } = fakeScene();
        const layer = new RainLayer(scene, options());
        layer.update(0);
        const before = graphics.lines.map(line => ({ ...line }));
        const drops = layer.field.drops.map(d => ({ x: d.x }));
        camera.scrollX += 8;
        layer.update(0);
        const { x, w } = layer.field.bounds();
        // Every head moved 8 world px left on screen (24 canvas px at zoom 3), or wrapped out of sight.
        layer.field.drops.forEach((drop, i) => expect(drop.x).toBeCloseTo(wrapInto(drops[i].x - 24, x, w), 6));
        // And the drawn lines say the same (in the graphics' local px, which are canvas px).
        const moved = graphics.lines.filter((line, i) => before[i] && Math.abs(line.x2 - (before[i].x2 - 24)) < 1e-6);
        expect(moved.length).toBeGreaterThan(graphics.lines.length * 0.9);
    });

    it('no prewarm: drops mid-fall, but no ring has had time to form', () => {
        const { scene } = fakeScene();
        const layer = new RainLayer(scene, options({ prewarmMs: 0 }));
        expect(layer.field.splashes).toHaveLength(0);
        expect(layer.field.drops.length).toBeGreaterThan(0);
    });

    it('a still sheet never falls, and redraws only when the camera moved', () => {
        const { scene, camera, graphics } = fakeScene();
        const layer = new RainLayer(scene, options({ still: true, reducedMotion: true }));
        const sheet = layer.field.drops.map(d => [d.x, d.y]);
        const draws = graphics.draws;
        for (let frame = 0; frame < 30; frame++) layer.update(16);
        expect(graphics.draws).toBe(draws);
        expect(layer.field.drops.map(d => [d.x, d.y])).toEqual(sheet);
        camera.scrollY -= 5;
        layer.update(16);
        expect(graphics.draws).toBe(draws + 1);
        expect(layer.field.drops[0].y).not.toBe(sheet[0][1]);
    });

    it('destroy takes the graphics and its tweens down', () => {
        const { scene, graphics } = fakeScene();
        new RainLayer(scene, options()).destroy();
        expect(graphics.destroyed).toBe(true);
        expect((scene.tweens as unknown as { killTweensOf: ReturnType<typeof vi.fn> }).killTweensOf).toHaveBeenCalled();
    });

    it('draws thicker on a taller canvas, never under the dungeon scale', () => {
        expect(canvasRainPixelScale(360, 360)).toBe(2);
        expect(canvasRainPixelScale(1080, 360)).toBe(3);
        expect(canvasRainPixelScale(2160, 360)).toBe(6);
    });
});

describe("a story scene's rain (lightScene)", () => {
    it('is the shared layer, stepped each frame and unhooked on destroy', () => {
        const { scene, camera, graphics, listeners } = fakeScene();
        const light = lightScene(scene, 'night', { rain: true });
        expect(graphics.name).toBe('story-light:rain');
        expect(graphics.lines.length).toBeGreaterThan(0);
        expect(listeners.get('update')?.size).toBe(1);
        const [tick] = listeners.get('update')!;
        const draws = graphics.draws;
        camera.scrollX += 3;
        tick(0, 16);
        expect(graphics.draws).toBe(draws + 1);
        light.destroy();
        expect(listeners.get('update')?.size).toBe(0);
        expect(graphics.destroyed).toBe(true);
    });

    it('under reduced motion is a still sheet that still keeps to the map', () => {
        const { scene, camera, graphics, listeners } = fakeScene();
        lightScene(scene, 'night', { rain: true, reducedMotion: true });
        const [tick] = listeners.get('update')!;
        const draws = graphics.draws;
        tick(0, 16);
        expect(graphics.draws).toBe(draws);
        camera.scrollX += 3;
        tick(0, 16);
        expect(graphics.draws).toBe(draws + 1);
        expect(STORY_LIGHT_DEPTH).toBeGreaterThan(0);
    });
});
