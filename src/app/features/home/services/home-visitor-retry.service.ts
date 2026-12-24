import { DestroyRef, Injectable, inject, makeEnvironmentProviders, provideAppInitializer, type EnvironmentProviders } from '@angular/core';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { SavePushedEvents } from '../../../core/services/sync/save-pushed';
import { SyncService } from '../../../core/services/sync/sync.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { HomeService } from './home.service';
import type { HomeWrite } from './home.service';

/**
 * Sends the visitor setting again until the server has it (doc 22 §6.2).
 * What is owed, and what counts as an answer, is `HomeService`'s
 * (`sendVisitorSetting`); this only decides when to ask:
 *
 * - at each account session (a start, a sign-in, a switch) and when the
 *   browser is back online;
 * - after a try that got no answer, `BALANCE.homeVisitorRetry.waitsMs` later,
 *   three times, then not until one of the above;
 * - after a landed save push, when the setting was waiting on the save.
 *
 * A confirmed setting asks nothing, at a start or ever.
 */
@Injectable({ providedIn: 'root' })
export class HomeVisitorRetryService {
    private readonly auth = inject(PmdAuthService);
    private readonly crashReports = inject(CrashReportService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly homes = inject(HomeService);
    private readonly pushed = inject(SavePushedEvents);
    private readonly sync = inject(SyncService);

    private started = false;
    private timer: ReturnType<typeof setTimeout> | null = null;
    /** How many of `waitsMs` have been used since something asked. */
    private step = 0;
    private lastTryAt = 0;
    /** The last try waited on the save, not on the server. */
    private held = false;
    private running = false;
    /** Asked while a try was out: look again after it. */
    private again = false;

    /** Called once at boot (`provideHomeVisitorRetry`). */
    start(): void {
        if (this.started) return;
        this.started = true;
        const sessions = this.auth.sessionStarted$.subscribe(() => this.ask());
        const unsent = this.homes.visitorSettingUnsent$.subscribe(why => {
            this.lastTryAt = Date.now();
            this.step = 0;
            this.settle(why);
        });
        const stopPushed = this.pushed.listen(() => {
            if (this.held) this.ask();
        });
        const online = () => {
            if (this.homes.visitorSettingState() !== 'pending') return;
            this.ask(Math.max(0, this.lastTryAt + BALANCE.homeVisitorRetry.onlineGapMs - Date.now()));
        };
        window.addEventListener('online', online);
        this.destroyRef.onDestroy(() => {
            sessions.unsubscribe();
            unsent.unsubscribe();
            stopPushed();
            window.removeEventListener('online', online);
            if (this.timer) clearTimeout(this.timer);
        });
        // A session that was named before this listened.
        if (this.auth.user()) this.ask();
    }

    private ask(wait = 0): void {
        this.step = 0;
        this.arm(wait);
    }

    private arm(wait: number): void {
        if (this.timer) clearTimeout(this.timer);
        this.timer = setTimeout(() => {
            this.timer = null;
            this.run().catch(this.crashReports.reportRejection('home visitor setting'));
        }, wait);
    }

    private async run(): Promise<void> {
        if (this.running) {
            this.again = true;
            return;
        }
        this.running = true;
        try {
            this.held = false;
            if (this.homes.visitorSettingState() === 'confirmed') return;
            // Which save this device is left with comes first: it says whose home this is.
            const save = await this.sync.readyForPlay();
            // A try armed during that wait (a change was just made, and failed) keeps its own time.
            if (save === 'guest' || this.timer) return;
            const sent = await this.homes.sendVisitorSetting(save === 'ready');
            if (sent === 'idle') return;
            this.lastTryAt = Date.now();
            this.settle(sent);
        } finally {
            this.running = false;
            if (this.again) {
                this.again = false;
                this.ask();
            }
        }
    }

    private settle(sent: HomeWrite): void {
        this.held = sent === 'held';
        const wait = sent === 'failed' ? BALANCE.homeVisitorRetry.waitsMs[this.step] : undefined;
        if (wait === undefined) return;
        this.step++;
        this.arm(wait);
    }
}

/** Listens from boot. Provided once, in `app.config.ts`. */
export function provideHomeVisitorRetry(): EnvironmentProviders {
    return makeEnvironmentProviders([provideAppInitializer(() => inject(HomeVisitorRetryService).start())]);
}
