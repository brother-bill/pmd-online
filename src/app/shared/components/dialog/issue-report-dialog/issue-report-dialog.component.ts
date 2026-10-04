import {
    ChangeDetectionStrategy,
    Component,
    Injector,
    afterNextRender,
    computed,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import type { DialogService } from '../../../../core/services/dialog/dialog.service';
import type { FeedbackOutcome } from '../../../../core/services/crash-report/crash-report.service';
import {
    IssueReportService,
    type IssueReport,
} from '../../../../core/services/issue-report/issue-report.service';
import { BALANCE } from '../../../config/balance.config';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import type { FullViewPanels } from '../../overlays/full-view/full-view-panels';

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
 * Focus is moved by hand only when the control that had it goes away (Send,
 * once the report is sent).
 */
@Component({
    selector: 'app-issue-report-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.issueReport.title')" [title]="t('story.issueReport.title')">
            <div class="content">
                @if (phase() !== 'sent') {
                <label class="field-label" for="issue-report-message">{{ t('story.issueReport.messageLabel') }}</label>
                <textarea
                    id="issue-report-message"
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
                @if (copyState() === 'copied') {
                <p class="status" role="status">{{ t('story.issueReport.copied') }}</p>
                }
                @if (copyState() === 'manual' && reportText()) {
                <div class="fallback">
                    <label for="issue-report-text">{{ t('story.issueReport.fallbackLabel') }}</label>
                    <textarea
                        #fallbackField
                        id="issue-report-text"
                        rows="8"
                        readonly
                        spellcheck="false"
                        [value]="reportText()"></textarea>
                    <button type="button" class="pmd-button select-report" (click)="fallbackField.select()">
                        {{ t('story.issueReport.select') }}
                    </button>
                </div>
                }
            </div>

            <div class="actions" pmdDialogFooter>
                @if (failed()) {
                <button #copyButton type="button" class="pmd-button copy-report" (click)="copyReport()">
                    {{ t('story.issueReport.copy') }}
                </button>
                }
                @if (canSend()) {
                <button
                    type="button"
                    class="pmd-button send-report"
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
                <button #closeButton type="button" class="pmd-button close" (click)="close()">
                    {{ t('story.issueReport.close') }}
                </button>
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
                font-size: 11px;
                opacity: 0.75;
                font-variant-numeric: tabular-nums;
            }

            .what {
                font-size: 11px;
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
        `,
    ],
})
export class IssueReportDialogComponent {
    private readonly trans = inject(TranslationService);
    private readonly reports = inject(IssueReportService);
    private readonly injector = inject(Injector);
    protected readonly dialogRef = inject<DialogRef<FeedbackOutcome>>(DialogRef);

    protected readonly maxChars = BALANCE.issueReportMaxChars;
    protected readonly message = signal('');
    protected readonly phase = signal<Phase>('editing');
    /** The report as it was sent (or tried), so a copy is the same one. */
    protected readonly report = signal<IssueReport | null>(null);
    protected readonly copyState = signal<'idle' | 'copied' | 'manual'>('idle');

    private readonly closeButton = viewChild<ElementRef<HTMLButtonElement>>('closeButton');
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
        this.copyState.set('idle');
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
        if (outcome === 'sent') this.focusAfterRender(this.closeButton);
        else if (outcome === 'unavailable') this.focusAfterRender(this.copyButton);
    }

    /** The clipboard first; a box to select from when it refuses. */
    protected async copyReport(): Promise<void> {
        const report = this.report() ?? (await this.reports.prepare(this.message()));
        this.report.set(report);
        try {
            const clipboard = globalThis.navigator?.clipboard;
            if (!clipboard || typeof clipboard.writeText !== 'function') throw new Error('Clipboard unavailable');
            await clipboard.writeText(this.reports.text(report));
            this.copyState.set('copied');
        } catch {
            this.copyState.set('manual');
        }
    }

    protected close(): void {
        const phase = this.phase();
        this.dialogRef.close(phase === 'editing' || phase === 'sending' ? undefined : phase);
    }

    private focusAfterRender(target: () => ElementRef<HTMLElement> | undefined): void {
        afterNextRender(() => target()?.nativeElement.focus(), { injector: this.injector });
    }
}

/**
 * The one way in: the Options dialog and Party Status both open it. `closed`
 * emits how the send ended, or undefined when the player left without one.
 *
 * Over a full-view surface (the 3D café's pause → Options) it opens as one of
 * that surface's panels, like the Options dialog it came from; a CDK pane
 * there would stack on a surface that is meant to hold none.
 */
export function openIssueReport(
    dialogService: DialogService,
    panels?: FullViewPanels | null,
): Pick<DialogRef<FeedbackOutcome>, 'closed'> {
    if (panels) {
        return panels.open<IssueReportDialogComponent, never, FeedbackOutcome>(IssueReportDialogComponent);
    }
    return dialogService.open<IssueReportDialogComponent, never, FeedbackOutcome>(IssueReportDialogComponent, {
        autoFocus: '#issue-report-message',
        restoreFocus: true,
    });
}
