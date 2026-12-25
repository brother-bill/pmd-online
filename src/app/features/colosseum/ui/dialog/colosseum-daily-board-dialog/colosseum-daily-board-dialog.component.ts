import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { friendBoardKeysOpen, type FriendBoardRow } from '@singularity/pmd-contracts';
import { FRIENDS_DIALOG } from '../../../../../core/dialogs/friends.dialog';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdScrollShellComponent } from '../../../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { PlayerNoticesService } from '../../../../player-notices/services/player-notices.service';
import type { DailyResult } from '../../../lib/colosseum-daily';
import { dailyBoardView, type DailyBoardNote } from '../../../lib/colosseum-daily-board';
import { ColosseumDailyBoardService, type DailyBoardAnswer } from '../../../services/colosseum-daily-board.service';
import { ColosseumRunService } from '../../../services/colosseum-run.service';
import { DAILY_STANDING_KEYS, colosseumT, dailyEnd, dailyLetters, dailyWords } from '../../colosseum-hud.model';

/** The two days the ranking shows (Q-F3), in `friendBoardKeysOpen`'s order. */
const PERIODS = ['today', 'yesterday'] as const;
type Period = (typeof PERIODS)[number];

/** What each day says about its rows (§16.7.7). Only today can be unfinished. */
const NOTE_KEYS: Readonly<Record<Period, Readonly<Record<DailyBoardNote, string>>>> = {
    today: {
        noFriends: 'story.colosseum.daily.board.noFriends',
        nobody: 'story.colosseum.daily.board.nobodyToday',
        noFriendPlayed: 'story.colosseum.daily.board.noFriendPlayed',
        unfinished: 'story.colosseum.daily.board.unfinished',
    },
    yesterday: {
        noFriends: 'story.colosseum.daily.board.noFriends',
        nobody: 'story.colosseum.daily.board.nobodyYesterday',
        noFriendPlayed: 'story.colosseum.daily.board.noFriendPlayed',
        unfinished: 'story.colosseum.daily.board.unfinished',
    },
};

/**
 * The Daily Card's friends ranking (doc 64 §16.7.7): the player's and their
 * friends' results on today's card or yesterday's, most bouts won first, then
 * most Poké. It follows the seeded runs' friends board
 * (`SeededBoardDialogComponent`): the two days are two `libGameBtn`s with
 * `aria-pressed`, the rows are a plain table in the shared scroll shell, the
 * player's own row says "(you)" in words, and a ranking that cannot be read
 * says so with Try again.
 *
 * - **Only the same card compares**, so ranks are per card code: the player's
 *   card first, and every other one under "Played a different card".
 * - **Until the player's own run has ended, today shows names only** (Q-F2):
 *   everybody plays the same bouts, so a result is a hint.
 * - **An unsent result goes up first** (`sendOwed`). Where it stands is said
 *   above the table whenever it is not on it: waiting, too late, a hold, or
 *   another save's result there first.
 * - **An account held** reads the ranking all the same, under the reason: the
 *   hold the last send met, or the ban in its online standing.
 */
