import { DestroyRef, Injectable, Injector, effect, inject, untracked } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { AppUpdateService } from '../../../core/services/app-update/app-update.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { ScreenNoticeService, type ScreenNoticeRef } from '../../../core/services/screen-notice/screen-notice.service';
import { PartySessionService } from './party-session.service';

/**
 * Two pages on different builds in one party (docs/implementation/trystero-0-27.md).
 *
 * A Trystero release that changes the wire leaves an old page and a new one
 * each alone in the same party, with nothing said on either. Two answers:
 *
 * - **We are the new page.** `PartySessionService.olderPageHere` heard a page
 *   of the previous build trying our party: a screen notice asks the player
 *   to have them reload. Once per party, and gone as soon as that page is.
 * - **We are the old page.** Nobody answered our join
 *   (`joinUnanswered` is `no-peer`): ask whether the server serves a newer
 *   build. If it does, the tab saves and reloads itself, once per build, and
 *   never on a dungeon floor, where the update prompt goes up instead
 *   (`AppUpdateService.staleBuildSuspected`). The party's code is remembered,
 *   so the reload rejoins it. On the newest build nothing happens and the
 *   join notice speaks. This cannot help the pages that were already open
 *   when 0.27 shipped; it is for the next release like it.
 *
 * Built by `PhaserGameComponent` at boot, like `PartyInviteService`.
 */
@Injectable({ providedIn: 'root' })
export class OlderPageNoticeService {
    private readonly session = inject(PartySessionService);
    private readonly updates = inject(AppUpdateService);
    private readonly notices = inject(ScreenNoticeService);
    private readonly trans = inject(TranslationService);
    private readonly crashReports = inject(CrashReportService);
    private readonly injector = inject(Injector);
    private readonly destroyRef = inject(DestroyRef);
    private started = false;
    /** The party the notice was shown for, so a later announcement does not raise it again. */
    private toldFor: string | null = null;
    private shown: ScreenNoticeRef | null = null;

    start(): void {
        if (this.started) return;
        this.started = true;
        effect(() => {
            const code = this.session.olderPageHere() ? this.session.shareCode() : null;
            untracked(() => this.olderPage(code));
        }, { injector: this.injector });
        effect(() => {
            if (this.session.joinUnanswered() !== 'no-peer') return;
            untracked(() => {
                this.updates.staleBuildSuspected().catch(this.crashReports.reportRejection('OlderPageNotice.staleBuild'));
            });
        }, { injector: this.injector });
        this.destroyRef.onDestroy(() => this.shown?.dismiss());
    }

    private olderPage(code: string | null): void {
        if (code === null) {
            this.shown?.dismiss();
            this.shown = null;
            return;
        }
        if (this.toldFor === code) return;
        this.toldFor = code;
        this.shown = this.notices.show({
            text: String(this.trans.instant('story.party.join.older-page', { code })),
            dismissLabel: String(this.trans.instant('story.zosma.party-world.dismiss')),
        });
    }
}
