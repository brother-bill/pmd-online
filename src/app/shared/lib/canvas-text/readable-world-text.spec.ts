import type Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import {
    WORLD_TEXT_RESIZED,
    addWorldText,
    refreshWorldTextZoom,
    worldTextRaster,
    worldTextRasterOf,
} from './canvas-text';
import { RENDER_SCALE_CHANGED, installDevicePixelCanvas, renderScaleOf } from './device-pixel-canvas';
import {
    CANVAS_TEXT_SCALE_CHANGED,
    addReadableWorldText,
    isReadableWorldText,
    readableGrowth,
    readableWorldTextSize,
    setCanvasTextScale,
    stackedLineYs,
} from './screen-text-size';

/**
 * The readable rule, for every canvas label a player reads (owner
 * 2026-10-22: prompts "very hard to read" on the north side of town on a
 * phone, fine on the south; chat bubbles fine everywhere).
 *
 * The bubbles were already held to `BALANCE.canvasTextMinCssPx`
 * (`speech-bubble.spec.ts`); these hold `addReadableWorldText` to the same
 * sum, and to following everything that sum reads — zoom, render scale, the
 * canvas's CSS box and the player's text size — after the label is made.
 * The render scale comes from the real `installDevicePixelCanvas` over a
 * WebGL-renderer double, so a label hears it the way it does in the game.
 */
interface Screen {
    name: string;
    /** The game's width: 1920, or wider: the viewport's aspect (`gameWidthForViewport`). */
    gameWidth: number;
    /** The canvas's CSS width, as FIT sizes it. */
    cssWidth: number;
    dpr: number;
}

const PHONE_GAME_WIDTH = 2338;

const SCREENS: Screen[] = [
    { name: 'iPhone 13 Pro landscape (844 CSS, DPR 3)', gameWidth: PHONE_GAME_WIDTH, cssWidth: 844, dpr: 3 },
    { name: 'iPhone 13 Pro portrait (390 CSS, DPR 3)', gameWidth: PHONE_GAME_WIDTH, cssWidth: 390, dpr: 3 },
    { name: 'phone portrait at DPR 2', gameWidth: PHONE_GAME_WIDTH, cssWidth: 390, dpr: 2 },
    { name: 'desktop 1280x720 (DPR 1)', gameWidth: 1920, cssWidth: 1280, dpr: 1 },
    { name: 'desktop 1280x720 (DPR 1.5)', gameWidth: 1920, cssWidth: 1280, dpr: 1.5 },
    { name: 'desktop 2560x1440 (DPR 1)', gameWidth: 1920, cssWidth: 2560, dpr: 1 },
];

const cssPerGamePx = (screen: Screen): number => screen.cssWidth / screen.gameWidth;

interface Handler {
    fn: (...args: unknown[]) => unknown;
    ctx?: unknown;
}

function emitter() {
    const handlers = new Map<string, Handler[]>();
    const api = {
        on(event: string, fn: Handler['fn'], ctx?: unknown) {
            handlers.set(event, [...(handlers.get(event) ?? []), { fn, ctx }]);
            return api;
        },
        off(event: string, fn: Handler['fn'], ctx?: unknown) {
            handlers.set(
                event,
                (handlers.get(event) ?? []).filter(h => h.fn !== fn || (ctx !== undefined && h.ctx !== ctx)),
            );
            return api;
        },
        emit(event: string, ...args: unknown[]) {
            for (const h of [...(handlers.get(event) ?? [])]) h.fn.apply(h.ctx, args);
            return true;
        },
        count: () => [...handlers.values()].reduce((n, list) => n + list.length, 0),
    };
    return api;
}

let restoreDpr: (() => void) | null = null;
function setDpr(dpr: number): void {
    restoreDpr?.();
    const before = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
    Object.defineProperty(window, 'devicePixelRatio', { value: dpr, configurable: true });
    restoreDpr = () => {
        if (before) Object.defineProperty(window, 'devicePixelRatio', before);
        else delete (window as { devicePixelRatio?: number }).devicePixelRatio;
    };
}
const releases: (() => void)[] = [];
afterEach(() => {
    releases.splice(0).forEach(release => release());
    restoreDpr?.();
    restoreDpr = null;
});

/**
 * A game on `screen`: Phaser's `displayScale` (game px per CSS px), a
 * WebGL-renderer double under the real device-pixel canvas, and `turn()`,
 * which moves the canvas to another screen the way a resize does — the CSS
 * box first, then the scale manager's `resize`.
 */
