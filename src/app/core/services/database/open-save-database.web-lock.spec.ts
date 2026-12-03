import { LOCK_TIMEOUT_CODE, SAVE_DATABASE_LOCK_TIMEOUT_MS, SaveDatabaseOpenError, webLock } from './open-save-database';

interface WithTimeout {
    timeout?: (ms: number) => AbortSignal;
}

/**
 * `webLock` on a browser with Web Locks but no `AbortSignal.timeout` (iOS 15's
 * WebKit, Sentry PMD-ONLINE 7880139790): the open used to throw "is not a
 * function" and every save failed to open.
 */
describe('webLock without AbortSignal.timeout', () => {
    const originalTimeout = (AbortSignal as WithTimeout).timeout;
    const hadLocks = Object.getOwnPropertyDescriptor(navigator, 'locks');

    /** A lock another tab holds forever: the wait ends only by the signal. */
    function stubHeldLock(): void {
        const request = (_name: string, options: { signal?: AbortSignal }) =>
            new Promise((_resolve, reject) => {
                options.signal?.addEventListener('abort', () => reject(options.signal?.reason), { once: true });
            });
        Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
    }

    beforeEach(() => {
        delete (AbortSignal as WithTimeout).timeout;
        vi.useFakeTimers();
    });

    afterEach(() => {
        (AbortSignal as WithTimeout).timeout = originalTimeout;
        if (hadLocks) Object.defineProperty(navigator, 'locks', hadLocks);
        else delete (navigator as { locks?: unknown }).locks;
        vi.useRealTimers();
    });

    it('runs the work when the lock is free', async () => {
        Object.defineProperty(navigator, 'locks', {
            configurable: true,
            value: { request: (_name: string, _options: unknown, work: () => Promise<unknown>) => work() },
        });
        await expect(webLock('pmd-save-open', async () => 'opened')).resolves.toBe('opened');
    });

    it('maps a lock wait that times out to LOCK_TIMEOUT', async () => {
        stubHeldLock();
        const work = vi.fn(async () => 'opened');
        const open = webLock('pmd-save-open', work);
        const settled = open.catch((error: unknown) => error);
        await vi.advanceTimersByTimeAsync(SAVE_DATABASE_LOCK_TIMEOUT_MS);
        const error = await settled;
        expect(error).toBeInstanceOf(SaveDatabaseOpenError);
        expect((error as SaveDatabaseOpenError).code).toBe(LOCK_TIMEOUT_CODE);
        expect(work).not.toHaveBeenCalled();
    });
});
