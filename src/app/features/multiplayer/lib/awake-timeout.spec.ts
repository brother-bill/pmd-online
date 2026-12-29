import { AwakeTimeout } from './awake-timeout';

describe('AwakeTimeout', () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it('gives up exactly on time while the page is awake, once', () => {
        const giveUp = vi.fn();
        new AwakeTimeout(10_000, 2_000, giveUp);
        vi.advanceTimersByTime(9_999);
        expect(giveUp).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(giveUp).toHaveBeenCalledOnce();
        vi.advanceTimersByTime(60_000);
        expect(giveUp).toHaveBeenCalledOnce();
    });

    it('waits the whole wait again after a sleep, and then gives up', () => {
        const giveUp = vi.fn();
        new AwakeTimeout(10_000, 2_000, giveUp);
        vi.setSystemTime(Date.now() + 60_000);
        vi.advanceTimersByTime(10_000);
        expect(giveUp).not.toHaveBeenCalled();
        vi.advanceTimersByTime(10_000);
        expect(giveUp).toHaveBeenCalledOnce();
    });

    it('is not fooled by a hidden tab, whose timers are only a little late', () => {
        const giveUp = vi.fn();
        new AwakeTimeout(10_000, 2_000, giveUp);
        vi.setSystemTime(Date.now() + 1_000);
        vi.advanceTimersByTime(10_000);
        expect(giveUp).toHaveBeenCalledOnce();
    });

    it('cancels, before and after a sleep', () => {
        const giveUp = vi.fn();
        const slept = new AwakeTimeout(10_000, 2_000, giveUp);
        vi.setSystemTime(Date.now() + 60_000);
        vi.advanceTimersByTime(10_000);
        slept.cancel();
        new AwakeTimeout(10_000, 2_000, giveUp).cancel();
        vi.advanceTimersByTime(60_000);
        expect(giveUp).not.toHaveBeenCalled();
    });
});
