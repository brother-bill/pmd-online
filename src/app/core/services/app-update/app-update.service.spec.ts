import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { SwUpdate, type UnrecoverableStateEvent, type VersionEvent } from '@angular/service-worker';
import { BALANCE } from '../../../shared/config/balance.config';
import { APP_UPDATE_RELOAD, AppUpdateService, browserLabel, isStaleChunkError, type WorkerFailureReport } from './app-update.service';
import { BuildVersionService } from '../build-version/build-version.service';
import { WORKER_FAILED_BUILD_KEY } from './worker-registration';

/**
 * The offline shell must never strand a player on the build it cached
 * (2026-10-28): a ready deploy is offered, a deploy the worker could not
 * install takes the worker away, and nothing ever reloads by itself.
 */

function setup(enabled = true) {
    const versionUpdates = new Subject<VersionEvent>();
    const unrecoverable = new Subject<UnrecoverableStateEvent>();
    const checkForUpdate = vi.fn(async () => false);
    const activateUpdate = vi.fn(async () => false);
    const reload = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            {
                provide: SwUpdate,
                useValue: {
                    isEnabled: enabled,
                    versionUpdates: versionUpdates.asObservable(),
                    unrecoverable: unrecoverable.asObservable(),
                    checkForUpdate,
                    activateUpdate,
                },
            },
            { provide: APP_UPDATE_RELOAD, useValue: reload },
        ],
    });
    const service = TestBed.inject(AppUpdateService);
    return { service, versionUpdates, unrecoverable, checkForUpdate, activateUpdate, reload };
}

const version = { hash: 'abc', appData: undefined };

/** Enough microtask turns for a drop's chain of awaits to finish. */
async function settle(): Promise<void> {
    for (let turn = 0; turn < 30; turn++) await Promise.resolve();
}

