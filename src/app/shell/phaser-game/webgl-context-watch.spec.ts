import { graphicsLost, watchLostContext, type ContextWatchedGame } from './webgl-context-watch';

const AFTER = 10_000;
const EVERY = 1_000;

function setup() {
    const state = { lost: false, hidden: false, now: 0 };
    const renderer = { contextLost: false, gl: { isContextLost: () => state.lost } };
    const game = { renderer, loop: { running: true }, canvas: { style: { visibility: '' } } };
    let tick: () => void = () => undefined;
    const clearInterval = vi.fn();
    const stayedLost = vi.fn();
    const recovered = vi.fn();
    const stop = watchLostContext(
        game satisfies ContextWatchedGame,
        { stayedLost, recovered },
        { stayedLostAfterMs: AFTER, checkEveryMs: EVERY },
        {
            now: () => state.now,
            hidden: () => state.hidden,
            setInterval: callback => {
                tick = callback;
                return 1 as unknown as ReturnType<typeof setInterval>;
            },
            clearInterval,
        },
    );
    const run = (ms: number) => {
        for (let passed = 0; passed < ms; passed += EVERY) {
            state.now += EVERY;
            tick();
        }
    };
    return { state, renderer, game, stayedLost, recovered, run, stop, clearInterval };
}

describe('watchLostContext', () => {
    it('says so once when the context stays lost, and once when it comes back after all', () => {
        const s = setup();
        s.run(3 * EVERY);
        s.state.lost = true;
        s.run(AFTER);
        expect(s.stayedLost).not.toHaveBeenCalled();
        s.run(EVERY);
        expect(s.stayedLost).toHaveBeenCalledExactlyOnceWith(AFTER);
        s.run(3 * AFTER);
        expect(s.stayedLost).toHaveBeenCalledOnce();
        expect(s.recovered).not.toHaveBeenCalled();

        s.state.lost = false;
        s.run(3 * EVERY);
        expect(s.recovered).toHaveBeenCalledOnce();
    });

    it('says nothing of a loss the browser restores in time, and counts the next one afresh', () => {
        const s = setup();
        for (let loss = 0; loss < 3; loss++) {
            s.state.lost = true;
            s.run(AFTER - EVERY);
            s.state.lost = false;
            s.run(EVERY);
        }
        expect(s.stayedLost).not.toHaveBeenCalled();
        expect(s.recovered).not.toHaveBeenCalled();
    });

    it('counts a context that is back with a restore that never finished (PMD-ONLINE-3M)', () => {
        const s = setup();
        // Phaser clears `contextLost` on the restore's last line.
        s.renderer.contextLost = true;
        s.run(AFTER + EVERY);
        expect(s.stayedLost).toHaveBeenCalledOnce();
    });

    it('does not count time with the tab hidden, or with a 3D view over the canvas', () => {
        const s = setup();
        s.state.lost = true;
        s.state.hidden = true;
        s.run(5 * AFTER);
        s.state.hidden = false;
        s.game.canvas.style.visibility = 'hidden';
        s.run(5 * AFTER);
        s.game.canvas.style.visibility = '';
        s.game.loop.running = false;
        s.run(5 * AFTER);
        s.game.loop.running = true;
        expect(s.stayedLost).not.toHaveBeenCalled();
        s.run(AFTER + EVERY);
        expect(s.stayedLost).toHaveBeenCalledOnce();
    });

    it('stops with its undo', () => {
        const s = setup();
        s.stop();
        expect(s.clearInterval).toHaveBeenCalledOnce();
    });
});

describe('graphicsLost', () => {
    it('is false for a game with no renderer yet', () => {
        expect(graphicsLost(null)).toBe(false);
        expect(graphicsLost(undefined)).toBe(false);
    });
});
