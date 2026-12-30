import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { NgTemplateOutlet } from '@angular/common';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective, LibIconComponent, LibInfoTipComponent } from '@singularity/ngx-ui';
import type { SeededRunMode } from '@singularity/pmd-contracts';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdScrollShellComponent } from '../../../../../shared/components/scrollbar/pmd-scroll-shell.component';
import {
    SEEDED_FRIENDS_BOARD_KEYS,
    SEEDED_PUBLIC_BOARD_KEYS,
    seededBoardLines,
    seededBoardRunLine,
    seededBoardTeamLine,
    seededPublicBoardLine,
    seededPublicBoardLines,
    type SeededBoardLine,
    type SeededPublicBoardLine,
} from '../../../lib/seeded-board';
import { seededKeyFor, seededNewFloorsKey } from '../../../lib/seeded-entry';
import { SeededAttemptsService, type SeededReportOutcome } from '../../../services/seeded-attempts.service';

/** Which board opens first. */
export interface SeededBoardData {
    readonly mode: SeededRunMode;
}

/** Whose results the dialog shows: the friends board, or the public one (doc 87 §5.3, SR-7 and SR-8). */
export type SeededBoardScope = 'friends' | 'public';

/** Where the board stands: asking, the rows, or why there are none to show. */
type BoardState =
    | { readonly kind: 'loading' }
    | { readonly kind: 'board'; readonly lines: readonly SeededBoardLine[]; readonly restarted: boolean }
    | {
          readonly kind: 'public';
          readonly lines: readonly SeededPublicBoardLine[];
          /** The caller's own row when it ranks below `lines`. */
          readonly own: SeededPublicBoardLine | null;
          /** How many top rows the review hold covers. */
          readonly heldRows: number;
          /** The daily: the server's verdict on the player's own team, in words (`seededBoardTeamLine`). */
          readonly teamLine: string;
          /** The day or week started again on new floors, so the board did too (doc 87 §12). */
          readonly restarted: boolean;
      }
    | { readonly kind: 'signed-out' }
    | { readonly kind: 'unavailable' };

/** Each report outcome's line (`SeededReportOutcome`). */
const REPORT_OUTCOME_KEYS: Readonly<Record<SeededReportOutcome, string>> = {
    sent: 'dungeon.seeded.board.report.outcome.sent',
    'entry-unknown': 'dungeon.seeded.board.report.outcome.entry_unknown',
    'self-report': 'dungeon.seeded.board.report.outcome.self_report',
    'already-reported': 'dungeon.seeded.board.report.outcome.already_reported',
    'report-limit': 'dungeon.seeded.board.report.outcome.report_limit',
    'rate-limited': 'dungeon.seeded.board.report.outcome.rate_limited',
    'signed-out': 'dungeon.seeded.board.report.outcome.signed_out',
    offline: 'dungeon.seeded.board.report.outcome.offline',
    unavailable: 'dungeon.seeded.board.report.outcome.unavailable',
};

/** Outcomes after which this row's Report is spent: filed, or filed before. */
const REPORT_DONE: ReadonlySet<SeededReportOutcome> = new Set(['sent', 'already-reported']);
/** Outcomes that shut the form: sending again cannot change them. */
const REPORT_FINAL: ReadonlySet<SeededReportOutcome> = new Set(['sent', 'already-reported', 'entry-unknown', 'self-report']);

/** The note's bound, the route's own (`SEEDED_REPORT_LIMITS.noteMaxChars`); held equal by the dialog's spec. */
export const SEEDED_REPORT_NOTE_MAX = 500;

