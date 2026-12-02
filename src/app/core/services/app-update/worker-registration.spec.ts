import { BALANCE } from '../../../shared/config/balance.config';
import {
    WORKER_FAILED_BUILD_KEY,
    readWorkerFailedBuild,
    recordWorkerFailedBuild,
    workerRegistrationGate,
    workerRetiredFor,
} from './worker-registration';

/**
 * A build this device's worker failed on gets no worker again (owner,
 * 2026-12-02): the registration waits as Angular's `registerWhenStable`
 * did, then reads the build stamp, and never registers on that build.
 */
describe('worker registration', () => {
    const NEWEST = '2026.12.02+75433af';

    function gate(version: string, stable: Promise<void> = Promise.resolve()) {
        const build = { load: vi.fn(async () => undefined), version: vi.fn(() => version) };
        const emitted: boolean[] = [];
        workerRegistrationGate({ whenStable: () => stable }, build, () => localStorage).subscribe(value => emitted.push(value));
        return { emitted, build };
    }

    afterEach(() => vi.useRealTimers());

    it('registers once the app is stable and the build stamp has been read', async () => {
        const { emitted, build } = gate(NEWEST);
        await vi.waitFor(() => expect(emitted).toEqual([true]));
        expect(build.load).toHaveBeenCalledOnce();
    });

    it('never registers on the build the worker already failed on, and does again on the next one', async () => {
        localStorage.setItem(WORKER_FAILED_BUILD_KEY, NEWEST);
        const failed = gate(NEWEST);
        await vi.waitFor(() => expect(failed.build.load).toHaveBeenCalled());
        await Promise.resolve();
        expect(failed.emitted).toEqual([]);

        const next = gate('2026.12.03+1111111');
        await vi.waitFor(() => expect(next.emitted).toEqual([true]));
    });

    it('does not wait on an app that never settles past the bound', async () => {
        vi.useFakeTimers();
        const { emitted } = gate(NEWEST, new Promise<void>(() => undefined));
        await vi.advanceTimersByTimeAsync(BALANCE.appUpdate.registerWithinMs - 1);
        expect(emitted).toEqual([]);
        await vi.advanceTimersByTimeAsync(1);
        expect(emitted).toEqual([true]);
    });

    it('a build with no stamp is never treated as the failed one', () => {
        localStorage.setItem(WORKER_FAILED_BUILD_KEY, 'dev');
        expect(workerRetiredFor(localStorage, 'dev')).toBe(false);
    });

    it('records a build once, and says so when there is no storage to keep it in', () => {
        expect(recordWorkerFailedBuild(localStorage, NEWEST)).toBe('recorded');
        expect(recordWorkerFailedBuild(localStorage, NEWEST)).toBe('known');
        expect(readWorkerFailedBuild(localStorage)).toBe(NEWEST);
        expect(recordWorkerFailedBuild(null, NEWEST)).toBe('unsaved');
        const refusing = {
            getItem: () => null,
            setItem: () => {
                throw new DOMException('quota', 'QuotaExceededError');
            },
        } as unknown as Storage;
        expect(recordWorkerFailedBuild(refusing, NEWEST)).toBe('unsaved');
    });
});
