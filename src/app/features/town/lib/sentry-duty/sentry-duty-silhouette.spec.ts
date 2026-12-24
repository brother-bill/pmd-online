import { describe, expect, it, vi } from 'vitest';

import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data';
import { SPRITE_STILL_CDN, SPRITE_STILL_ORIGIN, fakeSpriteFetch } from '../../../dungeon/lib/dungeon-player/sprite-still.testing';
import {
    SENTRY_SILHOUETTE_INK,
    loadSentrySilhouette,
    opaqueBounds,
    paintSilhouette,
    type SilhouetteCanvas,
    type SilhouetteContext,
} from './sentry-duty-silhouette';

/**
 * Sentry Duty's silhouette (owner 2026-12-19: the portrait's silhouette was
 * a black square, and dragging it showed the portrait). Accountable for:
 * the shape comes from the species' SPRITE sheet, the ink is painted INTO
 * the picture (so the picture holds no color to reveal), it is cropped to
 * the body, and a species with no sprite is the blank shape.
 */

interface FakeCanvas extends SilhouetteCanvas {
    readonly calls: string[];
    readonly ctx: SilhouetteContext & { drawn: unknown[][] };
}

/** A canvas whose pixels are `alpha` (one byte a pixel, row-major) and whose PNG names its size. */
function fakeCanvasFactory(alpha: (w: number, h: number) => number[]) {
    const made: FakeCanvas[] = [];
    const create = (width: number, height: number): SilhouetteCanvas => {
        const calls: string[] = [];
        const ctx = {
            globalCompositeOperation: 'source-over',
            fillStyle: '',
            drawn: [] as unknown[][],
            drawImage(...args: unknown[]) {
                ctx.drawn.push(args);
                calls.push('drawImage');
            },
            fillRect() {
                calls.push(`fillRect:${ctx.globalCompositeOperation}:${ctx.fillStyle}`);
            },
            getImageData(_x: number, _y: number, w: number, h: number) {
                const data = new Uint8ClampedArray(w * h * 4);
                alpha(w, h).forEach((a, i) => (data[i * 4 + 3] = a));
                return { data };
            },
        };
        const canvas: FakeCanvas = {
            width,
            height,
            calls,
            ctx,
            getContext: () => ctx,
            toDataURL: (type: string) => `data:${type};base64,${width}x${height}`,
        };
        made.push(canvas);
        return canvas;
    };
    return { create, made };
}

/** A body 2 wide and 3 tall at (1, 2) inside the frame. */
function bodyAt12(w: number, h: number): number[] {
    const out = new Array<number>(w * h).fill(0);
    for (let y = 2; y < 5; y++) for (let x = 1; x < 3; x++) out[y * w + x] = 255;
    return out;
}

describe('opaqueBounds', () => {
    it('finds the rect around every pixel with any alpha', () => {
        expect(opaqueBounds(rgbaOf(bodyAt12(6, 6)), 6, 6)).toEqual({ x: 1, y: 2, w: 2, h: 3 });
    });

    it('counts a faint edge pixel as body', () => {
        const alpha = new Array<number>(16).fill(0);
        alpha[15] = 1;
        expect(opaqueBounds(rgbaOf(alpha), 4, 4)).toEqual({ x: 3, y: 3, w: 1, h: 1 });
    });

    it('is null for an empty frame', () => {
        expect(opaqueBounds(rgbaOf(new Array<number>(9).fill(0)), 3, 3)).toBeNull();
    });
});

describe('paintSilhouette', () => {
    it('draws the frame, fills it with the ink over its own alpha, and crops to the body', () => {
        const { create, made } = fakeCanvasFactory(bodyAt12);
        const image = { atlas: true };
        const url = paintSilhouette(image, { x: 32, y: 40, w: 6, h: 6 }, create);
        expect(url).toBe('data:image/png;base64,2x3');
        const [sheet, out] = made;
        expect(sheet.ctx.drawn[0]).toEqual([image, 32, 40, 6, 6, 0, 0, 6, 6]);
        expect(sheet.calls).toEqual(['drawImage', `fillRect:source-in:${SENTRY_SILHOUETTE_INK}`]);
        // The crop copies the INKED canvas, never the atlas again.
        expect(out.ctx.drawn[0]).toEqual([sheet, 1, 2, 2, 3, 0, 0, 2, 3]);
    });

    it('is null for an empty frame or an unreadable canvas', () => {
        expect(paintSilhouette({}, { x: 0, y: 0, w: 4, h: 4 }, fakeCanvasFactory(w => new Array<number>(w * w).fill(0)).create)).toBeNull();
        const tainted = fakeCanvasFactory(() => {
            throw new Error('SecurityError: tainted');
        });
        expect(paintSilhouette({}, { x: 0, y: 0, w: 4, h: 4 }, tainted.create)).toBeNull();
        expect(paintSilhouette({}, { x: 0, y: 0, w: 0, h: 4 }, tainted.create)).toBeNull();
    });
});

