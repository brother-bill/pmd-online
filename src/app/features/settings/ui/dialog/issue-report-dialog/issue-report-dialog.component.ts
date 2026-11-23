import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    Injector,
    afterNextRender,
    computed,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import type { FeedbackOutcome } from '../../../../../core/services/crash-report/crash-report.service';
import {
    IssueReportService,
    type IssueReport,
} from '../../../services/issue-report/issue-report.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { LibCopyDirective, LibGameButtonDirective } from '@singularity/ngx-ui';
import { ISSUE_REPORT_DIALOG } from '../../../../../core/dialogs/issue-report.dialog';
import { provideDialog } from '../../../../../core/services/dialog/dialog-key';
import type { Provider } from '@angular/core';
import { OnlineUnavailableComponent } from '../../../../../shared/components/online-unavailable/online-unavailable.component';
import { ONLINE_FEATURES } from '../../../../../shared/lib/http/online-features';

type Phase = 'editing' | 'sending' | FeedbackOutcome;

/**
 * "Experiencing issues? Send a report" (doc 51 §6): a message box, a line
 * saying exactly what goes with it, and Send. The report goes to Sentry User
 * Feedback through `IssueReportService`; this dialog only says how it went.
 *
 * It never says "sent" unless Sentry answered the upload. A blocked tracker
 * or a build without one says so and offers the same report as text to copy
 * — the clipboard first, then a read-only box to select from, like Party
 * Status's connection report.
 *
 * All three input worlds: the box and buttons are native controls, so the
 * keyboard (Tab, typing) and touch (the OS keyboard) need nothing extra, and
 * `DialogService` walks them on the pad. A pad cannot type, so the message is
 * optional — Send works with an empty box and carries the log alone.
 * Closing is the frame's X (and B, and Escape), never a footer button.
 * Focus is moved by hand only when the control that had it goes away (Send,
 * once the report is sent).
 */
