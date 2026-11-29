import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { SwUpdate, type UnrecoverableStateEvent, type VersionEvent } from '@angular/service-worker';
import { BALANCE } from '../../../shared/config/balance.config';
import { APP_UPDATE_RELOAD, AppUpdateService, isStaleChunkError } from './app-update.service';
import { BuildVersionService } from '../build-version/build-version.service';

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

describe('AppUpdateService', () => {
    let unregister: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        vi.useFakeTimers();
        unregister = vi.fn(async () => true);
        Object.defineProperty(navigator, 'serviceWorker', {
            configurable: true,
            value: { getRegistrations: async () => [{ unregister }] },
        });
    });
    afterEach(() => {
        vi.useRealTimers();
        Reflect.deleteProperty(navigator, 'serviceWorker');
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

    it('offers a ready version, reloads only when asked, and Later puts the prompt away', () => {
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
        service.reload();
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('takes the worker away when a deploy will not install, so the next load is fresh, and asks for it', async () => {
        const { service, versionUpdates, reload } = setup();
        service.start();
        versionUpdates.next({ type: 'VERSION_INSTALLATION_FAILED', version, error: 'Hash mismatch' });
        await vi.advanceTimersByTimeAsync(0);
        expect(unregister).toHaveBeenCalledTimes(1);
        expect(service.prompting()).toBe(true);
        expect(reload).not.toHaveBeenCalled();
    });

    it('does the same when the cached build can no longer be served whole', async () => {
        const { service, unrecoverable } = setup();
        service.start();
        unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'missing chunk' });
        await vi.advanceTimersByTimeAsync(0);
        expect(unregister).toHaveBeenCalledTimes(1);
        expect(service.prompting()).toBe(true);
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
            service.reload();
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
