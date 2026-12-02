import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, InjectionToken, inject, signal } from '@angular/core';
import { filter, take } from 'rxjs';

import { CrashReportService } from '../crash-report/crash-report.service';
import { SaveService } from '../save/save.service';

/** The part of `navigator.storage` (the Storage API's `StorageManager`) this reads. Either method may be missing. */
export interface PersistentStorageManager {
    persisted?(): Promise<boolean>;
    persist?(): Promise<boolean>;
}

/** The part of `window` this reads; `document.defaultView` in the app, a stand-in in a spec. */
export interface StoragePersistenceWindow {
    readonly navigator: {
        readonly storage?: PersistentStorageManager;
    };
}

export const STORAGE_PERSISTENCE_WINDOW = new InjectionToken<StoragePersistenceWindow | null>('STORAGE_PERSISTENCE_WINDOW', {
    providedIn: 'root',
    factory: () => inject(DOCUMENT).defaultView as unknown as StoragePersistenceWindow | null,
});

/**
 * Where the request stands. `unsupported`: no `navigator.storage.persist`
 * here. `granted` / `refused`: what the browser answered (or already held).
 */
export type StoragePersistenceState = 'idle' | 'asking' | 'granted' | 'refused' | 'unsupported';

/**
 * Persistent storage for the save (iPhone audit A2, ticket T5,
 * `docs/ios-compat-audit.md`). Safari deletes ALL of a site's script-written
 * storage (the save database, localStorage, the device keys) after 7 days of
 * Safari use without a visit, and a guest has no cloud save to restore it
 * from. A Home Screen app is exempt (T4: `site.webmanifest`); a granted
 * `navigator.storage.persist()` protects the origin from eviction, and
 * whether it also lifts the 7-day rule in a Safari tab is measured, not
 * assumed: `DeviceReportService` sends `persisted()` as the report's
 * `persist` key.
 *
 * **When.** After the first save: the first time the profile carries a
 * finished quiz (`quizCompletedAt`), which is a new player's first team or,
 * on a save from before this, the first boot. Not at boot on an empty
 * device: Firefox asks the player about it, and the question means nothing
 * before there is a save to keep. Once a page load, and not at all when
 * `persisted()` already says yes. Never awaited by anything, and a failure
 * is a refusal (the save works exactly as before), so nothing is reported.
 *
 * A browser that never grants it (Safari in a tab may not) leaves the save
 * where it was; what a guest on an iPhone is told about that is
 * `HOME_SCREEN_SAVE_HINT` (`home-screen-hint.ts`).
 */
@Injectable({ providedIn: 'root' })
export class StoragePersistenceService {
    private readonly win = inject(STORAGE_PERSISTENCE_WINDOW);
    private readonly save = inject(SaveService);
    private readonly crashReports = inject(CrashReportService);
    private readonly destroyRef = inject(DestroyRef);

    private readonly current = signal<StoragePersistenceState>('idle');
    /** Where the request stands this page load. */
    readonly state = this.current.asReadonly();

    private started = false;
    private request: Promise<StoragePersistenceState> | null = null;

    /** Waits for the first save, then asks once. Idempotent. */
    start(): void {
        if (this.started) return;
        this.started = true;
        const firstSave = this.save
            .profileChanges()
            .pipe(
                filter(profile => !!profile.quizCompletedAt),
                take(1),
            )
            .subscribe(() => void this.requestPersistence().catch(this.crashReports.reportRejection('StoragePersistenceService.request')));
        this.destroyRef.onDestroy(() => firstSave.unsubscribe());
    }

    /** Asks the browser to keep this origin's storage, once a page load. Never rejects. */
    requestPersistence(): Promise<StoragePersistenceState> {
        this.request ??= this.ask();
        return this.request;
    }

    private async ask(): Promise<StoragePersistenceState> {
        const storage = this.win?.navigator.storage;
        if (typeof storage?.persist !== 'function') return this.settle('unsupported');
        this.current.set('asking');
        try {
            if ((await storage.persisted?.()) === true) return this.settle('granted');
            return this.settle((await storage.persist()) ? 'granted' : 'refused');
        } catch {
            return this.settle('refused');
        }
    }

    private settle(state: StoragePersistenceState): StoragePersistenceState {
        this.current.set(state);
        return state;
    }
}
