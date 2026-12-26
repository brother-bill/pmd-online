import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { addRaidWeeks } from '@singularity/pmd-contracts';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdScrollShellComponent } from '../../../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { weeklyBestOf } from '../../../lib/economy/restaurant-records';
import { CafeWeeklyService, type CafeWeeklyBoardAnswer } from '../../../services/cafe-weekly.service';
import { RestaurantRecordsService } from '../../../services/restaurant-records.service';

/** The board of the week being played, or the final one of the week before. */
type BoardWeek = 'this' | 'last';

/**
 * The Weekly Shift's friends board (doc 45 §20.3, #6476): the player's and
 * their friends' bests for one game week, in api-time's order, with its
 * ranks. Opened over the shift's results and the records board.
 *
 * This week and last week are two `libGameBtn`s with `aria-pressed`, so
 * keyboard, pad and touch switch them alike, and the rows are a plain table
 * (a reading, not a choice) in the shared scroll shell. The player's own row
 * says "(you)" in words, not by color alone. Loading, an empty board, no
 * account and no answer each have their own line, the last with Try again.
 * The player's own best of this week is read off the save, so it shows in
 * all of them, a guest's too, and goes only when the board's own row says
 * the same.
 *
 * Before reading, it sends a best the server has not answered for
 * (`sendBest`), so a shift finished offline is on the board it opens.
 */
