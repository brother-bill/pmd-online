import { describe, expect, it } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import { GhostStepQueue, ghostStepMs } from './ghost-step-queue';
import { defaultStepDurationMs, maxStepDurationMs } from './grid-walk';

/**
 * Doc 55 §4.9: a teammate's ghost walks the ordered step stream one tile at
 * a time at the local walker's pace, catches up on a burst without cutting
 * its corners, snaps past the bound or on a gap, and lets presence snap it
 * when the stream has missed a reposition.
 */

const WALK = defaultStepDurationMs(false);
const DIAGONAL = maxStepDurationMs(false);

function queueAt(x = 0, y = 0) {
    const clock = { now: 0 };
    const queue = new GhostStepQueue({ now: () => clock.now }, { x, y });
    return { clock, queue };
}

/** Every pose from now until the queue drains, one per `frameMs`. */
function walkOut(clock: { now: number }, queue: GhostStepQueue, frameMs = 4) {
    const poses: { at: number; x: number; y: number; walking: boolean }[] = [];
    for (let guard = 0; guard < 10_000; guard++) {
        const pose = queue.pose();
        poses.push({ at: clock.now, x: pose.x, y: pose.y, walking: pose.walking });
        if (!pose.walking) break;
        clock.now += frameMs;
    }
    return poses;
}

