import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import { DarknessLayer, DARKNESS_DEPTH, type DarknessLayerDeps } from './darkness-layer';
import { visibleTiles, type VisibilityState } from './visible-tiles';

/**
 * The darkness mask (doc 30 §1.3) — the half that can be checked without a
 * GPU: that it paints black over the floor and erases holes where
 * `visibleTiles` says you can see, that it redraws once per STEP rather than
 * once per frame (the 60fps-on-phones constraint the render-texture approach
 * exists to satisfy), that a lit floor takes it down, and that nothing it
 * creates is ever tweened (`prefers-reduced-motion`: the mask edge must not
 * pulse, so it has no animation at all to turn off).
 *
 * The scene is a local double, as `weather-overlay.spec.ts` explains: the
 * shared `phaser-scene.fake` is shaped for the sprite/animation stack, and
 * this layer touches `add.renderTexture`, `make.image` and the canvas
 * texture registry.
 */

const TILE = DungeonConfig.TILE.TILE_SIZE;

interface FakeRenderTexture {
    x: number;
    y: number;
    width: number;
    height: number;
    depth: number;
    name: string;
    visible: boolean;
    destroyed: boolean;
    /** One entry per paint: the fills and erases, in order. */
    ops: string[];
    fills: { color: number; alpha: number }[];
    /** What reached the texture: erases land only on `render()` (below). */
    erases: { key: string; x: number; y: number; w: number; h: number }[];
    /** Erases buffered since the last `render()` — the stamp itself, as Phaser 4 holds it. */
    pending: FakeStamp[];
    clear(): void;
    fill(color: number, alpha: number): void;
    erase(stamp: FakeStamp): void;
    render(): void;
    setOrigin(): FakeRenderTexture;
    setDepth(v: number): FakeRenderTexture;
    setName(v: string): FakeRenderTexture;
    setVisible(v: boolean): FakeRenderTexture;
    destroy(): void;
}

interface FakeStamp {
    key: string;
    x: number;
    y: number;
    displayWidth: number;
    displayHeight: number;
    inDisplayList: boolean;
    setOrigin(): FakeStamp;
    setPosition(x: number, y: number): FakeStamp;
    setDisplaySize(w: number, h: number): FakeStamp;
    destroy(): void;
}

function fakeScene() {
    const textures = new Set<string>();
    let rt: FakeRenderTexture | undefined;
    const stamps: FakeStamp[] = [];
    const tweens: unknown[] = [];

    const makeStamp = (key: string): FakeStamp => {
        const stamp: FakeStamp = {
            key,
            x: 0,
            y: 0,
            displayWidth: 0,
            displayHeight: 0,
            inDisplayList: false,
            setOrigin: () => stamp,
            setPosition: (x, y) => ((stamp.x = x), (stamp.y = y), stamp),
            setDisplaySize: (w, h) => ((stamp.displayWidth = w), (stamp.displayHeight = h), stamp),
            destroy: () => undefined,
        };
        stamps.push(stamp);
        return stamp;
    };

    const scene = {
        add: {
            renderTexture: (x: number, y: number, width: number, height: number) => {
                const texture: FakeRenderTexture = {
                    x,
                    y,
                    width,
                    height,
                    depth: 0,
                    name: '',
                    visible: true,
                    destroyed: false,
                    ops: [],
                    fills: [],
                    erases: [],
                    pending: [],
                    clear: () => void texture.ops.push('clear'),
                    fill: (color, alpha) => {
                        texture.ops.push('fill');
                        texture.fills.push({ color, alpha });
                    },
                    // Phaser 4's DynamicTexture: `erase` pushes a DRAW command
                    // holding the game object by reference, and nothing is
                    // drawn until `render()` — so a stamp moved before the
                    // flush is drawn where it ended up.
                    erase: stamp => {
                        texture.ops.push(`erase:${stamp.key}`);
                        texture.pending.push(stamp);
                    },
                    render: () => {
                        for (const stamp of texture.pending.splice(0)) {
                            texture.erases.push({
                                key: stamp.key,
                                x: stamp.x,
                                y: stamp.y,
                                w: stamp.displayWidth,
                                h: stamp.displayHeight,
                            });
                        }
                    },
                    setOrigin: () => texture,
                    setDepth: v => ((texture.depth = v), texture),
                    setName: v => ((texture.name = v), texture),
                    setVisible: v => ((texture.visible = v), texture),
                    destroy: () => void (texture.destroyed = true),
                };
                rt = texture;
                return texture;
            },
        },
        make: {
            image: (config: { key: string }) => makeStamp(config.key),
        },
        textures: {
            exists: (key: string) => textures.has(key),
            createCanvas: (key: string, w: number, h: number) => {
                textures.add(key);
                return {
                    getContext: () => ({
                        fillStyle: '',
                        fillRect: vi.fn(),
                        createRadialGradient: () => ({ addColorStop: vi.fn() }),
                    }),
                    refresh: vi.fn(),
                    width: w,
                    height: h,
                };
            },
        },
        tweens: { add: (config: unknown) => (tweens.push(config), config) },
    } as unknown as DarknessLayerDeps['scene'];

    return {
        scene,
        stamps,
        tweens,
        rt: () => rt,
    };
}