@Component({
    selector: 'app-colosseum-daily-board-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent, PmdDialogScrollDirective, PmdScrollShellComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.colosseum.daily.board.title')" scroll="child" data-testid="colosseum-daily-board">
            <h2 class="title" pmdDialogHeader>{{ t('story.colosseum.daily.board.title') }}</h2>
            <div class="days" role="group" [attr.aria-label]="t('story.colosseum.daily.board.days')">
                <button type="button"
                    #todayBtn
                    libGameBtn variant="secondary"
                    cdkFocusInitial
                    data-testid="colosseum-daily-board-today"
                    [attr.aria-pressed]="period() === 'today'"
                    (click)="show('today')">
                    {{ t('story.colosseum.daily.board.today') }}
                </button>
                <button type="button"
                    #yesterdayBtn
                    libGameBtn variant="secondary"
                    data-testid="colosseum-daily-board-yesterday"
                    [attr.aria-pressed]="period() === 'yesterday'"
                    (click)="show('yesterday')">
                    {{ t('story.colosseum.daily.board.yesterday') }}
                </button>
            </div>
            <app-pmd-scroll-shell fill>
                <div class="body" appPmdDialogScroll>
                    <p class="day" data-testid="colosseum-daily-board-day">{{ dayLine() }}</p>
                    @if (own(); as mine) {
                        <p class="line" data-testid="colosseum-daily-board-own">
                            {{ t('story.colosseum.daily.board.own') }}
                            <span role="img" [attr.aria-label]="mine.words">{{ mine.letters }}</span>
                            · {{ mine.end }} · {{ mine.paid }}
                        </p>
                    }
                    <p class="line" data-testid="colosseum-daily-board-standing">{{ standingLine() }}</p>
                    <p class="line" role="status" data-testid="colosseum-daily-board-state">{{ stateLine() }}</p>
                    @if (names().length > 0) {
                        <p class="line" id="colosseum-daily-board-names">{{ t('story.colosseum.daily.board.names') }}</p>
                        <ul class="names" aria-labelledby="colosseum-daily-board-names" data-testid="colosseum-daily-board-names">
                            @for (friend of names(); track friend.userId) {
                                <li>{{ friend.alias }}</li>
                            }
                        </ul>
                    }
                    @if (groups().length > 0) {
                        <table class="board" data-testid="colosseum-daily-board-table">
                            <caption class="sr-only">{{ dayLine() }}</caption>
                            <thead>
                                <tr>
                                    <th scope="col">{{ t('story.colosseum.daily.board.col.rank') }}</th>
                                    <th scope="col">{{ t('story.colosseum.daily.board.col.player') }}</th>
                                    <th scope="col">{{ t('story.colosseum.daily.board.col.won') }}</th>
                                    <th scope="col">{{ t('story.colosseum.daily.board.col.bouts') }}</th>
                                    <th scope="col">{{ t('story.colosseum.daily.board.col.paid') }}</th>
                                    <th scope="col">{{ t('story.colosseum.daily.board.col.end') }}</th>
                                </tr>
                            </thead>
                            @for (group of groups(); track group.code) {
                                <tbody [attr.data-code]="group.code">
                                    @if (group.other) {
                                        <tr>
                                            <th scope="rowgroup" class="other" colspan="6">
                                                {{ t('story.colosseum.daily.board.other', { code: group.code }) }}
                                            </th>
                                        </tr>
                                    }
                                    @for (row of group.rows; track row.id) {
                                        <tr [class.you]="row.you" [attr.data-board-you]="row.you ? '' : null">
                                            <td>{{ row.rank }}</td>
                                            <th scope="row">{{ row.name }}</th>
                                            <td>{{ row.won }}</td>
                                            <td><span role="img" [attr.aria-label]="row.words">{{ row.letters }}</span></td>
                                            <td>{{ row.paid }}</td>
                                            <td>{{ row.end }}</td>
                                        </tr>
                                    }
                                </tbody>
                            }
                        </table>
                    }
                    <p class="line">{{ t('story.colosseum.daily.board.about') }}</p>
                </div>
            </app-pmd-scroll-shell>
            <div class="actions" pmdDialogFooter>
                @if (state().kind === 'unavailable') {
                    <button type="button"
                        libGameBtn variant="secondary"
                        data-testid="colosseum-daily-board-retry"
                        (click)="retry(period() === 'today' ? todayBtn : yesterdayBtn)">
                        {{ t('story.colosseum.daily.board.retry') }}
                    </button>
                }
                @if (view()?.note === 'noFriends') {
                    <button type="button"
                        libGameBtn variant="secondary"
                        data-testid="colosseum-daily-board-friends"
                        aria-haspopup="dialog"
                        (click)="openFriends()">
                        {{ t('story.colosseum.daily.board.friends') }}
                    </button>
                }
                <button type="button" libGameBtn variant="secondary" data-testid="colosseum-daily-board-close" (click)="dialogRef.close()">
                    {{ t('story.colosseum.daily.board.close') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 600px;
            }

            .title {
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .days,
            .actions {
                display: flex;
                gap: var(--ui-space-4);
            }

            .days {
                margin: 0 0 calc(8px * var(--ui-chrome, 1));
            }

            .actions {
                justify-content: flex-end;
            }

            .day,
            .line {
                margin: 0 0 calc(6px * var(--ui-chrome, 1));
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .day {
                color: var(--pmd-gold-bright, #ffd86b);
            }

            .line:empty {
                display: none;
            }

            /* The lines scroll with the table: pinned above it, they left it
               under one row on a 720p screen. */
            .body {
                max-height: 400px;
                overflow-y: auto;
            }

            .names {
                margin: 0 0 calc(6px * var(--ui-chrome, 1));
                padding: 0 0 0 20px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .board {
                width: 100%;
                margin: 0 0 calc(6px * var(--ui-chrome, 1));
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

            .board .other {
                padding-top: 10px;
                border-top: 1px solid rgba(255, 255, 255, 0.35);
                font-weight: bold;
            }

            /* The player's row: bold as well as its "(you)", never color alone. */
            .board tr.you th,
            .board tr.you td {
                font-weight: bold;
                color: var(--pmd-gold-bright, #ffd86b);
            }
        `,
    ],
})
export class ColosseumDailyBoardDialogComponent {
    /** A server feature: a build with no server opens its notice instead (`online-only.ts`). */
    static readonly onlineOnly = { titleKey: 'story.colosseum.daily.board.title' } as const;

    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly board = inject(ColosseumDailyBoardService);
    private readonly clock = inject(ServerClock);
    private readonly dialogs = inject(DialogService);
    private readonly notices = inject(PlayerNoticesService);
    private readonly run = inject(ColosseumRunService);
    protected readonly t = colosseumT(inject(TranslationService));

    protected readonly period = signal<Period>('today');
    /** The game day on show, fixed when it is read. */
    private readonly key = signal(this.keyOf('today'));
    protected readonly state = signal<DailyBoardAnswer | { readonly kind: 'loading' }>({ kind: 'loading' });
    /** Each read's number: an answer to a superseded read is dropped. */
    private reads = 0;

    /** The player's own result on the day on show, as this save has it. */
    private readonly finished = computed(() => {
        const latest = this.run.dailyLatest();
        return latest?.dayKey === this.key() ? latest : null;
    });

    protected readonly view = computed(() => {
        const state = this.state();
        if (state.kind !== 'board') return null;
        return dailyBoardView(state.board, {
            finished: this.finished(),
            today: this.period() === 'today',
            buildCode: this.run.dailyCode(),
        });
    });
    protected readonly names = computed(() => this.view()?.names ?? []);

    /** The rows in words, the player's own card first. */
    protected readonly groups = computed(() =>
        (this.view()?.groups ?? []).map(group => ({ ...group, rows: group.rows.map(row => this.rowOf(row)) })),
    );

    protected readonly dayLine = computed(() => this.t('story.colosseum.daily.heading', { day: this.key() }));

    /** The player's own result in words, while the ranking on show has no row of theirs. */
    protected readonly own = computed(() => {
        const state = this.state();
        const finished = this.finished();
        if (!finished || state.kind !== 'board' || state.board.rows.some(row => row.you)) return null;
        return {
            ...this.resultWords(finished),
            paid: this.t('story.colosseum.stall.price', { amount: finished.paid.toLocaleString('en-US') }),
        };
    });

    /** Why the player's result is not on the ranking, or not the one on it. Nothing to say of one that counted. */
    protected readonly standingLine = computed(() => {
        const kind = this.state().kind;
        if (kind === 'signed-out' || kind === 'loading') return '';
        const hold = this.board.hold() ?? (this.notices.standing()?.ban ? 'banned' : null);
        if (hold) return this.t(DAILY_STANDING_KEYS[hold]);
        const finished = this.finished();
        const standing = finished && this.board.standing(finished);
        if (!standing || standing === 'counted') return '';
        if (standing === 'other' && this.period() === 'yesterday') return this.t('story.colosseum.daily.standing.otherDay');
        return this.t(DAILY_STANDING_KEYS[standing]);
    });

    protected readonly stateLine = computed(() => {
        const state = this.state();
        if (state.kind === 'loading') return this.t('story.colosseum.daily.board.loading');
        if (state.kind === 'signed-out') return this.t('story.colosseum.daily.board.guest');
        if (state.kind === 'unavailable') return this.t('story.colosseum.daily.board.unavailable');
        const note = this.view()?.note;
        return note ? this.t(NOTE_KEYS[this.period()][note]) : '';
    });

    constructor() {
        void this.load(true);
    }

    protected show(period: Period): void {
        if (period === this.period()) return;
        this.period.set(period);
        void this.load();
    }

    /** Try again leaves as it is pressed, so focus goes to the day being read. */
    protected retry(day: HTMLElement): void {
        day.focus({ preventScroll: true });
        void this.load(true);
    }

    /** Read the day on show. `send`: with a result still unsent, send it first. */
    protected async load(send = false): Promise<void> {
        const read = ++this.reads;
        this.state.set({ kind: 'loading' });
        if (send) await this.board.sendOwed();
        if (read !== this.reads) return;
        const key = this.keyOf(this.period());
        this.key.set(key);
        const answer = await this.board.board(key);
        if (read === this.reads) this.state.set(answer);
    }

    /** The friends list, over the ranking, which is read again after: a friend may have been added. */
    protected openFriends(): void {
        this.dialogs.openDialog(FRIENDS_DIALOG).closed.subscribe(() => void this.load());
    }

    private keyOf(period: Period): string {
        return friendBoardKeysOpen('colosseum-daily', this.clock.now())[PERIODS.indexOf(period)]!;
    }

    private rowOf(row: FriendBoardRow) {
        return {
            id: row.userId,
            rank: row.rank,
            you: row.you,
            name: row.you ? this.t('story.colosseum.daily.board.you', { name: row.alias }) : row.alias,
            won: row.outcomes.filter(outcome => outcome === 'W').length,
            paid: row.paid.toLocaleString('en-US'),
            ...this.resultWords(row),
        };
    }

    private resultWords(result: Pick<DailyResult, 'outcomes' | 'end'>) {
        return { letters: dailyLetters(this.t, result), words: dailyWords(this.t, result), end: dailyEnd(this.t, result) };
    }
}
