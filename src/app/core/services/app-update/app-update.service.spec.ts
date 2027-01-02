import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { SwUpdate, type UnrecoverableStateEvent, type VersionEvent } from '@angular/service-worker';
import { BALANCE } from '../../../shared/config/balance.config';
import { NavigationError } from '@angular/router';
import {
    APP_UPDATE_RELOAD, AppUpdateService, RELOADED_FROM_KEY, STALE_CHUNK_RELOAD_KEY, browserLabel, isStaleChunkError,
    staleChunkNavigationError, type WorkerFailureReport,
} from './app-update.service';
import { BuildVersionService } from '../build-version/build-version.service';
import type { BuildIdentity } from '../build-version/build-identity';
import { WORKER_FAILED_BUILD_KEY } from './worker-registration';

/**
 * The offline shell must never strand a player on the build it cached
 * (2026-10-28): a ready deploy is offered, a deploy the worker could not
 * install takes the worker away, and a deploy never reloads by itself. The
 * one reload the game starts is an old tab's, over a chunk its build can no
 * longer load (PMD-ONLINE-7), once per build.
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
    // No server by default: a spec that needs one says which build it serves.
    vi.spyOn(TestBed.inject(BuildVersionService), 'servedBuild').mockResolvedValue(null);
    return { service, versionUpdates, unrecoverable, checkForUpdate, activateUpdate, reload };
}

/** A served build named by its version only, as a stamp from before `build.main` reads. */
function byVersion(served: string | null): BuildIdentity | null {
    return served === null ? null : { version: served, main: null };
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
        sessionStorage.clear();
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

    it('goes on asking in a tab that stays in view for hours, with no return to it', async () => {
        const { service, checkForUpdate } = setup();
        service.start();
        await vi.advanceTimersByTimeAsync(4 * 60 * 60_000);
        expect(document.visibilityState).toBe('visible');
        expect(checkForUpdate).toHaveBeenCalledTimes(1 + Math.floor((4 * 60 * 60_000) / BALANCE.appUpdate.checkIntervalMs));
    });

    it('a ready version is offered with no chunk failed, and nothing reloads by itself however long it waits', async () => {
        const { service, versionUpdates, reload } = setup();
        const chunkFailed = vi.spyOn(service, 'chunkFailed');
        service.start();
        versionUpdates.next({ type: 'VERSION_READY', currentVersion: version, latestVersion: { ...version, hash: 'def' } });
        await vi.advanceTimersByTimeAsync(4 * 60 * 60_000);
        expect(service.prompting()).toBe(true);
        expect(chunkFailed).not.toHaveBeenCalled();
        expect(reload).not.toHaveBeenCalled();
    });

    it('offers a ready version, reloads only when asked, and Later puts it away until later or the next deploy', async () => {
        const { service, versionUpdates, reload } = setup();
        service.start();
        expect(service.prompting()).toBe(false);

        versionUpdates.next({ type: 'VERSION_READY', currentVersion: version, latestVersion: { ...version, hash: 'def' } });
        await settle();
        expect(service.prompting()).toBe(true);
        expect(reload).not.toHaveBeenCalled();

        service.later();
        expect(service.prompting()).toBe(false);
        await vi.advanceTimersByTimeAsync(BALANCE.appUpdate.askAgainMs - 1);
        expect(service.prompting()).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(service.prompting()).toBe(true);

        service.later();
        // A newer deploy asks again.
        versionUpdates.next({ type: 'VERSION_READY', currentVersion: version, latestVersion: { ...version, hash: 'ghi' } });
        await settle();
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
            const servedBuild = vi.spyOn(build, 'servedBuild').mockResolvedValue(byVersion(served));
            const reports: WorkerFailureReport[] = [];
            made.service.reportWorkerFailuresTo(report => reports.push(report));
            return { ...made, servedBuild, reports };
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
            vi.spyOn(build, 'servedBuild').mockResolvedValue(byVersion(NEWEST));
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
                vi.spyOn(build, 'servedBuild').mockResolvedValue(byVersion(NEWEST));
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

    describe('a tab no worker tells of a deploy', () => {
        /** A tab on `a`, its server serving `served()`. */
        function onServer(enabled: boolean, served: () => BuildIdentity | null) {
            const made = setup(enabled);
            const build = TestBed.inject(BuildVersionService);
            vi.spyOn(build, 'version').mockReturnValue('a');
            vi.spyOn(build, 'load').mockResolvedValue();
            const servedBuild = vi.spyOn(build, 'servedBuild').mockImplementation(async () => served());
            return { ...made, servedBuild };
        }

        it('with none registered, compares itself with the server on the interval and on a return, not at start', async () => {
            let served = byVersion('a');
            const { service, checkForUpdate, servedBuild, reload } = onServer(false, () => served);
            service.start();
            await settle();
            expect(servedBuild).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(BALANCE.appUpdate.checkIntervalMs);
            expect(servedBuild).toHaveBeenCalledTimes(1);
            expect(service.prompting()).toBe(false);

            served = byVersion('b');
            document.dispatchEvent(new Event('visibilitychange'));
            await settle();
            expect(service.prompting()).toBe(true);
            expect(checkForUpdate).not.toHaveBeenCalled();
            expect(reload).not.toHaveBeenCalled();

            // Known: the server is not asked again, and an offer put off is not raised by the next look.
            service.later();
            const asked = servedBuild.mock.calls.length;
            await vi.advanceTimersByTimeAsync(BALANCE.appUpdate.checkIntervalMs);
            expect(servedBuild).toHaveBeenCalledTimes(asked);
            expect(service.prompting()).toBe(false);
        });

        it('with a worker that has nothing new, or cannot check, the server still answers', async () => {
            const nothingNew = onServer(true, () => byVersion('b'));
            nothingNew.service.start();
            await vi.advanceTimersByTimeAsync(BALANCE.appUpdate.checkIntervalMs);
            expect(nothingNew.service.prompting()).toBe(true);

            TestBed.resetTestingModule();
            const broken = onServer(true, () => byVersion('b'));
            broken.checkForUpdate.mockRejectedValue(new Error('Manifest fetch failed! (status: 500)'));
            broken.service.start();
            await vi.advanceTimersByTimeAsync(BALANCE.appUpdate.checkIntervalMs);
            expect(broken.service.prompting()).toBe(true);
        });

        it('a dev build with no stamp never asks the server', async () => {
            const { service, servedBuild } = setupDev();
            service.start();
            await vi.advanceTimersByTimeAsync(BALANCE.appUpdate.checkIntervalMs);
            expect(servedBuild).not.toHaveBeenCalled();
            expect(service.prompting()).toBe(false);
        });

        function setupDev() {
            const made = setup(false);
            return { ...made, servedBuild: vi.mocked(TestBed.inject(BuildVersionService).servedBuild) };
        }
    });

    describe('worthReloading: asked before the window goes up, and as Reload is pressed', () => {
        function waiting(served: BuildIdentity | null) {
            const made = setup();
            const build = TestBed.inject(BuildVersionService);
            vi.spyOn(build, 'version').mockReturnValue('a');
            vi.spyOn(build, 'runningMain').mockReturnValue('main-OLD00000.js');
            const servedBuild = vi.spyOn(build, 'servedBuild').mockResolvedValue({ version: 'b', main: 'main-NEW11111.js' });
            return { ...made, servedBuild, async offer() {
                await made.service.offerIfStale();
                servedBuild.mockClear().mockResolvedValue(served);
            } };
        }

        it('yes while the server serves another build', async () => {
            const { service, offer } = waiting({ version: 'b', main: 'main-NEW11111.js' });
            await offer();
            await expect(service.worthReloading()).resolves.toBe(true);
        });

        it('no offline, asking nothing; no when the server cannot say, or never answers. The offer stands', async () => {
            const { service, servedBuild, offer } = waiting(null);
            await offer();
            const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
            await expect(service.worthReloading()).resolves.toBe(false);
            expect(servedBuild).not.toHaveBeenCalled();
            onLine.mockRestore();
            await expect(service.worthReloading()).resolves.toBe(false);

            servedBuild.mockReturnValue(new Promise(() => undefined));
            const hung = service.worthReloading();
            await vi.advanceTimersByTimeAsync(BALANCE.appUpdate.reloadWaitMs);
            await expect(hung).resolves.toBe(false);
            expect(service.prompting()).toBe(true);
        });

        it('no once the server serves this very bundle again, and the offer goes', async () => {
            const { service, offer } = waiting({ version: 'c', main: 'main-OLD00000.js' });
            await offer();
            await expect(service.worthReloading()).resolves.toBe(false);
            expect(service.prompting()).toBe(false);
        });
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
            const servedBuild = vi.spyOn(build, 'servedBuild').mockResolvedValue(byVersion(served));
            return { ...made, servedBuild };
        }

        it('reads every engine\'s wording, and nothing else', () => {
            expect(isStaleChunkError(new TypeError('Failed to fetch dynamically imported module: https://pmd-online.com/chunk-ABC.js'))).toBe(true);
            expect(isStaleChunkError(new TypeError('error loading dynamically imported module: https://pmd-online.com/chunk-ABC.js'))).toBe(true);
            expect(isStaleChunkError(new TypeError('Importing a module script failed.'))).toBe(true);
            expect(isStaleChunkError(new Error('NG0750'))).toBe(true);
            expect(isStaleChunkError('NG0750')).toBe(true);
            expect(isStaleChunkError(new TypeError('Failed to fetch'))).toBe(false);
            expect(isStaleChunkError(undefined)).toBe(false);
        });

        it('before the app arms the reload, a newer build on the server puts the update prompt up, and never reloads', async () => {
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
            expect(dev.servedBuild).not.toHaveBeenCalled();
            expect(dev.service.prompting()).toBe(false);
        });

        it('a burst of failed chunks asks the server once, and a later failure asks again', async () => {
            const { service, servedBuild } = withBuilds('a', 'a');
            await Promise.all([service.chunkFailed(), service.chunkFailed(), service.chunkFailed()]);
            expect(servedBuild).toHaveBeenCalledOnce();
            await service.chunkFailed();
            expect(servedBuild).toHaveBeenCalledTimes(2);
        });
    });

    describe('an old tab reloads itself once over a missing chunk (PMD-ONLINE-7)', () => {
        const OLD_MAIN = 'main-OLD00000.js';
        const NEW_SERVED: BuildIdentity = { version: '2026.12.09+0000000', main: 'main-NEW11111.js' };

        /** A tab on `OLD_MAIN` (unless `running` says otherwise), armed with `save` and `held`, against `served`. */
        function armed(options: {
            running?: string | null;
            booted?: string;
            served?: BuildIdentity | null;
            held?: boolean;
            save?: () => Promise<unknown>;
        } = {}) {
            const made = setup(false);
            const build = TestBed.inject(BuildVersionService);
            vi.spyOn(build, 'version').mockReturnValue(options.booted ?? '2026.12.08+3261e8f');
            vi.spyOn(build, 'runningMain').mockReturnValue(options.running === undefined ? OLD_MAIN : options.running);
            vi.spyOn(build, 'servedBuild').mockResolvedValue(options.served === undefined ? NEW_SERVED : options.served);
            const save = vi.fn(options.save ?? (async () => undefined));
            const held = vi.fn(() => options.held ?? false);
            made.service.reloadForStaleChunksWith({ held, save });
            return { ...made, save, held };
        }

        it('saves, then reloads, and notes the build it left; no prompt', async () => {
            let saved!: () => void;
            const { service, reload, save } = armed({ save: () => new Promise<void>(resolve => { saved = resolve; }) });
            const failed = service.chunkFailed();
            await settle();
            expect(save).toHaveBeenCalledOnce();
            expect(reload).not.toHaveBeenCalled();
            saved();
            await failed;
            expect(reload).toHaveBeenCalledOnce();
            expect(service.prompting()).toBe(false);
            expect(sessionStorage.getItem(STALE_CHUNK_RELOAD_KEY)).toBe(OLD_MAIN);
            // The update prompt's own guard sees it too: a page that comes back on this bundle is not asked again.
            expect(sessionStorage.getItem(RELOADED_FROM_KEY)).toBe(OLD_MAIN);
        });

        it('a save that hangs or fails holds the reload up no longer than the bound', async () => {
            const hanging = armed({ save: () => new Promise<never>(() => undefined) });
            const failed = hanging.service.chunkFailed();
            await vi.advanceTimersByTimeAsync(BALANCE.appUpdate.chunkReloadSaveMs - 1);
            expect(hanging.reload).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(1);
            await failed;
            expect(hanging.reload).toHaveBeenCalledOnce();

            TestBed.resetTestingModule();
            sessionStorage.clear();
            const refused = armed({ save: async () => { throw new Error('save closed'); } });
            await refused.service.chunkFailed();
            expect(refused.reload).toHaveBeenCalledOnce();
        });

        it('a save from a newer build puts the prompt up and reloads nothing; the build being served already says nothing', async () => {
            const old = armed();
            await old.service.offerIfStale();
            expect(old.service.prompting()).toBe(true);
            expect(old.save).not.toHaveBeenCalled();
            expect(old.reload).not.toHaveBeenCalled();

            TestBed.resetTestingModule();
            const newest = armed({ running: NEW_SERVED.main });
            await newest.service.offerIfStale();
            expect(newest.service.prompting()).toBe(false);
        });

        it('never twice from one build: a page that comes back on it and misses again gets the prompt', async () => {
            sessionStorage.setItem(STALE_CHUNK_RELOAD_KEY, OLD_MAIN);
            const { service, reload, save } = armed();
            await service.chunkFailed();
            expect(reload).not.toHaveBeenCalled();
            expect(save).not.toHaveBeenCalled();
            expect(service.prompting()).toBe(true);
        });

        it('a note from an older build does not hold back this one', async () => {
            sessionStorage.setItem(STALE_CHUNK_RELOAD_KEY, 'main-OLDEST00.js'); // gitleaks:allow (a made-up bundle name)
            const { service, reload } = armed();
            await service.chunkFailed();
            expect(reload).toHaveBeenCalledOnce();
            expect(sessionStorage.getItem(STALE_CHUNK_RELOAD_KEY)).toBe(OLD_MAIN);
        });

        it('a page that cannot name its bundle guards on its version string', async () => {
            const first = armed({ running: null, served: byVersion('2026.12.09+0000000') });
            await first.service.chunkFailed();
            expect(first.reload).toHaveBeenCalledOnce();
            expect(sessionStorage.getItem(STALE_CHUNK_RELOAD_KEY)).toBe('2026.12.08+3261e8f');

            TestBed.resetTestingModule();
            const again = armed({ running: null, served: byVersion('2026.12.09+0000000') });
            await again.service.chunkFailed();
            expect(again.reload).not.toHaveBeenCalled();
            expect(again.service.prompting()).toBe(true);
        });

        it('with no session storage to guard it, never reloads by itself', async () => {
            vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
                throw new DOMException('denied', 'SecurityError');
            });
            const { service, reload } = armed();
            await service.chunkFailed();
            expect(reload).not.toHaveBeenCalled();
            expect(service.prompting()).toBe(true);
        });

        it('a dungeon floor in play gets the prompt, not a reload', async () => {
            const { service, reload, save, held } = armed({ held: true });
            await service.chunkFailed();
            expect(held).toHaveBeenCalled();
            expect(save).not.toHaveBeenCalled();
            expect(reload).not.toHaveBeenCalled();
            expect(service.prompting()).toBe(true);
            expect(sessionStorage.getItem(STALE_CHUNK_RELOAD_KEY)).toBeNull();
        });

        it('the same build served, or none at all, is the network: no save, no reload', async () => {
            const same = armed({ served: { version: '2026.12.08+3261e8f', main: OLD_MAIN } });
            await same.service.chunkFailed();
            expect(same.save).not.toHaveBeenCalled();
            expect(same.reload).not.toHaveBeenCalled();
            expect(same.service.prompting()).toBe(false);

            TestBed.resetTestingModule();
            const offline = armed({ served: null });
            await offline.service.chunkFailed();
            expect(offline.reload).not.toHaveBeenCalled();
            expect(offline.service.prompting()).toBe(false);
        });

        it('a burst of failed chunks, and one more while it saves, reload once', async () => {
            let saved!: () => void;
            const { service, reload, save } = armed({ save: () => new Promise<void>(resolve => { saved = resolve; }) });
            const burst = Promise.all([service.chunkFailed(), service.chunkFailed()]);
            await settle();
            const late = service.chunkFailed();
            await settle();
            saved();
            await Promise.all([burst, late]);
            expect(save).toHaveBeenCalledOnce();
            expect(reload).toHaveBeenCalledOnce();
            expect(service.prompting()).toBe(false);
        });

        it('a page a pressed Reload did not move off its bundle takes the worker away, and asks', async () => {
            sessionStorage.setItem(RELOADED_FROM_KEY, OLD_MAIN);
            const { service, reload } = armed();
            await service.chunkFailed();
            await settle();
            expect(reload).not.toHaveBeenCalled();
            expect(unregister).toHaveBeenCalledOnce();
            expect(service.prompting()).toBe(true);
            expect(service.mayPutOff()).toBe(true);
        });

        describe('any other sign of a stale build takes the same path (#7062: a Register catalog mismatch)', () => {
            it('off a floor, saves and reloads once; on a floor, puts the prompt up', async () => {
                const off = armed();
                await off.service.staleBuildSuspected();
                expect(off.save).toHaveBeenCalledOnce();
                expect(off.reload).toHaveBeenCalledOnce();
                expect(sessionStorage.getItem(STALE_CHUNK_RELOAD_KEY)).toBe(OLD_MAIN);

                TestBed.resetTestingModule();
                sessionStorage.clear();
                const on = armed({ held: true });
                await on.service.staleBuildSuspected();
                expect(on.reload).not.toHaveBeenCalled();
                expect(on.service.prompting()).toBe(true);
            });

            it('the served build being the running one changes nothing: no reload, no prompt', async () => {
                const { service, reload, save } = armed({ served: { version: '2026.12.08+3261e8f', main: OLD_MAIN } });
                await service.staleBuildSuspected();
                expect(save).not.toHaveBeenCalled();
                expect(reload).not.toHaveBeenCalled();
                expect(service.prompting()).toBe(false);
            });

            it('acts on a comparison the caller already made, without asking the server again', async () => {
                const { service, reload } = armed();
                const servedBuild = vi.mocked(TestBed.inject(BuildVersionService).servedBuild);
                const check = await service.compareServedBuild();
                expect(check).toEqual({ running: { version: '2026.12.08+3261e8f', main: OLD_MAIN }, served: NEW_SERVED, verdict: 'other' });
                servedBuild.mockClear();
                await service.staleBuildSuspected(check);
                expect(servedBuild).not.toHaveBeenCalled();
                expect(reload).toHaveBeenCalledOnce();
            });

            it('never a second reload per build across a chunk miss and a mismatch, in either order', async () => {
                // One tab: the chunk miss reloads; a mismatch while it saves shares that reload.
                let saved!: () => void;
                const tab = armed({ save: () => new Promise<void>(resolve => { saved = resolve; }) });
                const miss = tab.service.chunkFailed();
                await settle();
                const mismatch = tab.service.staleBuildSuspected();
                saved();
                await Promise.all([miss, mismatch]);
                expect(tab.reload).toHaveBeenCalledOnce();

                // The page that comes back on the same build meets a mismatch: no reload.
                TestBed.resetTestingModule();
                const back = armed();
                await back.service.staleBuildSuspected();
                await settle();
                expect(back.reload).not.toHaveBeenCalled();

                // The other order: a mismatch already reloaded away from this build, then a chunk misses.
                TestBed.resetTestingModule();
                sessionStorage.clear();
                sessionStorage.setItem(STALE_CHUNK_RELOAD_KEY, OLD_MAIN);
                const after = armed();
                await after.service.chunkFailed();
                expect(after.reload).not.toHaveBeenCalled();
                expect(after.save).not.toHaveBeenCalled();
                expect(after.service.prompting()).toBe(true);
            });
        });

        it('a lazy route whose chunk is gone asks at once; any other navigation error does not', () => {
            setup();
            const chunkFailed = vi.spyOn(TestBed.inject(AppUpdateService), 'chunkFailed').mockResolvedValue();
            const navigation = (error: unknown) => new NavigationError(1, '/wiki', error);
            TestBed.runInInjectionContext(() => {
                staleChunkNavigationError(navigation(new TypeError('Failed to fetch dynamically imported module: https://pmd-online.com/chunk-XYKI4HOH.js')));
                staleChunkNavigationError(navigation(new Error('NG04002')));
            });
            expect(chunkFailed).toHaveBeenCalledOnce();
        });
    });

    describe('the running bundle against the served one (Discord report 2026-12-02: Reload on the newest build)', () => {
        const OLD_MAIN = 'main-OLD00000.js';
        const NEW_MAIN = 'main-NEW11111.js';
        const NEWEST = '2026.12.04+2589b43';

        /**
         * A tab running `running` (its own main bundle; the version is the
         * server's answer at boot, which a tab from the worker's cache also
         * reads as the newest), against a server serving `served`.
         */
        function onBundles(running: string | null, served: BuildIdentity | null, options: { controlled?: boolean } = {}) {
            if (options.controlled) {
                Object.defineProperty(navigator, 'serviceWorker', {
                    configurable: true,
                    value: { controller: {}, getRegistrations: async () => [{ unregister }] },
                });
            }
            const made = setup();
            const build = TestBed.inject(BuildVersionService);
            vi.spyOn(build, 'version').mockReturnValue(NEWEST);
            vi.spyOn(build, 'load').mockResolvedValue();
            vi.spyOn(build, 'runningMain').mockReturnValue(running);
            const servedBuild = vi.spyOn(build, 'servedBuild').mockResolvedValue(served);
            return { ...made, servedBuild };
        }

        const ready = { type: 'VERSION_READY', currentVersion: version, latestVersion: { ...version, hash: 'def' } } as const;

        it('a ready version whose main bundle is the one this tab runs puts nothing up', async () => {
            // ngsw.json carries a timestamp, so a rebuild of the same code is a "new version" to the worker.
            const { service, versionUpdates } = onBundles(NEW_MAIN, { version: '2026.12.05+0000000', main: NEW_MAIN });
            service.start();
            versionUpdates.next(ready);
            await settle();
            expect(service.prompting()).toBe(false);
        });

        it('a tab the worker served from its cache is asked, though it read the newest version string at boot', async () => {
            const { service, versionUpdates } = onBundles(OLD_MAIN, { version: NEWEST, main: NEW_MAIN }, { controlled: true });
            service.start();
            versionUpdates.next(ready);
            await settle();
            expect(service.prompting()).toBe(true);
        });

        it('a ready version is still offered when the server cannot say, or names no bundle', async () => {
            const offline = onBundles(OLD_MAIN, null);
            offline.service.start();
            offline.versionUpdates.next(ready);
            await settle();
            expect(offline.service.prompting()).toBe(true);

            // Equal version strings alone are not proof: a cached tab reads the server's at boot.
            TestBed.resetTestingModule();
            const unstamped = onBundles(OLD_MAIN, { version: NEWEST, main: null });
            unstamped.service.start();
            unstamped.versionUpdates.next(ready);
            await settle();
            expect(unstamped.service.prompting()).toBe(true);
        });

        it('a missing chunk on a cached tab offers the update; on the newest bundle it is the network', async () => {
            const cached = onBundles(OLD_MAIN, { version: NEWEST, main: NEW_MAIN });
            await cached.service.chunkFailed();
            expect(cached.service.prompting()).toBe(true);

            TestBed.resetTestingModule();
            const newest = onBundles(NEW_MAIN, { version: '2026.12.05+0000000', main: NEW_MAIN });
            await newest.service.chunkFailed();
            expect(newest.service.prompting()).toBe(false);
        });

        it('a dropped worker on the newest bundle puts nothing up, even for a tab it answered', async () => {
            const { service, unrecoverable } = onBundles(NEW_MAIN, { version: NEWEST, main: NEW_MAIN }, { controlled: true });
            service.start();
            unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'missing chunk' });
            await settle();
            expect(unregister).toHaveBeenCalled();
            expect(service.prompting()).toBe(false);
        });

        it('a dropped worker under an older bundle asks once; a tab that came back from that worker is not asked again', async () => {
            const first = onBundles(OLD_MAIN, { version: NEWEST, main: NEW_MAIN }, { controlled: true });
            first.service.start();
            first.unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'missing chunk' });
            await settle();
            expect(first.service.prompting()).toBe(true);

            TestBed.resetTestingModule();
            const again = onBundles(OLD_MAIN, { version: NEWEST, main: NEW_MAIN }, { controlled: true });
            again.service.start();
            again.unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'missing chunk' });
            await settle();
            expect(again.service.prompting()).toBe(false);
        });

        describe('one reload clears it', () => {
            it('Reload notes the bundle it leaves', async () => {
                const { service, versionUpdates, reload } = onBundles(OLD_MAIN, { version: NEWEST, main: NEW_MAIN });
                service.start();
                versionUpdates.next(ready);
                await settle();
                await service.reload();
                expect(sessionStorage.getItem(RELOADED_FROM_KEY)).toBe(OLD_MAIN);
                expect(reload).toHaveBeenCalledOnce();
            });

            it('a page that comes back on that bundle may put it off, is asked again later, and the worker that served it goes', async () => {
                sessionStorage.setItem(RELOADED_FROM_KEY, OLD_MAIN);
                const { service, versionUpdates, checkForUpdate } = onBundles(OLD_MAIN, { version: NEWEST, main: NEW_MAIN }, { controlled: true });
                service.start();
                versionUpdates.next(ready);
                await settle();
                expect(service.prompting()).toBe(true);
                expect(service.mayPutOff()).toBe(true);
                expect(unregister).toHaveBeenCalledTimes(1);
                expect(deleteCache.mock.calls.map(([name]) => name)).toEqual(['ngsw:/:db:control', 'ngsw:/:1:assets:app:cache']);

                service.later();
                expect(service.prompting()).toBe(false);
                await vi.advanceTimersByTimeAsync(BALANCE.appUpdate.askAgainMs);
                expect(service.prompting()).toBe(true);
                // The worker goes once, and a worker that is gone is not checked.
                versionUpdates.next(ready);
                await settle();
                expect(unregister).toHaveBeenCalledTimes(1);
                const checks = checkForUpdate.mock.calls.length;
                await vi.advanceTimersByTimeAsync(BALANCE.appUpdate.checkIntervalMs);
                expect(checkForUpdate).toHaveBeenCalledTimes(checks);
                // Still noted, so after a further reload onto it the window can be put off too.
                expect(sessionStorage.getItem(RELOADED_FROM_KEY)).toBe(OLD_MAIN);
            });

            it('a page that came back on another bundle forgets the note and asks again for a newer deploy', async () => {
                sessionStorage.setItem(RELOADED_FROM_KEY, OLD_MAIN);
                const { service, versionUpdates } = onBundles(NEW_MAIN, { version: '2026.12.05+0000000', main: 'main-NEXT2222.js' });
                service.start();
                versionUpdates.next(ready);
                await settle();
                expect(service.prompting()).toBe(true);
                expect(service.mayPutOff()).toBe(false);
                expect(sessionStorage.getItem(RELOADED_FROM_KEY)).toBeNull();
                expect(unregister).not.toHaveBeenCalled();
            });

            it('with no session storage to note the reload in, it may be put off from the first', async () => {
                const { service } = onBundles(OLD_MAIN, { version: NEWEST, main: NEW_MAIN });
                expect(service.mayPutOff()).toBe(false);
                vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
                    throw new DOMException('denied', 'SecurityError');
                });
                expect(service.mayPutOff()).toBe(true);
            });

            it('a page that cannot name its bundle notes nothing, so it may always put it off', async () => {
                const { service, versionUpdates } = onBundles(null, { version: NEWEST, main: NEW_MAIN });
                service.start();
                versionUpdates.next(ready);
                await settle();
                await service.reload();
                expect(sessionStorage.getItem(RELOADED_FROM_KEY)).toBeNull();
                expect(service.prompting()).toBe(true);
                expect(service.mayPutOff()).toBe(true);
            });
        });
    });
});