function fakeGame(screen: Screen) {
    let current = screen;
    const box = () => ({ width: current.cssWidth, height: (current.cssWidth * 1080) / current.gameWidth });
    const renderer = {
        type: 2,
        isBooted: true,
        width: screen.gameWidth,
        height: 1080,
        resize(w: number, h: number) {
            renderer.width = w;
            renderer.height = h;
        },
        onResize: vi.fn(),
        on: vi.fn(),
        off: vi.fn(),
        render: vi.fn(),
    };
    const scale = {
        ...emitter(),
        gameSize: { width: screen.gameWidth, height: 1080 },
        displayScale: { x: 1 / cssPerGamePx(screen), y: 1 / cssPerGamePx(screen) },
    };
    scale.on('resize', renderer.onResize, renderer);
    const canvas = { width: screen.gameWidth, height: 1080, getBoundingClientRect: box };
    const game = { renderer, canvas, scale, events: emitter() };
    setDpr(screen.dpr);
    releases.push(installDevicePixelCanvas(game as unknown as Phaser.Game));
    const turn = (next: Screen): void => {
        current = next;
        setDpr(next.dpr);
        scale.gameSize = { width: next.gameWidth, height: 1080 };
        scale.displayScale = { x: 1 / cssPerGamePx(next), y: 1 / cssPerGamePx(next) };
        scale.emit('resize');
    };
    return { game, turn, listeners: () => scale.count() + game.events.count() };
}

type FakeGame = ReturnType<typeof fakeGame>['game'];

/** A Phaser Text double with what `addWorldText` and `makeWorldTextReadable` touch. */
function fakeScene(game: FakeGame) {
    const destroy: (() => void)[] = [];
    const own = emitter();
    const label = {
        active: true,
        text: '',
        style: { resolution: 0 },
        scaleX: 1,
        scaleY: 1,
        scene: undefined as unknown,
        setText: vi.fn(),
        setScale: vi.fn((x: number, y: number) => {
            label.scaleX = x;
            label.scaleY = y;
            return label;
        }),
        setResolution: vi.fn((value: number) => {
            label.style.resolution = value;
            return label;
        }),
        once: (event: string, fn: () => void) => {
            if (event === 'destroy') destroy.push(fn);
        },
        on: own.on,
        emit: own.emit,
        destroy: () => destroy.splice(0).forEach(fn => fn()),
    };
    const scene = {
        game,
        events: emitter(),
        cameras: { main: { zoom: 1 } },
        add: {
            text: (_x: number, _y: number, text: string, style: { resolution: number }) => {
                label.text = text;
                label.style.resolution = style.resolution;
                return label;
            },
        },
    };
    label.scene = scene;
    return { scene: scene as unknown as Phaser.Scene, label, camera: scene.cameras.main, sceneEvents: scene.events };
}

/** The glyph box's on-screen height in CSS px, as the label's raster draws it. */
function cssGlyphPx(label: unknown, zoom: number, screen: Screen): number {
    return worldTextRasterOf(label)!.sizeWorldPx * zoom * cssPerGamePx(screen);
}

/** A readable label made on `screen`. */
function readableOn(screen: Screen, zoom: number, sizeWorldPx: number) {
    const rig = fakeGame(screen);
    const made = fakeScene(rig.game);
    made.camera.zoom = zoom;
    addReadableWorldText(made.scene, zoom, 0, 0, 'Talk', sizeWorldPx);
    return { ...rig, ...made };
}

const MIN = BALANCE.canvasTextMinCssPx;

describe('readableWorldTextSize — the bubble rule, for any label', () => {
    it('raises the Guild Grounds prompt (12 world px at zoom 3) to the floor on a phone', () => {
        const phone = SCREENS[0];
        const before = 12 * 3 * cssPerGamePx(phone);
        expect(before, 'the bug: 13 CSS px on a landscape iPhone').toBeLessThan(MIN);
        const { game } = fakeGame(phone);
        const size = readableWorldTextSize(12, 3, renderScaleOf(game), game);
        expect(size * 3 * cssPerGamePx(phone)).toBeGreaterThanOrEqual(MIN - 1e-9);
    });

    it('leaves a label that already reads alone (desktop, and the Landing at zoom 5 on a phone)', () => {
        const desktop = fakeGame(SCREENS[3]).game;
        expect(readableWorldTextSize(12, 3, renderScaleOf(desktop), desktop)).toBe(12);
        const phone = fakeGame(SCREENS[0]).game;
        const landing = readableWorldTextSize(12, 5, renderScaleOf(phone), phone);
        // Not raised: only snapped to the raster's grid, as before.
        expect(Math.abs(landing - 12)).toBeLessThan(16 / (5 * renderScaleOf(phone).x));
    });

    it('is the player text size times the floor, like the DOM', () => {
        const phone = SCREENS[1];
        const { game } = fakeGame(phone);
        setCanvasTextScale(game, 2);
        const size = readableWorldTextSize(12, 3, renderScaleOf(game), game);
        expect(size * 3 * cssPerGamePx(phone)).toBeGreaterThanOrEqual(2 * MIN - 1e-9);
    });

    it('cannot measure a double without a canvas, so applies only the preference', () => {
        expect(readableWorldTextSize(12, 3, { x: 1, y: 1 }, {})).toBe(12);
        expect(readableWorldTextSize(12, 3, { x: 1, y: 1 }, null)).toBe(12);
    });
});

