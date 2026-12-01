import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import type { KitchenDir } from '../lib/kitchen/kitchen-protocol';
import { FACING_IDLE, facingFor, keyVector, moveDirFor, steerFacing, stickDirFor } from './kitchen-move-input';
import type { FacingLatch } from './kitchen-move-input';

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

    describe('the facing window on a released diagonal (owner 2026-11-26)', () => {
        const WINDOW = BALANCE.restaurant.diagonalFacingWindowMs;
        const none = { up: false, down: false, left: false, right: false };
        const upRight = { ...none, up: true, right: true };
        const up = { ...none, up: true };
        const right = { ...none, right: true };
        type Keys = Parameters<typeof keyVector>[0];

        /**
         * Feed frames through the latch: `[frame ms, keys held, ms the keys took that state]`
         * (the last defaults to the frame's own time). Each frame's move and facing.
         */
        function play(frames: [number, Keys, number?][]): { d: KitchenDir; face: KitchenDir }[] {
            let state: FacingLatch = FACING_IDLE;
            return frames.map(([ms, keys, at]) => {
                const v = keyVector(keys);
                const d = moveDirFor(v.x, v.y);
                const out = steerFacing(state, d, at ?? ms, ms, WINDOW);
                state = out.state;
                return { d, face: out.face };
            });
        }

        /**
         * Hold ↑→, let go of ↑ at 1000 ms and of → `gap` ms later, read at a
         * frame every `frameMs` (each keyup is read on the first frame after it,
         * stamped with its own time). The facing left at rest.
         */
        function releaseWithGap(gap: number, frameMs: number): KitchenDir {
            const frames: [number, Keys, number?][] = [[0, upRight, 0]];
            const firstUp = 1000;
            const secondUp = firstUp + gap;
            for (let t = frameMs; t < secondUp + 4 * frameMs; t += frameMs) {
                if (t < firstUp) frames.push([t, upRight, 0]);
                else if (t < secondUp) frames.push([t, right, firstUp]);
                else frames.push([t, none, secondUp]);
            }
            const out = play(frames);
            expect(out.at(-1)!.d).toBe(0);
            return out.at(-1)!.face;
        }

        it('is set in balance, between 50 and 100 ms', () => {
            expect(WINDOW).toBeGreaterThanOrEqual(50);
            expect(WINDOW).toBeLessThanOrEqual(100);
        });

        it('keyups 30 and 60 ms apart keep the diagonal facing; 120 ms apart face the key held last', () => {
            for (const frameMs of [1000 / 60, 1000 / 30, 1000 / 144]) {
                expect(releaseWithGap(30, frameMs), `30 ms at ${frameMs.toFixed(1)} ms frames`).toBe(2);
                expect(releaseWithGap(60, frameMs), `60 ms at ${frameMs.toFixed(1)} ms frames`).toBe(2);
                expect(releaseWithGap(120, frameMs), `120 ms at ${frameMs.toFixed(1)} ms frames`).toBe(3);
            }
            // Both at once.
            expect(releaseWithGap(0, 1000 / 60)).toBe(2);
        });

        it('never holds the MOVE: the frame a key goes up, the chef walks what is still held', () => {
            const out = play([
                [0, upRight],
                [16, upRight],
                [32, right],
                [48, right],
                [48 + WINDOW, right],
                [64 + WINDOW, none],
            ]);
            expect(out.map(f => f.d)).toEqual([2, 2, 3, 3, 3, 0]);
            // The facing waits out the window, then follows the key held.
            expect(out.map(f => f.face)).toEqual([2, 2, 2, 2, 3, 3]);
        });

        it('a press moves and faces at once: from rest, between cardinals, into a diagonal', () => {
            const out = play([
                [0, none],
                [16, up],
                [32, upRight],
                [48, { ...none, left: true }],
                [64, { ...none, down: true, right: true }],
            ]);
            expect(out).toEqual([
                { d: 0, face: 0 },
                { d: 1, face: 1 },
                { d: 2, face: 2 },
                { d: 7, face: 7 },
                { d: 4, face: 4 },
            ]);
        });

        it('a stop never turns the chef', () => {
            const out = play([[0, right], [16, none], [32, none]]);
            expect(out.map(f => f.face)).toEqual([3, 3, 3]);
        });

        it('times the window from the keyup, not from the frame that read it', () => {
            // The second keyup at 1080 ms (80 ms after the first) is read on a
            // late frame at 1100 that never saw the window end at 1070: still late.
            const late = play([[0, upRight, 0], [1050, right, 1000], [1100, none, 1080]]);
            expect(late.at(-1)!.face).toBe(3);
            // A keyup at 1060 read on the same late frame is inside it.
            const inside = play([[0, upRight, 0], [1050, right, 1000], [1100, none, 1060]]);
            expect(inside.at(-1)!.face).toBe(2);
        });

        it('judges two keyups read on ONE frame by their stamps, as when a frame read each', () => {
            // The kitchen e2e on the deploy runner (run 46713486014): ↓ up at
            // 1000, → up 83 ms later, both read by the frame at 1100, which
            // never saw → held alone. Past the window: the chef faces →.
            const stop = (state: FacingLatch, xUpAt: number, yUpAt: number) =>
                steerFacing(state, 0, Math.max(xUpAt, yUpAt), 1100, WINDOW, { xUpAt, yUpAt }).face;
            const downRight = steerFacing(FACING_IDLE, 4, 0, 950, WINDOW).state;
            expect(stop(downRight, 1000 + WINDOW + 13, 1000)).toBe(3);
            // Inside the window, the diagonal holds.
            expect(stop(downRight, 1000 + WINDOW - 10, 1000)).toBe(4);
            // The other way round: → first, ↓ held after it.
            expect(stop(downRight, 1000, 1000 + WINDOW + 13)).toBe(5);
            // Every diagonal, either half let go last.
            const halves: [KitchenDir, KitchenDir, KitchenDir][] = [
                [2, 3, 1],
                [4, 3, 5],
                [6, 7, 5],
                [8, 7, 1],
            ];
            for (const [diagonal, x, y] of halves) {
                const held = steerFacing(FACING_IDLE, diagonal, 0, 950, WINDOW).state;
                expect(stop(held, 1000 + WINDOW, 1000), `${diagonal}, x last`).toBe(x);
                expect(stop(held, 1000, 1000 + WINDOW), `${diagonal}, y last`).toBe(y);
            }
            // The same keyups read on a frame each give the same answer.
            expect(releaseWithGap(WINDOW + 13, 1000 / 60)).toBe(3);
        });

        it('leaves a stop that was not a diagonal released whole to the latch', () => {
            // A frame already saw the half held: its own drop time decides.
            const dropped = steerFacing(steerFacing(FACING_IDLE, 4, 0, 0, WINDOW).state, 3, 1000, 1016, WINDOW).state;
            expect(steerFacing(dropped, 0, 1030, 1050, WINDOW, { xUpAt: 1030, yUpAt: 1000 }).face).toBe(4);
            // No diagonal before the stop: the stamps change nothing.
            const right = steerFacing(FACING_IDLE, 3, 0, 0, WINDOW).state;
            expect(steerFacing(right, 0, 1200, 1216, WINDOW, { xUpAt: 1200, yUpAt: 0 }).face).toBe(3);
        });

        it('passes through at once what is not a half of the diagonal', () => {
            expect(play([[0, upRight], [16, { ...none, left: true }]]).at(-1)).toEqual({ d: 7, face: 7 });
            expect(play([[0, upRight], [16, { ...none, down: true }]]).at(-1)).toEqual({ d: 5, face: 5 });
            // A rest ends the latch: the next cardinal faces itself.
            expect(play([[0, upRight], [16, none], [32, right]]).map(f => f.face)).toEqual([2, 2, 3]);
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
                    const first = steerFacing(FACING_IDLE, diagonal, 0, 0, WINDOW);
                    const held = steerFacing(first.state, half, 10, 10, WINDOW);
                    expect(held.face, `${diagonal} → ${half}`).toBe(diagonal);
                    expect(steerFacing(held.state, half, 10, 10 + WINDOW, WINDOW).face, `${diagonal} → ${half}, late`).toBe(half);
                }
            }
        });
    });

    describe('the stick\'s octant hysteresis', () => {
        const H = BALANCE.restaurant.stickHysteresisDeg;
        /** The stick at `deg` clockwise from up, magnitude `r`. */
        const at = (deg: number, r = 0.8): [number, number] => [r * Math.sin((deg * Math.PI) / 180), -r * Math.cos((deg * Math.PI) / 180)];

        it('is a few degrees, set in balance', () => {
            expect(H).toBeGreaterThan(0);
            expect(H).toBeLessThan(22.5);
        });

        it('enters an octant inside its own 45° arc, as from rest', () => {
            expect(stickDirFor(...at(110), 0, H)).toBe(3);
            expect(stickDirFor(...at(115), 0, H)).toBe(4);
            expect(stickDirFor(...at(110), 1, H)).toBe(3);
        });

        it('stays in the current octant out to the hysteresis past its arc, and leaves beyond it', () => {
            // Down-right is 135°: its arc is 112.5–157.5°.
            expect(stickDirFor(...at(112.5 - H + 0.5), 4, H)).toBe(4);
            expect(stickDirFor(...at(157.5 + H - 0.5), 4, H)).toBe(4);
            expect(stickDirFor(...at(112.5 - H - 0.5), 4, H)).toBe(3);
            expect(stickDirFor(...at(157.5 + H + 0.5), 4, H)).toBe(5);
            // Up-left wraps through 0°.
            expect(stickDirFor(...at(-22.5 - H + 0.5), 1, H)).toBe(1);
            expect(stickDirFor(...at(337.5 - H + 0.5), 8, H)).toBe(8);
        });

        it('rests below the deadzone, which forgets the octant', () => {
            expect(stickDirFor(0.05, 0.1, 4, H)).toBe(0);
            expect(stickDirFor(...at(110), 0, H)).toBe(3);
        });

        it('a stick springing back to centre from a diagonal keeps facing it', () => {
            // The pad's spring: one axis leads the other home.
            const path: [number, number][] = [[0.7, 0.7], [0.55, 0.35], [0.45, 0.15], [0.25, 0.05], [0, 0]];
            let dir: KitchenDir = 0;
            let latch: FacingLatch = FACING_IDLE;
            path.forEach(([x, y], i) => {
                dir = stickDirFor(x, y, dir, H);
                latch = steerFacing(latch, dir, i * 16, i * 16, BALANCE.restaurant.diagonalFacingWindowMs).state;
            });
            expect(dir).toBe(0);
            expect(latch.face).toBe(4);
            // Held at 108° for half a second: hysteresis alone keeps it.
            let held: KitchenDir = 4;
            for (let i = 0; i < 30; i++) held = stickDirFor(0.45, 0.15, held, H);
            expect(held).toBe(4);
        });
    });
});