/** The 20×10 floor of `visible-tiles.spec.ts`: room 0 is [5..9]×[3..6]. */
function state(darkness: 'none' | 'dim' | 'dark', lit = false): VisibilityState {
    return {
        darkness,
        lit,
        width: 20,
        height: 10,
        roomIndexAt: (x, y) => (x >= 5 && x <= 9 && y >= 3 && y <= 6 ? 0 : 0xff),
    };
}

function makeLayer() {
    const fake = fakeScene();
    const layer = new DarknessLayer({ scene: fake.scene, width: 20, height: 10 });
    return { ...fake, layer };
}

describe('DarknessLayer — mounting', () => {
    it('covers the floor plus a margin, above the entities and below the aim grid', () => {
        const { layer, rt } = makeLayer();
        const viewer = { x: 15, y: 8 };
        layer.update(visibleTiles(state('dark'), viewer), viewer);

        const texture = rt()!;
        expect(texture.depth).toBe(DARKNESS_DEPTH);
        expect(texture.name).toBe('darkness:mask');
        // Negative origin + oversize: the camera may see past the floor edge
        // and must find black there, not the scene's clear colour.
        expect(texture.x).toBeLessThan(0);
        expect(texture.width).toBeGreaterThan(20 * TILE);
        expect(texture.height).toBeGreaterThan(10 * TILE);
    });

    it('fills black at the balance alpha before erasing anything', () => {
        const { layer, rt } = makeLayer();
        const viewer = { x: 15, y: 8 };
        layer.update(visibleTiles(state('dark'), viewer), viewer);

        const texture = rt()!;
        expect(texture.fills).toEqual([{ color: 0x000000, alpha: BALANCE.darknessAlpha }]);
        expect(texture.ops[0]).toBe('clear');
        expect(texture.ops[1]).toBe('fill');
        expect(texture.ops.slice(2).every(op => op.startsWith('erase:'))).toBe(true);
        // …and every one of them reached the texture (Phaser 4 buffers
        // until `render()`).
        expect(texture.pending).toEqual([]);
        expect(texture.erases.length).toBe(texture.ops.length - 2);
    });

    it('never animates — a mask edge that pulsed would fail reduced motion', () => {
        const { layer, tweens } = makeLayer();
        const viewer = { x: 15, y: 8 };
        layer.update(visibleTiles(state('dark'), viewer), viewer);
        layer.update(visibleTiles(state('dark'), { x: 16, y: 8 }), { x: 16, y: 8 });
        expect(tweens).toEqual([]);
    });

    it('keeps its erase stamps OUT of the display list', () => {
        const { layer, stamps } = makeLayer();
        const viewer = { x: 5, y: 3 };
        layer.update(visibleTiles(state('dark'), viewer), viewer);
        expect(stamps.length).toBeGreaterThan(0);
        expect(stamps.every(s => !s.inDisplayList)).toBe(true);
    });
});