describe('addReadableWorldText — at or above the floor on every screen, at every zoom', () => {
    for (const screen of SCREENS) {
        for (const zoom of [1, 3, 4, 5]) {
            for (const size of [6, 8, 12, 26]) {
                it(`${screen.name}, zoom ${zoom}, ${size} world px`, () => {
                    const { game, label } = readableOn(screen, zoom, size);
                    const css = cssGlyphPx(label, zoom, screen);
                    expect(css).toBeGreaterThanOrEqual(MIN - 1e-6);
                    // Never smaller than it was authored to draw, give or take
                    // half the raster grid's step.
                    const renderScale = renderScaleOf(game);
                    const step = 16 / (zoom * renderScale.x);
                    expect(worldTextRasterOf(label)!.sizeWorldPx).toBeGreaterThan(size - step / 2 - 1e-9);
                    // Still one texel per device pixel: the floor re-rasters, it never stretches.
                    const raster = worldTextRasterOf(label)!;
                    expect(raster.scale * zoom * renderScale.x).toBeCloseTo(raster.resolution, 9);
                });
            }
        }
    }

    it('is marked readable, and a plain world label is not', () => {
        const phone = SCREENS[0];
        const { label } = readableOn(phone, 3, 12);
        expect(isReadableWorldText(label)).toBe(true);
        const plain = addWorldText(fakeScene(fakeGame(phone).game).scene, 3, 0, 0, 'Sign', 12);
        expect(isReadableWorldText(plain)).toBe(false);
    });
});

