import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HeartbeatScheduler } from './heartbeat-scheduler';

const MINUTE = 60_000;

describe('HeartbeatScheduler', () => {
    let tick: ReturnType<typeof vi.fn<() => void>>;

    beforeEach(() => {
        vi.useFakeTimers();
        tick = vi.fn<() => void>();
    });
    afterEach(() => vi.useRealTimers());

    function heartbeat(pauseAfterHiddenMs = 2 * MINUTE): HeartbeatScheduler {
        return new HeartbeatScheduler(tick, { intervalMs: MINUTE, pauseAfterHiddenMs });
    }

    it('ticks once at start and then every interval', () => {
        const scheduler = heartbeat();
        expect(tick).not.toHaveBeenCalled();
        scheduler.start();
        expect(tick).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(MINUTE - 1);
        expect(tick).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(1);
        expect(tick).toHaveBeenCalledTimes(2);
        vi.advanceTimersByTime(3 * MINUTE);
        expect(tick).toHaveBeenCalledTimes(5);
    });

    it('starts once: a second start neither ticks nor doubles the interval', () => {
        const scheduler = heartbeat();
        scheduler.start();
        scheduler.start();
        expect(tick).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(MINUTE);
        expect(tick).toHaveBeenCalledTimes(2);
    });

    it('keeps beating through a short hidden spell and changes nothing on return', () => {
        const scheduler = heartbeat();
        scheduler.start();
        scheduler.setHidden(true);
        vi.advanceTimersByTime(MINUTE);
        expect(tick).toHaveBeenCalledTimes(2);
        scheduler.setHidden(false);
        // No extra tick: it never paused.
        expect(tick).toHaveBeenCalledTimes(2);
        vi.advanceTimersByTime(MINUTE);
        expect(tick).toHaveBeenCalledTimes(3);
        expect(scheduler.beating).toBe(true);
    });

    it('pauses once the tab has been hidden past the grace, and stays quiet until shown', () => {
        const scheduler = heartbeat();
        scheduler.start(); // 1
        scheduler.setHidden(true);
        vi.advanceTimersByTime(2 * MINUTE); // 2, 3 — the second lands as the grace ends
        const atPause = tick.mock.calls.length;
        expect(scheduler.beating).toBe(false);
        vi.advanceTimersByTime(30 * MINUTE);
        expect(tick).toHaveBeenCalledTimes(atPause);
    });

    it('resumes with a tick at once when the tab is shown or focused again', () => {
        const scheduler = heartbeat();
        scheduler.start();
        scheduler.setHidden(true);
        vi.advanceTimersByTime(10 * MINUTE);
        const paused = tick.mock.calls.length;
        scheduler.setHidden(false);
        expect(tick).toHaveBeenCalledTimes(paused + 1);
        expect(scheduler.beating).toBe(true);
        vi.advanceTimersByTime(MINUTE);
        expect(tick).toHaveBeenCalledTimes(paused + 2);
    });

    it('a focus on a tab that never hid does nothing', () => {
        const scheduler = heartbeat();
        scheduler.start();
        scheduler.setHidden(false);
        expect(tick).toHaveBeenCalledTimes(1);
    });

    it('a hidden spell before start still counts towards the pause', () => {
        const scheduler = heartbeat();
        scheduler.setHidden(true);
        scheduler.start();
        expect(tick).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(2 * MINUTE);
        expect(scheduler.beating).toBe(false);
    });

    it('with no grace, pauses the moment the tab hides and does not tick when started hidden', () => {
        const scheduler = heartbeat(0);
        scheduler.setHidden(true);
        scheduler.start();
        expect(tick).not.toHaveBeenCalled();
        scheduler.setHidden(false);
        expect(tick).toHaveBeenCalledTimes(1);
        scheduler.setHidden(true);
        vi.advanceTimersByTime(5 * MINUTE);
        expect(tick).toHaveBeenCalledTimes(1);
    });

    it('stop ends it: no ticks, and a later visibility change does not revive it', () => {
        const scheduler = heartbeat();
        scheduler.start();
        scheduler.setHidden(true);
        scheduler.stop();
        vi.advanceTimersByTime(10 * MINUTE);
        scheduler.setHidden(false);
        expect(tick).toHaveBeenCalledTimes(1);
        expect(scheduler.beating).toBe(false);
        // A fresh start after a stop works again.
        scheduler.start();
        expect(tick).toHaveBeenCalledTimes(2);
    });
});
