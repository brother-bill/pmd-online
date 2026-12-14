import { describe, expect, it } from 'vitest';
import { ALL_OFFSETS, CARDINAL_FIRST_OFFSETS, ROW_MAJOR_OFFSETS, angleToDir8, rotateStepQuarterTurns } from './grid-util';

/**
 * The ordered neighbour tables replaced local copies whose walk order fed a
 * log sequence (Synchronize / Aftermath) or a peer's spawn tile (mp-spawn).
 * These pin each table to the literal it replaced, so a reorder is red here
 * before it is a desync somewhere else.
 */
describe('grid-util ordered neighbour tables', () => {
    it('ROW_MAJOR_OFFSETS is the old turn-engine NEIGHBOR_OFFSETS, in order', () => {
        expect(ROW_MAJOR_OFFSETS.map(o => [o.x, o.y])).toEqual([
            [-1, -1], [0, -1], [1, -1],
            [-1, 0], [1, 0],
            [-1, 1], [0, 1], [1, 1],
        ]);
    });

    it('CARDINAL_FIRST_OFFSETS is the old mp-spawn NEIGHBORS, in order', () => {
        expect(CARDINAL_FIRST_OFFSETS).toEqual([
            { x: 0, y: -1 },
            { x: 1, y: 0 },
            { x: 0, y: 1 },
            { x: -1, y: 0 },
            { x: 1, y: -1 },
            { x: 1, y: 1 },
            { x: -1, y: 1 },
            { x: -1, y: -1 },
        ]);
    });

    it('every ordered table holds the same 8 deltas as ALL_OFFSETS', () => {
        const key = (o: { x: number; y: number }) => `${o.x},${o.y}`;
        const all = ALL_OFFSETS.map(key).sort();
        expect(ROW_MAJOR_OFFSETS.map(key).sort()).toEqual(all);
        expect(CARDINAL_FIRST_OFFSETS.map(key).sort()).toEqual(all);
    });
});

/**
 * angleToDir8 replaced two inline copies (HubWorldPlayer.updateDirection's
 * analog snap, DungeonPlayer.cycleFaceEnemy's target snap). This is that
 * inline code verbatim, kept as the reference the helper must match.
 */
function oldInlineOctant(angle: number): string {
    const octantDirs = [
        'right',
        'down-right',
        'down',
        'down-left',
        'left',
        'up-left',
        'up',
        'up-right',
    ] as const;
    const octant = ((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8;
    return octantDirs[octant];
}

describe('angleToDir8', () => {
    const QUARTER = Math.PI / 4;
    const HALF_ARC = Math.PI / 8;

    it('matches the old inline snap over a sweep of angles', () => {
        // 1/8° steps over a range wider than atan2's, so wrap-around is covered
        for (let i = -1440 * 2; i <= 1440 * 2; i++) {
            const angle = (i / 8) * (Math.PI / 180);
            expect(angleToDir8(angle), `angle ${i / 8}°`).toBe(oldInlineOctant(angle));
        }
    });

    it('matches the old inline snap at every octant centre and boundary', () => {
        const angles = [0, -0, Math.PI, -Math.PI];
        for (let k = -8; k <= 8; k++) {
            const centre = k * QUARTER;
            angles.push(centre, centre + HALF_ARC, centre - HALF_ARC);
            angles.push(centre + HALF_ARC + 1e-12, centre + HALF_ARC - 1e-12);
        }
        for (const angle of angles) {
            expect(angleToDir8(angle), `angle ${angle}`).toBe(oldInlineOctant(angle));
        }
    });

    it('matches the old inline snap for every atan2 of small grid deltas', () => {
        for (let dy = -6; dy <= 6; dy++) {
            for (let dx = -6; dx <= 6; dx++) {
                const angle = Math.atan2(dy, dx);
                expect(angleToDir8(angle), `(${dx},${dy})`).toBe(oldInlineOctant(angle));
            }
        }
    });

    it('snaps the pinned boundaries the way the inline code did', () => {
        expect(angleToDir8(0)).toBe('right');
        expect(angleToDir8(HALF_ARC)).toBe('down-right');
        expect(angleToDir8(-HALF_ARC)).toBe('right');
        expect(angleToDir8(Math.PI)).toBe('left');
        expect(angleToDir8(-Math.PI)).toBe('left');
        expect(angleToDir8(Math.atan2(1, 0))).toBe('down');
        expect(angleToDir8(Math.atan2(-1, 0))).toBe('up');
        expect(angleToDir8(Math.atan2(-1, -1))).toBe('up-left');
    });
});

describe('rotateStepQuarterTurns', () => {
    it('turns a step clockwise on screen (y down) per quarter turn', () => {
        expect(rotateStepQuarterTurns(1, 0, 1)).toEqual({ dx: 0, dy: 1 });
        expect(rotateStepQuarterTurns(0, 1, 1)).toEqual({ dx: -1, dy: 0 });
        expect(rotateStepQuarterTurns(0, -1, 1)).toEqual({ dx: 1, dy: 0 });
        expect(rotateStepQuarterTurns(1, -1, 1)).toEqual({ dx: 1, dy: 1 });
        expect(rotateStepQuarterTurns(0, -1, 2)).toEqual({ dx: 0, dy: 1 });
        expect(rotateStepQuarterTurns(-1, 1, 2)).toEqual({ dx: 1, dy: -1 });
    });

    it('takes a negative count counter-clockwise, and wraps every four', () => {
        expect(rotateStepQuarterTurns(0, -1, -1)).toEqual({ dx: -1, dy: 0 });
        expect(rotateStepQuarterTurns(0, -1, 3)).toEqual(rotateStepQuarterTurns(0, -1, -1));
        expect(rotateStepQuarterTurns(1, 1, 4)).toEqual({ dx: 1, dy: 1 });
        expect(rotateStepQuarterTurns(1, 1, 0)).toEqual({ dx: 1, dy: 1 });
        for (let n = -4; n <= 4; n++) {
            const step = rotateStepQuarterTurns(1, -1, n);
            expect(rotateStepQuarterTurns(step.dx, step.dy, -n)).toEqual({ dx: 1, dy: -1 });
        }
    });

    it('never hands back a -0', () => {
        for (let n = 0; n < 4; n++) {
            const { dx, dy } = rotateStepQuarterTurns(0, 0, n);
            expect(Object.is(dx, -0) || Object.is(dy, -0)).toBe(false);
        }
    });
});
