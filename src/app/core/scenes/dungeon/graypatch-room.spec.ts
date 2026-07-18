import { describe, expect, it, vi } from 'vitest';
import { GraypatchRoom, chooseGraypatchRoom, type GraypatchDeps } from './graypatch-room';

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

function makeRoom(roomOf: (pos: { x: number; y: number }) => number) {
    const calls = {
        stopped: 0,
        resumed: 0,
        emoted: 0,
        exited: 0,
    };
    const patch = new GraypatchRoom(
        {
            scene: stubScene(),
            roomIndexAt: roomOf,
            stopMusic: () => void calls.stopped++,
            resumeMusic: () => void calls.resumed++,
            emotePartner: () => void calls.emoted++,
            onExited: async () => void calls.exited++,
        },
        2,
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
        patch.update({ x: 6, y: 0 }); // re-entering does nothing — beat done
        patch.update({ x: 5, y: 0 });
        await Promise.resolve();
        expect(calls.stopped).toBe(1);
        expect(calls.exited).toBe(1);
    });

    it('never fires while the player stays outside', () => {
        const { patch, calls } = makeRoom(roomOf);
        for (let x = 0; x < 5; x++) patch.update({ x, y: 0 });
        expect(calls.stopped + calls.resumed + calls.exited).toBe(0);
    });
});

describe('chooseGraypatchRoom', () => {
    it('picks the lowest room index that is not the spawn room', () => {
        // 10x1 floor: rooms 0 (x<3), 1 (x 3-5), 2 (x 6-9)
        const roomOf = (pos: { x: number; y: number }) =>
            pos.y !== 0 || pos.x > 9 ? 0xff : pos.x < 3 ? 0 : pos.x < 6 ? 1 : 2;
        expect(chooseGraypatchRoom(roomOf, { x: 0, y: 0 }, { width: 10, height: 1 })).toBe(1);
        expect(chooseGraypatchRoom(roomOf, { x: 4, y: 0 }, { width: 10, height: 1 })).toBe(0);
    });

    it('returns null when the spawn room is the only room', () => {
        const roomOf = (pos: { x: number; y: number }) => (pos.x < 5 && pos.y === 0 ? 3 : 0xff);
        expect(chooseGraypatchRoom(roomOf, { x: 1, y: 0 }, { width: 10, height: 1 })).toBeNull();
    });
});