describe('a readable label follows its screen after it is made', () => {
    it('re-rasters when the phone turns (the canvas CSS box and render scale move)', () => {
        const landscape = SCREENS[0];
        const portrait = SCREENS[1];
        const { turn, label } = readableOn(landscape, 3, 12);
        const resized = vi.fn();
        label.on(WORLD_TEXT_RESIZED, resized);
        const before = worldTextRasterOf(label)!.sizeWorldPx;
        turn(portrait);
        expect(cssGlyphPx(label, 3, portrait)).toBeGreaterThanOrEqual(MIN - 1e-6);
        expect(worldTextRasterOf(label)!.sizeWorldPx).toBeGreaterThan(before);
        expect(resized).toHaveBeenCalled();
    });

    it('re-rasters when the CSS box alone moves (no render-scale event)', () => {
        const big = SCREENS[5];
        const { game, label } = readableOn(big, 3, 8);
        expect(worldTextRasterOf(label)!.sizeWorldPx).toBe(8);
        // Phaser's scale manager has the new box, and nothing else has
        // spoken yet: the label must not wait for the device canvas.
        const heard = vi.fn();
        game.events.on(RENDER_SCALE_CHANGED, heard);
        game.scale.displayScale = { x: 1 / 0.2, y: 1 / 0.2 };
        game.scale.emit('resize');
        expect(heard).not.toHaveBeenCalled();
        expect(worldTextRasterOf(label)!.sizeWorldPx * 3 * 0.2).toBeGreaterThanOrEqual(MIN - 1e-6);
    });

    it('re-rasters when the player changes their text size', () => {
        const desktop = SCREENS[3];
        const { game, label } = readableOn(desktop, 3, 12);
        // At preference 1 a desktop draws what a plain world label draws.
        const plain = worldTextRaster(3, 12, renderScaleOf(game)).sizeWorldPx;
        expect(worldTextRasterOf(label)!.sizeWorldPx).toBe(plain);
        const heard = vi.fn();
        game.events.on(CANVAS_TEXT_SCALE_CHANGED, heard);
        setCanvasTextScale(game, 1.5);
        expect(heard).toHaveBeenCalledWith(1.5);
        expect(worldTextRasterOf(label)!.sizeWorldPx).toBeGreaterThanOrEqual(18 - 1e-9);
        expect(worldTextRasterOf(label)!.sizeWorldPx).toBeGreaterThan(plain);
        // The same preference again is not news.
        heard.mockClear();
        setCanvasTextScale(game, 1.5);
        expect(heard).not.toHaveBeenCalled();
    });

    it('re-rasters at a new base zoom (the Landing width fit) and keeps the floor there', () => {
        const portrait = SCREENS[1];
        const { game, label } = readableOn(portrait, 3, 12);
        refreshWorldTextZoom(label as unknown as Phaser.GameObjects.Text, 5, game);
        expect(label.style.resolution).toBe(worldTextRasterOf(label)!.resolution);
        expect(cssGlyphPx(label, 5, portrait)).toBeGreaterThanOrEqual(MIN - 1e-6);
    });

    it('follows the LIVE camera zoom, down to the most zoomed-out camera in the game', () => {
        // Owner 2026-10-22: "readable at ANY zoom level". Made at the Guild
        // Grounds' 3, then the camera pulls out to the dungeon wheel's floor.
        for (const screen of SCREENS) {
            const { label, camera, sceneEvents } = readableOn(screen, 3, 12);
            camera.zoom = BALANCE.dungeonZoom.min;
            sceneEvents.emit('prerender');
            expect(cssGlyphPx(label, BALANCE.dungeonZoom.min, screen), screen.name).toBeGreaterThanOrEqual(MIN - 1e-6);
            // …and below it, where no shipped camera goes (the dev zoom keys' 0.5).
            camera.zoom = 0.5;
            sceneEvents.emit('prerender');
            expect(cssGlyphPx(label, 0.5, screen), screen.name).toBeGreaterThanOrEqual(MIN - 1e-6);
            // Back in, it is drawn as a plain label at that zoom would be.
            camera.zoom = 5;
            sceneEvents.emit('prerender');
            expect(cssGlyphPx(label, 5, screen), screen.name).toBeGreaterThanOrEqual(MIN - 1e-6);
        }
    });

    it('does nothing on a frame whose zoom did not move', () => {
        const { label, sceneEvents } = readableOn(SCREENS[0], 3, 12);
        const calls = label.setScale.mock.calls.length;
        sceneEvents.emit('prerender');
        sceneEvents.emit('prerender');
        expect(label.setScale).toHaveBeenCalledTimes(calls);
    });

    it('lets go of its scene listener when destroyed', () => {
        const { label, sceneEvents } = readableOn(SCREENS[0], 3, 12);
        expect(sceneEvents.count()).toBe(1);
        label.destroy();
        expect(sceneEvents.count()).toBe(0);
    });

    it('lets go of every game listener when destroyed', () => {
        const rig = fakeGame(SCREENS[0]);
        const before = rig.listeners();
        const { scene, label } = fakeScene(rig.game);
        addReadableWorldText(scene, 3, 0, 0, 'Talk', 12);
        expect(rig.listeners()).toBeGreaterThan(before);
        label.destroy();
        expect(rig.listeners()).toBe(before);
    });
});

describe('readableGrowth and stackedLineYs — what grows around a raised label', () => {
    it('is 1 for anything that is not a world label, and the grid snap for one the floor left alone', () => {
        expect(readableGrowth({})).toBe(1);
        expect(readableGrowth(null)).toBe(1);
        const { game, label } = readableOn(SCREENS[3], 4, 8);
        // 8 world px at zoom 4 on a 1280-wide desktop is 21 device px, which
        // the raster grid snaps down to 16: drawn as before the floor existed.
        expect(readableGrowth(label)).toBe(worldTextRaster(4, 8, renderScaleOf(game)).sizeWorldPx / 8);
    });

    it('is drawn size over asked size for a raised one', () => {
        const portrait = SCREENS[1];
        const { label } = readableOn(portrait, 3, 8);
        expect(readableGrowth(label)).toBeCloseTo(worldTextRasterOf(label)!.sizeWorldPx / 8, 9);
        expect(readableGrowth(label)).toBeGreaterThan(2);
    });

    it('leaves an unraised stack exactly where it was authored', () => {
        // The square's signpost: title at y, body 12 below, locked line 24 below.
        expect(stackedLineYs(100, 12, [1, 1, 1])).toEqual([100, 112, 124]);
    });

    it('spaces raised lines by their own growth, so none overlaps the one above', () => {
        expect(stackedLineYs(100, 12, [1.5, 2, 2])).toEqual([100, 124, 148]);
        // A growth under 1 (the raster grid's snap) never pulls a line up.
        expect(stackedLineYs(0, 12, [1, 0.9])).toEqual([0, 12]);
    });
});
