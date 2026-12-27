import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pageVisibleForMs } from './page-visible';

describe('pageVisibleForMs', () => {
    let state: DocumentVisibilityState = 'visible';
    const become = (next: DocumentVisibilityState) => {
        state = next;
        document.dispatchEvent(new Event('visibilitychange'));
    };

    beforeEach(() => {
        vi.useFakeTimers();
        vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => state);
        become('visible');
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        // The module's clock is the worker's: leave it on the real one.
        document.dispatchEvent(new Event('visibilitychange'));
    });

    it('counts the unbroken time on screen, and starts over after a spell in the background', () => {
        vi.advanceTimersByTime(12_000);
        expect(pageVisibleForMs()).toBe(12_000);

        become('hidden');
        vi.advanceTimersByTime(60_000);
        expect(pageVisibleForMs()).toBe(0);

        become('visible');
        vi.advanceTimersByTime(500);
        expect(pageVisibleForMs()).toBe(500);
    });
});
