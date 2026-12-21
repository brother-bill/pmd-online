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
import type { Provider } from '@angular/core';
import { BUG_REPORT_KINDS, BUG_REPORT_LIMITS, type BugReportKind } from '@singularity/pmd-contracts';
import { LibCopyDirective, LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { ISSUE_REPORT_DIALOG } from '../../../../../core/dialogs/issue-report.dialog';
import { provideDialog } from '../../../../../core/services/dialog/dialog-key';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { OnlineUnavailableComponent } from '../../../../../shared/components/online-unavailable/online-unavailable.component';
import { ONLINE_FEATURES } from '../../../../../shared/lib/http/online-features';
import { worstRoute } from '../../../../multiplayer/lib/issue-report';
import {
    BUG_REPORT_GUEST,
    BugReportService,
    type BugReportOutcome,
    type BugReportPreviewField,
    type PreparedBugReport,
} from '../../../services/bug-report/bug-report.service';

/**
 * Where the form stands: being filled in, on its way, or how the last send
 * ended (`BugReportOutcome`). `failed` is a send that threw before it had an
 * outcome (the service never rejects, so this is preparing the report).
 */
type Phase = 'editing' | 'sending' | BugReportOutcome['outcome'] | 'failed';

/** One row of "What gets sent", in the player's language. */
interface PreviewLine {
    readonly field: BugReportPreviewField;
    readonly label: string;
    /** The value as one line; empty when `items` carries it instead. */
    readonly value: string;
    /** The recent errors and handled warnings, one item each. */
    readonly items: readonly string[];
}

/**
 * The preview shows the diagnostics, not the kind and the words: those are
 * the picker and the box right above it.
 */
const SHOWN_FIELDS: ReadonlySet<BugReportPreviewField> = new Set([
    'account',
    'build',
    'screen',
    'run',
    'sync',
    'errors',
    'device',
    'connection',
]);

/** The status line's key for each outcome; editing has none. */
const STATUS_KEYS: Readonly<Record<Exclude<Phase, 'editing' | 'sent'>, string>> = {
    sending: 'story.issueReport.status.sending',
    'report-limit': 'story.issueReport.status.reportLimit',
    'rate-limited': 'story.issueReport.status.rateLimited',
    offline: 'story.issueReport.status.offline',
    'account-changed': 'story.issueReport.status.accountChanged',
    'fallback-sent': 'story.issueReport.status.fallbackSent',
    'fallback-copy': 'story.issueReport.status.fallbackCopy',
    failed: 'story.issueReport.status.failed',
};

/** Outcomes that end the form: the report is with the developers. */
const DONE: ReadonlySet<Phase> = new Set<Phase>(['sent', 'fallback-sent']);

/**
 * "Report a bug" (#6342, doc 51 §6): what kind of report it is, the
 * player's words, exactly what goes with them, the privacy line, and Send.
 * The report is filed with api-time through `BugReportService`, which falls
 * back to the crash tracker's feedback inbox and then to text to copy; this
 * dialog only says how it went. It is the ONE report dialog: Options, Party
 * Status and the report shortcut all open it (`ISSUE_REPORT_DIALOG`).
 *
 * "What gets sent" is `BugReportService.prepare`'s preview, read when the
 * dialog opens and read again at Send (the report filed is the game as it
 * stands at the press, and the rows update to it before it leaves), so the
 * player never sees less than what leaves. `prepare` awaits the party's
 * links for the Connection row, so the rows appear once it answers.
 *
 * The kind picker is three card buttons with `aria-pressed` in a labelled
 * `role="group"`: one of them is always pressed, like a radio group, but a
 * `radiogroup` role needs `radio` children, and these are buttons (owner's
 * ticket: `libGameBtn variant="card"`).
 *
 * All three input worlds: the buttons and the box are native controls, so
 * the keyboard (Tab, Enter and Space, typing) and touch (the OS keyboard)
 * need nothing extra, and `DialogService` walks them on the pad in DOM order
 * (kind, kind, kind, box, Send). The dialog opens on the box, with Bug
 * already pressed: the commonest report is typed straight away, and Up
 * reaches the kinds. A pad cannot type, so the message is
 * optional: Send works with an empty box and carries the diagnostics alone.
 * Closing is the frame's X (and B, and Escape), never a footer button.
 * Focus is moved by hand only when the control that had it goes away or was
 * disabled under it (Send while sending).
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
                @if (!done()) {
                <div class="kinds" role="group" aria-labelledby="issue-report-kind-label">
                    <span id="issue-report-kind-label" class="field-label">{{ t('story.issueReport.kindLabel') }}</span>
                    <div class="kind-row">
                        @for (option of kinds; track option) {
                        <button
                            type="button"
                            libGameBtn
                            variant="card"
                            class="kind"
                            [attr.data-kind]="option"
                            [attr.aria-pressed]="kind() === option"
                            [disabled]="phase() === 'sending'"
                            (click)="kind.set(option)">
                            {{ t(kindKey(option)) }}
                        </button>
                        }
                    </div>
                </div>

                <label class="field-label" for="issue-report-message">{{ t('story.issueReport.messageLabel') }}</label>
                <textarea
                    id="issue-report-message"
                    cdkFocusInitial
                    class="message"
                    rows="5"
                    [attr.maxlength]="maxChars"
                    [readOnly]="phase() === 'sending'"
                    [value]="message()"
                    aria-describedby="issue-report-count"
                    (input)="onInput($event)"></textarea>
                <p id="issue-report-count" class="count">
                    {{ t('story.issueReport.count', { count: message().length, max: maxChars }) }}
                </p>

                @if (preview().length) {
                <section class="preview" aria-labelledby="issue-report-preview-heading">
                    <h3 id="issue-report-preview-heading" class="field-label">{{ t('story.issueReport.previewHeading') }}</h3>
                    <dl>
                        @for (line of preview(); track line.field) {
                        <div class="row" [attr.data-field]="line.field">
                            <dt>{{ line.label }}</dt>
                            <dd>
                                @if (line.items.length) {
                                <ul>
                                    @for (item of line.items; track $index) {
                                    <li>{{ item }}</li>
                                    }
                                </ul>
                                } @else {
                                {{ line.value }}
                                }
                            </dd>
                        </div>
                        }
                    </dl>
                </section>
                }

                <p class="privacy">{{ t('story.issueReport.privacy') }}</p>
                }

                @if (statusText(); as text) {
                <p class="status" [attr.role]="failed() ? 'alert' : 'status'" [attr.data-phase]="phase()">
                    {{ text }}
                </p>
                }
                <!-- Not a live region: libCopy has already announced it. -->
                @if (copier()?.message(); as copyMessage) {
                <p class="status copy-status">{{ copyMessage }}</p>
                }
                @if (manualCopy() && copyText()) {
                <div class="fallback">
                    <label for="issue-report-text">{{ t('story.issueReport.fallbackLabel') }}</label>
                    <textarea
                        #fallbackField
                        id="issue-report-text"
                        rows="8"
                        readonly
                        spellcheck="false"
                        [value]="copyText()"></textarea>
                    <button type="button" libGameBtn variant="secondary" class="select-report" (click)="fallbackField.select()">
                        {{ t('story.issueReport.select') }}
                    </button>
                </div>
                }
                }
            </div>

            <div class="actions" pmdDialogFooter>
                @if (copyText()) {
                <button
                    #copyButton
                    type="button"
                    libGameBtn
                    variant="secondary"
                    class="copy-report"
                    [libCopy]="copyText()"
                    [libCopyMessage]="t('story.issueReport.copied')"
                    [libCopyFailedMessage]="t('story.issueReport.copyFailed')"
                    (copyFailed)="manualCopy.set(true)">
                    {{ t('story.issueReport.copy') }}
                </button>
                }
                @if (online && !done()) {
                <button
                    #sendButton
                    type="button"
                    libGameBtn
                    class="send-report"
                    [disabled]="phase() === 'sending'"
                    (click)="send()">
                    {{ t(sendKey()) }}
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
                width: 460px;
                line-height: 1.35;
            }

            .content {
                display: flex;
                flex-direction: column;
                gap: 6px;
                font-size: 12px;
            }

            .field-label {
                margin: 0;
                font-size: 13px;
                font-weight: normal;
                color: var(--pmd-gold-bright);
            }

            .kinds {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            .kind-row {
                display: grid;
                grid-template-columns: repeat(3, minmax(0, 1fr));
                gap: 6px;
            }

            .kind {
                min-height: 44px;
            }

            textarea {
                box-sizing: border-box;
                width: 100%;
                min-height: 80px;
                max-height: calc(30vh * var(--ui-dialog-zoom-inv));
                resize: vertical;
                color: inherit;
                background: rgba(0, 0, 0, 0.45);
                border: 1px solid rgba(255, 255, 255, 0.5);
                font: inherit;
                line-height: 1.35;
            }

            .count,
            .privacy,
            .status {
                margin: 0;
            }

            .count {
                align-self: flex-end;
                font-size: max(var(--ui-text-floor, 0px), 11px);
                opacity: 0.75;
                font-variant-numeric: tabular-nums;
            }

            .preview {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            dl {
                display: grid;
                grid-template-columns: max-content minmax(0, 1fr);
                gap: 2px 10px;
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), 11px);
            }

            .row {
                display: contents;
            }

            dt {
                opacity: 0.85;
            }

            dd {
                margin: 0;
                overflow-wrap: anywhere;
            }

            dd ul {
                margin: 0;
                padding-left: 1.2em;
            }

            .privacy {
                font-size: max(var(--ui-text-floor, 0px), 11px);
                opacity: 0.9;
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
    private readonly reports = inject(BugReportService);
    /** False in the community build: the dialog says reports are not available. */
    protected readonly online = inject(ONLINE_FEATURES);
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

    protected readonly kinds = BUG_REPORT_KINDS;
    protected readonly maxChars = BUG_REPORT_LIMITS.textMaxChars;
    protected readonly kind = signal<BugReportKind>('bug');
    protected readonly message = signal('');
    protected readonly phase = signal<Phase>('editing');
    /** Api-time's ticket number for a sent report; null when it answered without one. */
    protected readonly ticketId = signal<number | null>(null);
    /** The report the rows show: read at open, and again at each Send. */
    protected readonly prepared = signal<PreparedBugReport | null>(null);
    /** Counts `prepare` calls, so an older one that answers late never replaces a newer report. */
    private prepareSeq = 0;
    /** The report as text, when neither api-time nor the tracker took it. */
    protected readonly copyText = signal('');
    /** The clipboard refused: show the report in a box to select from. */
    protected readonly manualCopy = signal(false);
    /** Copy report, while the copy fallback offers it; it keeps what the last copy did. */
    protected readonly copier = viewChild(LibCopyDirective);

    private readonly copyButton = viewChild<ElementRef<HTMLButtonElement>>('copyButton');
    private readonly sendButton = viewChild<ElementRef<HTMLButtonElement>>('sendButton');

    protected readonly done = computed(() => DONE.has(this.phase()));
    protected readonly failed = computed(() => {
        const phase = this.phase();
        return phase !== 'editing' && phase !== 'sending' && !DONE.has(phase);
    });

    protected readonly sendKey = computed(() => {
        if (this.phase() === 'sending') return 'story.issueReport.sending';
        return this.failed() ? 'story.issueReport.retry' : 'story.issueReport.send';
    });

    protected readonly statusText = computed(() => {
        const phase = this.phase();
        if (phase === 'editing') return null;
        if (phase === 'sent') {
            const ticketId = this.ticketId();
            return ticketId === null
                ? this.t('story.issueReport.status.sentNoTicket')
                : this.t('story.issueReport.status.sent', { ticketId });
        }
        return this.t(STATUS_KEYS[phase]);
    });

    protected readonly preview = computed<readonly PreviewLine[]>(() => {
        const report = this.prepared();
        if (!report) return [];
        return report.preview
            .filter(row => SHOWN_FIELDS.has(row.field))
            .map(row => this.previewLine(report, row.field, row.value));
    });

    constructor() {
        if (this.online) void this.prepareLatest();
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    protected kindKey(kind: BugReportKind): string {
        return `story.issueReport.kind.${kind}`;
    }

    protected onInput(event: Event): void {
        this.message.set((event.target as HTMLTextAreaElement).value.slice(0, this.maxChars));
    }

    protected async send(): Promise<void> {
        if (!this.online || this.done() || this.phase() === 'sending') return;
        this.phase.set('sending');
        this.copier()?.reset();
        this.manualCopy.set(false);
        this.copyText.set('');
        let result: BugReportOutcome | null = null;
        try {
            // Re-read at the press: what is filed is the game as it is now,
            // and the rows show it before it leaves.
            const report = await this.prepareLatest();
            if (report) result = await this.reports.send(report);
        } catch {
            // Not sent, whatever went wrong: say so, and keep Send.
        }
        this.settle(result);
    }

    private settle(result: BugReportOutcome | null): void {
        if (!result) {
            this.phase.set('failed');
            this.refocusSend();
            return;
        }
        if (result.outcome === 'sent') this.ticketId.set(result.ticketId);
        if (result.outcome === 'fallback-copy') this.copyText.set(result.text);
        // The account moved under the preview: show the new one before a resend.
        if (result.outcome === 'account-changed') void this.prepareLatest();
        this.phase.set(result.outcome);

        // Sent leaves no action of its own, so focus goes to the frame's X.
        if (DONE.has(result.outcome)) {
            this.focusAfterRender(() => this.host.querySelector<HTMLElement>('[data-pmd-frame-close]'));
        } else if (result.outcome === 'fallback-copy') {
            this.focusAfterRender(() => this.copyButton()?.nativeElement);
        } else {
            this.refocusSend();
        }
    }

    /** Send was disabled while sending, which dropped focus: put it back. */
    private refocusSend(): void {
        this.focusAfterRender(() => {
            const active = this.host.ownerDocument.activeElement;
            return active && active !== this.host.ownerDocument.body && this.host.contains(active)
                ? null
                : this.sendButton()?.nativeElement;
        });
    }

    /**
     * Prepares the report and shows its rows, unless a newer `prepare` began
     * meanwhile. Answers the report, which a Send files as it is shown, or
     * null when preparing it threw: then nothing is sent, and the rows from
     * before stay.
     */
    private async prepareLatest(): Promise<PreparedBugReport | null> {
        const seq = ++this.prepareSeq;
        let report: PreparedBugReport;
        try {
            report = await this.reports.prepare(this.kind(), this.message());
        } catch {
            return null;
        }
        if (seq === this.prepareSeq) this.prepared.set(report);
        return report;
    }

    private previewLine(report: PreparedBugReport, field: BugReportPreviewField, raw: string): PreviewLine {
        const { diagnostics } = report.request;
        const line = (value: string, items: readonly string[] = []): PreviewLine => ({
            field,
            label: this.t(`story.issueReport.preview.${field}`),
            value,
            items,
        });
        switch (field) {
            case 'account':
                return line(raw === BUG_REPORT_GUEST
                    ? this.t('story.issueReport.preview.guest')
                    : this.t('story.issueReport.preview.accountId', { id: raw }));
            case 'build': {
                const { version, revision } = diagnostics.build;
                return line(revision === null ? version : `${version} (${revision})`);
            }
            case 'screen':
                return line(`${diagnostics.screen.scene} · ${diagnostics.screen.location}`);
            case 'run': {
                const run = diagnostics.run;
                if (!run) return line(this.t('story.issueReport.preview.noRun'));
                return line(this.t('story.issueReport.preview.runValue', {
                    dungeon: run.dungeonId,
                    floor: run.floor,
                    items: run.itemsCarried,
                    party: this.t(run.inParty ? 'story.issueReport.preview.party' : 'story.issueReport.preview.solo'),
                    run: run.runId,
                }));
            }
            case 'sync': {
                const { lastUploadAt, pendingLocalChanges } = diagnostics.sync;
                return line(this.t('story.issueReport.preview.syncValue', {
                    last: lastUploadAt ?? this.t('story.issueReport.preview.never'),
                    pending: this.yesNo(pendingLocalChanges),
                }));
            }
            case 'errors':
                return diagnostics.errors.length
                    ? line('', diagnostics.errors.map(error => `${error.where}: ${error.message}`))
                    : line(this.t('story.issueReport.preview.noErrors'));
            case 'device': {
                const device = diagnostics.device;
                return line(this.t('story.issueReport.preview.deviceValue', {
                    browser: device.browser,
                    os: device.os,
                    form: this.t(`story.issueReport.formFactor.${device.formFactor}`),
                    w: device.viewport.w,
                    h: device.viewport.h,
                    dpr: device.dpr,
                    touch: this.yesNo(device.touch),
                    language: device.language,
                }));
            }
            case 'connection': {
                const connection = diagnostics.connection ?? null;
                if (!connection) return line(this.t('story.issueReport.preview.noConnection'));
                return line(this.t('story.issueReport.preview.connectionValue', {
                    size: connection.party.size,
                    route: this.t(`story.issueReport.route.${worstRoute(connection)}`),
                    attempts: connection.attempts.length,
                }));
            }
            default:
                return line(raw);
        }
    }

    private yesNo(value: boolean): string {
        return this.t(value ? 'story.issueReport.preview.yes' : 'story.issueReport.preview.no');
    }

    private focusAfterRender(target: () => HTMLElement | null | undefined): void {
        afterNextRender(() => target()?.focus(), { injector: this.injector });
    }
}

/** `ISSUE_REPORT_DIALOG` is this component. Provided once, in `app.config.ts`. */
export function provideIssueReportDialog(): Provider {
    return provideDialog(IssueReportDialogComponent);
}
