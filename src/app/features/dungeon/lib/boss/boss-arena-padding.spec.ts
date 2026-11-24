import { arenaPaddingPixels, mountArenaPadding, type RgbaPixels } from './boss-arena-padding';
import Phaser from 'phaser';
import type { Scene } from 'phaser';

const TUNING = { paddingCellPx: 8, paddingFadePx: 160, paddingBlurCells: 2 };

/** A painting: hard-edged 8 px stripes of red and blue, opaque. */
function striped(width: number, height: number): RgbaPixels {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const red = Math.floor(x / 8) % 2 === 0;
            data.set(red ? [220, 40, 40, 255] : [40, 40, 220, 255], (y * width + x) * 4);
        }
    }
    return { width, height, data };
}

function solid(width: number, height: number, rgb: [number, number, number]): RgbaPixels {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) data.set([...rgb, 255], i * 4);
    return { width, height, data };
}

const texel = (p: RgbaPixels, x: number, y: number) => Array.from(p.data.slice((y * p.width + x) * 4, (y * p.width + x) * 4 + 4));
const luma = (p: RgbaPixels, x: number, y: number) => {
    const [r, g, b] = texel(p, x, y);
    return (r + g + b) / 3;
};

describe('boss arena padding', () => {
    it('is the painting in cells plus a fade margin on every side, opaque everywhere', () => {
        const pad = arenaPaddingPixels(solid(432, 350, [100, 150, 200]), TUNING);
        expect(pad.marginCells).toBe(20);
        expect(pad.width).toBe(54 + 40);
        expect(pad.height).toBe(Math.ceil(350 / 8) + 40);
        for (let i = 3; i < pad.data.length; i += 4) expect(pad.data[i]).toBe(255);
    });

    it("extends the painting's own edge color: next to the edge it is that color, far out it is black", () => {
        const pad = arenaPaddingPixels(solid(160, 160, [100, 150, 200]), TUNING);
        const m = pad.marginCells;
        // The first texel past the left edge: the edge color, barely dimmed.
        const [r, g, b] = texel(pad, m - 1, m + 5);
        expect(r).toBeGreaterThan(90);
        expect(g).toBeGreaterThan(135);
        expect(b).toBeGreaterThan(180);
        expect(b / r).toBeCloseTo(2, 1);
        // The outermost ring is black: the camera's background, so no seam.
        for (let x = 0; x < pad.width; x++) {
            expect(luma(pad, x, 0)).toBeLessThan(1);
            expect(luma(pad, x, pad.height - 1)).toBeLessThan(1);
        }
        for (let y = 0; y < pad.height; y++) {
            expect(luma(pad, 0, y)).toBeLessThan(1);
            expect(luma(pad, pad.width - 1, y)).toBeLessThan(1);
        }
    });

    it('darkens steadily with distance from the painting, with no step', () => {
        const pad = arenaPaddingPixels(solid(160, 160, [200, 200, 200]), TUNING);
        const m = pad.marginCells;
        const y = m + 10;
        let previous = Infinity;
        for (let x = m - 1; x >= 0; x--) {
            const now = luma(pad, x, y);
            expect(now).toBeLessThanOrEqual(previous);
            if (previous !== Infinity) expect(previous - now).toBeLessThan(200 * 0.12);
            previous = now;
        }
    });

    it('never has a hard edge, even past a painting made of hard edges', () => {
        const pad = arenaPaddingPixels(striped(160, 96), TUNING);
        const m = pad.marginCells;
        let worst = 0;
        for (let y = 0; y < pad.height; y++) {
            for (let x = 1; x < pad.width; x++) {
                // Only the padding itself: the painting covers its own cells.
                const inside = (px: number) => px >= m && px < pad.width - m && y >= m && y < pad.height - m;
                if (inside(x) || inside(x - 1)) continue;
                const a = texel(pad, x, y), b = texel(pad, x - 1, y);
                worst = Math.max(worst, ...[0, 1, 2].map(c => Math.abs(a[c] - b[c])));
            }
        }
        // The stripes jump 180 levels between neighbors; the padding moves an
        // eighth of that at most, over a texel 8 world px (40 screen px) wide.
        expect(worst).toBeLessThan(180 / 8);
    });

    it('ignores transparent source pixels when averaging', () => {
        const source = solid(16, 16, [0, 200, 0]);
        for (let i = 0; i < 16 * 16; i += 2) source.data[i * 4 + 3] = 0;
        for (let i = 0; i < 16 * 16; i += 2) source.data.set([255, 0, 0], i * 4);
        const pad = arenaPaddingPixels(source, { ...TUNING, paddingBlurCells: 0 });
        const [r, g] = texel(pad, pad.marginCells, pad.marginCells);
        expect(r).toBe(0);
        expect(g).toBe(200);
    });

    it('mounts LINEAR-filtered under the painting, its painting cells stretched onto the painting', () => {
        const putImageData = vi.fn();
        const canvas = {
            getContext: () => ({ createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData }),
            refresh: vi.fn(), setFilter: vi.fn(),
        };
        const image = {
            setOrigin: vi.fn().mockReturnThis(), setScale: vi.fn().mockReturnThis(),
            setDepth: vi.fn().mockReturnThis(), setName: vi.fn().mockReturnThis(),
        };
        const add = { image: vi.fn(() => image) };
        const textures = { exists: vi.fn(() => true), remove: vi.fn(), createCanvas: vi.fn(() => canvas) };
        const scene = { textures, add } as unknown as Scene;
        const pad = arenaPaddingPixels(solid(436, 352, [10, 20, 30]), TUNING);
        const painted = { x: 36, y: 28, width: 436, height: 352 };
        expect(mountArenaPadding(scene, 'boss-arena-padding:mt-thunder', painted, pad, -2)).toBe(image);
        // A stale texture under the key from an earlier visit is replaced.
        expect(textures.remove).toHaveBeenCalledWith('boss-arena-padding:mt-thunder');
        expect(textures.createCanvas).toHaveBeenCalledWith('boss-arena-padding:mt-thunder', pad.width, pad.height);
        expect(putImageData).toHaveBeenCalledOnce();
        expect(canvas.setFilter).toHaveBeenCalledWith(Phaser.Textures.FilterMode.LINEAR);
        const scaleX = 436 / 55; // 436 px over ceil(436 / 8) = 55 cells
        const scaleY = 352 / 44;
        expect(image.setScale).toHaveBeenCalledWith(scaleX, scaleY);
        expect(add.image).toHaveBeenCalledWith(36 - pad.marginCells * scaleX, 28 - pad.marginCells * scaleY, 'boss-arena-padding:mt-thunder');
        expect(image.setDepth).toHaveBeenCalledWith(-2);
    });

    it('mounts nothing without a 2D context', () => {
        const scene = {
            textures: { exists: () => false, remove: vi.fn(), createCanvas: () => ({ getContext: () => null }) },
            add: { image: vi.fn() },
        } as unknown as Scene;
        const pad = arenaPaddingPixels(solid(16, 16, [1, 2, 3]), TUNING);
        expect(mountArenaPadding(scene, 'k', { x: 0, y: 0, width: 16, height: 16 }, pad, -2)).toBeNull();
        expect(scene.add.image).not.toHaveBeenCalled();
    });
});
