import { describe, expect, it } from 'vitest';
import { parseZoneAmbienceSpec } from '../../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { proposeLava } from './lava-proposal';
import type { LavaProposalOptions, LavaTrace } from './lava-proposal';

/** `#` lava, `o` a second lava color, `r` a rim color, `.` rock, `b` bark. */
const COLORS: Record<string, readonly [number, number, number]> = {
    '#': [224, 152, 0], 'o': [152, 48, 8], 'r': [248, 80, 16], '.': [32, 0, 0], 'b': [136, 48, 48],
};
function pixels(rows: readonly string[]) {
    const data = new Uint8ClampedArray(rows.length * rows[0].length * 4);
    rows.join('').split('').forEach((cell, i) => data.set([...COLORS[cell], 255], i * 4));
    return { width: rows[0].length, height: rows.length, data };
}
const LAVA = [COLORS['#'], COLORS['o']];
const whole = (rows: readonly string[]) => ({ x: 0, y: 0, w: rows[0].length, h: rows.length });
const pool = (rows: readonly string[], extra: Partial<LavaTrace> = {}): LavaTrace => ({ id: 'pool', kind: 'pool', clip: whole(rows), ...extra } as LavaTrace);
const propose = (rows: readonly string[], options: Partial<LavaProposalOptions> = {}) =>
    proposeLava('test-pit', pixels(rows), { palette: LAVA, traces: [pool(rows)], ...options });

