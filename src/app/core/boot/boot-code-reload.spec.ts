import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOOT_RELOADS_KEY, forgetBootReloads, reloadForMissingCode, type BootPage } from './boot-code-reload';

/**
 * A code file that did not download while the game was starting. The e2e
 * nightlies of 2026-12-17 to 12-23 showed the retry this replaced sending
 * nothing: 41 chunks aborted at 0.8s with `net::ERR_NETWORK_CHANGED`, three
 * more `import()`s, no request, and a loading screen for good.
 */
describe('reloadForMissingCode', () => {
    let stored: Map<string, string>;
    let reload: ReturnType<typeof vi.fn<(fresh: boolean) => void>>;
    let reachable: ReturnType<typeof vi.fn<() => Promise<boolean>>>;
    let page: BootPage;

    beforeEach(() => {
        vi.useFakeTimers();
        stored = new Map();
        reload = vi.fn<(fresh: boolean) => void>();
        reachable = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
        page = {
            storage: () => ({
                getItem: key => stored.get(key) ?? null,
                setItem: (key, value) => void stored.set(key, value),
                removeItem: key => void stored.delete(key),
            }),
            reachable,
            reload,
        };
    });
    afterEach(() => vi.useRealTimers());

    it('waits the first delay, then reloads the page', async () => {
        const result = reloadForMissingCode([1_000, 3_000], page);
        await vi.advanceTimersByTimeAsync(999);
        expect(reload).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        await expect(result).resolves.toBe('reloading');
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('goes on from the try before the reload, so a file that never comes ends', async () => {
        const waits: number[] = [];
        for (;;) {
            const from = Date.now();
            const result = reloadForMissingCode([1_000, 3_000, 9_000], page);
            await vi.runAllTimersAsync();
            if ((await result) === 'gave-up') break;
            waits.push(Date.now() - from);
        }
        expect(waits).toEqual([1_000, 3_000, 9_000]);
        // A lost connection first, then the offline copy that may lack the file.
        expect(reload.mock.calls).toEqual([[false], [true], [true]]);
        // The player's own Reload is a fresh start.
        expect(stored.has(BOOT_RELOADS_KEY)).toBe(false);
    });

    it('does not reload onto a server that does not answer: it waits the next delay', async () => {
        reachable.mockResolvedValueOnce(false);
        const result = reloadForMissingCode([1_000, 3_000], page);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(reload).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(3_000);
        await expect(result).resolves.toBe('reloading');
    });

    it('never reloads where the browser refuses storage: nothing would count the tries', async () => {
        page.storage = () => {
            throw new DOMException('denied', 'SecurityError');
        };
        const result = reloadForMissingCode([1_000, 3_000], page);
        await vi.runAllTimersAsync();
        await expect(result).resolves.toBe('gave-up');
        expect(reload).not.toHaveBeenCalled();
        expect(() => forgetBootReloads(page)).not.toThrow();
    });

    it('lets Try again end the wait', async () => {
        const waits: ((() => void) | null)[] = [];
        const result = reloadForMissingCode([60_000], page, retry => waits.push(retry));
        waits[0]?.();
        await expect(result).resolves.toBe('reloading');
        expect(waits.at(-1)).toBeNull();
    });

    it('starts a fresh count once the code has arrived', () => {
        stored.set(BOOT_RELOADS_KEY, '2');
        forgetBootReloads(page);
        expect(stored.has(BOOT_RELOADS_KEY)).toBe(false);
    });
});