/**
 * The seeded runs' friends board (doc 87 §5.2, §7 Q7, ticket SR-5): the
 * player's and their friends' ended attempts at today's Daily Descent or
 * this week's Weekly Trial, ranked by depth and then by the time the
 * server measured. Friends only: api-time builds it from the friends list
 * it keeps, and nobody else's attempt is on it.
 *
 * The two boards are two `libGameBtn`s with `aria-pressed`, so keyboard, pad
 * and touch switch them alike, and the rows are a plain table (a reading,
 * not a choice) in the shared scroll shell. The caller's own row says
 * "(you)" in words, not by color alone. A board that cannot be read says so
 * with Try again; a guest is told that a board needs an account.
 *
 * Before reading, it sends any end the save still owes the server
 * (`sendPendingEnds`), so an attempt that ended offline is on the board it
 * opens.
 *
 * **The weekly ranks rewarded attempts only** (doc 87 §10.5), and a Seal
 * column says which seal each one reached, on both boards: "Seal II" or "No
 * seal" in words, with an icon beside them, never a color. The column is
 * there when the server sent seals, so the daily has none.
 *
 * **A day or week that started again on new floors** (doc 87 §12) ranks the
 * attempts since, and an icon beside the title says so (`lib-info-tip`), on
 * both boards.
 *
 * ## The public board (doc 87 §5.3, SR-7)
 *
 * Both runs also have a public board: every account's attempt. A
 * second pair of buttons (Friends / Everyone, again `aria-pressed`) picks
 * it. A guest reads the public board too, and opens on it; the friends
 * board still tells them it needs an account.
 *
 * **The daily lists held teams only** (§5.3.1, SR-8). The server leaves the
 * others out, judging each team again at every read, so the dialog shows
 * the rows of its latest read and keeps none from an earlier one. Nobody
 * else's verdict is ever sent; the player's own is said in a line above
 * the table: on the board, not on it and why, or no longer on it.
 *
 * The public table adds a Review column: the top `heldRows` rows say
 * "Pending review" in words until a moderator has checked the attempt, a
 * checked one says "Reviewed", and a line above the table explains the
 * hold. A signed-in caller ranked below the rows gets their own row after
 * them, under its own heading in a separate row group.
 *
 * **Report.** A signed-in player gets a Report button on every row but
 * their own (a guest gets none: there is no account to report from). It
 * opens a small form below the table, as the player card's Report player
 * opens its picker in place: the button is a toggle (`aria-expanded`), the
 * form names the row, takes an optional note (bounded to the route's
 * `noteMaxChars`, with its count) and has Send report and Cancel. The
 * outcome is said in the status line under it, each refusal in its own
 * words. Once a report is filed (or was filed before), the form shuts,
 * focus goes back to the row's button, and the button reads Reported
 * (`aria-disabled`, still focusable) for the rest of this dialog.
 */
