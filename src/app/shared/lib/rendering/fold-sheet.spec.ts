import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Scene } from 'phaser';
import { foldedFrameAt, foldSheet, foldSheetTexture, MIN_GPU_TEXTURE_PX, sheetExceeds, type FoldableSheet } from './fold-sheet';

/** Gust, as the CDN ships it: 52 frames of 80px in one 4160px row. */
const GUST: FoldableSheet = { key: 'Gust.None', rows: 1, frames_per_row: 52, frame_width: 80, frame_height: 80 };

interface AtlasData { frames: Record<string, { frame: { x: number; y: number; w: number; h: number } }> }

function fakeScene(limit: number | null, sheet: FoldableSheet) {
    let source: { width: number; height: number } = {
        width: sheet.frame_width * sheet.frames_per_row, height: sheet.frame_height * sheet.rows,
    };
    const remove = vi.fn();
    const add = vi.fn((_key: string, canvas: HTMLCanvasElement, _data: AtlasData) => { source = canvas; return {}; });
    const scene = {
        renderer: limit === null ? {} : { getMaxTextureSize: () => limit },
        textures: { get: () => ({ getSourceImage: () => source }), remove, addAtlasJSONHash: add },
    } as unknown as Scene;
    return { scene, remove, add };
}

function stubCanvas(context: object | null) {
    return vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
}

describe('folding an effect sheet the GPU cannot take', () => {
    afterEach(() => vi.restoreAllMocks());

    it('knows Gust is over a 4096px limit, and by how little', () => {
        expect(sheetExceeds(GUST, 4096)).toBe(true);
        expect(sheetExceeds(GUST, 4160)).toBe(false);
    });

    it('cuts one row into bands and keeps every frame apart', () => {
        const fold = foldSheet(GUST, 4096)!;
        expect(fold).toEqual({ cols: 51, bands: 2, width: 4080, height: 160 });
        expect(foldedFrameAt(GUST, fold, 0, 50)).toEqual({ x: 4000, y: 0 });
        expect(foldedFrameAt(GUST, fold, 0, 51)).toEqual({ x: 0, y: 80 });
    });

    it('keeps the directions of a sheet with several rows apart', () => {
        const sheet = { ...GUST, rows: 8, frames_per_row: 60 };
        const fold = foldSheet(sheet, MIN_GPU_TEXTURE_PX)!;
        const spots = new Set<string>();
        for (let row = 0; row < 8; row++) for (let col = 0; col < 60; col++) {
            const { x, y } = foldedFrameAt(sheet, fold, row, col);
            expect(x + 80).toBeLessThanOrEqual(fold.width);
            expect(y + 80).toBeLessThanOrEqual(fold.height);
            spots.add(`${x},${y}`);
        }
        expect(spots.size).toBe(480);
    });

    it('says so when no grid fits', () => {
        expect(foldSheet({ ...GUST, frame_width: 3000 }, MIN_GPU_TEXTURE_PX)).toBeNull();
        expect(foldSheet({ ...GUST, rows: 30 }, MIN_GPU_TEXTURE_PX)).toBeNull();
    });

    it('leaves the atlas alone on a GPU that takes it, and on the Canvas renderer', () => {
        for (const limit of [8192, null]) {
            const { scene, remove, add } = fakeScene(limit, GUST);
            expect(foldSheetTexture(scene, GUST)).toBe(true);
            expect(remove).not.toHaveBeenCalled();
            expect(add).not.toHaveBeenCalled();
        }
    });

    it('swaps in a copy that fits, under the same key and frame names, once', () => {
        const drawImage = vi.fn();
        stubCanvas({ drawImage });
        const { scene, remove, add } = fakeScene(4096, GUST);
        expect(foldSheetTexture(scene, GUST)).toBe(true);
        expect(remove).toHaveBeenCalledWith('Gust.None');
        const [key, canvas, data] = add.mock.calls[0];
        expect(key).toBe('Gust.None');
        expect([canvas.width, canvas.height]).toEqual([4080, 160]);
        expect(Object.keys(data.frames)).toHaveLength(52);
        expect(data.frames['Gust.None_000_051.png'].frame).toEqual({ x: 0, y: 80, w: 80, h: 80 });
        expect(drawImage.mock.lastCall?.slice(1)).toEqual([4080, 0, 80, 80, 0, 80, 80, 80]);
        // Another load of the same key in the batch: already folded.
        expect(foldSheetTexture(scene, GUST)).toBe(true);
        expect(add).toHaveBeenCalledTimes(1);
    });

    it('reports a copy it could not draw', () => {
        stubCanvas(null);
        const { scene, remove } = fakeScene(4096, GUST);
        expect(foldSheetTexture(scene, GUST)).toBe(false);
        expect(remove).not.toHaveBeenCalled();
    });
});
