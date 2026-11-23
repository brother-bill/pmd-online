import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PmdAssetTextures } from './pmd-asset-textures';

/**
 * `PmdAssetTextures.atlasTiles` (#4727): a grid of one atlas's frames drawn
 * into ONE canvas texture, each atlas pixel one texel. The atlas comes from a
 * stubbed `fetch` and `Image`; the canvas records what is drawn where.
 */

const ATLAS = {
    frames: {
        tileset_0_floor_7: { frame: { x: 0, y: 0, w: 24, h: 24 } },
        tileset_1_floor_7: { frame: { x: 24, y: 0, w: 24, h: 24 } },
        tileset_0_wall_13: { frame: { x: 48, y: 24, w: 24, h: 24 } },
        odd_size: { frame: { x: 0, y: 48, w: 16, h: 16 } },
    },
};

interface Draw {
    readonly canvas: HTMLCanvasElement;
    readonly args: readonly number[];
}

let draws: Draw[];
let fetches: string[];
let smoothing: boolean[];

class StubImage {
    crossOrigin = '';
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(_value: string) {
        queueMicrotask(() => this.onload?.());
    }
}

beforeEach(() => {
    draws = [];
    fetches = [];
    smoothing = [];
    vi.stubGlobal('Image', StubImage);
    vi.stubGlobal('fetch', async (url: string) => {
        fetches.push(url);
        return { ok: true, url, json: async () => ATLAS } as unknown as Response;
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
        const context = {
            set imageSmoothingEnabled(value: boolean) {
                smoothing.push(value);
            },
            drawImage: (_image: unknown, ...args: number[]) => {
                draws.push({ canvas: context.canvas, args });
            },
            canvas: this,
        };
        return context as unknown as CanvasRenderingContext2D;
    } as never);
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

const textures = () => new PmdAssetTextures(relative => `https://cdn.test/${relative}`);

describe('PmdAssetTextures — a grid of atlas tiles as one texture', () => {
    it('lists an atlas\'s frame names', async () => {
        expect(await textures().atlasFrameNames('tilesets/TinyWoods/dungeon-atlas')).toEqual(Object.keys(ATLAS.frames));
        expect(fetches).toEqual(['https://cdn.test/tilesets/TinyWoods/dungeon-atlas.json']);
    });

    it('draws each tile at its place in the grid, row 0 at the top, pixel for pixel', async () => {
        const registry = textures();
        const tiles = ['tileset_0_floor_7', 'tileset_1_floor_7', 'tileset_0_floor_7', 'tileset_0_wall_13', 'tileset_0_floor_7', 'tileset_1_floor_7'];
        const texture = await registry.atlasTiles('tilesets/TinyWoods/dungeon-atlas', { cols: 3, rows: 2, tiles });
        const canvas = texture.image as HTMLCanvasElement;
        expect(canvas.width).toBe(72);
        expect(canvas.height).toBe(48);
        expect(smoothing).toEqual([false]);
        expect(draws.map(draw => draw.args)).toEqual([
            [0, 0, 24, 24, 0, 0, 24, 24],
            [24, 0, 24, 24, 24, 0, 24, 24],
            [0, 0, 24, 24, 48, 0, 24, 24],
            [48, 24, 24, 24, 0, 24, 24, 24],
            [0, 0, 24, 24, 24, 24, 24, 24],
            [24, 0, 24, 24, 48, 24, 24, 24],
        ]);
        for (const draw of draws) expect(draw.canvas).toBe(canvas);
        // Handed out as every registry texture is: sRGB, Nearest, no mipmaps (a surface sets its own sampling).
        expect(texture.colorSpace).toBe(THREE.SRGBColorSpace);
        expect(texture.magFilter).toBe(THREE.NearestFilter);
        expect(texture.generateMipmaps).toBe(false);
        // The same grid is one texture; another grid another.
        expect(await registry.atlasTiles('tilesets/TinyWoods/dungeon-atlas', { cols: 3, rows: 2, tiles: [...tiles] })).toBe(texture);
        const other = await registry.atlasTiles('tilesets/TinyWoods/dungeon-atlas', { cols: 6, rows: 1, tiles });
        expect(other).not.toBe(texture);
        // One atlas read for all of it.
        expect(fetches).toHaveLength(1);
        registry.dispose();
    });

    it('refuses a grid it cannot draw: a missing frame, a short list, tiles of two sizes', async () => {
        const registry = textures();
        const base = 'tilesets/TinyWoods/dungeon-atlas';
        await expect(registry.atlasTiles(base, { cols: 1, rows: 1, tiles: ['tileset_9_floor_7'] })).rejects.toThrow(/no frame/);
        await expect(registry.atlasTiles(base, { cols: 2, rows: 1, tiles: ['tileset_0_floor_7'] })).rejects.toThrow(/do not fill/);
        await expect(registry.atlasTiles(base, { cols: 2, rows: 1, tiles: ['tileset_0_floor_7', 'odd_size'] })).rejects.toThrow(/more than one size/);
        registry.dispose();
        await expect(registry.atlasTiles(base, { cols: 1, rows: 1, tiles: ['tileset_0_floor_7'] })).rejects.toThrow(/disposed/);
        await expect(registry.atlasFrameNames(base)).rejects.toThrow(/disposed/);
    });

    it('frees the tiles\' texture with the registry, and leaves the one-frame path as it was', async () => {
        const registry = textures();
        const base = 'tilesets/TinyWoods/dungeon-atlas';
        const woven = await registry.atlasTiles(base, { cols: 1, rows: 1, tiles: ['tileset_1_floor_7'] });
        const single = await registry.atlasFrame(base, 'tileset_1_floor_7');
        expect(single).not.toBe(woven);
        expect((single.image as HTMLCanvasElement).width).toBe(24);
        const disposed = vi.fn();
        woven.addEventListener('dispose', disposed);
        registry.dispose();
        expect(disposed).toHaveBeenCalledTimes(1);
    });
});
