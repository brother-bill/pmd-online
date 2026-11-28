import { describe, expect, it, vi } from 'vitest';
import { GraypatchRoom, type GraypatchDeps } from './graypatch-room';

/** Minimal Phaser scene stub: tweens/timers complete synchronously. */
function stubScene(): GraypatchDeps['scene'] {
    return {
        cameras: { main: { width: 800, height: 450 } },
        add: {
            rectangle: () => {
                const rect = {
                    destroy: vi.fn(),
                    setScrollFactor: () => rect,
                    setDepth: () => rect,
                    setAlpha: () => rect,
                };
                return rect;
            },
        },
        tweens: {
            add: (cfg: { onComplete?: () => void }) => {
                cfg.onComplete?.();
                return {};
            },
        },
        time: { delayedCall: (_ms: number, cb: () => void) => cb() },
    } as unknown as GraypatchDeps['scene'];
}

function makeRoom(roomOf: (pos: { x: number; y: number }) => number, startsInsideAt?: { x: number; y: number }) {
    const calls = {
        stopped: 0,
        resumed: 0,
        emoted: 0,
        exited: 0,
        revealed: 0,
    };
    const patch = new GraypatchRoom(
        {
            scene: stubScene(),
            roomIndexAt: roomOf,
            stopMusic: () => void calls.stopped++,
            resumeMusic: () => void calls.resumed++,
            emotePartner: () => void calls.emoted++,
            onExited: async () => void calls.exited++,
            revealCue: () => void calls.revealed++,
        },
        2,
        startsInsideAt,
    );
    return { patch, calls };
}

describe('GraypatchRoom state machine', () => {
    // A 3-region floor keyed by x: room 1 (x<5), corridor (x=5), room 2 (x>5)
    const roomOf = (pos: { x: number }) => (pos.x < 5 ? 1 : pos.x === 5 ? 0xff : 2);

    it('fires enter effects once when the player crosses into the patch room', () => {
        const { patch, calls } = makeRoom(roomOf);
        patch.update({ x: 1, y: 0 }); // spawn room
        patch.update({ x: 5, y: 0 }); // corridor
        expect(calls.stopped).toBe(0);
        patch.update({ x: 6, y: 0 }); // the patch
        expect(calls.stopped).toBe(1);
        expect(calls.emoted).toBe(1);
        patch.update({ x: 7, y: 0 }); // still inside — no re-fire
        expect(calls.stopped).toBe(1);
    });

    it('exit resumes music and fires the line exactly once, then goes inert', async () => {
        const { patch, calls } = makeRoom(roomOf);
        patch.update({ x: 6, y: 0 }); // in
        patch.update({ x: 5, y: 0 }); // out (corridor)
        await Promise.resolve(); // exit() resolves the silence-hole promise
        await Promise.resolve();
        expect(calls.resumed).toBe(1);
        expect(calls.exited).toBe(1);
        expect(calls.revealed).toBe(1);
        patch.update({ x: 6, y: 0 }); // re-entering does nothing — beat done
        patch.update({ x: 5, y: 0 });
        await Promise.resolve();
        expect(calls.stopped).toBe(1);
        expect(calls.exited).toBe(1);
        expect(calls.revealed).toBe(1);
    });

    it('the reveal cue sounds as the player walks out, with the color, before the silence ends', () => {
        const { patch, calls } = makeRoom(roomOf);
        patch.update({ x: 6, y: 0 }); // in: the gray comes, no cue
        expect(calls.revealed).toBe(0);
        patch.update({ x: 5, y: 0 }); // out: the heal starts at once
        expect(calls.revealed).toBe(1);
        expect(calls.resumed).toBe(0);
    });

    it('taking the stairs from inside still plays the exit line, once, and clears the wash', async () => {
        const { patch, calls } = makeRoom(roomOf);
        patch.update({ x: 6, y: 0 }); // in — the patch is the stairs' room
        expect(patch.inside).toBe(true);
        expect(patch.wash?.active).toBe(true);
        await patch.leaveFloor();
        expect(calls.exited).toBe(1);
        expect(patch.inside).toBe(false);
        expect(patch.wash).toBeUndefined();
        // The color comes back with the next floor, not in front of the player
        expect(calls.revealed).toBe(0);
        patch.update({ x: 5, y: 0 }); // the old floor's poll is inert now
        await Promise.resolve();
        expect(calls.exited).toBe(1);
    });

    it('leaving a floor never entered plays nothing', async () => {
        const { patch, calls } = makeRoom(roomOf);
        await patch.leaveFloor();
        expect(calls.exited).toBe(0);
    });

    it('the wash is a real wash object: on inside, healed and gone after the exit', async () => {
        const { patch } = makeRoom(roomOf);
        patch.update({ x: 6, y: 0 });
        expect(patch.wash?.snapshot()).toMatchObject({ active: true, amount: 0.9, mode: 'overlay' });
        patch.update({ x: 5, y: 0 });
        await Promise.resolve();
        await Promise.resolve();
        expect(patch.wash).toBeUndefined();
    });

    describe('armed with the leader already inside (the stairs share the spawn room, R81)', () => {
        const start = { x: 7, y: 0 };

        it("starts the wash and the silence on the leader's first step, not before", () => {
            const { patch, calls } = makeRoom(roomOf, start);
            patch.update(start);
            patch.update(start);
            expect(calls.stopped).toBe(0);
            expect(patch.inside).toBe(false);
            patch.update({ x: 8, y: 0 }); // first step, still in the patch
            expect(calls.stopped).toBe(1);
            expect(calls.emoted).toBe(1);
            expect(patch.inside).toBe(true);
            expect(patch.wash?.active).toBe(true);
        });

        it('a first step out of the room arms it as usual: walking back in for the stairs fires it', () => {
            const { patch, calls } = makeRoom(roomOf, start);
            patch.update(start);
            patch.update({ x: 5, y: 0 }); // out, into the corridor
            expect(calls.stopped).toBe(0);
            patch.update({ x: 6, y: 0 }); // back in
            expect(calls.stopped).toBe(1);
        });

        it('taking the stairs from the spawn room still plays the exit line once', async () => {
            const { patch, calls } = makeRoom(roomOf, start);
            patch.update(start);
            patch.update({ x: 8, y: 0 }); // onto the stairs
            await patch.leaveFloor();
            expect(calls.exited).toBe(1);
        });
    });

    it('never fires while the player stays outside', () => {
        const { patch, calls } = makeRoom(roomOf);
        for (let x = 0; x < 5; x++) patch.update({ x, y: 0 });
        expect(calls.stopped + calls.resumed + calls.exited).toBe(0);
    });
});
