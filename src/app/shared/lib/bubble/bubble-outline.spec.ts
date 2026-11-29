import { describe, expect, it } from 'vitest';

import {
    BUBBLE_TAIL,
    BUBBLE_TAIL_SIDES,
    BUBBLE_TONES,
    LIGHT_BUBBLE_COLORS,
    bubbleOutline,
    bubbleRegionPath,
    paintBubbleOutline,
    type BubbleOutline,
    type BubbleOutlineSpec,
    type BubbleTailSide,
} from './bubble-outline';

/** Screen pixel → the color painted last there, the regions painted in order at `unit`. */
function rasterize(outline: BubbleOutline, colors: readonly string[], unit: number): Map<string, string> {
    const px = new Map<string, string>();
    outline.regions.forEach((rects, i) => {
        for (const r of rects) {
            for (let y = r.y * unit; y < (r.y + r.h) * unit; y++) {
                for (let x = r.x * unit; x < (r.x + r.w) * unit; x++) px.set(`${x},${y}`, colors[i]);
            }
        }
    });
    return px;
}

/**
 * Frame px `along` the tail's edge and `depth` (negative: toward the box,
 * -1 the tail's tip row) to the screen frame px for `side`: the inverse of
 * the routine's turn, so one set of assertions reads every side.
 */
function framePx(side: BubbleTailSide, along: number, depth: number): { x: number; y: number } {
    switch (side) {
        case 'bottom':
            return { x: along, y: depth };
        case 'top':
            return { x: along, y: -depth - 1 };
        case 'right':
            return { x: depth, y: along };
        case 'left':
            return { x: -depth - 1, y: along };
    }
}

/** Every screen pixel of one frame px. */
function colorsAt(px: Map<string, string>, side: BubbleTailSide, unit: number, along: number, depth: number): string[] {
    const { x, y } = framePx(side, along, depth);
    const out: string[] = [];
    for (let dy = 0; dy < unit; dy++) for (let dx = 0; dx < unit; dx++) out.push(px.get(`${x * unit + dx},${y * unit + dy}`) ?? 'none');
    return out;
}

const T = BUBBLE_TAIL.height;
const HALF = BUBBLE_TAIL.halfWidth;
/** The box's row that meets the tail, in `depth` terms. */
const JOIN = -T - 1;