describe('GhostStepQueue (doc 55 §4.9)', () => {
    it('reads the tuning the ticket names', () => {
        expect(BALANCE.ghostStepCatchUp).toBe(2);
        expect(BALANCE.ghostStepSnapTiles).toBe(4);
        expect(BALANCE.ghostStepDriftMs).toBeGreaterThan(0);
        expect(ghostStepMs({ x: 0, y: 0 }, { x: 1, y: 0 })).toBe(WALK);
        expect(ghostStepMs({ x: 0, y: 0 }, { x: 1, y: 1 })).toBeCloseTo(DIAGONAL, 6);
    });

    it('plays steady steps at walk speed, one tile per step', () => {
        const { clock, queue } = queueAt();
        // The peer walks right, a step every walk duration — each arriving
        // as the previous one lands
        const path = [{ x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }];
        for (const [i, to] of path.entries()) {
            clock.now = i * WALK;
            expect(queue.push(to)).toBe('queued');
            expect(queue.behind).toBe(1);
            clock.now = i * WALK + WALK / 2;
            expect(queue.pose()).toEqual({ x: i + 0.5, y: 0, walking: true, facing: 'right' });
        }
        clock.now = 3 * WALK;
        expect(queue.pose()).toEqual({ x: 3, y: 0, walking: false, facing: 'right' });
    });

    it('starts a queued step the instant the last one lands, so the walk never stops between tiles', () => {
        const { clock, queue } = queueAt();
        queue.push({ x: 1, y: 0 });
        queue.push({ x: 1, y: 1 });
        clock.now = WALK;
        expect(queue.pose()).toEqual({ x: 1, y: 0, walking: true, facing: 'down' });
        clock.now = WALK + WALK / 4;
        expect(queue.pose()).toMatchObject({ x: 1, y: 0.25, walking: true });
        // A diagonal takes the diagonal's time, as the local walker's does
        queue.push({ x: 2, y: 2 });
        clock.now = 2 * WALK + DIAGONAL / 2;
        expect(queue.pose()).toMatchObject({ x: 1.5, y: 1.5, walking: true, facing: 'down-right' });
    });

    it('a burst of 3 catches up, still tile by tile, without cutting the corner', () => {
        const { clock, queue } = queueAt();
        // Right, right, then down: the corner is (2,0)
        const path = [{ x: 1, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 1 }];
        for (const to of path) expect(queue.push(to)).toBe('queued');
        expect(queue.behind).toBe(3);
        const poses = walkOut(clock, queue);
        const drained = poses[poses.length - 1];
        expect(drained).toMatchObject({ x: 2, y: 1, walking: false });
        // Faster than three walks
        expect(drained.at).toBeLessThan(3 * WALK);
        // Never off the path: along the row to the corner, then down the
        // column — never through the cell's interior
        for (const pose of poses) {
            const onRow = pose.y === 0 && pose.x >= 0 && pose.x <= 2;
            const onColumn = pose.x === 2 && pose.y >= 0 && pose.y <= 1;
            expect(onRow || onColumn, `(${pose.x}, ${pose.y}) at ${pose.at}ms`).toBe(true);
        }
    });

    it('a burst hurries only while it is behind, then walks at walk speed', () => {
        const { clock, queue } = queueAt();
        for (const x of [1, 2, 3]) queue.push({ x, y: 0 });
        // Three unfinished: the first step runs at double speed…
        clock.now = WALK / 4;
        expect(queue.pose().x).toBeCloseTo(0.5, 6);
        // …then two are left, and the second walks
        clock.now = WALK / 2 + WALK / 2;
        expect(queue.pose().x).toBeCloseTo(1.5, 6);
        expect(queue.drainsInMs()).toBeCloseTo(WALK / 2 + WALK, 6);
    });

    it('re-paces a step already in flight when the queue grows past the catch-up', () => {
        const { clock, queue } = queueAt();
        queue.push({ x: 1, y: 0 });
        clock.now = WALK / 2;
        queue.push({ x: 2, y: 0 });
        queue.push({ x: 3, y: 0 });
        // Halfway through the first step, still halfway — no jump…
        expect(queue.pose().x).toBeCloseTo(0.5, 6);
        // …and the rest of it at double speed
        clock.now = WALK / 2 + WALK / 4;
        expect(queue.pose().x).toBeCloseTo(1, 6);
    });

    it('caps the catch-up at the run pace', () => {
        const { clock, queue } = queueAt();
        for (const x of [1, 2, 3, 4]) queue.push({ x, y: 0 });
        // Four unfinished is two over: 4x — the run multiplier — and no more
        clock.now = WALK / BALANCE.dungeonRunSpeedMultiplier / 2;
        expect(queue.pose().x).toBeCloseTo(0.5, 6);
    });

    it('snaps on the step that puts it 5 behind', () => {
        const { clock, queue } = queueAt();
        for (const x of [1, 2, 3, 4]) expect(queue.push({ x, y: 0 })).toBe('queued');
        expect(queue.behind).toBe(4);
        expect(queue.push({ x: 5, y: 0 })).toBe('snapped');
        expect(queue.behind).toBe(0);
        expect(queue.pose()).toMatchObject({ x: 5, y: 0, walking: false });
        expect(queue.drainsInMs()).toBe(0);
        // …and walks on from there
        expect(queue.push({ x: 6, y: 0 })).toBe('queued');
        clock.now = WALK / 2;
        expect(queue.pose()).toMatchObject({ x: 5.5, y: 0, walking: true });
    });

    it('snaps on a step that is not adjacent to the last one queued', () => {
        const { queue } = queueAt();
        queue.push({ x: 1, y: 0 });
        expect(queue.push({ x: 3, y: 2 })).toBe('snapped');
        expect(queue.pose()).toMatchObject({ x: 3, y: 2, walking: false });
        expect(queue.tail).toEqual({ x: 3, y: 2 });
    });

    it('ignores a step onto the tile it already heads for', () => {
        const { queue } = queueAt();
        queue.push({ x: 1, y: 0 });
        expect(queue.push({ x: 1, y: 0 })).toBe('ignored');
        expect(queue.behind).toBe(1);
    });

    it('follows presence at once until the stream has said anything', () => {
        const { queue } = queueAt();
        // Rebuilt on a new floor off a presence sample that was still the
        // old floor's tile; the steps sent while the sprite loaded are gone
        expect(queue.reconcile({ x: 7, y: 3 })).toBe(true);
        expect(queue.pose()).toMatchObject({ x: 7, y: 3, walking: false });
        // A step onto where presence already put it is still the stream speaking
        expect(queue.push({ x: 7, y: 3 })).toBe('ignored');
        expect(queue.reconcile({ x: 8, y: 3 })).toBe(false);
        expect(queue.pose()).toMatchObject({ x: 7, y: 3 });
    });

    it('snaps to presence when it disagrees with the tail past the drift window', () => {
        const { clock, queue } = queueAt();
        queue.push({ x: 1, y: 0 });
        clock.now = 2 * WALK;
        queue.push({ x: 0, y: 0 });
        clock.now = 4 * WALK;
        // The peer warped: presence says (5,5), the stream said nothing
        const warpedAt = clock.now;
        expect(queue.reconcile({ x: 5, y: 5 })).toBe(false);
        clock.now = warpedAt + BALANCE.ghostStepDriftMs;
        expect(queue.reconcile({ x: 5, y: 5 })).toBe(false);
        expect(queue.pose()).toMatchObject({ x: 0, y: 0 });
        clock.now = warpedAt + BALANCE.ghostStepDriftMs + 100;
        expect(queue.reconcile({ x: 5, y: 5 })).toBe(true);
        expect(queue.pose()).toMatchObject({ x: 5, y: 5, walking: false });
    });

    it('does not snap to presence that only runs ahead of a live stream', () => {
        const { clock, queue } = queueAt();
        // Presence (one hop) a tile ahead of the stream (relayed via the
        // host) the whole walk: each step restarts the window
        for (let x = 1; x <= 12; x++) {
            queue.push({ x, y: 0 });
            for (let tick = 0; tick < 3; tick++) {
                expect(queue.reconcile({ x: x + 1, y: 0 })).toBe(false);
                clock.now += 100;
            }
        }
        expect(queue.tail).toEqual({ x: 12, y: 0 });
    });

    it('a presence that agrees closes the drift window', () => {
        const { clock, queue } = queueAt();
        queue.push({ x: 0, y: 1 });
        queue.push({ x: 0, y: 0 });
        clock.now = 0;
        queue.reconcile({ x: 1, y: 0 });
        clock.now = BALANCE.ghostStepDriftMs / 2;
        queue.reconcile({ x: 0, y: 0 });
        clock.now = BALANCE.ghostStepDriftMs + 100;
        expect(queue.reconcile({ x: 1, y: 0 })).toBe(false);
    });

    it('says how long until the queue drains, which is when a swing may start', () => {
        const { clock, queue } = queueAt();
        expect(queue.drainsInMs()).toBe(0);
        queue.push({ x: 1, y: 0 });
        queue.push({ x: 2, y: 1 });
        expect(queue.drainsInMs()).toBeCloseTo(WALK + DIAGONAL, 6);
        clock.now = WALK;
        expect(queue.drainsInMs()).toBeCloseTo(DIAGONAL, 6);
        clock.now = WALK + DIAGONAL;
        expect(queue.drainsInMs()).toBe(0);
    });
});