describe('loadSentrySilhouette', () => {
    const resolveUrl = (rel: string) => SPRITE_STILL_ORIGIN + rel;

    it("paints from the species' sprite sheet (the Idle row facing down), not its portrait", async () => {
        const { create, made } = fakeCanvasFactory(bodyAt12);
        const loadImage = vi.fn(async (url: string) => ({ url }));
        const url = await loadSentrySilhouette({ resolveUrl, fetchJson: fakeSpriteFetch, loadImage, createCanvas: create }, 'Bulbasaur');
        expect(loadImage).toHaveBeenCalledExactlyOnceWith(`${SPRITE_STILL_ORIGIN}sprites/0001/0000/Idle-Anim.png`);
        // Row 0 (down), frame 0 of the fixture's 32x40 Idle sheet.
        expect(made[0].ctx.drawn[0].slice(1, 5)).toEqual([0, 0, 32, 40]);
        expect(url).toBe('data:image/png;base64,2x3');
        expect(url).not.toMatch(/bulbasaur|0001|sprites/i);
    });

    it('falls back to the Walk sheet for a species with no Idle', async () => {
        const loadImage = vi.fn(async (url: string) => ({ url }));
        const { create } = fakeCanvasFactory(bodyAt12);
        await loadSentrySilhouette({ resolveUrl, fetchJson: fakeSpriteFetch, loadImage, createCanvas: create }, 'Ivysaur');
        expect(loadImage).toHaveBeenCalledWith(`${SPRITE_STILL_ORIGIN}sprites/0002/0000/Walk-Anim.png`);
    });

    it("is the shape of the species' own form: a regional form's, a female forme's", async () => {
        const sheet = SPRITE_STILL_CDN['sprites/0001/manifest.json'] as { variants: Record<string, { animations: unknown }> };
        const { animations } = sheet.variants['0000'];
        const row = (path: string) => ({ animations, metadata: { id: path, name: path, path } });
        const manifest = {
            default_variant: '0000',
            variants: { '0000': row('0000'), '0001': row('0001'), '0000/0000/0002': row('0000_0000_0002') },
        };
        const fetchJson = async (url: string) =>
            url.endsWith('manifest.json') ? manifest : SPRITE_STILL_CDN['sprites/0001/0000/Idle-Anim.json'];
        const sheetOf = async (species: string) => {
            const loadImage = vi.fn(async (url: string) => ({ url }));
            await loadSentrySilhouette({ resolveUrl, fetchJson, loadImage, createCanvas: fakeCanvasFactory(bodyAt12).create }, species);
            return loadImage.mock.calls[0]?.[0];
        };
        expect(await sheetOf('Wormadam-Sandy')).toBe(`${SPRITE_STILL_ORIGIN}sprites/0413/0001/Idle-Anim.png`);
        expect(await sheetOf('Meowstic-F')).toBe(`${SPRITE_STILL_ORIGIN}sprites/0678/0000_0000_0002/Idle-Anim.png`);
        expect(await sheetOf('Meowstic')).toBe(`${SPRITE_STILL_ORIGIN}sprites/0678/0000/Idle-Anim.png`);
    });

    it('is the blank shape (null) for a species with no sprite, without a fetch', async () => {
        expect(getPMDSpriteInfo('Okidogi').hasSprite).toBe(false);
        const fetchJson = vi.fn(fakeSpriteFetch);
        const loadImage = vi.fn();
        expect(await loadSentrySilhouette({ resolveUrl, fetchJson, loadImage }, 'Okidogi')).toBeNull();
        expect(fetchJson).not.toHaveBeenCalled();
        expect(loadImage).not.toHaveBeenCalled();
    });

    it('is null when the sheet is missing or the atlas will not load', async () => {
        const { create } = fakeCanvasFactory(bodyAt12);
        const missing = vi.fn(async () => {
            throw new Error('404');
        });
        expect(await loadSentrySilhouette({ resolveUrl, fetchJson: missing, createCanvas: create }, 'Bulbasaur')).toBeNull();
        const broken = vi.fn(async () => {
            throw new Error('atlas failed');
        });
        expect(
            await loadSentrySilhouette({ resolveUrl, fetchJson: fakeSpriteFetch, loadImage: broken, createCanvas: create }, 'Bulbasaur'),
        ).toBeNull();
    });
});

function rgbaOf(alpha: readonly number[]): Uint8ClampedArray {
    const data = new Uint8ClampedArray(alpha.length * 4);
    alpha.forEach((a, i) => (data[i * 4 + 3] = a));
    return data;
}
