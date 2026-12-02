import { ApplicationRef, inject, type EnvironmentProviders, makeEnvironmentProviders } from '@angular/core';
import { provideServiceWorker, SwRegistrationOptions } from '@angular/service-worker';
import { filter, from, type Observable } from 'rxjs';
import { BALANCE } from '../../../shared/config/balance.config';
import { BuildVersionService, DEV_BUILD_VERSION } from '../build-version/build-version.service';

/**
 * Where this device remembers the build its service worker failed on
 * (owner, 2026-12-02): `version.json`'s `version` string. While the build
 * this tab booted is that one, no worker is registered and none is kept, so
 * a browser that cannot hold the offline shell (an extension blocking one
 * file, cache storage refused or full, a proxy rewriting a file) plays from
 * the network instead of failing the same install on every load. A newer
 * build is not this one, so it tries once again.
 */
export const WORKER_FAILED_BUILD_KEY = 'pmd-sw-failed-build';

/** The build this device's worker failed on, or null (none, or no storage). */
export function readWorkerFailedBuild(storage: Storage | null | undefined): string | null {
    try {
        return storage?.getItem(WORKER_FAILED_BUILD_KEY) ?? null;
    } catch {
        return null;
    }
}

/**
 * What remembering a failure on `build` came to: `recorded` for the first
 * time on this device, `known` when it already was, `unsaved` when there is
 * no storage to remember it in (so the caller can only count it per tab).
 */
export type WorkerFailureRecord = 'recorded' | 'known' | 'unsaved';

export function recordWorkerFailedBuild(storage: Storage | null | undefined, build: string): WorkerFailureRecord {
    if (readWorkerFailedBuild(storage) === build) return 'known';
    try {
        if (!storage) return 'unsaved';
        storage.setItem(WORKER_FAILED_BUILD_KEY, build);
        return storage.getItem(WORKER_FAILED_BUILD_KEY) === build ? 'recorded' : 'unsaved';
    } catch {
        return 'unsaved';
    }
}

/** True when the worker already failed on `build`, the build this tab booted. */
export function workerRetiredFor(storage: Storage | null | undefined, build: string): boolean {
    return build !== DEV_BUILD_VERSION && readWorkerFailedBuild(storage) === build;
}

function localStorageOrNull(): Storage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        return null;
    }
}

/**
 * When the worker may register: once the app is stable or after
 * `BALANCE.appUpdate.registerWithinMs` (Angular's own `registerWhenStable`,
 * so its prefetch never competes with the boot's downloads), and then only
 * if the build stamp does not name a build the worker already failed on.
 * An observable that never emits is how Angular is told not to register.
 */
export function workerRegistrationGate(
    appRef: Pick<ApplicationRef, 'whenStable'>,
    build: Pick<BuildVersionService, 'load' | 'version'>,
    storage: () => Storage | null = localStorageOrNull,
): Observable<boolean> {
    const ready = async (): Promise<boolean> => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<void>(resolve => {
            timer = setTimeout(resolve, BALANCE.appUpdate.registerWithinMs);
        });
        await Promise.race([appRef.whenStable(), timeout]);
        clearTimeout(timer);
        await build.load();
        return !workerRetiredFor(storage(), build.version());
    };
    return from(ready()).pipe(filter(Boolean));
}

/**
 * The offline app shell (`ngsw-config.json`): `provideServiceWorker`, with
 * its registration behind {@link workerRegistrationGate}.
 * `SwRegistrationOptions` is provided again after it, from a factory,
 * because the gate needs the injector; Angular's docs give the same
 * override for options that are only known at run time.
 */
export function provideOfflineShell(enabled: boolean): EnvironmentProviders {
    return makeEnvironmentProviders([
        provideServiceWorker('ngsw-worker.js', { enabled }),
        {
            provide: SwRegistrationOptions,
            useFactory: (): SwRegistrationOptions => {
                const appRef = inject(ApplicationRef);
                const build = inject(BuildVersionService);
                return { enabled, registrationStrategy: () => workerRegistrationGate(appRef, build) };
            },
        },
    ]);
}
