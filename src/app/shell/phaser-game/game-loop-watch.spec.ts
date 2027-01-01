import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../shared/config/balance.config';
import { loopStoppedReport, watchGameLoop, type LoopWatchHost } from './game-loop-watch';

const STOPPED_AFTER = BALANCE.sceneLoading.loopStoppedAfterMs;
const EVERY = BALANCE.sceneLoading.loopCheckEveryMs;

/** A page whose clock, visibility and interval a test drives by hand. */
function setup() {
    const loop = { frame: 0, running: true };
    const game: { loop?: typeof loop } = { loop };
    const page = { now: 0, hidden: false, checks: [] as (() => void)[], cleared: 0 };
    const host: LoopWatchHost = {
        now: () => page.now,
        hidden: () => page.hidden,
        setInterval: (callback, ms) => {
            expect(ms).toBe(EVERY);
            page.checks.push(callback);
            return 1 as unknown as ReturnType<typeof setInterval>;
        },
        clearInterval: () => void page.cleared++,
    };
    const stopped = vi.fn<(stalledMs: number) => void>();
    const resumed = vi.fn();
    const stop = watchGameLoop(game, { stopped, resumed }, undefined, host);
    /** `ms` of page time, read once per interval; `step` runs Phaser's loop in between. */
    const run = (ms: number, step = false) => {
        for (let t = 0; t < ms; t += EVERY) {
            page.now += EVERY;
            if (step) loop.frame++;
            for (const check of page.checks) check();
        }
    };
    return { loop, game, page, stopped, resumed, stop, run };
}

describe('watchGameLoop — a Phaser loop that stopped for good', () => {
    it('reports a loop whose frame count stops moving, once, after the bound', () => {
        const s = setup();
        s.run(3 * EVERY, true);
        s.run(STOPPED_AFTER - EVERY);
        expect(s.stopped).not.toHaveBeenCalled();
        s.run(EVERY);
        expect(s.stopped).toHaveBeenCalledExactlyOnceWith(STOPPED_AFTER);
        // Still stopped: no second report.
        s.run(10 * STOPPED_AFTER);
        expect(s.stopped).toHaveBeenCalledOnce();
        expect(s.resumed).not.toHaveBeenCalled();
    });

    it('never reports a running loop', () => {
        const s = setup();
        s.run(10 * STOPPED_AFTER, true);
        expect(s.stopped).not.toHaveBeenCalled();
    });

    it('never reports a loop parked on purpose (loop.running false), and counts afresh after it wakes', () => {
        const s = setup();
        s.loop.running = false;
        s.run(10 * STOPPED_AFTER);
        expect(s.stopped).not.toHaveBeenCalled();
        s.loop.running = true;
        s.run(STOPPED_AFTER - EVERY);
        expect(s.stopped).not.toHaveBeenCalled();
        s.run(EVERY);
        expect(s.stopped).toHaveBeenCalledOnce();
    });

    it('never reports while the tab is hidden, and counts afresh once it is visible', () => {
        const s = setup();
        s.page.hidden = true;
        s.run(10 * STOPPED_AFTER);
        expect(s.stopped).not.toHaveBeenCalled();
        s.page.hidden = false;
        s.run(STOPPED_AFTER - EVERY);
        expect(s.stopped).not.toHaveBeenCalled();
        s.run(EVERY);
        expect(s.stopped).toHaveBeenCalledOnce();
    });

    it('never reports a game with no loop yet', () => {
        const s = setup();
        delete s.game.loop;
        s.run(10 * STOPPED_AFTER);
        expect(s.stopped).not.toHaveBeenCalled();
    });

    it('a main thread blocked past the bound is one stale read, not a stop: the loop steps after it', () => {
        const s = setup();
        s.run(EVERY, true);
        // One read, arriving late after a long task.
        s.page.now += STOPPED_AFTER + EVERY;
        for (const check of s.page.checks) check();
        expect(s.stopped).not.toHaveBeenCalled();
        s.run(EVERY, true);
        s.run(STOPPED_AFTER - EVERY);
        expect(s.stopped).not.toHaveBeenCalled();
    });

    it('a loop that steps again is resumed, and may be reported again', () => {
        const s = setup();
        s.run(STOPPED_AFTER);
        expect(s.stopped).toHaveBeenCalledOnce();
        s.run(EVERY, true);
        expect(s.resumed).toHaveBeenCalledOnce();
        s.run(STOPPED_AFTER);
        expect(s.stopped).toHaveBeenCalledTimes(2);
    });

    it('stops reading when released', () => {
        const s = setup();
        s.stop();
        expect(s.page.cleared).toBe(1);
    });
});

describe('loopStoppedReport', () => {
    it('names the scene and the curtain it stopped under', () => {
        expect(loopStoppedReport({ stalledMs: 5_000.4, scene: 'DungeonScene', curtain: 'DungeonScene' })).toEqual({
            where: 'game-loop-stopped',
            message: 'The Phaser game loop stopped stepping',
            tags: { stalledMs: '5000', scene: 'DungeonScene', curtain: 'DungeonScene', error: 'none' },
            extra: {},
        });
        expect(loopStoppedReport({ stalledMs: 6_000 }).tags).toMatchObject({ scene: 'none', curtain: 'none' });
    });

    it('names the error thrown just before the stop, how long before, and where', () => {
        const error = new TypeError("Cannot read properties of null (reading 'cut')");
        const report = loopStoppedReport({ stalledMs: 5_000, scene: 'HubWorldScene', thrown: { error, beforeMs: 312.6 } });
        expect(report.tags).toMatchObject({
            error: "TypeError: Cannot read properties of null (reading 'cut')",
            error_before_ms: '313',
        });
        expect(report.extra['stack']).toBe(error.stack);
        const long = loopStoppedReport({ stalledMs: 5_000, thrown: { error: 'x'.repeat(900), beforeMs: 0 } });
        expect(long.tags['error']).toHaveLength(200);
        expect(long.extra).toEqual({});
    });
});
