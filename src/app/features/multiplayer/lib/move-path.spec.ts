import { allocate, createOutbox, rebaseOutbox, retireThrough } from './intent-outbox';
import type { Outbox } from './intent-outbox';
import { collapseFreeStep } from './move-path';
import type { MoveIntent } from './move-path';
import type { FloorIntent, GridPos } from './protocol';
import { MOVE_VIA_MAX } from './protocol';

/**
 * Doc 39 §2.5.1, the sender's half: a free step folds the unacknowledged
 * free steps before it, so whichever of their seqs reaches the host first
 * carries the whole walk, and none of the tiles walked is lost.
 */
describe('collapseFreeStep', () => {
    const tile = (x: number, y = 0): GridPos => ({ x, y });
    const step = (x: number): MoveIntent => ({ kind: 'move', to: tile(x), roomIndex: 0 });

    function walk(xs: number[], box: Outbox<FloorIntent> = createOutbox(), now = 0): Outbox<FloorIntent> {
        for (const x of xs) box = collapseFreeStep(box, step(x), now).box;
        return box;
    }

    it('rewrites every unacked free step to land on the newest, carrying its own tile and each later one', () => {
        const first = collapseFreeStep(createOutbox(), step(1), 0);
        expect(first.collapsed).toBe(0);
        expect(first.entry).toMatchObject({ seq: 1, payload: step(1) });

        const box = walk([2, 3], first.box);
        expect(box.seq).toBe(3);
        expect(box.entries.map(entry => [entry.seq, entry.payload])).toEqual([
            [1, { ...step(3), via: [tile(1), tile(2)] }],
            [2, { ...step(3), via: [tile(2)] }],
            [3, step(3)],
        ]);
    });

    it('reports how many older entries now carry the step, and leaves their timing alone', () => {
        let box = walk([1]);
        box = { ...box, entries: box.entries.map(entry => ({ ...entry, tries: 4, lastSentAt: 77 })) };
        const next = collapseFreeStep(box, step(2), 500);
        expect(next.collapsed).toBe(1);
        expect(next.box.entries[0]).toMatchObject({ seq: 1, tries: 4, lastSentAt: 77, firstSentAt: 0 });
        expect(next.entry).toMatchObject({ seq: 2, tries: 1, firstSentAt: 500, lastSentAt: 500 });
    });

    it('never folds across another intent: a claim stays behind the step that reached its tile', () => {
        let box = walk([1]);
        box = allocate(box, { kind: 'claimItem', at: tile(1), itemKey: 'apple' } as FloorIntent, 0).box;
        box = walk([2, 3], box);
        expect(box.entries.map(entry => entry.payload)).toEqual([
            step(1),
            { kind: 'claimItem', at: tile(1), itemKey: 'apple' },
            { ...step(3), via: [tile(2)] },
            step(3),
        ]);
    });

    it('starts a new run past MOVE_VIA_MAX rather than truncate the path', () => {
        const xs = Array.from({ length: MOVE_VIA_MAX + 3 }, (_, i) => i + 1);
        const box = walk(xs);
        const vias = box.entries.map(entry => (entry.payload as MoveIntent).via?.length ?? 0);
        // The first run holds MOVE_VIA_MAX + 1 steps; its first carries the cap.
        expect(Math.max(...vias)).toBe(MOVE_VIA_MAX);
        expect(vias.slice(0, MOVE_VIA_MAX + 1)).toEqual(
            Array.from({ length: MOVE_VIA_MAX + 1 }, (_, i) => MOVE_VIA_MAX - i),
        );
        expect((box.entries[MOVE_VIA_MAX].payload as MoveIntent).to).toEqual(tile(MOVE_VIA_MAX + 1));
        // The second run starts at the next step and folds as before.
        expect(box.entries.slice(MOVE_VIA_MAX + 1).map(entry => entry.payload)).toEqual([
            { ...step(MOVE_VIA_MAX + 3), via: [tile(MOVE_VIA_MAX + 2)] },
            step(MOVE_VIA_MAX + 3),
        ]);
    });

    it('carries on from what is left once the host acknowledges part of a run', () => {
        const box = walk([4], retireThrough(walk([1, 2, 3]), 1));
        expect(box.entries.map(entry => [entry.seq, entry.payload])).toEqual([
            [2, { ...step(4), via: [tile(2), tile(3)] }],
            [3, { ...step(4), via: [tile(3)] }],
            [4, step(4)],
        ]);
    });

    it('keeps folding after a handover renumbers the outbox', () => {
        const rebased = rebaseOutbox(walk([1, 2]), 5);
        expect(rebased.entries.map(entry => entry.seq)).toEqual([6, 7]);
        const box = walk([3], rebased);
        expect(box.entries.map(entry => [entry.seq, entry.payload])).toEqual([
            [6, { ...step(3), via: [tile(1), tile(2)] }],
            [7, { ...step(3), via: [tile(2)] }],
            [8, step(3)],
        ]);
    });

    it('drops a via handed in on the new step: the outbox owns the path', () => {
        const box = walk([1]);
        const next = collapseFreeStep(box, { ...step(2), via: [tile(9)] }, 0);
        expect(next.entry.payload).toEqual(step(2));
        expect(next.box.entries[0].payload).toEqual({ ...step(2), via: [tile(1)] });
    });
});
