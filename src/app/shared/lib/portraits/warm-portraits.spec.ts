import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { warmPortraitsBounded } from './warm-portraits';

const never = <T>() => new Promise<T>(() => undefined);

describe('warmPortraitsBounded', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('plays on at the bound with whatever arrived, and leaves the warm running', async () => {
        const preloadPortraitsFor = vi.fn(() => never<void>());
        let outcome: string | undefined;
        void warmPortraitsBounded({ preloadPortraitsFor }, [25, 487, 25]).then(value => { outcome = value; });
        await vi.advanceTimersByTimeAsync(BALANCE.cutsceneAssets.portraitWaitMs - 1);
        expect(outcome).toBeUndefined();
        await vi.advanceTimersByTimeAsync(1);
        expect(outcome).toBe('timeout');
        // Each speaker once.
        expect(preloadPortraitsFor).toHaveBeenCalledWith([25, 487]);
    });

    it('resolves as soon as the portraits are in, and never throws', async () => {
        await expect(warmPortraitsBounded({ preloadPortraitsFor: () => Promise.resolve() }, [1])).resolves.toBe('ready');
        await expect(warmPortraitsBounded({ preloadPortraitsFor: () => Promise.reject(new Error('cdn')) }, [1])).resolves.toBe('ready');
    });
});