@Component({
    selector: 'app-weekly-board-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent, PmdDialogScrollDirective, PmdScrollShellComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.restaurant.weekly.board.title')" scroll="child">
            <h2 class="title" pmdDialogHeader>{{ t('story.restaurant.weekly.board.title') }}</h2>
            <div class="weeks" role="group" [attr.aria-label]="t('story.restaurant.weekly.board.weeks')">
                <button
                    #thisWeek
                    type="button"
                    libGameBtn
                    variant="secondary"
                    class="this-week"
                    cdkFocusInitial
                    [attr.aria-pressed]="shown() === 'this'"
                    (click)="show('this')">
                    {{ t('story.restaurant.weekly.board.thisWeek') }}
                </button>
                <button
                    #lastWeek
                    type="button"
                    libGameBtn
                    variant="secondary"
                    class="last-week"
                    [attr.aria-pressed]="shown() === 'last'"
                    (click)="show('last')">
                    {{ t('story.restaurant.weekly.board.lastWeek') }}
                </button>
            </div>
            <p class="about">{{ t('story.restaurant.weekly.board.about') }}</p>
            @if (shown() === 'this' && !listed()) {
                <p class="best">
                    @if (best(); as own) {
                        {{ t('story.restaurant.weekly.best', { takings: own.takings, served: own.served }) }}
                    } @else {
                        {{ t('story.restaurant.weekly.noBest') }}
                    }
                </p>
            }
            <p class="state" role="status">{{ stateLine() }}</p>
            @if (rows().length > 0) {
                <app-pmd-scroll-shell fill>
                    <div class="rows" appPmdDialogScroll>
                        <table class="board">
                            <caption class="sr-only">{{ weekName() }}</caption>
                            <thead>
                                <tr>
                                    <th scope="col">{{ t('story.restaurant.weekly.board.col.rank') }}</th>
                                    <th scope="col">{{ t('story.restaurant.weekly.board.col.player') }}</th>
                                    <th scope="col" class="num">{{ t('story.restaurant.weekly.board.col.takings') }}</th>
                                    <th scope="col" class="num">{{ t('story.restaurant.weekly.board.col.served') }}</th>
                                </tr>
                            </thead>
                            <tbody>
                                @for (row of rows(); track row.userId) {
                                    <tr [class.you]="row.you">
                                        <td>{{ row.rank }}</td>
                                        <th scope="row">
                                            {{ row.you ? t('story.restaurant.weekly.board.you', { name: row.alias }) : row.alias }}
                                        </th>
                                        <td class="num">{{ row.takings }}</td>
                                        <td class="num">{{ row.served }}</td>
                                    </tr>
                                }
                            </tbody>
                        </table>
                    </div>
                </app-pmd-scroll-shell>
            }
            <div class="actions" pmdDialogFooter>
                @if (state().kind === 'unavailable') {
                    <button type="button" libGameBtn variant="secondary" class="retry" (click)="retry(shown() === 'this' ? thisWeek : lastWeek)">
                        {{ t('story.restaurant.weekly.board.retry') }}
                    </button>
                }
                <button type="button" libGameBtn variant="secondary" class="close" (click)="dialogRef.close()">
                    {{ t('story.restaurant.weekly.board.close') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Screen space (a CDK pane): type in rem (the player's own font size), explicit line-heights. */
            app-pmd-dialog-frame {
                /* The results' width: it opens over them, and covers them. */
                width: min(600px, calc(94vw * var(--ui-dialog-zoom-inv, 1)));
            }
            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                overflow: hidden;
                clip-path: inset(50%);
                white-space: nowrap;
            }
            .weeks,
            .actions {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
            }
            .weeks {
                margin-bottom: 8px;
            }
            .actions {
                justify-content: flex-end;
            }
            .about,
            .best,
            .state {
                margin: 0 0 6px;
                font-size: max(var(--ui-text-floor, 0px), 0.8125rem);
                line-height: 1.4;
            }
            .best {
                color: var(--pmd-gold, #f8d030);
            }
            .state:empty {
                margin: 0;
            }
            .rows {
                max-height: 320px;
                overflow-y: auto;
            }
            .board {
                width: 100%;
                border-collapse: collapse;
                font-size: max(var(--ui-text-floor, 0px), 0.8125rem);
                line-height: 1.4;
            }
            .board th,
            .board td {
                padding: 4px 6px;
                text-align: start;
            }
            .board .num {
                text-align: end;
            }
            .board thead th {
                border-bottom: 1px solid rgba(255, 255, 255, 0.5);
            }
            .board tbody th {
                font-weight: normal;
                overflow-wrap: anywhere;
            }
            /* The player's own row: bold as well as its "(you)", never color alone. */
            .board tr.you th,
            .board tr.you td {
                font-weight: bold;
                color: var(--pmd-gold, #f8d030);
            }
        `,
    ],
})
export class WeeklyBoardDialogComponent {
    /** A server feature: a build with no server opens its notice instead (`online-only.ts`). */
    static readonly onlineOnly = { titleKey: 'story.restaurant.weekly.board.title' } as const;

    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly trans = inject(TranslationService);
    private readonly clock = inject(ServerClock);
    private readonly records = inject(RestaurantRecordsService);
    private readonly cafeWeekly = inject(CafeWeeklyService);

    protected readonly shown = signal<BoardWeek>('this');
    protected readonly state = signal<{ readonly kind: 'loading' } | CafeWeeklyBoardAnswer>({ kind: 'loading' });
    /** The game week being played, as of the last read. */
    private readonly week = signal(this.clock.gameWeek());
    /** Each read's number: an answer to a superseded read is dropped. */
    private reads = 0;

    protected readonly best = computed(() => weeklyBestOf(this.records.record(), this.week()));
    protected readonly rows = computed(() => {
        const state = this.state();
        return state.kind === 'board' ? state.board.rows : [];
    });
    /** The board's own row is the save's best: said once. A best not sent yet, or beaten elsewhere, is not. */
    protected readonly listed = computed(() => {
        const best = this.best();
        return best !== null && this.rows().some(row => row.you && row.takings === best.takings && row.served === best.served);
    });
    protected readonly weekName = computed(() =>
        this.t(this.shown() === 'this' ? 'story.restaurant.weekly.board.thisWeek' : 'story.restaurant.weekly.board.lastWeek'),
    );
    protected readonly stateLine = computed(() => {
        switch (this.state().kind) {
            case 'loading':
                return this.t('story.restaurant.weekly.board.loading');
            case 'signed-out':
                return this.t('story.restaurant.weekly.board.signedOut');
            case 'unavailable':
                return this.t('story.restaurant.weekly.board.unavailable');
            case 'board':
                if (this.rows().length > 0) return '';
                return this.t(this.shown() === 'this' ? 'story.restaurant.weekly.board.empty' : 'story.restaurant.weekly.board.emptyLast');
        }
    });

    constructor() {
        void this.load();
    }

    protected show(week: BoardWeek): void {
        if (week === this.shown()) return;
        this.shown.set(week);
        void this.load();
    }

    /** Try again goes away while the board is read, so focus moves to the week on show first. */
    protected retry(week: HTMLElement): void {
        week.focus();
        void this.load();
    }

    /** Read the board on show, for the week it is now. */
    protected async load(): Promise<void> {
        const read = ++this.reads;
        const week = this.clock.gameWeek();
        this.week.set(week);
        this.state.set({ kind: 'loading' });
        await this.cafeWeekly.sendBest();
        if (read !== this.reads) return;
        const answer = await this.cafeWeekly.board(this.shown() === 'this' ? week : (addRaidWeeks(week, -1) ?? week));
        if (read === this.reads) this.state.set(answer);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
