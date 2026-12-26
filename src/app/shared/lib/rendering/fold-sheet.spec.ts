import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Scene } from 'phaser';
import { foldAtlasTexture, foldSheet, foldSheetTexture, MIN_GPU_TEXTURE_PX, sheetExceeds, type FoldableSheet } from './fold-sheet';

/** Gust, as the CDN ships it: 52 frames of 80px in one 4160px row. */
const GUST: FoldableSheet = { key: 'Gust.None', rows: 1, frames_per_row: 52, frame_width: 80, frame_height: 80 };

interface AtlasData { frames: Record<string, { frame: { x: number; y: number; w: number; h: number } }> }

/** `entries`: the loaded atlas's own JSON, as Phaser keeps it on each frame. */
function fakeScene(limit: number | null, sheet: FoldableSheet, entries: AtlasData['frames'] = {}) {
    let source: { width: number; height: number } = {
        width: sheet.frame_width * sheet.frames_per_row, height: sheet.frame_height * sheet.rows,
    };
    const remove = vi.fn();
    const add = vi.fn((_key: string, canvas: HTMLCanvasElement, _data: AtlasData) => { source = canvas; return {}; });
    const scene = {
        renderer: limit === null ? {} : { getMaxTextureSize: () => limit },
        textures: {
            get: () => ({
                getSourceImage: () => source,
                getFrameNames: () => Object.keys(entries),
                get: (name: string) => {
                    const { x, y, w, h } = entries[name].frame;
                    return { cutX: x, cutY: y, cutWidth: w, cutHeight: h, customData: entries[name] };
                },
            }),
            remove, addAtlasJSONHash: add,
        },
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
        expect([fold.width, fold.height]).toEqual([4080, 160]);
        expect(fold.cuts[50]).toEqual({ x: 4000, y: 0, w: 80, h: 80 });
        expect(fold.cuts[51]).toEqual({ x: 0, y: 80, w: 80, h: 80 });
    });

    it('keeps the directions of a sheet with several rows apart', () => {
        const sheet = { ...GUST, rows: 8, frames_per_row: 60 };
        const fold = foldSheet(sheet, MIN_GPU_TEXTURE_PX)!;
        const spots = new Set<string>();
        for (const { x, y } of fold.cuts) {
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

    it('folds an atlas by its own JSON, keeping each frame\'s name and the rest of its entry', () => {
        const drawImage = vi.fn();
        stubCanvas({ drawImage });
        // Cells of two sizes, named out of order, one trimmed: nothing a grid of equal cells could describe.
        const entries = {
            'Special2-Anim_000_001.png': { frame: { x: 3000, y: 0, w: 2000, h: 96 }, trimmed: false },
            'Special2-Anim_000_000.png': { frame: { x: 0, y: 0, w: 3000, h: 90 }, trimmed: true, sourceSize: { w: 3010, h: 96 }, spriteSourceSize: { x: 4, y: 6, w: 3000, h: 90 } },
        };
        const { scene, remove, add } = fakeScene(4096, { ...GUST, frame_width: 5000, frames_per_row: 1, frame_height: 96 }, entries);
        expect(foldAtlasTexture(scene, 'body')).toBe(true);
        expect(remove).toHaveBeenCalledWith('body');
        const [key, canvas, data] = add.mock.calls[0];
        expect(key).toBe('body');
        expect([canvas.width, canvas.height]).toEqual([3000, 186]);
        expect(data.frames).toEqual({
            'Special2-Anim_000_001.png': { ...entries['Special2-Anim_000_001.png'], frame: { x: 0, y: 0, w: 2000, h: 96 } },
            'Special2-Anim_000_000.png': { ...entries['Special2-Anim_000_000.png'], frame: { x: 0, y: 96, w: 3000, h: 90 } },
        });
        expect(drawImage.mock.calls.map(call => call.slice(1))).toEqual([
            [3000, 0, 2000, 96, 0, 0, 2000, 96],
            [0, 0, 3000, 90, 0, 96, 3000, 90],
        ]);
        // The next manager to use the sheet finds it folded.
        expect(foldAtlasTexture(scene, 'body')).toBe(true);
        expect(add).toHaveBeenCalledTimes(1);
    });

    it('never touches an atlas the GPU takes', () => {
        const { scene, remove, add } = fakeScene(8192, GUST, {});
        expect(foldAtlasTexture(scene, 'body')).toBe(true);
        expect(remove).not.toHaveBeenCalled();
        expect(add).not.toHaveBeenCalled();
    });

    it('reports a copy it could not draw', () => {
        stubCanvas(null);
        const { scene, remove } = fakeScene(4096, GUST);
        expect(foldSheetTexture(scene, GUST)).toBe(false);
        expect(remove).not.toHaveBeenCalled();
    });
});