describe('DarknessLayer — what it erases', () => {
    it('erases one soft circle, sized to the sight radius plus its fade', () => {
        const { layer, rt } = makeLayer();
        const viewer = { x: 15, y: 8 };
        layer.update(visibleTiles(state('dark'), viewer), viewer);

        const circles = rt()!.erases.filter(e => e.key.startsWith('darkness:falloff'));
        expect(circles).toHaveLength(1);
        const reach = (BALANCE.darknessSightTiles.dark + BALANCE.darknessEdgeTiles + 0.5) * TILE;
        expect(circles[0].w).toBeCloseTo(reach * 2);
        expect(circles[0].h).toBeCloseTo(reach * 2);
    });

    it('in a hall, the circle is the ONLY hole — no rectangles', () => {
        const { layer, rt } = makeLayer();
        const viewer = { x: 15, y: 8 };
        layer.update(visibleTiles(state('dark'), viewer), viewer);
        expect(rt()!.erases.filter(e => e.key === 'darkness:solid')).toEqual([]);
    });

    it('in a room, erases the room as rectangles as well', () => {
        const { layer, rt } = makeLayer();
        const viewer = { x: 5, y: 3 };
        layer.update(visibleTiles(state('dark'), viewer), viewer);

        const rects = rt()!.erases.filter(e => e.key === 'darkness:solid');
        expect(rects.length).toBeGreaterThan(0);
        // Runs, not tiles: the room plus its ring is 42 tiles and this is a
        // handful of rows. A per-tile mask is the thing the design forbids.
        expect(rects.length).toBeLessThan(12);
        expect(rects.every(r => r.h === TILE)).toBe(true);
        expect(rects.every(r => r.w >= TILE)).toBe(true);
    });

    it('erases the WHOLE room, walker or no walker — no crescent in the fade', () => {
        // The bug this pins: keying the rectangles off distance from the
        // walker left the circle's fade band painted across the room floor.
        // The room is [4..10]x[2..7] with its ring, so every row of it is one
        // full-width run wherever the walker stands.
        const { layer, rt } = makeLayer();
        for (const viewer of [
            { x: 5, y: 3 },
            { x: 7, y: 4 },
            { x: 9, y: 6 },
        ]) {
            // The fake accumulates every op, so each pass reads its own tail.
            const from = rt()?.erases.length ?? 0;
            layer.update(visibleTiles(state('dark'), viewer), viewer);
            const rects = rt()!.erases.slice(from).filter(e => e.key === 'darkness:solid');
            expect(rects).toHaveLength(6); // rows 2..7 of the ringed room
            expect(rects.every(r => r.w === 7 * TILE)).toBe(true);
            // …one per ROW: the eraser moves between runs, and a flush that
            // came after the moves would stamp all six on the last row.
            expect(new Set(rects.map(r => r.y)).size).toBe(6);
        }
    });
});

describe('DarknessLayer — when it redraws', () => {
    it('repaints on a step, and not on the frames between', () => {
        const { layer, rt } = makeLayer();
        const first = { x: 15, y: 8 };
        layer.update(visibleTiles(state('dark'), first), first);
        const afterFirst = rt()!.ops.length;

        // Same tile, ten more frames.
        for (let i = 0; i < 10; i++) layer.update(visibleTiles(state('dark'), first), first);
        expect(rt()!.ops.length).toBe(afterFirst);

        const second = { x: 16, y: 8 };
        layer.update(visibleTiles(state('dark'), second), second);
        expect(rt()!.ops.length).toBeGreaterThan(afterFirst);
    });

    it('hides the mask on a lit floor and shows it again when darkness returns', () => {
        const { layer, rt } = makeLayer();
        const viewer = { x: 15, y: 8 };
        layer.update(visibleTiles(state('dark'), viewer), viewer);
        expect(layer.isMasking()).toBe(true);

        // A Luminous Orb: the same floor, now lit.
        layer.update(visibleTiles(state('dark', true), viewer), viewer);
        expect(rt()!.visible).toBe(false);
        expect(layer.isMasking()).toBe(false);

        layer.update(visibleTiles(state('dark'), viewer), viewer);
        expect(layer.isMasking()).toBe(true);
    });

    it('a null area (an undarkened floor) never paints at all', () => {
        const { layer, rt } = makeLayer();
        layer.update(null, { x: 15, y: 8 });
        expect(rt()).toBeUndefined();
        expect(layer.isMasking()).toBe(false);
    });

    it('destroy takes the texture down', () => {
        const { layer, rt } = makeLayer();
        const viewer = { x: 15, y: 8 };
        layer.update(visibleTiles(state('dark'), viewer), viewer);
        const texture = rt()!;
        layer.destroy();
        expect(texture.destroyed).toBe(true);
        expect(layer.isMasking()).toBe(false);
    });
});
