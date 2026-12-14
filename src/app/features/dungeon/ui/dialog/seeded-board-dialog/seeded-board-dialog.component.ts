import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import type { SeededRunMode } from '@singularity/pmd-contracts';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdScrollShellComponent } from '../../../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { seededBoardLines, seededBoardRunLine, type SeededBoardLine } from '../../../lib/seeded-board';
import { seededKeyFor } from '../../../lib/seeded-entry';
import { SeededAttemptsService } from '../../../services/seeded-attempts.service';

/** Which board opens first. */
export interface SeededBoardData {
    readonly mode: SeededRunMode;
}

/** Where the board stands: asking, the rows, or why there are none to show. */
type BoardState =
    | { readonly kind: 'loading' }
    | { readonly kind: 'board'; readonly lines: readonly SeededBoardLine[] }
    | { readonly kind: 'signed-out' }
    | { readonly kind: 'unavailable' };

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
 */
@Component({
    selector: 'app-seeded-board-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent, PmdDialogScrollDirective, PmdScrollShellComponent],
    template: `
        <app-pmd-dialog-frame [label]="title" scroll="child">
            <h2 class="title" pmdDialogHeader>{{ title }}</h2>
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
            <p class="run" data-testid="seeded-board-run">{{ runLine() }}</p>
            <p class="about">{{ t('dungeon.seeded.board.about') }}</p>
            <p class="state" role="status" data-testid="seeded-board-state">{{ stateLine() }}</p>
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
                width: 520px;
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

    protected readonly title = this.t('dungeon.seeded.board.title');
    protected readonly mode = signal<SeededRunMode>(this.data.mode);
    protected readonly state = signal<BoardState>({ kind: 'loading' });
    /** The day or week the board is read for, fixed when it is read. */
    private readonly key = signal(seededKeyFor(this.data.mode, this.clock));
    /** Each read's number: an answer to a superseded read is dropped. */
    private reads = 0;

    protected readonly runLine = computed(() => seededBoardRunLine((key, params) => this.t(key, params), this.mode(), this.key()));
    protected readonly lines = computed(() => {
        const state = this.state();
        return state.kind === 'board' ? state.lines : [];
    });
    protected readonly stateLine = computed(() => {
        const state = this.state();
        if (state.kind === 'loading') return this.t('dungeon.seeded.board.loading');
        if (state.kind === 'signed-out') return this.t('dungeon.seeded.board.signed_out');
        if (state.kind === 'unavailable') return this.t('dungeon.seeded.board.unavailable');
        return state.lines.length === 0 ? this.t('dungeon.seeded.board.empty') : '';
    });

    constructor() {
        void this.load();
    }

    protected show(mode: SeededRunMode): void {
        if (mode === this.mode()) return;
        this.mode.set(mode);
        void this.load();
    }

    /** Read the board for the selected mode, now's day or week. */
    protected async load(): Promise<void> {
        const read = ++this.reads;
        const mode = this.mode();
        const key = seededKeyFor(mode, this.clock);
        this.key.set(key);
        this.state.set({ kind: 'loading' });
        await this.attempts.sendPendingEnds();
        const answer = await this.attempts.board(mode, key);
        if (read !== this.reads) return;
        if (answer.kind === 'board') {
            this.state.set({ kind: 'board', lines: seededBoardLines((k, params) => this.t(k, params), answer.board.rows) });
        } else {
            this.state.set(answer);
        }
    }

    protected close(): void {
        this.dialogRef.close();
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