@Component({
    selector: 'app-seeded-board-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, LibIconComponent, LibInfoTipComponent, NgTemplateOutlet, PmdDialogFrameComponent, PmdDialogScrollDirective, PmdScrollShellComponent],
    template: `
        <app-pmd-dialog-frame [label]="title()" scroll="child">
            <div class="head" pmdDialogHeader>
                <h2 class="title">{{ title() }}</h2>
                @if (newFloors(); as floors) {
                <lib-info-tip position="below" data-testid="seeded-board-new-floors" [label]="floors.label">{{ floors.text }}</lib-info-tip>
                }
            </div>
            <div class="modes" role="group" [attr.aria-label]="t('dungeon.seeded.board.modes_label')">
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    data-testid="seeded-board-daily"
                    [attr.aria-pressed]="mode() === 'daily'"
                    [attr.cdkFocusInitial]="data.mode === 'daily' ? '' : null"
                    (click)="show('daily')"
                >
                    {{ t('dungeon.seeded.name.daily') }}
                </button>
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    data-testid="seeded-board-weekly"
                    [attr.aria-pressed]="mode() === 'weekly'"
                    [attr.cdkFocusInitial]="data.mode === 'weekly' ? '' : null"
                    (click)="show('weekly')"
                >
                    {{ t('dungeon.seeded.name.weekly') }}
                </button>
            </div>
            <div class="modes" role="group" [attr.aria-label]="t('dungeon.seeded.board.scope_label')">
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    data-testid="seeded-board-friends"
                    [attr.aria-pressed]="scope() === 'friends'"
                    (click)="showScope('friends')"
                >
                    {{ t('dungeon.seeded.board.scope.friends') }}
                </button>
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    data-testid="seeded-board-public"
                    [attr.aria-pressed]="scope() === 'public'"
                    (click)="showScope('public')"
                >
                    {{ t('dungeon.seeded.board.scope.public') }}
                </button>
            </div>
            <p class="run" data-testid="seeded-board-run">{{ runLine() }}</p>
            <p class="about" data-testid="seeded-board-about">{{ aboutLine() }}</p>
            @if (holdLine(); as hold) {
            <p class="about" data-testid="seeded-board-hold">{{ hold }}</p>
            }
            @if (publicBoard()?.teamLine; as team) {
            <p class="about" data-testid="seeded-board-team">{{ team }}</p>
            }
            <p class="state" role="status" data-testid="seeded-board-state">{{ stateLine() }}</p>
            @if (publicBoard(); as board) {
            @if (board.lines.length > 0 || board.own) {
            <app-pmd-scroll-shell fill>
                <div class="rows" appPmdDialogScroll>
                    <table class="board" data-testid="seeded-board-public-table">
                        <caption class="sr-only">{{ runLine() }}</caption>
                        <thead>
                            <tr>
                                <th scope="col">{{ t('dungeon.seeded.board.col.rank') }}</th>
                                <th scope="col">{{ t('dungeon.seeded.board.col.player') }}</th>
                                <th scope="col">{{ t('dungeon.seeded.board.col.floor') }}</th>
                                <th scope="col">{{ t('dungeon.seeded.board.col.time') }}</th>
                                <th scope="col">{{ t('dungeon.seeded.board.col.end') }}</th>
                                @if (sealed()) {
                                <th scope="col">{{ t('dungeon.seeded.board.col.seal') }}</th>
                                }
                                <th scope="col">{{ t('dungeon.seeded.board.col.review') }}</th>
                                @if (reportOffered) {
                                <th scope="col"><span class="sr-only">{{ t('dungeon.seeded.board.col.report') }}</span></th>
                                }
                            </tr>
                        </thead>
                        <tbody>
                            @for (line of board.lines; track line.id) {
                            <ng-container *ngTemplateOutlet="publicRow; context: { $implicit: line }" />
                            }
                        </tbody>
                        @if (board.own; as own) {
                        <tbody class="own" data-testid="seeded-board-own">
                            <tr>
                                <th scope="rowgroup" class="own-heading" [attr.colspan]="6 + (sealed() ? 1 : 0) + (reportOffered ? 1 : 0)">
                                    {{ t(publicKeys().own) }}
                                </th>
                            </tr>
                            <ng-container *ngTemplateOutlet="publicRow; context: { $implicit: own }" />
                        </tbody>
                        }
                    </table>
                </div>
            </app-pmd-scroll-shell>
            }
            @if (reportingLine(); as target) {
            <section class="report" [id]="reportFormId" data-testid="seeded-board-report-form" [attr.aria-labelledby]="reportFormId + '-title'">
                <h3 class="report-title" [id]="reportFormId + '-title'">
                    {{ t('dungeon.seeded.board.report.title', { name: target.alias }) }}
                </h3>
                <p class="report-hint">{{ t('dungeon.seeded.board.report.hint', { name: target.alias }) }}</p>
                <label class="report-label" [for]="reportFormId + '-note'">{{ t('dungeon.seeded.board.report.note_label') }}</label>
                <textarea
                    class="report-note"
                    data-testid="seeded-board-report-note"
                    rows="3"
                    [id]="reportFormId + '-note'"
                    [attr.maxlength]="noteMax"
                    [readOnly]="sending()"
                    [value]="note()"
                    [attr.aria-describedby]="reportFormId + '-count'"
                    (input)="onNote($event)"
                ></textarea>
                <p class="report-count" [id]="reportFormId + '-count'">
                    {{ t('dungeon.seeded.board.report.count', { count: note().length, max: noteMax }) }}
                </p>
                <div class="report-actions">
                    <button
                        type="button"
                        libGameBtn
                        data-testid="seeded-board-report-send"
                        [attr.aria-disabled]="sending() ? 'true' : null"
                        (click)="sendReport()"
                    >
                        {{ sending() ? t('dungeon.seeded.board.report.sending') : t('dungeon.seeded.board.report.send') }}
                    </button>
                    <button type="button" libGameBtn variant="secondary" data-testid="seeded-board-report-cancel" (click)="cancelReport()">
                        {{ t('dungeon.seeded.board.report.cancel') }}
                    </button>
                </div>
            </section>
            }
            }
            <p class="report-status" role="status" data-testid="seeded-board-report-status">{{ notice() }}</p>
            <ng-template #publicRow let-line>
                <tr [class.you]="line.you" [attr.data-board-you]="line.you ? '' : null" [attr.data-entry]="line.id">
                    <td>{{ line.rank }}</td>
                    <th scope="row">{{ line.name }}</th>
                    <td>{{ line.floor }}</td>
                    <td>{{ line.time }}</td>
                    <td>{{ line.end }}</td>
                    @if (sealed()) {
                    <td><ng-container *ngTemplateOutlet="sealCell; context: { $implicit: line.seal }" /></td>
                    }
                    <td [attr.data-review]="line.review">{{ line.reviewText }}</td>
                    @if (reportOffered) {
                    <td>
                        @if (!line.you) {
                        <button
                            type="button"
                            libGameBtn
                            variant="secondary"
                            class="report-toggle"
                            [id]="reportButtonId(line.id)"
                            [attr.data-testid]="'seeded-board-report-' + line.id"
                            [attr.aria-expanded]="isReported(line.id) ? null : reporting() === line.id"
                            [attr.aria-controls]="reporting() === line.id ? reportFormId : null"
                            [attr.aria-disabled]="isReported(line.id) ? 'true' : null"
                            [attr.aria-label]="
                                isReported(line.id)
                                    ? t('dungeon.seeded.board.report.reported_label', { name: line.alias })
                                    : t('dungeon.seeded.board.report.row_label', { name: line.alias })
                            "
                            (click)="toggleReport(line)"
                        >
                            {{ isReported(line.id) ? t('dungeon.seeded.board.report.reported') : t('dungeon.seeded.board.report.open') }}
                        </button>
                        }
                    </td>
                    }
                </tr>
            </ng-template>
            <ng-template #sealCell let-seal>
                @if (seal) {
                <span class="seal" data-testid="seeded-board-seal"><lib-icon class="seal-icon" [name]="seal.icon" />{{ seal.text }}</span>
                }
            </ng-template>
            @if (lines().length > 0) {
            <app-pmd-scroll-shell fill>
                <div class="rows" appPmdDialogScroll>
                    <table class="board" data-testid="seeded-board-table">
                        <caption class="sr-only">{{ runLine() }}</caption>
                        <thead>
                            <tr>
                                <th scope="col">{{ t('dungeon.seeded.board.col.rank') }}</th>
                                <th scope="col">{{ t('dungeon.seeded.board.col.player') }}</th>
                                <th scope="col">{{ t('dungeon.seeded.board.col.floor') }}</th>
                                <th scope="col">{{ t('dungeon.seeded.board.col.time') }}</th>
                                <th scope="col">{{ t('dungeon.seeded.board.col.end') }}</th>
                                @if (sealed()) {
                                <th scope="col">{{ t('dungeon.seeded.board.col.seal') }}</th>
                                }
                            </tr>
                        </thead>
                        <tbody>
                            @for (line of lines(); track line.id) {
                            <tr [class.you]="line.you" [attr.data-board-you]="line.you ? '' : null">
                                <td>{{ line.rank }}</td>
                                <th scope="row">{{ line.name }}</th>
                                <td>{{ line.floor }}</td>
                                <td>{{ line.time }}</td>
                                <td>{{ line.end }}</td>
                                @if (sealed()) {
                                <td><ng-container *ngTemplateOutlet="sealCell; context: { $implicit: line.seal }" /></td>
                                }
                            </tr>
                            }
                        </tbody>
                    </table>
                </div>
            </app-pmd-scroll-shell>
            }
            <div class="actions" pmdDialogFooter>
                @if (state().kind === 'unavailable') {
                <button type="button" libGameBtn variant="secondary" data-testid="seeded-board-retry" (click)="load()">
                    {{ t('dungeon.seeded.board.retry') }}
                </button>
                }
                <button type="button" libGameBtn variant="secondary" data-testid="seeded-board-close" (click)="close()">
                    {{ t('dungeon.seeded.result.close') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 600px;
            }

            .head {
                display: flex;
                align-items: center;
                gap: var(--ui-space-2);
            }

            .title {
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .modes,
            .actions {
                display: flex;
                gap: var(--ui-space-4);
            }

            .modes {
                margin: 0 0 calc(8px * var(--ui-chrome, 1));
            }

            .actions {
                justify-content: flex-end;
            }

            .run,
            .about,
            .state {
                margin: 0 0 calc(6px * var(--ui-chrome, 1));
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .run {
                color: var(--pmd-gold-bright, #ffd86b);
            }

            .state:empty {
                display: none;
            }

            .rows {
                max-height: 320px;
                overflow-y: auto;
            }

            .board {
                width: 100%;
                border-collapse: collapse;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .board th,
            .board td {
                padding: 4px 6px;
                text-align: start;
            }

            .board thead th {
                color: rgba(255, 255, 255, 0.8);
                border-bottom: 1px solid rgba(255, 255, 255, 0.35);
            }

            .board tbody th {
                font-weight: normal;
            }

            /* One line, the icon in the words' own color. */
            .seal {
                display: inline-flex;
                align-items: center;
                gap: 4px;
                vertical-align: middle;
                white-space: nowrap;
            }

            .seal-icon {
                font-size: 1.1em;
            }

            .board .own-heading {
                padding-top: 10px;
                border-top: 1px solid rgba(255, 255, 255, 0.35);
                font-weight: bold;
            }

            .board .report-toggle {
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .report {
                margin: calc(8px * var(--ui-chrome, 1)) 0 0;
                padding: 8px 10px;
                border: 2px solid rgba(255, 255, 255, 0.5);
                border-radius: 4px;
            }

            .report-title {
                margin: 0 0 4px;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .report-hint,
            .report-label,
            .report-count,
            .report-status {
                display: block;
                margin: 0 0 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .report-note {
                box-sizing: border-box;
                width: 100%;
                resize: none;
                padding: 8px 10px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.4;
                color: #fff;
                background: rgba(0, 0, 0, 0.45);
                /* White at 0.5 against the frame's navy and this fill, as the
                   result screen's share field (WCAG 1.4.11). */
                border: 2px solid rgba(255, 255, 255, 0.5);
                border-radius: 4px;
            }

            .report-actions {
                display: flex;
                gap: var(--ui-space-4);
                justify-content: flex-end;
            }

            .report-status {
                margin-top: calc(6px * var(--ui-chrome, 1));
            }

            .report-status:empty {
                margin: 0;
            }

            /* The caller's row: bold as well as its "(you)", never color alone. */
            .board tr.you th,
            .board tr.you td {
                font-weight: bold;
                color: var(--pmd-gold-bright, #ffd86b);
            }
        `,
    ],
})
export class SeededBoardDialogComponent {
    /** A server feature: a build with no server opens its notice instead (`online-only.ts`). */
    static readonly onlineOnly = { titleKey: 'dungeon.seeded.board.title' } as const;