describe('AppUpdateService', () => {
    let unregister: ReturnType<typeof vi.fn>;
    let deleteCache: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        vi.useFakeTimers();
        unregister = vi.fn(async () => true);
        deleteCache = vi.fn(async () => true);
        Object.defineProperty(navigator, 'serviceWorker', {
            configurable: true,
            value: { getRegistrations: async () => [{ unregister }] },
        });
        Object.defineProperty(window, 'caches', {
            configurable: true,
            value: { keys: async () => ['ngsw:/:db:control', 'ngsw:/:1:assets:app:cache', 'pmd-other'], delete: deleteCache },
        });
    });
    afterEach(() => {
        vi.useRealTimers();
        Reflect.deleteProperty(navigator, 'serviceWorker');
        Reflect.deleteProperty(window, 'caches');
    });

    it('asks for a new deploy at start, on an interval and on every return to the tab', async () => {
        const { service, checkForUpdate } = setup();
        service.start();
        expect(checkForUpdate).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(BALANCE.appUpdate.checkIntervalMs);
        expect(checkForUpdate).toHaveBeenCalledTimes(2);
        document.dispatchEvent(new Event('visibilitychange'));
        expect(checkForUpdate).toHaveBeenCalledTimes(3);
    });

    it('offers a ready version, reloads only when asked, and Later puts the prompt away', async () => {
        const { service, versionUpdates, reload } = setup();
        service.start();
        expect(service.prompting()).toBe(false);

        versionUpdates.next({ type: 'VERSION_READY', currentVersion: version, latestVersion: { ...version, hash: 'def' } });
        expect(service.prompting()).toBe(true);
        expect(reload).not.toHaveBeenCalled();

        service.later();
        expect(service.prompting()).toBe(false);
        // A newer deploy asks again.
        versionUpdates.next({ type: 'VERSION_READY', currentVersion: version, latestVersion: { ...version, hash: 'ghi' } });
        expect(service.prompting()).toBe(true);
        await service.reload();
        expect(reload).toHaveBeenCalledTimes(1);
    });

    describe('a worker that failed in this browser (owner, 2026-12-02: the prompt came back on every load)', () => {
        const NEWEST = '2026.12.02+75433af';

        /** The build this tab booted and the one the server serves now, and where reports land. */
        function withBuilds(booted: string, served: string | null, options: { controlled?: boolean } = {}) {
            if (options.controlled) {
                Object.defineProperty(navigator, 'serviceWorker', {
                    configurable: true,
                    value: { controller: {}, getRegistrations: async () => [{ unregister }] },
                });
            }
            const made = setup();
            const build = TestBed.inject(BuildVersionService);
            vi.spyOn(build, 'version').mockReturnValue(booted);
            vi.spyOn(build, 'load').mockResolvedValue();
            const servedVersion = vi.spyOn(build, 'servedVersion').mockResolvedValue(served);
            const reports: WorkerFailureReport[] = [];
            made.service.reportWorkerFailuresTo(report => reports.push(report));
            return { ...made, servedVersion, reports };
        }

        it('on the newest build: no prompt, the worker and its caches gone, the build remembered, one report', async () => {
            const { service, versionUpdates, reload, reports } = withBuilds(NEWEST, NEWEST);
            service.start();
            versionUpdates.next({ type: 'VERSION_INSTALLATION_FAILED', version, error: 'Hash mismatch (cacheBustedFetchFromNetwork): https://pmd-online.com/chunk-X.js' });
            await settle();
            expect(service.prompting()).toBe(false);
            expect(unregister).toHaveBeenCalledTimes(1);
            expect(deleteCache.mock.calls.map(([name]) => name)).toEqual(['ngsw:/:db:control', 'ngsw:/:1:assets:app:cache']);
            expect(localStorage.getItem(WORKER_FAILED_BUILD_KEY)).toBe(NEWEST);
            expect(reports).toHaveLength(1);
            expect(reports[0]).toMatchObject({
                event: 'VERSION_INSTALLATION_FAILED',
                error: expect.stringContaining('chunk-X.js'),
                build: NEWEST,
                controlledAtBoot: false,
            });
            expect(reload).not.toHaveBeenCalled();

            // The same failure again in this tab, or the cached build breaking: still nothing, and no second report.
            versionUpdates.next({ type: 'VERSION_INSTALLATION_FAILED', version, error: 'Hash mismatch' });
            await settle();
            expect(service.prompting()).toBe(false);
            expect(reports).toHaveLength(1);
        });

        it('the next load of that build keeps no worker: removed at start, no update checks, no prompt, no report', async () => {
            localStorage.setItem(WORKER_FAILED_BUILD_KEY, NEWEST);
            const { service, checkForUpdate, reports } = withBuilds(NEWEST, NEWEST);
            service.start();
            await settle();
            expect(unregister).toHaveBeenCalledTimes(1);
            expect(deleteCache).toHaveBeenCalledTimes(2);
            const checks = checkForUpdate.mock.calls.length;
            await vi.advanceTimersByTimeAsync(BALANCE.appUpdate.checkIntervalMs);
            document.dispatchEvent(new Event('visibilitychange'));
            expect(checkForUpdate).toHaveBeenCalledTimes(checks);
            expect(service.prompting()).toBe(false);
            expect(reports).toHaveLength(0);
        });

        it('a newer build tries the worker again, and a failure there is reported once more', async () => {
            localStorage.setItem(WORKER_FAILED_BUILD_KEY, '2026.12.01+0000000');
            const { service, versionUpdates, checkForUpdate, reports } = withBuilds(NEWEST, NEWEST);
            service.start();
            await settle();
            expect(unregister).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(BALANCE.appUpdate.checkIntervalMs);
            expect(checkForUpdate).toHaveBeenCalledTimes(2);
            versionUpdates.next({ type: 'VERSION_INSTALLATION_FAILED', version, error: 'Hash mismatch' });
            await settle();
            expect(reports.map(report => report.build)).toEqual([NEWEST]);
            expect(service.prompting()).toBe(false);
        });

        it('a genuinely newer build on the server still puts the prompt up', async () => {
            const { service, versionUpdates, reports } = withBuilds('2026.12.01+0000000', NEWEST);
            service.start();
            versionUpdates.next({ type: 'VERSION_INSTALLATION_FAILED', version, error: 'Hash mismatch' });
            await settle();
            expect(unregister).toHaveBeenCalledTimes(1);
            expect(service.prompting()).toBe(true);
            // Remembered against the build that failed, the served one.
            expect(reports.map(report => report.build)).toEqual([NEWEST]);
        });

        it('a tab the worker served from its cache is asked once per build, never again', async () => {
            const first = withBuilds(NEWEST, NEWEST, { controlled: true });
            first.service.start();
            first.unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'missing chunk' });
            await settle();
            expect(first.service.prompting()).toBe(true);
            expect(first.reports[0]).toMatchObject({ event: 'UNRECOVERABLE_STATE', error: 'missing chunk', controlledAtBoot: true });

            // A worker that still answers after the reload must not bring it back.
            TestBed.resetTestingModule();
            const again = withBuilds(NEWEST, NEWEST, { controlled: true });
            again.service.start();
            again.unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'missing chunk' });
            await settle();
            expect(again.service.prompting()).toBe(false);
            expect(again.reports).toHaveLength(0);
        });

        it('a server that cannot say which build it serves gets no prompt', async () => {
            const { service, unrecoverable } = withBuilds(NEWEST, null);
            service.start();
            unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'missing chunk' });
            await settle();
            expect(unregister).toHaveBeenCalledTimes(1);
            expect(service.prompting()).toBe(false);
        });

        it('Reload pressed while the worker is being taken away waits until it is gone', async () => {
            const { service, versionUpdates, reload } = withBuilds('2026.12.01+0000000', NEWEST);
            let finishUnregister: (value: boolean) => void = () => undefined;
            unregister.mockReturnValueOnce(new Promise<boolean>(resolve => (finishUnregister = resolve)));
            service.start();
            versionUpdates.next({ type: 'VERSION_READY', currentVersion: version, latestVersion: { ...version, hash: 'def' } });
            versionUpdates.next({ type: 'VERSION_INSTALLATION_FAILED', version, error: 'Hash mismatch' });
            await settle();
            const pressed = service.reload();
            await settle();
            expect(reload).not.toHaveBeenCalled();
            finishUnregister(true);
            await pressed;
            expect(deleteCache).toHaveBeenCalled();
            expect(deleteCache.mock.invocationCallOrder[0]).toBeLessThan(reload.mock.invocationCallOrder[0]);
            expect(reload).toHaveBeenCalledOnce();
        });

        it('Reload still goes ahead when the browser never answers the unregister, after a bound', async () => {
            const { service, versionUpdates, reload } = withBuilds('2026.12.01+0000000', NEWEST);
            unregister.mockReturnValueOnce(new Promise<boolean>(() => undefined));
            service.start();
            versionUpdates.next({ type: 'VERSION_INSTALLATION_FAILED', version, error: 'Hash mismatch' });
            await settle();
            const pressed = service.reload();
            await vi.advanceTimersByTimeAsync(BALANCE.appUpdate.reloadWaitMs - 1);
            expect(reload).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(1);
            await pressed;
            expect(reload).toHaveBeenCalledOnce();
        });

        it('a report that throws never stops the worker being taken away', async () => {
            const made = setup();
            const build = TestBed.inject(BuildVersionService);
            vi.spyOn(build, 'version').mockReturnValue(NEWEST);
            vi.spyOn(build, 'load').mockResolvedValue();
            vi.spyOn(build, 'servedVersion').mockResolvedValue(NEWEST);
            made.service.reportWorkerFailuresTo(() => {
                throw new Error('tracker down');
            });
            made.service.start();
            made.versionUpdates.next({ type: 'VERSION_INSTALLATION_FAILED', version, error: 'Hash mismatch' });
            await settle();
            expect(unregister).toHaveBeenCalledTimes(1);
            expect(deleteCache).toHaveBeenCalled();
            await made.service.reload();
            expect(made.reload).toHaveBeenCalledOnce();
        });

        it('says whether the quota looked full, and holds a report found before anyone listens', async () => {
            Object.defineProperty(navigator, 'storage', {
                configurable: true,
                value: { estimate: async () => ({ usage: 95, quota: 100 }) },
            });
            try {
                const made = setup();
                const build = TestBed.inject(BuildVersionService);
                vi.spyOn(build, 'version').mockReturnValue(NEWEST);
                vi.spyOn(build, 'servedVersion').mockResolvedValue(NEWEST);
                made.service.start();
                made.versionUpdates.next({ type: 'VERSION_INSTALLATION_FAILED', version, error: 'QuotaExceededError' });
                await settle();
                const reports: WorkerFailureReport[] = [];
                made.service.reportWorkerFailuresTo(report => reports.push(report));
                expect(reports).toHaveLength(1);
                expect(reports[0]).toMatchObject({ quota: 'full', usageBytes: 95, quotaBytes: 100 });
            } finally {
                Reflect.deleteProperty(navigator, 'storage');
            }
        });

        it('names the browser and its major version', () => {
            expect(browserLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')).toBe('Chrome 131');
            expect(browserLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0')).toBe('Edge 131');
            expect(browserLabel('Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0')).toBe('Firefox 133');
            expect(browserLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1')).toBe('Safari 18');
            expect(browserLabel('curl/8.0')).toBe('unknown');
        });
    });

    it('does nothing where there is no worker (dev, e2e, an old browser)', () => {
        const { service, checkForUpdate } = setup(false);
        service.start();
        expect(checkForUpdate).not.toHaveBeenCalled();
        expect(service.prompting()).toBe(false);
    });

    describe('activateLatestVersion (the static page handoff, #5123)', () => {
        const controlled = (controller: object | null) => Object.defineProperty(navigator, 'serviceWorker', {
            configurable: true,
            value: { controller, getRegistrations: async () => [{ unregister }] },
        });

        it('fetches and activates the newest version for a page the worker answered, and never reloads', async () => {
            controlled({});
            const { service, checkForUpdate, activateUpdate, reload } = setup();
            await expect(service.activateLatestVersion()).resolves.toBe(true);
            expect(checkForUpdate).toHaveBeenCalledTimes(1);
            expect(activateUpdate).toHaveBeenCalledTimes(1);
            expect(checkForUpdate.mock.invocationCallOrder[0]).toBeLessThan(activateUpdate.mock.invocationCallOrder[0]);
            expect(reload).not.toHaveBeenCalled();
        });

        it('answers false at once when no worker controls the page, or the module is off', async () => {
            controlled(null);
            const first = setup();
            await expect(first.service.activateLatestVersion()).resolves.toBe(false);
            expect(first.checkForUpdate).not.toHaveBeenCalled();

            TestBed.resetTestingModule();
            controlled({});
            const off = setup(false);
            await expect(off.service.activateLatestVersion()).resolves.toBe(false);
            expect(off.checkForUpdate).not.toHaveBeenCalled();
        });

        it('goes on after a failed check, and gives up waiting on a hung one', async () => {
            controlled({});
            const failing = setup();
            failing.checkForUpdate.mockRejectedValueOnce(new Error('offline'));
            await expect(failing.service.activateLatestVersion()).resolves.toBe(true);
            expect(failing.activateUpdate).toHaveBeenCalledTimes(1);

            TestBed.resetTestingModule();
            const hung = setup();
            hung.checkForUpdate.mockReturnValueOnce(new Promise<boolean>(() => undefined));
            let settled = false;
            void hung.service.activateLatestVersion().then(() => (settled = true));
            await vi.advanceTimersByTimeAsync(BALANCE.appUpdate.handoffTimeoutMs - 1);
            expect(settled).toBe(false);
            await vi.advanceTimersByTimeAsync(1);
            expect(settled).toBe(true);
        });
    });

    describe('a lazy chunk that failed to load (Sentry PMD-ONLINE-7: an old tab after a deploy)', () => {
        function withBuilds(booted: string, served: string | null, enabled = false) {
            const made = setup(enabled);
            const build = TestBed.inject(BuildVersionService);
            vi.spyOn(build, 'version').mockReturnValue(booted);
            const servedVersion = vi.spyOn(build, 'servedVersion').mockResolvedValue(served);
            return { ...made, servedVersion };
        }

        it('reads every engine\'s wording, and nothing else', () => {
            expect(isStaleChunkError(new TypeError('Failed to fetch dynamically imported module: https://pmd-online.com/chunk-ABC.js'))).toBe(true);
            expect(isStaleChunkError(new TypeError('error loading dynamically imported module: https://pmd-online.com/chunk-ABC.js'))).toBe(true);
            expect(isStaleChunkError(new TypeError('Importing a module script failed.'))).toBe(true);
            expect(isStaleChunkError(new TypeError('Failed to fetch'))).toBe(false);
            expect(isStaleChunkError(undefined)).toBe(false);
        });

        it('with no worker in control, a newer build on the server puts the update prompt up, and never reloads', async () => {
            const { service, reload } = withBuilds('2026.11.29+1c3040c', '2026.11.30+0000000');
            await service.chunkFailed();
            expect(service.prompting()).toBe(true);
            expect(reload).not.toHaveBeenCalled();
            // Reload is the player's press.
            await service.reload();
            expect(reload).toHaveBeenCalledOnce();
        });

        it('the same build on the server is the network, not a deploy: no prompt', async () => {
            const { service } = withBuilds('2026.11.29+1c3040c', '2026.11.29+1c3040c');
            await service.chunkFailed();
            expect(service.prompting()).toBe(false);
        });

        it('an unreachable server, or a dev build with no stamp, says nothing', async () => {
            const offline = withBuilds('2026.11.29+1c3040c', null);
            await offline.service.chunkFailed();
            expect(offline.service.prompting()).toBe(false);
            TestBed.resetTestingModule();
            const dev = withBuilds('dev', '2026.11.30+0000000');
            await dev.service.chunkFailed();
            expect(dev.servedVersion).not.toHaveBeenCalled();
            expect(dev.service.prompting()).toBe(false);
        });

        it('a burst of failed chunks asks the server once, and a later failure asks again', async () => {
            const { service, servedVersion } = withBuilds('a', 'a');
            await Promise.all([service.chunkFailed(), service.chunkFailed(), service.chunkFailed()]);
            expect(servedVersion).toHaveBeenCalledOnce();
            await service.chunkFailed();
            expect(servedVersion).toHaveBeenCalledTimes(2);
        });
    });
});
