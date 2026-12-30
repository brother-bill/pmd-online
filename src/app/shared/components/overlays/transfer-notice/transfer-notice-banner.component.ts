import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { AuthFlowHostService } from '../../../../core/services/auth/auth-flow-host.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { IssueReportInputService } from '../../../../core/services/report-shortcut/issue-report-input.service';
import { BrobotTransferService } from '../../../../core/services/transfer/brobot-transfer.service';
import { TransferNoticeService } from '../../../../core/services/transfer/transfer-notice.service';
import { suspendedRunPlace } from '../../../lib/suspended-run/suspended-run-place';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * The travelling-Pokémon banner (doc 46 §5): one line, raised from outside
 * any dialog, for the two things that happen to a player's brobot Pokémon
 * without them standing at Kangaskhan's counter —
 *
 * - a save push found Pokémon that are now in brobot (sent back from another
 *   device) and took them off this roster, and
 * - the Twitch link flow came back to the game with an outcome.
 *
 * It also carries the save-sync lines (`transfer.sync.*`), and two of those
 * ask something of the player, with a button (`TransferNotice.action`): the
 * cloud save paused on a refused session carries Sign in, which opens the
 * sign-in dialog, and Pokémon registered to another account carry Contact
 * support, which opens the issue report. The line stays up behind the
 * dialog, so a player who closes it comes back to the button, and
 * `SyncService` takes it down once a push finds it no longer true.
 *
 * Under the line, or alone, one sentence per expedition an SOS held that went
 * with a save replaced without a question (`lostSosRuns`).
 *
 * Screen space, a sibling of the canvas in `phaser-game.component.html`, in
 * the rejoin banner's idiom and one row below it so the two never cover each
 * other: one font size off `--ui-magnification` on the host and `em` for
 * every other length, the row offset included, so the rows stay apart at
 * any magnification. `role="status"`: a report, not an alarm, and dismissed by the
 * player rather than timed out — a line that vanishes on a timer is one a
 * slow reader never finishes (WCAG 2.2.1).
 */
@Component({
    imports: [LibGameButtonDirective],
    selector: 'app-transfer-notice-banner',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (notices.notice() || notices.lostSosRuns().length > 0) {
        <div class="banner" role="status" data-nosnippet data-screen-notice-avoid>
            <div class="text">
                @if (notices.notice(); as notice) {
                <div>{{ t(notice.key, notice.params) }}</div>
                }
                @for (dungeonId of notices.lostSosRuns(); track dungeonId) {
                <div>{{ t('transfer.sync.sosRunGone', { dungeon: place(dungeonId) }) }}</div>
                }
            </div>
            @if (notices.notice()?.action === 'sign-in') {
            <button type="button" libGameBtn class="action" (click)="signIn()">
                {{ t('transfer.banner.signIn') }}
            </button>
            } @else if (notices.notice()?.action === 'contact-support') {
            <button type="button" libGameBtn class="action" (click)="contactSupport()">
                {{ t('transfer.banner.contactSupport') }}
            </button>
            }
            <button type="button" libGameBtn variant="secondary" class="action" (click)="dismiss()">
                {{ t('transfer.banner.dismiss') }}
            </button>
        </div>
        }
    `,
    styles: [
        `
            :host {
                font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
                font-family: var(--ui-font-family);
            }

            .banner {
                position: fixed;
                /* One banner row below the rejoin banner (top 1em). */
                top: 5em;
                left: 50%;
                transform: translateX(-50%);
                z-index: var(--pmd-z-banner);
                display: flex;
                /* The buttons drop under a line too long to sit beside, so
                   a phone reads a full-width line, not a sliver of one. */
                flex-wrap: wrap;
                align-items: center;
                justify-content: flex-end;
                gap: 0.65em 0.85em;
                /* Sized by its words, to the middle half of a wide screen
                   (clear of the main menu's rows, top left) and nearly all
                   of a phone's. */
                box-sizing: border-box;
                width: max-content;
                max-width: min(46em, 92vw, max(50vw, 28em));
                padding: 0.65em 1em;
                /* A colour, not --pmd-menu-border: that token is a
                   border-IMAGE value (url(...) 8), which makes a border
                   shorthand invalid, so the declaration was dropped and no
                   edge drawn. White at 0.5 over --pmd-panel-bg is 5.2:1
                   (WCAG 1.4.11); --hud-panel-border, at 0.28, is only 2.4:1. */
                border: max(1px, 0.08em) solid rgba(255, 255, 255, 0.5);
                border-radius: 0.5em;
                background: var(--pmd-panel-bg);
                color: #fff;
            }

            /* Explicit unitless line-height, as screen-space text must have;
               1.3 rather than the game font's 0.625 because the line can
               carry a species name with a glyph Pokemon-MD lacks. */
            .text {
                flex: 1 1 18em;
                font-size: 1.15em;
                line-height: 1.3;
                white-space: normal;
            }

            .action {
                flex: 0 0 auto;
                font-size: 1em;
                line-height: 1;
                /* A tap target, not only a click one (WCAG 2.5.8). */
                min-height: 24px;
            }
        `,
    ],
})
export class TransferNoticeBannerComponent {
    protected readonly notices = inject(TransferNoticeService);
    private readonly trans = inject(TranslateService);
    private readonly authFlow = inject(AuthFlowHostService);
    private readonly crashReports = inject(CrashReportService);
    private readonly issueReport = inject(IssueReportInputService);

    constructor() {
        // The banner is what reads the link outcome off the URL: it is
        // mounted once per page load, as soon as the overlay is ready, which
        // is exactly when there is somewhere to show it.
        inject(BrobotTransferService).consumeLinkResult();
    }

    protected signIn(): void {
        this.authFlow.openSignIn().catch(this.crashReports.reportRejection('transfer-notice/sign-in'));
    }

    protected contactSupport(): void {
        this.issueReport.open();
    }

    protected dismiss(): void {
        this.notices.dismiss();
        this.notices.dismissLostSosRuns();
    }

    protected place(dungeonId: string): string {
        return suspendedRunPlace(dungeonId, key => this.t(key));
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.trans.instant(key, params) as string;
    }
}
