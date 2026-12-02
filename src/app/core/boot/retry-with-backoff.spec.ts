import { afterEach, describe, expect, it, vi } from 'vitest';
import { retryWithBackoff, waitOrSkip } from './retry-with-backoff';
import { capQueuedFileTimeouts, isMissingFile, retryBootFiles } from './boot-file-retry';
import type { BootFile } from './boot-file-retry';

/**
 * Retries with backoff for the boot (2026-10-28): main.ts's chunks and the
 * loading screen's own files. An edge that is failing needs the pause, which
 * is why Phaser's own retries (twice, at once) are off for the boot files.
 */
describe('retryWithBackoff — the app chunks', () => {
    afterEach(() => vi.useRealTimers());

    it('waits each delay before trying again, and resolves with the first success', async () => {
        vi.useFakeTimers();
        const attempt = vi
            .fn<() => Promise<string>>()
            .mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'))
            .mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'))
            .mockResolvedValue('app');
        const result = retryWithBackoff(attempt, [1_000, 3_000]);

        await vi.advanceTimersByTimeAsync(0);
        expect(attempt).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(999);
        expect(attempt).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        expect(attempt).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(3_000);
        await expect(result).resolves.toBe('app');
        expect(attempt).toHaveBeenCalledTimes(3);
    });

    it('rethrows the last error once the delays run out', async () => {
        vi.useFakeTimers();
        const attempt = vi.fn(() => Promise.reject(new Error('chunk')));
        const result = retryWithBackoff(attempt, [10, 20]);
        const settled = expect(result).rejects.toThrow('chunk');
        await vi.advanceTimersByTimeAsync(30);
        await settled;
        expect(attempt).toHaveBeenCalledTimes(3);
    });

    it('lets a Try again end the wait early, and says when the wait is over', async () => {
        vi.useFakeTimers();
        const waits: ((() => void) | null)[] = [];
        const attempt = vi.fn<() => Promise<number>>().mockRejectedValueOnce(new Error('x')).mockResolvedValue(1);
        const result = retryWithBackoff(attempt, [60_000], retry => waits.push(retry));
        await vi.advanceTimersByTimeAsync(0);
        expect(typeof waits[0]).toBe('function');
        waits[0]?.();
        await expect(result).resolves.toBe(1);
        expect(waits.at(-1)).toBeNull();
    });

    it('ends a wait once, however many ways it is ended', async () => {
        vi.useFakeTimers();
        const heard: unknown[] = [];
        const wait = waitOrSkip(100, retry => heard.push(retry));
        const skip = heard[0] as () => void;
        skip();
        skip();
        await vi.advanceTimersByTimeAsync(100);
        await wait;
        expect(heard).toEqual([skip, null]);
    });
});

describe('retryBootFiles — the loading screen\'s own downloads', () => {
    afterEach(() => vi.useRealTimers());

    const file = (key: string): BootFile => ({ type: 'image', key, url: `https://cdn/${key}.png` });

    it('re-queues what failed after each delay, and returns what never came', async () => {
        vi.useFakeTimers();
        const failed = [file('menuBackground'), file('titlePoster')];
        const requeued: string[][] = [];
        let round: string[] = [];
        // The poster comes on the first retry; the painting never does.
        const loader = {
            requeue: (f: BootFile) => round.push(f.key),
            run: async () => {
                requeued.push(round);
                if (round.includes('menuBackground')) failed.push(file('menuBackground'));
                round = [];
            },
        };
        const result = retryBootFiles(failed, loader, [1_000, 3_000]);

        await vi.advanceTimersByTimeAsync(999);
        expect(requeued).toEqual([]);
        await vi.advanceTimersByTimeAsync(1);
        expect(requeued).toEqual([['menuBackground', 'titlePoster']]);
        await vi.advanceTimersByTimeAsync(3_000);
        expect(requeued).toEqual([['menuBackground', 'titlePoster'], ['menuBackground']]);
        await expect(result).resolves.toEqual([file('menuBackground')]);
    });

    it('waits for nothing when nothing failed', async () => {
        const run = vi.fn(async () => undefined);
        await expect(retryBootFiles([], { requeue: vi.fn(), run }, [60_000])).resolves.toEqual([]);
        expect(run).not.toHaveBeenCalled();
    });
});

describe('capQueuedFileTimeouts — a bound each boot file actually obeys', () => {
    it('sets the timeout on every queued file, where Phaser reads it, and keeps a bound already there', () => {
        const files = [{ xhrSettings: { timeout: 0 } }, { xhrSettings: { timeout: 0 } }, { xhrSettings: { timeout: 3_000 } }];
        capQueuedFileTimeouts(new Set(files), 30_000);
        expect(files.map(file => file.xhrSettings.timeout)).toEqual([30_000, 30_000, 3_000]);
    });
});

describe('isMissingFile', () => {
    // An iPhone before iOS 18.4 loads the UI blips' MP3 twins, which answer
    // 404 until they are uploaded: no retry round would change that answer.
    it('is a 404 or a 410, never a timeout or a server error', () => {
        expect(isMissingFile(404)).toBe(true);
        expect(isMissingFile(410)).toBe(true);
        for (const status of [0, 200, 403, 429, 500, 502, 503, null, undefined]) {
            expect(isMissingFile(status), String(status)).toBe(false);
        }
    });
});
