import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
import { TEST_API_LOADER } from './debug-tools.service';
import { provideTestApiLoader } from '../../../shell/test-api-loader';
import { settleBackgroundChunkLoads, backgroundChunkLoadsInFlight, trackBackgroundChunkLoad } from '../../../shared/lib/util/background-chunk-loads';

/** A promise and the hands that settle it. */
function deferred<T = void>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

afterEach(() => TestBed.resetTestingModule());

describe('test API chunk loads in flight (run 43561426986)', () => {
    it('counts a load until it settles and hands back the same promise', async () => {
        const load = deferred<string>();
        const tracked = trackBackgroundChunkLoad(load.promise);
        expect(tracked).toBe(load.promise);
        expect(backgroundChunkLoadsInFlight()).toBe(1);
        load.resolve('token');
        await expect(tracked).resolves.toBe('token');
        expect(backgroundChunkLoadsInFlight()).toBe(0);
    });

    it('waits for a load started while it waits, and never rejects for a failed one', async () => {
        const first = deferred();
        const second = deferred();
        void trackBackgroundChunkLoad(first.promise).catch(() => undefined);
        const settled = settleBackgroundChunkLoads();
        first.promise.catch(() => void trackBackgroundChunkLoad(second.promise));
        first.reject(new Error('chunk failed'));
        await Promise.resolve();
        expect(backgroundChunkLoadsInFlight()).toBe(1);
        second.resolve();
        await expect(settled).resolves.toBe(2);
        expect(backgroundChunkLoadsInFlight()).toBe(0);
    });

    it("tracks the real loader's import of the test API chunk until it has landed", async () => {
        TestBed.configureTestingModule({ providers: [provideTestApiLoader()] });
        const load = TestBed.inject(TEST_API_LOADER)();
        expect(backgroundChunkLoadsInFlight()).toBe(1);
        const token = await load;
        expect(token).toBe((await import('../../../shell/test-api/test-api.service')).TestApiService);
        expect(backgroundChunkLoadsInFlight()).toBe(0);
        // The real import transforms the whole test API graph: over 5 s on a
        // cold cache or a busy machine, which is not the load hanging.
    }, 30_000);
});