    private readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly data = inject<SeededBoardData>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);
    private readonly clock = inject(ServerClock);
    private readonly attempts = inject(SeededAttemptsService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);

    /** Report is offered to a signed-in player in a build with a server; read once, as the dialog opens. */
    protected readonly reportOffered = this.attempts.reportOffered();
    protected readonly noteMax = SEEDED_REPORT_NOTE_MAX;
    private static instances = 0;
    protected readonly reportFormId = `pmd-seeded-board-report-${++SeededBoardDialogComponent.instances}`;

    protected readonly mode = signal<SeededRunMode>(this.data.mode);
    /**
     * Friends or Everyone, for either run. A guest opens on Everyone: the
     * friends board needs an account, the public one does not.
     */
    protected readonly scope = signal<SeededBoardScope>(this.reportOffered ? 'friends' : 'public');
    /** The public board's words for the run on show. */
    protected readonly publicKeys = computed(() => SEEDED_PUBLIC_BOARD_KEYS[this.mode()]);
    protected readonly title = computed(() =>
        this.t(this.scope() === 'public' ? 'dungeon.seeded.board.public.title' : 'dungeon.seeded.board.title'),
    );
    protected readonly state = signal<BoardState>({ kind: 'loading' });

    // ── Report (public board) ──
    /** The row whose report form is open, by `entryId`. */
    protected readonly reporting = signal<number | null>(null);
    protected readonly note = signal('');
    protected readonly sending = signal(false);
    /** Rows reported (or found already reported) in this dialog. */
    private readonly reported = signal<ReadonlySet<number>>(new Set());
    /** The status line under the board: the last report's outcome. */
    protected readonly notice = signal('');
    /** The day or week the board is read for, fixed when it is read. */
    private readonly key = signal(seededKeyFor(this.data.mode, this.clock));
    /** Each read's number: an answer to a superseded read is dropped. */
    private reads = 0;

    protected readonly runLine = computed(() => seededBoardRunLine((key, params) => this.t(key, params), this.mode(), this.key()));
    protected readonly lines = computed(() => {
        const state = this.state();
        return state.kind === 'board' ? state.lines : [];
    });
    protected readonly publicBoard = computed(() => {
        const state = this.state();
        return state.kind === 'public' ? state : null;
    });
    protected readonly aboutLine = computed(() =>
        this.t(this.scope() === 'public' ? this.publicKeys().about : SEEDED_FRIENDS_BOARD_KEYS[this.mode()].about),
    );
    /** The board on show carries seals (doc 87 §10.5): the column is there. */
    protected readonly sealed = computed(() => {
        const board = this.publicBoard();
        const rows = board ? [...board.lines, ...(board.own ? [board.own] : [])] : this.lines();
        return rows.some(line => line.seal !== null);
    });
    /** The review hold in words, once a public board says how many rows it covers. */
    protected readonly holdLine = computed(() => {
        const board = this.publicBoard();
        return board && board.heldRows > 0 ? this.t('dungeon.seeded.board.public.hold', { count: board.heldRows }) : '';
    });
    /** The header's new-floors icon, once a board says its run's floors changed (doc 87 §12): the button's name and its tooltip. */
    protected readonly newFloors = computed(() => {
        const state = this.state();
        if ((state.kind !== 'board' && state.kind !== 'public') || !state.restarted) return null;
        const mode = this.mode();
        const name = this.t(mode === 'weekly' ? 'dungeon.seeded.name.weekly' : 'dungeon.seeded.name.daily');
        return { label: this.t('packRooms.about', { name }), text: this.t(seededNewFloorsKey(mode)) };
    });
    protected readonly stateLine = computed(() => {
        const state = this.state();
        if (state.kind === 'loading') return this.t('dungeon.seeded.board.loading');
        if (state.kind === 'signed-out') return this.t('dungeon.seeded.board.signed_out');
        if (state.kind === 'unavailable') return this.t('dungeon.seeded.board.unavailable');
        if (state.kind === 'public') {
            return state.lines.length === 0 && !state.own ? this.t(this.publicKeys().empty) : '';
        }
        return state.lines.length === 0 ? this.t(SEEDED_FRIENDS_BOARD_KEYS[this.mode()].empty) : '';
    });
    /** The row the report form is open on. */
    protected readonly reportingLine = computed(() => {
        const id = this.reporting();
        const board = this.publicBoard();
        if (id === null || !board) return null;
        return board.lines.find(line => line.id === id) ?? null;
    });

    constructor() {
        void this.load();
    }

    protected show(mode: SeededRunMode): void {
        if (mode === this.mode()) return;
        this.mode.set(mode);
        void this.load();
    }

    /** Friends or Everyone. */
    protected showScope(scope: SeededBoardScope): void {
        if (scope === this.scope()) return;
        this.scope.set(scope);
        void this.load();
    }

    /** Read the board on show: the selected mode, now's day or week. */
    protected async load(): Promise<void> {
        const read = ++this.reads;
        const mode = this.mode();
        const scope = this.scope();
        const key = seededKeyFor(mode, this.clock);
        this.key.set(key);
        this.state.set({ kind: 'loading' });
        this.reporting.set(null);
        this.notice.set('');
        await this.attempts.sendPendingEnds();
        const t = (k: string, params?: Record<string, string | number>) => this.t(k, params);
        if (scope === 'public') {
            const answer = await this.attempts.publicBoard(mode, key);
            if (read !== this.reads) return;
            if (answer.kind !== 'board') {
                this.state.set(answer);
                return;
            }
            const { rows, own, heldRows, restartedAt } = answer.board;
            this.state.set({
                kind: 'public',
                lines: seededPublicBoardLines(t, rows),
                own: own ? seededPublicBoardLine(t, own) : null,
                heldRows,
                teamLine: answer.ownTeam ? seededBoardTeamLine(t, answer.ownTeam.verdict, answer.ownTeam.listed) : '',
                restarted: restartedAt !== undefined,
            });
            return;
        }
        const answer = await this.attempts.board(mode, key);
        if (read !== this.reads) return;
        if (answer.kind === 'board') {
            this.state.set({ kind: 'board', lines: seededBoardLines(t, answer.board.rows), restarted: answer.board.restartedAt !== undefined });
        } else {
            this.state.set(answer);
        }
    }

    protected isReported(entryId: number): boolean {
        return this.reported().has(entryId);
    }

    protected reportButtonId(entryId: number): string {
        return `${this.reportFormId}-row-${entryId}`;
    }

    /** A row's Report: open its form (focus on the note), or shut it. Reported does nothing. */
    protected toggleReport(line: SeededPublicBoardLine): void {
        if (line.you || !this.reportOffered || this.isReported(line.id) || this.sending()) return;
        if (this.reporting() === line.id) {
            this.reporting.set(null);
            return;
        }
        this.reporting.set(line.id);
        this.note.set('');
        this.notice.set('');
        this.focusLater(`#${this.reportFormId}-note`);
    }

    protected onNote(event: Event): void {
        const value = (event.target as HTMLTextAreaElement).value;
        this.note.set(value.slice(0, this.noteMax));
    }

    protected cancelReport(): void {
        const id = this.reporting();
        if (id === null || this.sending()) return;
        this.reporting.set(null);
        this.focusLater(`#${this.reportButtonId(id)}`);
    }

    /**
     * Send the open form's report and say how it went. Filed (or filed
     * before): the form shuts, focus goes back to the row's button, which
     * reads Reported. A refusal that sending again cannot change shuts the
     * form too; anything else leaves it open to try again.
     */
    protected async sendReport(): Promise<void> {
        const line = this.reportingLine();
        if (!line || this.sending()) return;
        const read = this.reads;
        this.sending.set(true);
        this.notice.set('');
        const outcome = await this.attempts.reportEntry(line.id, this.note());
        this.sending.set(false);
        if (read !== this.reads) return;
        if (REPORT_DONE.has(outcome)) this.reported.update(set => new Set(set).add(line.id));
        if (REPORT_FINAL.has(outcome)) {
            this.reporting.set(null);
            this.focusLater(`#${this.reportButtonId(line.id)}`);
        }
        this.notice.set(this.t(REPORT_OUTCOME_KEYS[outcome], { name: line.alias }));
    }

    /** Focus `selector` inside the dialog once the view has caught up. */
    private focusLater(selector: string): void {
        afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), { injector: this.injector });
    }

    protected close(): void {
        this.dialogRef.close();
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
