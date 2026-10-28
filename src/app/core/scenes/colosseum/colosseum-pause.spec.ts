import { PlaybackGate, freezeSceneClock, type FreezableScene } from './colosseum-pause';

function anims(isPlaying: boolean, isPaused = false) {
    const a = {
        isPlaying,
        isPaused,
        pause: vi.fn(() => {
            a.isPaused = true;
        }),
        resume: vi.fn(() => {
            a.isPaused = false;
        }),
    };
    return a;
}

function scene(list: unknown[]): FreezableScene & { tweens: { paused: boolean; pauseAll(): void; resumeAll(): void } } {
    const tweens = {
        paused: false,
        pauseAll() {
            tweens.paused = true;
        },
        resumeAll() {
            tweens.paused = false;
        },
    };
    return { time: { paused: false }, tweens, children: { list } };
}

describe('PlaybackGate: a paused bout waits for its next turn and wave', () => {
    it('lets playback through at once while running', async () => {
        const gate = new PlaybackGate();
        let through = false;
        await gate.wait().then(() => (through = true));
        expect(through).toBe(true);
    });

    it('holds every waiter while paused and lets them through, in order, on resume', async () => {
        const gate = new PlaybackGate();
        gate.set(true);
        const order: number[] = [];
        void gate.wait().then(() => order.push(1));
        void gate.wait().then(() => order.push(2));
        await Promise.resolve();
        await Promise.resolve();
        expect(order).toEqual([]);
        gate.set(true);
        expect(gate.paused).toBe(true);
        gate.set(false);
        await Promise.resolve();
        expect(order).toEqual([1, 2]);
        expect(gate.paused).toBe(false);
    });

    it('opens for a stop without resuming', async () => {
        const gate = new PlaybackGate();
        gate.set(true);
        let through = false;
        void gate.wait().then(() => (through = true));
        gate.open();
        await Promise.resolve();
        expect(through).toBe(true);
        expect(gate.paused).toBe(true);
    });
});

describe('freezeSceneClock: what is in flight stops on its frame', () => {
    it('stops the clock, the tweens and every playing animation, containers included', () => {
        const fighter = anims(true);
        const particle = anims(true);
        const idle = anims(false);
        const s = scene([{ anims: fighter }, { anims: idle }, { list: [{ anims: particle }] }, null, { image: true }]);
        const thaw = freezeSceneClock(s);
        expect(s.time.paused).toBe(true);
        expect(s.tweens.paused).toBe(true);
        expect(fighter.pause).toHaveBeenCalledOnce();
        expect(particle.pause).toHaveBeenCalledOnce();
        expect(idle.pause).not.toHaveBeenCalled();
        thaw();
        expect(s.time.paused).toBe(false);
        expect(s.tweens.paused).toBe(false);
        expect(fighter.resume).toHaveBeenCalledOnce();
        expect(particle.resume).toHaveBeenCalledOnce();
    });

    it('stops every elapse timer (the crowd\'s GPU layers) and restarts only those it stopped', () => {
        const stand = { timePaused: false };
        const heldElsewhere = { timePaused: true };
        const s = scene([stand, { list: [heldElsewhere] }]);
        const thaw = freezeSceneClock(s);
        expect(stand.timePaused).toBe(true);
        thaw();
        expect(stand.timePaused).toBe(false);
        expect(heldElsewhere.timePaused).toBe(true);
    });

    it('resumes only what it paused, skips what was torn down, and thaws once', () => {
        const pausedBefore = anims(true, true);
        const destroyed = anims(true);
        const replayed = anims(true);
        const s = scene([{ anims: pausedBefore }, { anims: destroyed }, { anims: replayed }]);
        const thaw = freezeSceneClock(s);
        expect(pausedBefore.pause).not.toHaveBeenCalled();
        destroyed.resume.mockImplementation(() => {
            throw new TypeError('anims is undefined');
        });
        // Something played a new animation on it while paused: already running.
        replayed.isPaused = false;
        expect(() => thaw()).not.toThrow();
        expect(pausedBefore.resume).not.toHaveBeenCalled();
        expect(replayed.resume).not.toHaveBeenCalled();
        s.time.paused = true;
        thaw();
        expect(s.time.paused).toBe(true);
    });
});
