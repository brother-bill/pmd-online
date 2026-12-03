import { timeoutSignal } from './timeout-signal';

interface WithTimeout {
    timeout?: (ms: number) => AbortSignal;
}

describe('timeoutSignal', () => {
    const original = (AbortSignal as WithTimeout).timeout;

    afterEach(() => {
        (AbortSignal as WithTimeout).timeout = original;
        vi.useRealTimers();
    });

    it('is AbortSignal.timeout where the browser has it', () => {
        const signal = new AbortController().signal;
        const native = vi.fn(() => signal);
        (AbortSignal as WithTimeout).timeout = native;
        expect(timeoutSignal(250)).toBe(signal);
        expect(native).toHaveBeenCalledWith(250);
    });

    it('aborts with a TimeoutError after ms where it does not (iOS 15 WebKit)', () => {
        delete (AbortSignal as WithTimeout).timeout;
        vi.useFakeTimers();
        const signal = timeoutSignal(1_000);
        vi.advanceTimersByTime(999);
        expect(signal.aborted).toBe(false);
        vi.advanceTimersByTime(1);
        expect(signal.aborted).toBe(true);
        expect(signal.reason).toBeInstanceOf(DOMException);
        expect((signal.reason as DOMException).name).toBe('TimeoutError');
    });
});
