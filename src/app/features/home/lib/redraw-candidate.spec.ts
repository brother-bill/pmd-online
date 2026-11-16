import type { RgbaImage } from '../../../shared/lib/wardrobe/wardrobe-art';
import { scoreFrontCandidate, scoreTurnCandidate } from './redraw-candidate';

const INK = [0x63, 0x5a, 0x63] as const;
const WOOD = [0xa0, 0x7a, 0x4a] as const;

function blank(width: number, height: number): RgbaImage {
    return { width, height, data: new Uint8Array(width * height * 4) };
}

function paint(image: RgbaImage, x: number, y: number, rgb: readonly number[]): void {
    image.data.set([...rgb, 255], (y * image.width + x) * 4);
}

/** A front-on box: an inked rectangle, wood inside, and an ink line under its top strip. */
function box(image: RgbaImage, rect: { x: number; y: number; w: number; h: number }, edgeRow: number | null): RgbaImage {
    for (let y = rect.y; y < rect.y + rect.h; y++) {
        for (let x = rect.x; x < rect.x + rect.w; x++) {
            const border = x === rect.x || y === rect.y || x === rect.x + rect.w - 1 || y === rect.y + rect.h - 1;
            paint(image, x, y, border || y === edgeRow ? INK : WOOD);
        }
    }
    return image;
}

/** A diamond-bottomed block: a crate drawn corner-on. */
function cornerOn(size: number): RgbaImage {
    const image = blank(size, size);
    const half = size / 2;
    for (let y = 0; y < size; y++) {
        const reach = y < half ? half : size - y;
        for (let x = Math.ceil(half - reach); x < Math.floor(half + reach); x++) paint(image, x, y, WOOD);
    }
    return image;
}

const CRATE = { sourcePx: { w: 24, h: 24 }, art: { w: 16, h: 16 }, footprint: { w: 1, h: 1 }, box: true };

describe('scoreFrontCandidate', () => {
    it('passes a front-on box that fills its width and has a cut, and reports the cut', () => {
        const score = scoreFrontCandidate(box(blank(24, 24), { x: 0, y: 0, w: 24, h: 24 }, 9), CRATE);
        expect(score.fails).toEqual([]);
        // The edge row 9 is the top strip's last row: (9 + 1) × 16 / 24 display px, to the half px.
        expect(score.boxTop).toBe(6.5);
        expect(score.stretch).toBeCloseTo(16 / 6.5);
        expect(score.fill).toBe(1);
    });

    it('fails a corner-on block whatever its size, as the live crate is', () => {
        const score = scoreFrontCandidate(cornerOn(24), CRATE);
        expect(score.baseShare).toBeLessThan(0.75);
        expect(score.fails.some(fail => fail.includes('corner-on'))).toBe(true);
    });

    it('fails a box with no line under its top: the audit could not cut it', () => {
        const score = scoreFrontCandidate(box(blank(24, 24), { x: 0, y: 0, w: 24, h: 24 }, null), CRATE);
        expect(score.boxTop).toBeNull();
        expect(score.fails).toContain('no box cut: no unbroken outline under the top');
    });

    it('fails a box that leaves its sides clear, where the 3D back panel would show', () => {
        const score = scoreFrontCandidate(box(blank(24, 24), { x: 4, y: 0, w: 16, h: 24 }, 9), CRATE);
        expect(score.fill).toBeCloseTo(16 / 24);
        expect(score.fails.some(fail => fail.includes('back panel'))).toBe(true);
    });

    it('fails clear rows under the feet, and a canvas the batch did not ask for', () => {
        const score = scoreFrontCandidate(box(blank(24, 27), { x: 0, y: 0, w: 24, h: 24 }, 9), CRATE);
        expect(score.feetGap).toBe(3);
        expect(score.fails).toContain('3 px clear under the feet');
        expect(score.fails).toContain('canvas 24×27, asked 24×24');
    });

    it('holds a card to neither the box measures nor a full width: a mailbox stands on a post', () => {
        const image = box(blank(24, 30), { x: 2, y: 0, w: 20, h: 14 }, null);
        box(image, { x: 10, y: 14, w: 4, h: 16 }, null);
        const score = scoreFrontCandidate(image, { sourcePx: { w: 24, h: 30 }, art: { w: 16, h: 20 }, footprint: { w: 1, h: 1 }, box: false });
        expect(score.fails).toEqual([]);
        expect(score.boxTop).toBeNull();
    });

    it('ranks a full-width candidate above a narrower one that also passes', () => {
        const spec = { ...CRATE, box: false };
        const wide = scoreFrontCandidate(box(blank(24, 24), { x: 0, y: 0, w: 24, h: 24 }, 9), spec);
        const narrow = scoreFrontCandidate(box(blank(24, 24), { x: 2, y: 0, w: 20, h: 24 }, 9), spec);
        expect(wide.score).toBeGreaterThan(narrow.score);
    });
});

describe('scoreTurnCandidate', () => {
    function strip(views: number, canvas: number, width: number, bottoms: readonly number[]): RgbaImage {
        const image = blank(views * canvas, canvas);
        for (let i = 0; i < views; i++) {
            const x = i * canvas + Math.floor((canvas - width) / 2);
            box(image, { x, y: bottoms[i] - 30, w: width, h: 31 }, null);
        }
        return image;
    }

    it("fits the S view as the pilot's registry row does: 48 px seen of 68, drawn 32 wide, one clear row", () => {
        // `driftwood_table`'s turnaround: art 45.5, feet 0.5 (furniture-registry.ts).
        const score = scoreTurnCandidate(strip(4, 68, 48, [66, 66, 66, 66]), { views: 4, canvas: 68, displayWidth: 32 });
        expect(score.fails).toEqual([]);
        expect(score.art).toBe(45.5);
        expect(score.feet).toBe(0.5);
    });

    it('fails views on different baselines, and a view with clear rows under it', () => {
        const score = scoreTurnCandidate(strip(2, 68, 48, [66, 62]), { views: 2, canvas: 68, displayWidth: 32 });
        expect(score.fails).toContain('baselines differ: 66, 62');
        expect(score.fails).toContain('view 1: 5 px clear under the base');
    });

    it('refuses a strip of the wrong shape before measuring it', () => {
        const score = scoreTurnCandidate(blank(68 * 8, 68), { views: 4, canvas: 68, displayWidth: 32 });
        expect(score.fails).toEqual(['strip 544×68, asked 272×68']);
        expect(score.art).toBeNull();
    });
});