describe('palette lava polygon proposals', () => {
    it('traces exact palette pixels, not a bounding box, and cuts a rock island as a hole', () => {
        const rows = ['#######', '#ooooo#', '#o...o#', '#o...o#', '#ooooo#', '#######'];
        const result = propose(rows);
        expect(result.issues).toEqual([]);
        const [region] = result.proposal!.lava!;
        expect(region).toMatchObject({ id: 'pool', kind: 'pool' });
        expect(region.outline).toEqual([{ x: 0, y: 0 }, { x: 7, y: 0 }, { x: 7, y: 6 }, { x: 0, y: 6 }]);
        expect(region.holes).toEqual([[{ x: 2, y: 2 }, { x: 2, y: 4 }, { x: 5, y: 4 }, { x: 5, y: 2 }]]);
        expect(result.reports).toEqual([{ id: 'pool', selectedPx: 36, filledPx: 0, tolerancePx: 0, vertices: 8 }]);
    });

    it('reads only its clip and its own palette, and names further pieces largest first', () => {
        const rows = ['##..o', '##..o', '....o', '#...o'];
        const result = proposeLava('test-pit', pixels(rows), { palette: LAVA, traces: [
            { id: 'west', kind: 'pool', clip: { x: 0, y: 0, w: 3, h: 4 }, palette: [COLORS['#']] },
            { id: 'east', kind: 'pool', clip: { x: 3, y: 0, w: 2, h: 4 } },
        ] });
        expect(result.proposal!.lava!.map(region => region.id)).toEqual(['west', 'west-2', 'east']);
        expect(result.reports.map(report => report.selectedPx)).toEqual([4, 1, 4]);
        expect(result.componentCount).toBe(3);
    });

    it('drops pieces under minRegionPx and fills rock specks under minHolePx', () => {
        const rows = ['#####.#', '##.##..', '#####..'];
        const result = propose(rows, { minRegionPx: 2, minHolePx: 2 });
        expect(result.proposal!.lava).toHaveLength(1);
        expect(result.proposal!.lava![0].holes).toBeUndefined();
        expect(result.reports[0]).toMatchObject({ selectedPx: 15, filledPx: 1 });
    });

    it('closes a diagonal pinch rather than export a ring that touches itself', () => {
        // The water proposal reports this shape as ambiguous; lava fills the one corner pixel.
        const rows = ['###', '#.#', '##.'];
        const result = propose(rows);
        expect(result.issues).toEqual([]);
        expect(result.proposal!.lava).toHaveLength(1);
        expect(result.reports[0].filledPx).toBe(1);
        expect(parseZoneAmbienceSpec(result.proposal, 'test-pit')).not.toBeNull();
    });

    it('fills what a rim and the bark under it enclose, but not the ground outside', () => {
        const rows = [
            '########',
            '##rrrr##',
            '#r####r#',
            '#r####r#',
            '#bbbbbb#',
            '########',
        ];
        const trace: LavaTrace = { id: 'cap', kind: 'pool', clip: whole(rows), palette: [COLORS['r']], enclosedBy: [COLORS['b']] };
        const result = proposeLava('test-pit', pixels(rows), { palette: LAVA, traces: [trace] });
        expect(result.issues).toEqual([]);
        // The rim's 8 px and the 8 lava px inside it; never the bark or the lava around it.
        expect(result.reports[0]).toMatchObject({ selectedPx: 16, filledPx: 8 });
        const open = proposeLava('test-pit', pixels(rows), { palette: LAVA, traces: [{ ...trace, enclosedBy: undefined }] });
        expect(open.reports[0].filledPx).toBe(0);
    });

    it('simplifies a ragged shore to the vertex cap at the smallest tolerance that fits', () => {
        const rows = Array.from({ length: 12 }, (_, y) => Array.from({ length: 24 }, (_, x) => (x + y) % 3 === 0 && y > 0 && y < 11 ? '.' : '#').join(''));
        const exact = propose(rows.map(row => row.replace(/\./g, '#')), { traces: [pool(rows, { maxVertices: 4 })] });
        expect(exact.reports[0]).toMatchObject({ tolerancePx: 0, vertices: 4 });
        const ragged = ['#'.repeat(24), ...Array.from({ length: 10 }, (_, y) => '#'.repeat(12 + (y % 2) * 2) + '.'.repeat(12 - (y % 2) * 2))];
        const loose = propose(ragged, { traces: [pool(ragged, { maxVertices: 8 })] });
        expect(loose.issues).toEqual([]);
        expect(loose.reports[0].vertices).toBeLessThanOrEqual(8);
        expect(loose.reports[0].tolerancePx).toBeGreaterThan(0);
        const coarse = propose(ragged, { traces: [pool(ragged, { minTolerancePx: 3 })] });
        expect(coarse.reports[0].tolerancePx).toBeGreaterThanOrEqual(3);
    });

    it('makes a fall\'s foot band the outline below its footY, and its height the drop to it', () => {
        const rows = ['..##..', '..##..', '..##..', '.####.', '######', '.####.'];
        const result = proposeLava('test-pit', pixels(rows), { palette: LAVA, traces: [{ id: 'fall', kind: 'falling', footY: 3, clip: whole(rows) }] });
        expect(result.issues).toEqual([]);
        const [fall] = result.proposal!.lava!;
        if (fall.kind !== 'falling') throw new Error('not a fall');
        expect(fall.height).toBe(3);
        expect(Math.min(...fall.footBand.map(p => p.y))).toBe(3);
        expect(Math.max(...fall.footBand.map(p => p.y))).toBe(6);
        expect(fall.footBand.every(p => p.y >= 3)).toBe(true);
    });

    it('carries flow, pulse and glow as authored, and leaves absent ones absent', () => {
        const rows = ['###'];
        const flow = proposeLava('test-pit', pixels(rows), { palette: LAVA, traces: [
            { id: 'runnel', kind: 'flowing', direction: { x: 1, y: 0 }, speed: 6, glow: 0.4, clip: whole(rows) },
        ] }).proposal!.lava![0];
        expect(flow).toMatchObject({ kind: 'flowing', direction: { x: 1, y: 0 }, speed: 6, glow: 0.4 });
        const plain = propose(rows).proposal!.lava![0];
        expect(plain).not.toHaveProperty('glow');
        expect(plain).not.toHaveProperty('pulse');
        expect(propose(rows, { traces: [pool(rows, { pulse: 3 })] }).proposal!.lava![0]).toMatchObject({ pulse: 3 });
    });

    it('is deterministic', () => {
        const rows = ['#o#o#', 'o...o', '#o#o#'];
        expect(JSON.stringify(propose(rows))).toBe(JSON.stringify(propose(rows)));
    });

    it('reports what it cannot trace instead of inventing geometry', () => {
        expect(proposeLava('test-pit', { width: 2, height: 2, data: new Uint8Array(0) }, { palette: LAVA, traces: [] }).proposal).toBeNull();
        expect(propose(['#'], { palette: [[256, 0, 0]] }).proposal).toBeNull();
        const outside = proposeLava('test-pit', pixels(['##']), { palette: LAVA, traces: [{ id: 'far', kind: 'pool', clip: { x: 1, y: 0, w: 4, h: 1 } }] });
        expect(outside.issues).toEqual(['far: invalid clip, palette or vertex cap; omitted.']);
        expect(outside.proposal!.lava).toEqual([]);
        const empty = propose(['...']);
        expect(empty.issues).toEqual(['pool: no palette pixels in its clip; omitted.']);
        const fall = proposeLava('test-pit', pixels(['##', '##']), { palette: LAVA, traces: [{ id: 'fall', kind: 'falling', footY: 0, clip: whole(['##', '##']) }] });
        expect(fall.issues).toEqual(['fall: no tolerance fits the vertex cap and the contract; omitted.']);
    });

    it('keeps every proposal inside the contract\'s region budget', () => {
        const rows = ['#.'.repeat(33)];
        const traces = Array.from({ length: 33 }, (_, i): LavaTrace => ({ id: `p${i}`, kind: 'pool', clip: { x: i * 2, y: 0, w: 1, h: 1 } }));
        const result = proposeLava('test-pit', pixels(rows), { palette: LAVA, traces });
        expect(result.proposal!.lava).toHaveLength(32);
        expect(result.issues).toEqual(['p32: no tolerance fits the vertex cap and the contract; omitted.']);
    });
});