describe('bubbleOutline — one silhouette, no border across the tail (owner 2026-11-29)', () => {
    for (const [tone, look] of Object.entries(BUBBLE_TONES)) {
        for (const side of BUBBLE_TAIL_SIDES) {
            for (const unit of [1, 2, 3]) {
                it(`${tone}, tail ${side}, ${unit}x: the join has no border pixel inside the tail's width`, () => {
                    const across = side === 'bottom' || side === 'top';
                    const outline = bubbleOutline({ width: across ? 20 : 9, height: across ? 9 : 20, side });
                    const px = rasterize(outline, [look.ink, look.fill], unit);
                    // Inside the tail's walls, on the box's row that meets it
                    // and on the tail's first row: fill only, every screen pixel.
                    for (let along = -HALF + 1; along < HALF - 1; along++) {
                        expect(colorsAt(px, side, unit, along, JOIN), `join at ${along}`).toEqual(Array(unit * unit).fill(look.fill));
                        expect(colorsAt(px, side, unit, along, -T), `tail top at ${along}`).toEqual(Array(unit * unit).fill(look.fill));
                    }
                    // The border turns straight down into each wall: ink over
                    // the wall's first pixel, and the wall itself.
                    for (const wall of [-HALF, HALF - 1]) {
                        expect(colorsAt(px, side, unit, wall, JOIN), `border over the wall at ${wall}`).toEqual(Array(unit * unit).fill(look.ink));
                        expect(colorsAt(px, side, unit, wall, -T), `wall at ${wall}`).toEqual(Array(unit * unit).fill(look.ink));
                    }
                    // …and the tip is ink, at the routine's origin.
                    expect(colorsAt(px, side, unit, -1, -1)).toEqual(Array(unit * unit).fill(look.ink));
                    expect(colorsAt(px, side, unit, 0, -1)).toEqual(Array(unit * unit).fill(look.ink));
                });
            }
        }
    }

    it('draws the same pixels on every side, turned', () => {
        const art = (side: BubbleTailSide): string => {
            const across = side === 'bottom' || side === 'top';
            const outline = bubbleOutline({ width: across ? 12 : 6, height: across ? 6 : 12, side });
            const px = rasterize(outline, ['#', '.'], 1);
            const rows: string[] = [];
            for (let depth = -10; depth < 0; depth++) {
                let row = '';
                for (let along = -6; along < 6; along++) row += px.get(`${framePx(side, along, depth).x},${framePx(side, along, depth).y}`) ?? ' ';
                rows.push(row);
            }
            return rows.join('\n');
        };
        expect(art('bottom')).toBe(
            [
                '  ########  ',
                ' #........# ',
                '#..........#',
                '#..........#',
                ' #........# ',
                '  ##....##  ',
                '   #....#   ',
                '    #..#    ',
                '     ##     ',
                '     ##     ',
            ].join('\n'),
        );
        for (const side of BUBBLE_TAIL_SIDES) expect(art(side), side).toBe(art('bottom'));
    });

    it("runs a second ring down the tail too: the café chip's rim", () => {
        const outline = bubbleOutline({ width: 20, height: 12, rings: 2 });
        const px = rasterize(outline, ['ink', 'rim', 'fill'], 1);
        const at = (along: number, depth: number): string => px.get(`${along},${depth}`) ?? 'none';
        // Neither ring crosses the tail: the ink stops at its walls, the rim
        // one row in, and the fill flows from the box into the tail.
        expect([-2, -1, 0, 1].map(a => at(a, JOIN))).toEqual(['rim', 'fill', 'fill', 'rim']);
        expect([-3, -2, -1, 0, 1, 2].map(a => at(a, JOIN - 1))).toEqual(['rim', 'rim', 'fill', 'fill', 'rim', 'rim']);
        expect([-3, -2, -1, 0, 1, 2].map(a => at(a, -T))).toEqual(['ink', 'rim', 'fill', 'fill', 'rim', 'ink']);
        expect(outline.regions).toHaveLength(3);
    });

    it('keeps a leaning tail one shape, joined to its box', () => {
        for (const lean of [-9, -4, 0, 5, 12]) {
            const outline = bubbleOutline({ width: 40, height: 12, offset: lean - 20, lean, rings: 2 });
            const px = rasterize(outline, ['ink', 'rim', 'fill'], 1);
            // Four-connected from the tip to the box's top row.
            const seen = new Set<string>(['0,-1']);
            const queue = [[0, -1]];
            while (queue.length) {
                const [x, y] = queue.pop()!;
                for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                    const key = `${x + dx},${y + dy}`;
                    if (px.has(key) && !seen.has(key)) {
                        seen.add(key);
                        queue.push([x + dx, y + dy]);
                    }
                }
            }
            expect(seen.size, `lean ${lean}`).toBe(px.size);
            // No ink inside the tail's base on the join row.
            for (let a = lean - HALF + 1; a < lean + HALF - 1; a++) expect(px.get(`${a},${JOIN}`), `lean ${lean} at ${a}`).not.toBe('ink');
        }
    });

    it('puts the box where the spec says, the tip at the origin', () => {
        const spec: BubbleOutlineSpec = { width: 14, height: 12, offset: -3 };
        const { box, bounds } = bubbleOutline(spec);
        expect(box).toEqual({ x: -3, y: -T - 12, w: 14, h: 12 });
        expect(bounds.y + bounds.h).toBe(0);
        expect(bubbleOutline({ width: 14, height: 12, side: 'right', offset: -6 }).box).toEqual({ x: -T - 14, y: -6, w: 14, h: 12 });
    });

    it('is cached by its numbers: the café redraws every frame', () => {
        expect(bubbleOutline({ width: 14, height: 12 })).toBe(bubbleOutline({ width: 14, height: 12, side: 'bottom' }));
    });
});

describe('painting an outline', () => {
    it('paints each region in order, opaque, on whole multiples of the unit from the tip', () => {
        const calls: string[] = [];
        const outline = bubbleOutline({ width: 10, height: 6 });
        paintBubbleOutline(
            {
                fillStyle: (color: number, alpha?: number) => calls.push(`style ${color.toString(16)} ${alpha}`),
                fillRect: (x: number, y: number, w: number, h: number) => calls.push(`rect ${x} ${y} ${w} ${h}`),
            },
            outline,
            LIGHT_BUBBLE_COLORS,
            3,
            100,
            50,
        );
        const styles = calls.filter(c => c.startsWith('style'));
        expect(styles).toEqual(['style 1d1f3e 1', 'style fffbef 1']);
        const rects = calls.filter(c => c.startsWith('rect')).map(c => c.split(' ').slice(1).map(Number));
        expect(rects.every(([x, y, w, h]) => (x - 100) % 3 === 0 && (y - 50) % 3 === 0 && w % 3 === 0 && h === 3)).toBe(true);
        // The tip row ends on the tip.
        expect(rects).toContainEqual([100 - 3, 50 - 3, 6, 3]);
    });

    it('keeps the canvas colors and the light tone the same two colors', () => {
        expect(LIGHT_BUBBLE_COLORS.map(c => `#${c.toString(16).padStart(6, '0')}`)).toEqual([BUBBLE_TONES.light.ink, BUBBLE_TONES.light.fill]);
    });

    it('writes a region as one SVG path of whole frame px', () => {
        expect(bubbleRegionPath([{ x: -1, y: -1, w: 2, h: 1 }, { x: -2, y: -2, w: 4, h: 1 }])).toBe('M-1 -1h2v1h-2zM-2 -2h4v1h-4z');
    });
});
