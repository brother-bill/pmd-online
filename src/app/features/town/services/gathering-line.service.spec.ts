import { TestBed } from '@angular/core/testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { GatheringLineService } from './gathering-line.service';

/**
 * The square's "Gathering the party…" line (doc 66 §4): up while the gate's
 * party-offer wait or rescue claim read is pending past the curtain's own
 * indicator delay, down when the last wait settles or the handoff starts.
 */

const DELAY = BALANCE.sceneLoading.indicatorAfterMs;

function deferred<T = void>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

describe('GatheringLineService', () => {
    let line: GatheringLineService;

    beforeEach(() => {
        vi.useFakeTimers();
        TestBed.configureTestingModule({});
        line = TestBed.inject(GatheringLineService);
    });

    afterEach(() => {
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    it('shows once a wait has lasted the indicator delay, and goes when it settles', async () => {
        const wait = deferred<string>();
        const held = line.during(wait.promise);
        await vi.advanceTimersByTimeAsync(DELAY - 1);
        expect(line.visible()).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(line.visible()).toBe(true);

        wait.resolve('offers');
        await expect(held).resolves.toBe('offers');
        expect(line.visible()).toBe(false);
    });

    it('shows nothing for a wait that answers quickly', async () => {
        const wait = deferred();
        const held = line.during(wait.promise);
        await vi.advanceTimersByTimeAsync(DELAY / 2);
        wait.resolve();
        await held;
        await vi.advanceTimersByTimeAsync(DELAY * 4);
        expect(line.visible()).toBe(false);
    });

    it('goes when a wait fails, and passes the failure on', async () => {
        const wait = deferred();
        const held = line.during(wait.promise);
        await vi.advanceTimersByTimeAsync(DELAY);
        expect(line.visible()).toBe(true);
        wait.reject(new Error('offline'));
        await expect(held).rejects.toThrow('offline');
        expect(line.visible()).toBe(false);
    });

    it('holds one showing over overlapping waits, until the last settles', async () => {
        const first = deferred();
        const second = deferred();
        const a = line.during(first.promise);
        await vi.advanceTimersByTimeAsync(DELAY);
        const b = line.during(second.promise);
        expect(line.visible()).toBe(true);
        first.resolve();
        await a;
        expect(line.visible()).toBe(true);
        second.resolve();
        await b;
        expect(line.visible()).toBe(false);
    });

    it('is taken down by the handoff, and a wait settling later changes nothing', async () => {
        const stale = deferred();
        const held = line.during(stale.promise);
        await vi.advanceTimersByTimeAsync(DELAY);
        expect(line.visible()).toBe(true);

        line.clear();
        expect(line.visible()).toBe(false);

        // A new wait after the handoff is counted on its own...
        const next = deferred();
        const fresh = line.during(next.promise);
        // ...and the stale one settling neither hides it nor miscounts it.
        stale.resolve();
        await held;
        await vi.advanceTimersByTimeAsync(DELAY);
        expect(line.visible()).toBe(true);
        next.resolve();
        await fresh;
        expect(line.visible()).toBe(false);
    });

    it('never shows a line whose delay was still running at the handoff', async () => {
        void line.during(deferred().promise);
        await vi.advanceTimersByTimeAsync(DELAY / 2);
        line.clear();
        await vi.advanceTimersByTimeAsync(DELAY * 4);
        expect(line.visible()).toBe(false);
    });
});