@Component({
    selector: 'app-issue-report-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibCopyDirective, LibGameButtonDirective, OnlineUnavailableComponent, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.issueReport.title')" [title]="t('story.issueReport.title')">
            <div class="content">
                <!-- The community build sends reports nowhere: no server, no
                     tracker. Say so, and offer nothing to send. -->
                @if (!online) {
                <app-online-unavailable class="status" />
                } @else {
                @if (phase() !== 'sent') {
                <label class="field-label" for="issue-report-message">{{ t('story.issueReport.messageLabel') }}</label>
                <textarea
                    id="issue-report-message"
                    cdkFocusInitial
                    class="message"
                    rows="6"
                    [attr.maxlength]="maxChars"
                    [readOnly]="phase() === 'sending'"
                    [value]="message()"
                    aria-describedby="issue-report-count issue-report-what"
                    (input)="onInput($event)"></textarea>
                <p id="issue-report-count" class="count">
                    {{ t('story.issueReport.count', { count: message().length, max: maxChars }) }}
                </p>
                <p id="issue-report-what" class="what">{{ t('story.issueReport.whatIsSent') }}</p>
                }

                @if (statusKey(); as key) {
                <p class="status" [attr.role]="failed() ? 'alert' : 'status'" [attr.data-phase]="phase()">
                    {{ t(key) }}
                </p>
                }
                <!-- Not a live region: libCopy has already announced it. -->
                @if (copier()?.message(); as copyMessage) {
                <p class="status copy-status">{{ copyMessage }}</p>
                }
                @if (manualCopy() && reportText()) {
                <div class="fallback">
                    <label for="issue-report-text">{{ t('story.issueReport.fallbackLabel') }}</label>
                    <textarea
                        #fallbackField
                        id="issue-report-text"
                        rows="8"
                        readonly
                        spellcheck="false"
                        [value]="reportText()"></textarea>
                    <button type="button" libGameBtn variant="secondary" class="select-report" (click)="fallbackField.select()">
                        {{ t('story.issueReport.select') }}
                    </button>
                </div>
                }
                }
            </div>

            <div class="actions" pmdDialogFooter>
                <!-- No report text means prepare() failed: nothing to copy. -->
                @if (failed() && reportText()) {
                <button
                    #copyButton
                    type="button"
                    libGameBtn
                    variant="secondary"
                    class="copy-report"
                    [libCopy]="reportText()"
                    [libCopyMessage]="t('story.issueReport.copied')"
                    [libCopyFailedMessage]="t('story.issueReport.copyFailed')"
                    (copyFailed)="manualCopy.set(true)">
                    {{ t('story.issueReport.copy') }}
                </button>
                }
                @if (online && canSend()) {
                <button
                    type="button"
                    libGameBtn variant="secondary" class="send-report"
                    [disabled]="phase() === 'sending'"
                    (click)="send()">
                    {{
                        t(
                            phase() === 'sending'
                                ? 'story.issueReport.sending'
                                : phase() === 'blocked'
                                  ? 'story.issueReport.retry'
                                  : 'story.issueReport.send'
                        )
                    }}
                </button>
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Screen space (a CDK pane): real px, and an explicit
               line-height (CLAUDE.md, "Line boxes in screen space"). */
            app-pmd-dialog-frame {
                width: 440px;
                line-height: 1.35;
            }

            .content {
                display: flex;
                flex-direction: column;
                gap: 6px;
                font-size: 12px;
            }

            .field-label {
                font-size: 13px;
                color: var(--pmd-gold-bright);
            }

            textarea {
                box-sizing: border-box;
                width: 100%;
                min-height: 96px;
                max-height: calc(30vh * var(--ui-dialog-zoom-inv));
                resize: vertical;
                color: inherit;
                background: rgba(0, 0, 0, 0.45);
                border: 1px solid rgba(255, 255, 255, 0.5);
                font: inherit;
                line-height: 1.35;
            }

            .count,
            .what,
            .status {
                margin: 0;
            }

            .count {
                align-self: flex-end;
                font-size: max(var(--ui-text-floor, 0px), 11px);
                opacity: 0.75;
                font-variant-numeric: tabular-nums;
            }

            .what {
                font-size: max(var(--ui-text-floor, 0px), 11px);
                opacity: 0.85;
            }

            .fallback {
                display: flex;
                flex-direction: column;
                gap: 6px;
            }

            .actions {
                display: flex;
                flex-wrap: wrap;
                justify-content: flex-end;
                gap: 8px;
                margin-top: 8px;
            }

            /* Sent: nothing left to do but close, and that is the X's. */
            .actions:empty {
                display: none;
            }
        `,
    ],
})
export class IssueReportDialogComponent {
    static readonly dialogKey = ISSUE_REPORT_DIALOG;

    private readonly trans = inject(TranslationService);
    private readonly reports = inject(IssueReportService);
    /** False in the community build: the dialog says reports are not available. */
    protected readonly online = inject(ONLINE_FEATURES);
    private readonly injector = inject(Injector);

    protected readonly maxChars = BALANCE.issueReportMaxChars;
    protected readonly message = signal('');
    protected readonly phase = signal<Phase>('editing');
    /** The report as it was sent (or tried), so a copy is the same one. */
    protected readonly report = signal<IssueReport | null>(null);
    /** The clipboard refused: show the report in a box to select from. */
    protected readonly manualCopy = signal(false);
    /** Copy report, while a failed send offers it; it keeps what the last copy did. */
    protected readonly copier = viewChild(LibCopyDirective);

    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly copyButton = viewChild<ElementRef<HTMLButtonElement>>('copyButton');

    protected readonly failed = computed(() => this.phase() === 'blocked' || this.phase() === 'unavailable');
    /** A build that cannot send never will; a blocked send may get through on a retry. */
    protected readonly canSend = computed(() => this.phase() !== 'sent' && this.phase() !== 'unavailable');
    protected readonly reportText = computed(() => {
        const report = this.report();
        return report ? this.reports.text(report) : '';
    });

    protected readonly statusKey = computed(() => {
        switch (this.phase()) {
            case 'sending':
                return 'story.issueReport.status.sending';
            case 'sent':
                return 'story.issueReport.status.sent';
            case 'blocked':
                return 'story.issueReport.status.blocked';
            case 'unavailable':
                return 'story.issueReport.status.unavailable';
            default:
                return null;
        }
    });

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    protected onInput(event: Event): void {
        this.message.set((event.target as HTMLTextAreaElement).value.slice(0, this.maxChars));
    }

    protected async send(): Promise<void> {
        if (!this.canSend() || this.phase() === 'sending') return;
        this.phase.set('sending');
        this.copier()?.reset();
        this.manualCopy.set(false);
        let outcome: FeedbackOutcome = 'blocked';
        try {
            const report = await this.reports.prepare(this.message());
            this.report.set(report);
            outcome = await this.reports.send(report);
        } catch {
            // Not sent, whatever went wrong: say so, and keep the copy on offer.
        }
        this.phase.set(outcome);
        // Send is gone in both of these; hand focus to what took its place.
        // Sent leaves no action of its own, so focus goes to the frame's X.
        if (outcome === 'sent') this.focusAfterRender(() => this.host.querySelector<HTMLElement>('[data-pmd-frame-close]'));
        else if (outcome === 'unavailable') this.focusAfterRender(() => this.copyButton()?.nativeElement);
    }

    private focusAfterRender(target: () => HTMLElement | null | undefined): void {
        afterNextRender(() => target()?.focus(), { injector: this.injector });
    }
}

/** `ISSUE_REPORT_DIALOG` is this component. Provided once, in `app.config.ts`. */
export function provideIssueReportDialog(): Provider {
    return provideDialog(IssueReportDialogComponent);
}
