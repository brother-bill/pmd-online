import { describe, expect, it } from 'vitest';
import { facingFor, keyVector, moveDirFor } from './kitchen-move-input';

describe('kitchen move input (doc 45 §3.3, §6.1)', () => {
    it('maps the eight keyboard directions onto the wire order', () => {
        const cases: [Parameters<typeof keyVector>[0], number][] = [
            [{ up: true, down: false, left: false, right: false }, 1],
            [{ up: true, down: false, left: false, right: true }, 2],
            [{ up: false, down: false, left: false, right: true }, 3],
            [{ up: false, down: true, left: false, right: true }, 4],
            [{ up: false, down: true, left: false, right: false }, 5],
            [{ up: false, down: true, left: true, right: false }, 6],
            [{ up: false, down: false, left: true, right: false }, 7],
            [{ up: true, down: false, left: true, right: false }, 8],
        ];
        for (const [keys, dir] of cases) {
            const v = keyVector(keys);
            expect(moveDirFor(v.x, v.y), JSON.stringify(keys)).toBe(dir);
        }
    });

    it('stops at rest, and when opposite keys cancel', () => {
        expect(moveDirFor(0, 0)).toBe(0);
        const v = keyVector({ up: true, down: true, left: true, right: true });
        expect(moveDirFor(v.x, v.y)).toBe(0);
        // A resting pad's drift is not a step.
        expect(moveDirFor(0.05, -0.1)).toBe(0);
    });

    it('snaps a stick to equal 45° arcs, so a slightly-off cardinal stays cardinal', () => {
        expect(moveDirFor(0.15, -0.9)).toBe(1);
        expect(moveDirFor(0.9, 0.2)).toBe(3);
        expect(moveDirFor(0.7, 0.7)).toBe(4);
    });

    it('turns a wire direction back into the facing a sprite plays', () => {
        expect(facingFor(1)).toBe('up');
        expect(facingFor(4)).toBe('down-right');
        expect(facingFor(7)).toBe('left');
        expect(facingFor(0, 'left')).toBe('left');
    });
});
