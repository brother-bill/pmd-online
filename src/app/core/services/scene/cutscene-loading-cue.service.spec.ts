import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { CutsceneLoadingCueService } from './cutscene-loading-cue.service';

const { cueAfterMs } = BALANCE.cutsceneAssets;

function deferred<T = void>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}

describe('CutsceneLoadingCueService', () => {
    let cue: CutsceneLoadingCueService;
    beforeEach(() => {
        vi.useFakeTimers();
        cue = new CutsceneLoadingCueService();
    });
    afterEach(() => vi.useRealTimers());

    it('says nothing for a wait shorter than its threshold', async () => {
        const wait = deferred();
        void cue.track(wait.promise);
        await vi.advanceTimersByTimeAsync(cueAfterMs - 1);
        wait.resolve();
        await vi.advanceTimersByTimeAsync(cueAfterMs);
        expect(cue.visible()).toBe(false);
    });

    it('shows at the threshold and goes the moment nothing is pending', async () => {
        const sprite = deferred();
        const portraits = deferred();
        void cue.track(sprite.promise);
        await vi.advanceTimersByTimeAsync(cueAfterMs / 2);
        void cue.track(portraits.promise);
        await vi.advanceTimersByTimeAsync(cueAfterMs / 2);
        expect(cue.visible()).toBe(true);
        sprite.resolve();
        await vi.advanceTimersByTimeAsync(0);
        expect(cue.visible()).toBe(true);
        portraits.resolve();
        await vi.advanceTimersByTimeAsync(0);
        expect(cue.visible()).toBe(false);
    });

    it('counts a failed load as settled and passes its rejection on', async () => {
        const wait = deferred();
        const tracked = cue.track(wait.promise);
        await vi.advanceTimersByTimeAsync(cueAfterMs);
        expect(cue.visible()).toBe(true);
        wait.reject(new Error('cdn'));
        await expect(tracked).rejects.toThrow('cdn');
        expect(cue.visible()).toBe(false);
    });

    it('clear takes it down at once, and a wait from before it cannot count after it', async () => {
        const old = deferred();
        void cue.track(old.promise);
        await vi.advanceTimersByTimeAsync(cueAfterMs);
        cue.clear(); // the first line is said
        expect(cue.visible()).toBe(false);

        const next = deferred();
        void cue.track(next.promise);
        old.resolve();
        await vi.advanceTimersByTimeAsync(cueAfterMs);
        expect(cue.visible()).toBe(true);
        next.resolve();
        await vi.advanceTimersByTimeAsync(0);
        expect(cue.visible()).toBe(false);
    });

    it('a clear before the threshold keeps it from ever showing', async () => {
        void cue.track(deferred().promise);
        await vi.advanceTimersByTimeAsync(cueAfterMs - 1);
        cue.clear();
        await vi.advanceTimersByTimeAsync(cueAfterMs * 4);
        expect(cue.visible()).toBe(false);
    });
});
