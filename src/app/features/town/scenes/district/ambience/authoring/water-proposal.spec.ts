import { describe, expect, it } from 'vitest';
import { proposeWater } from './water-proposal';
import type { WaterProposalOptions } from './water-proposal';
import { parseZoneAmbienceSpec } from '../../../../../../shared/lib/zone-ambience/zone-ambience-contract';

const options: WaterProposalOptions = { mask: { hue: [180, 210], minSaturation: 0.8, minLightness: 0.3, maxLightness: 0.7, erode: 0, minRegionPx: 1 } };
function pixels(rows: string[]) {
    const data = new Uint8ClampedArray(rows.length * rows[0].length * 4);
    rows.join('').split('').forEach((cell, i) => data.set(cell === '#' ? [0, 170, 255, 255] : cell === 'b' ? [72, 120, 144, 255] : [0, 0, 0, 255], i * 4));
    return { width: rows[0].length, height: rows.length, data };
}
const propose = (rows: string[], config = options) => proposeWater('test-lake', pixels(rows), config);
describe('native water polygon proposals', () => {
    it('traces separated components and border edges without filling a bounding rectangle', () => {
        const result = propose(['##..#', '#...#', '....#']);
        expect(result.componentCount).toBe(2);
        expect(result.proposal?.water).toHaveLength(2);
        expect(result.proposal?.water[0].outline).toHaveLength(6);
        expect(result.proposal?.water[1].outline).toContainEqual({ x: 5, y: 3 });
        expect(result.issues).toEqual([]);
    });
    it('preserves an island hole and keeps a nested water component separate', () => {
        const result = propose(['#######', '#.....#', '#.###.#', '#.###.#', '#.###.#', '#.....#', '#######']);
        expect(result.componentCount).toBe(2);
        expect(result.proposal?.water[0].holes).toHaveLength(1);
        expect(result.proposal?.water[1].holes).toBeUndefined();
        expect(parseZoneAmbienceSpec(result.proposal, 'test-lake', { width: 7, height: 7 })).not.toBeNull();
    });
    it('uses saturation and minimum component size to exclude blue objects; matching roofs remain proposals', () => {
        const result = propose(['###.b.#', '###.b..'], { mask: { ...options.mask, minRegionPx: 2 } });
        expect(result.selectedPixels).toBe(6);
        expect(result.proposal?.water).toHaveLength(1);
        expect(propose(['#']).proposal?.water).toHaveLength(1);
    });
    it('retains mask erosion behaviour on the image border', () => {
        const result = propose(['#####', '#####', '#####', '#####', '#####'], { mask: { ...options.mask, erode: 1 } });
        expect(result.selectedPixels).toBe(9);
        expect(result.proposal?.water[0].outline).toEqual([{ x: 1, y: 1 }, { x: 4, y: 1 }, { x: 4, y: 4 }, { x: 1, y: 4 }]);
    });
    it('simplifies within a bound while preserving containment and holes', () => {
        const rows = ['..####', '.#####', '######', '##..##', '##..##', '######'];
        const exact = propose(rows), simplified = propose(rows, { ...options, simplifyPx: 1 });
        expect(simplified.proposal?.water[0].outline.length).toBeLessThan(exact.proposal!.water[0].outline.length);
        expect(simplified.proposal?.water[0].holes).toHaveLength(1);
        expect(parseZoneAmbienceSpec(simplified.proposal, 'test-lake')).not.toBeNull();
        // Simplification must never invent water outside the original outer contour.
        expect(simplified.proposal?.water[0].outline.every(p => exact.proposal!.water[0].outline.some(q => q.x === p.x && q.y === p.y))).toBe(true);
    });
    it('keeps simplification inside selected water at subpixel samples and within the requested displacement', () => {
        const rows = ['..####', '.#####', '######', '##..##', '##..##', '######'];
        const original = propose(rows).proposal!.water[0];
        const region = propose(rows, { ...options, simplifyPx: 1 }).proposal!.water[0];
        const contains = (x: number, y: number, ring: typeof region.outline) => {
            let hit = false;
            ring.forEach((a, i) => {
                const b = ring[(i + 1) % ring.length];
                if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) hit = !hit;
            });
            return hit;
        };
        for (let y = 0.25; y < 6; y += 0.5) for (let x = 0.25; x < 6; x += 0.5) {
            if (contains(x, y, region.outline) && !region.holes?.some(h => contains(x, y, h))) {
                expect(rows[Math.floor(y)][Math.floor(x)]).toBe('#');
            }
        }
        for (const p of original.outline) {
            const distances = region.outline.map((a, i) => {
                const b = region.outline[(i + 1) % region.outline.length];
                const dx = b.x - a.x, dy = b.y - a.y;
                const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
                return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
            });
            expect(Math.min(...distances)).toBeLessThanOrEqual(1);
        }
    });
    it('reports components beyond the shared contract budget instead of exporting invalid JSON', () => {
        const result = propose(['#.'.repeat(33)]);
        expect(result.componentCount).toBe(33);
        expect(result.proposal?.water).toHaveLength(32);
        expect(result.issues).toHaveLength(1);
        expect(parseZoneAmbienceSpec(result.proposal, 'test-lake')).not.toBeNull();
    });
    it('is deterministic and returns independent contract-compatible JSON with still defaults', () => {
        const first = propose(['###', '#.#', '###']);
        expect(JSON.stringify(first)).toBe(JSON.stringify(propose(['###', '#.#', '###'])));
        expect(first.proposal?.water[0].kind).toBe('still');
        expect(first.proposal?.water[0]).not.toHaveProperty('shoreFoam');
    });
    it('reports unreadable buffers, bad dimensions and invalid options', () => {
        expect(proposeWater('test-lake', { width: 2, height: 2, data: new Uint8Array(0) }, options).proposal).toBeNull();
        expect(proposeWater('test-lake', { width: 0, height: 0, data: new Uint8Array(0) }, options).proposal).toBeNull();
        expect(propose(['#'], { ...options, simplifyPx: Infinity }).proposal).toBeNull();
    });
    it('reports ambiguous touching geometry rather than inventing rectangular water', () => {
        const result = propose(['###', '#.#', '##.']);
        expect(result.issues).toHaveLength(1);
        expect(result.proposal?.water).toEqual([]);
    });
    describe('two-sided fit (fitPx)', () => {
        // A disc of water: a staircase shore that only-inward simplification cannot straighten.
        const disc = Array.from({ length: 24 }, (_, y) => Array.from({ length: 24 }, (_, x) => Math.hypot(x - 11.5, y - 11.5) <= 11 ? '#' : '.').join(''));
        const contains = (x: number, y: number, ring: readonly { x: number; y: number }[]) => {
            let hit = false;
            ring.forEach((a, i) => {
                const b = ring[(i + 1) % ring.length];
                if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) hit = !hit;
            });
            return hit;
        };

        it('cuts a curved shore to far fewer vertices than inward simplification, inside the selected water', () => {
            const inward = propose(disc, { mask: { ...options.mask, erode: 2 }, simplifyPx: 2 });
            const fitted = propose(disc, { mask: { ...options.mask, erode: 2 }, simplifyPx: 2, fitPx: 2 });
            const region = fitted.proposal!.water[0];
            expect(fitted.issues).toEqual([]);
            expect(region.outline.length).toBeLessThan(inward.proposal!.water[0].outline.length);
            for (let y = 0.5; y < 24; y++) for (let x = 0.5; x < 24; x++) {
                if (contains(x, y, region.outline)) expect(disc[Math.floor(y)][Math.floor(x)], `${x},${y}`).toBe('#');
            }
            expect(parseZoneAmbienceSpec(fitted.proposal, 'test-lake')).not.toBeNull();
        });

        it('falls back to inward simplification when the fit would cover land', () => {
            // No erosion margin: a 3 px fit of the exact shore leaves the water, so it is refused.
            const inward = propose(disc, { ...options, simplifyPx: 1 });
            const fitted = propose(disc, { ...options, simplifyPx: 1, fitPx: 3 });
            expect(fitted.proposal!.water[0]).toEqual(inward.proposal!.water[0]);
        });

        it('is off at zero and rejects a non-finite or negative fit', () => {
            expect(JSON.stringify(propose(disc, { ...options, fitPx: 0 }))).toBe(JSON.stringify(propose(disc, options)));
            expect(propose(disc, { ...options, fitPx: -1 }).proposal).toBeNull();
            expect(propose(disc, { ...options, fitPx: Number.NaN }).proposal).toBeNull();
        });
    });
});
