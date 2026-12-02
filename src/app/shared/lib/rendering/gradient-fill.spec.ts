import { GRADIENT_BANDS, fillGradientRect, gradientCells, type GradientGraphics } from './gradient-fill';

const CANVAS = { sys: { game: { renderer: { type: 1 } } } };
const WEBGL = { sys: { game: { renderer: { type: 2 } } } };

function recorder() {
    const calls: [string, ...number[]][] = [];
    const g: GradientGraphics = {
        fillGradientStyle: (...a: number[]) => calls.push(['fillGradientStyle', ...a]),
        fillStyle: (...a: number[]) => calls.push(['fillStyle', ...a]),
        fillRect: (...a: number[]) => calls.push(['fillRect', ...a]),
    };
    return { g, calls };
}

describe('fillGradientRect', () => {
    it('on WebGL is exactly the gradient fill every site made before', () => {
        const { g, calls } = recorder();
        fillGradientRect(g, WEBGL, { x: 1, y: 2, w: 30, h: 40 }, [0x10, 0x20, 0x30, 0x40], [1, 0.5, 0.25, 0]);
        expect(calls).toEqual([
            ['fillGradientStyle', 0x10, 0x20, 0x30, 0x40, 1, 0.5, 0.25, 0],
            ['fillRect', 1, 2, 30, 40],
        ]);
    });

    it('takes one alpha for all four corners, as fillGradientStyle does', () => {
        const { g, calls } = recorder();
        fillGradientRect(g, WEBGL, { x: 0, y: 0, w: 4, h: 4 }, [1, 1, 2, 2], 0.42);
        expect(calls[0]).toEqual(['fillGradientStyle', 1, 1, 2, 2, 0.42, 0.42, 0.42, 0.42]);
    });

    it('on Canvas never pushes a gradient command (Phaser misreads it there) and fills bands', () => {
        const { g, calls } = recorder();
        fillGradientRect(g, CANVAS, { x: 0, y: 0, w: 1920, h: 600 }, [0x1b0d3c, 0x1b0d3c, 0x0a0520, 0x0a0520]);
        expect(calls.some(([name]) => name === 'fillGradientStyle')).toBe(false);
        expect(calls.filter(([name]) => name === 'fillRect')).toHaveLength(GRADIENT_BANDS);
        expect(calls[0]![0]).toBe('fillStyle');
    });

    it('on Canvas skips bands that would be fully transparent', () => {
        const { g, calls } = recorder();
        fillGradientRect(g, CANVAS, { x: 0, y: 0, w: 100, h: 10 }, [0, 0, 0, 0], [0, 0, 0, 0]);
        expect(calls).toEqual([]);
    });
});

describe('gradientCells', () => {
    const area = (cells: { w: number; h: number }[]) => cells.reduce((sum, c) => sum + c.w * c.h, 0);

    it('a vertical gradient is horizontal bands that tile the rect on whole pixels', () => {
        const cells = gradientCells({ x: 0, y: 0, w: 1920, h: 813 }, [0xff0000, 0xff0000, 0x0000ff, 0x0000ff], [1, 1, 1, 1]);
        expect(cells).toHaveLength(GRADIENT_BANDS);
        expect(cells.every(c => c.x === 0 && c.w === 1920)).toBe(true);
        for (let i = 1; i < cells.length; i++) expect(cells[i]!.y).toBe(cells[i - 1]!.y + cells[i - 1]!.h);
        expect(cells.every(c => Number.isInteger(c.y) && Number.isInteger(c.h))).toBe(true);
        expect(area(cells)).toBe(1920 * 813);
        // Top band near the top color, bottom band near the bottom one.
        expect(cells[0]!.color >> 16).toBeGreaterThan(0xf0);
        expect(cells.at(-1)!.color & 0xff).toBeGreaterThan(0xf0);
    });

    it('a corner fade varies on both axes (the letterbox corner) and blends alpha bilinearly', () => {
        const cells = gradientCells({ x: 10, y: 20, w: 64, h: 64 }, [0, 0, 0, 0], [0, 0, 0, 1], 4);
        expect(cells).toHaveLength(16);
        expect(area(cells)).toBe(64 * 64);
        const topLeft = cells[0]!;
        const bottomRight = cells.at(-1)!;
        expect(topLeft).toMatchObject({ x: 10, y: 20 });
        expect(topLeft.alpha).toBeCloseTo(0.125 * 0.125);
        expect(bottomRight.alpha).toBeCloseTo(0.875 * 0.875);
    });

    it('a flat rect is one cell, and an empty one none', () => {
        expect(gradientCells({ x: 0, y: 0, w: 5, h: 5 }, [7, 7, 7, 7], [0.5, 0.5, 0.5, 0.5])).toEqual([
            { x: 0, y: 0, w: 5, h: 5, color: 7, alpha: 0.5 },
        ]);
        expect(gradientCells({ x: 0, y: 0, w: 0, h: 5 }, [1, 2, 3, 4], [1, 1, 1, 1])).toEqual([]);
    });

    it('never cuts a band thinner than a pixel', () => {
        const cells = gradientCells({ x: 0, y: 0, w: 3, h: 2 }, [0, 0xffffff, 0, 0xffffff], [1, 1, 1, 1]);
        expect(cells).toHaveLength(3);
        expect(cells.every(c => c.w >= 1)).toBe(true);
    });
});
