import { describe, expect, it } from 'vitest';
import SETS from '../../../../testing/fixtures/sprite-sets.json';
import type { SpriteSets } from '../../../../testing/sprite-sets';
import { PMD_DIRECTIONS, pmdDirIndex } from '../grid/grid-util';
import type { Direction8 } from '../../types/grid';
import { NEIGHBOR_DIRECTIONS, drawnDirection, missingDirections } from './drawn-direction';

const ALL = [...PMD_DIRECTIONS];
const without = (...gone: Direction8[]) => (d: Direction8) => !gone.includes(d);
const only = (...kept: Direction8[]) => (d: Direction8) => kept.includes(d);

/** Eighths of a turn between two facings (0..4). */
function turn(a: Direction8, b: Direction8): number {
    const steps = Math.abs(pmdDirIndex(a) - pmdDirIndex(b));
    return Math.min(steps, 8 - steps);
}

describe('drawnDirection', () => {
    it('draws the wanted row whenever the sheet has it, so a complete sheet never changes', () => {
        for (const wanted of ALL) {
            expect(drawnDirection(wanted, () => true, { walkHas: () => true })).toEqual({ kind: 'sheet', direction: wanted });
        }
    });

    it("draws Farigiraf's missing side rests on the row turned toward the camera", () => {
        const idle = without('left', 'right');
        expect(drawnDirection('left', idle)).toEqual({ kind: 'sheet', direction: 'down-left' });
        expect(drawnDirection('right', idle)).toEqual({ kind: 'sheet', direction: 'down-right' });
        expect(drawnDirection('left', without('left', 'down-left'))).toEqual({ kind: 'sheet', direction: 'up-left' });
    });

    it('lists the neighbors 45° either side of each facing', () => {
        for (const wanted of ALL) {
            expect(NEIGHBOR_DIRECTIONS[wanted].map(d => turn(d, wanted))).toEqual([1, 1]);
        }
    });

    it("stands on Walk's frame in the wanted direction before it draws another facing", () => {
        expect(drawnDirection('left', only('down', 'up'), { walkHas: () => true }))
            .toEqual({ kind: 'walk-still', direction: 'left' });
        // Without a Walk to stand in, the old order: down first.
        expect(drawnDirection('left', only('up', 'down'))).toEqual({ kind: 'other', direction: 'down' });
        expect(drawnDirection('left', only('up', 'down'), { walkHas: d => d !== 'left' }))
            .toEqual({ kind: 'other', direction: 'down' });
    });

    it('treats a one-row sheet as direction-less (every Sleep is down-only), and an empty one as nothing', () => {
        expect(drawnDirection('left', only('down'), { walkHas: () => true })).toEqual({ kind: 'sheet', direction: 'down' });
        expect(drawnDirection('left', () => false, { walkHas: () => true })).toEqual({ kind: 'none' });
    });

    it('reads what a manifest entry lacks the way the sprite manager registers it', () => {
        expect(missingDirections(undefined)).toEqual([]);
        expect(missingDirections(['down'])).toEqual([]);
        expect(missingDirections(['down', 'down-right', 'up-right', 'up', 'up-left', 'down-left'])).toEqual(['right', 'left']);
    });
});

describe('every sheet on the CDN short of a direction (sprite-sets.json)', () => {
    const sets = SETS as SpriteSets;
    const gapped = Object.entries(sets.sprites).filter(([, entry]) => entry.directionGaps);

    it("records Farigiraf's Idle without its sides", () => {
        expect(sets.sprites['0981'].directionGaps?.['0000']).toEqual({ Idle: ['right', 'left'] });
        expect(gapped.length).toBeGreaterThan(0);
    });

    it('draws each missing row facing the same side: a row 45° off, or a Walk still facing it', () => {
        const turned: string[] = [];
        for (const [id, entry] of gapped) {
            for (const [variant, byAnim] of Object.entries(entry.directionGaps!)) {
                const walkGaps = (byAnim['Walk'] ?? []) as Direction8[];
                for (const [anim, gaps] of Object.entries(byAnim)) {
                    for (const wanted of gaps as Direction8[]) {
                        const drawn = drawnDirection(wanted, without(...(gaps as Direction8[])), {
                            walkHas: anim === 'Walk' ? undefined : without(...walkGaps),
                        });
                        const ok = drawn.kind === 'walk-still' ||
                            (drawn.kind === 'sheet' && turn(drawn.direction, wanted) <= 1);
                        if (!ok) turned.push(`${id} ${variant} ${anim} ${wanted} → ${JSON.stringify(drawn)}`);
                    }
                }
            }
        }
        expect(turned).toEqual([]);
    });
});
