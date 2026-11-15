import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import type { KitchenDir } from '../../../shared/lib/kitchen/kitchen-protocol';
import { DIAGONAL_RELEASE_IDLE, facingFor, keyVector, moveDirFor, releaseDiagonal } from './kitchen-move-input';
import type { DiagonalRelease } from './kitchen-move-input';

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

    describe('the diagonal release grace (#4264 item 5)', () => {
        const GRACE = BALANCE.restaurant.diagonalReleaseGraceMs;

        /** Feed `frames` ([ms, keys held]) through the latch; what was sent each frame. */
        function sent(frames: [number, Parameters<typeof keyVector>[0]][]): KitchenDir[] {
            let state: DiagonalRelease = DIAGONAL_RELEASE_IDLE;
            return frames.map(([ms, keys]) => {
                const v = keyVector(keys);
                const out = releaseDiagonal(state, moveDirFor(v.x, v.y), ms, GRACE);
                state = out.state;
                return out.dir;
            });
        }
        const none = { up: false, down: false, left: false, right: false };
        const upRight = { ...none, up: true, right: true };
        const up = { ...none, up: true };
        const right = { ...none, right: true };

        it('is a short window, set in balance', () => {
            expect(GRACE).toBeGreaterThan(0);
            expect(GRACE).toBeLessThanOrEqual(200);
        });

        it('a staggered release inside the window keeps the diagonal: ↑→, then →, then nothing', () => {
            // The last direction sent before the stop is still up-right, and a
            // stop never turns the chef, so the sink stays faced.
            const out = sent([
                [0, upRight],
                [16, upRight],
                [32, right],
                [32 + GRACE - 1, right],
                [32 + GRACE, none],
            ]);
            expect(out).toEqual([2, 2, 2, 2, 0]);
            expect(out.filter(d => d !== 0).at(-1)).toBe(2);
        });

        it('one frame past the window, the cardinal is sent', () => {
            const out = sent([
                [0, upRight],
                [32, up],
                [32 + GRACE - 1, up],
                [32 + GRACE, up],
                [48 + GRACE, up],
            ]);
            expect(out).toEqual([2, 2, 2, 1, 1]);
        });

        it('times the window from the first cardinal frame, not the last diagonal one', () => {
            expect(sent([[0, upRight], [500, right], [500 + GRACE, right]])).toEqual([2, 2, 3]);
        });

        it('passes through at once what is not a half of the diagonal: the other cardinals, a new diagonal, a cardinal from rest', () => {
            expect(sent([[0, upRight], [16, { ...none, left: true }]])).toEqual([2, 7]);
            expect(sent([[0, upRight], [16, { ...none, down: true }]])).toEqual([2, 5]);
            expect(sent([[0, upRight], [16, { ...none, down: true, right: true }]])).toEqual([2, 4]);
            expect(sent([[0, none], [16, up], [32, up]])).toEqual([0, 1, 1]);
            // A rest ends the latch: the next cardinal is not held.
            expect(sent([[0, upRight], [16, none], [32, right]])).toEqual([2, 0, 3]);
        });

        it('holds every diagonal through either of its halves, up-left wrapping to up', () => {
            const halves: [KitchenDir, KitchenDir, KitchenDir][] = [
                [2, 1, 3],
                [4, 3, 5],
                [6, 5, 7],
                [8, 7, 1],
            ];
            for (const [diagonal, a, b] of halves) {
                for (const half of [a, b]) {
                    const first = releaseDiagonal(DIAGONAL_RELEASE_IDLE, diagonal, 0, GRACE);
                    expect(releaseDiagonal(first.state, half, 10, GRACE).dir, `${diagonal} → ${half}`).toBe(diagonal);
                }
            }
        });
    });
});
