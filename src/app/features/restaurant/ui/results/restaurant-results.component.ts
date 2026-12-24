import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { NgTemplateOutlet } from '@angular/common';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { CafeWeeklyService, type CafeWeeklyStanding } from '../../services/cafe-weekly.service';
import { RestaurantRecordsService } from '../../services/restaurant-records.service';
import { CAFE_NAME_DEFAULT_KEY } from '../../lib/kitchen/cafe-sign';
import { BALANCE } from '../../../../shared/config/balance.config';
import { levelUnlocks } from '../../lib/economy/restaurant-records';
import { PmdDialogFrameComponent } from '../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { ItemIconComponent } from '../../../../shared/components/item-icon/item-icon.component';
import { itemNameText } from '../../../../shared/lib/items/item-name';
import { WeeklyBoardDialogComponent } from '../dialog/weekly-board/weekly-board-dialog.component';
import type { RestaurantResultsChoice, RestaurantResultsData } from './restaurant-results.model';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/** One line of the pay list, with the item it hands over when it is about one. */
interface PayLine {
    readonly text: string;
    readonly itemId?: string;
    /** The line names an amount of Poké: it carries the shops' coin. */
    readonly poke?: true;
}

/** Where the Weekly Shift's best stands with the friends board, in words. */
const STANDING_KEYS: Readonly<Record<CafeWeeklyStanding, string>> = {
    sent: 'story.restaurant.weekly.board.standing.sent',
    waiting: 'story.restaurant.weekly.board.standing.waiting',
    guest: 'story.restaurant.weekly.board.standing.guest',
    closed: 'story.restaurant.weekly.board.standing.closed',
};

/**
 * The café's results (doc 45 §1.4; a DAY result in a run, §13.2) — a CDK
 * dialog in the `PmdDialogFrame` chrome, so it is screen space, takes the
 * pad through `DialogService`'s bridge like every dialog, and needs no
 * input claim of its own.
 *
 * It reports; it never computes. Every number comes from the machine's final
 * state (`resultsSummary`) or from what `RestaurantRecordsService` actually
 * paid — a capped share is shown capped, a reload's second look is shown as
 * already paid, and a run day says what went into the wallet and, on the
 * day that adds the run's bonus, why that is more than its share.
 *
 * The Weekly Shift's lead with the pay, the week's best and where that best
 * stands with the friends board (§20.3), above the dishes, so no screen
 * hides them under its scroll. The standing changes in place when a send is
 * answered. The board opens on top.
 *
 * Closes with `'continue'` (the lobby; in a run, planning — or back to the
 * lobby once the run is over) or `'leave'` (out of the door; in a run the
 * scene saves the checkpoint first). Stars are drawn AND counted in words
 * (1.4.1): "★★☆" is decoration, "2 of 3 stars" is the fact.
 */
@Component({
    selector: 'app-restaurant-results',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ItemIconComponent, LibGameButtonDirective, NgTemplateOutlet, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="title()">
            <div pmdDialogHeader>
                <p class="cafe-name">{{ cafeName() }}</p>
                <h2 class="title">{{ title() }}</h2>
            </div>
            <div class="body">
                <p class="stars">
                    <span aria-hidden="true" class="glyphs">{{ starGlyphs() }}</span>
                    <span>{{ t('story.restaurant.results.stars', { stars: s.stars }) }}</span>
                </p>
                @if (data.mode === 'weekly') {
                    <ng-container [ngTemplateOutlet]="pay" />
                }
                @if (s.run; as run) {
                    <p class="ledger">
                        {{ t('story.restaurant.results.ledger', { served: s.served, lost: s.lost, limit: run.limit }) }}
                    </p>
                }

                <table class="dishes">
                    <caption class="sr-only">{{ t('story.restaurant.results.dishesCaption') }}</caption>
                    <tbody>
                        @for (row of s.dishes; track row.nameKey) {
                            <tr>
                                <th scope="row">{{ t(row.nameKey) }}</th>
                                <td>{{ row.count }}</td>
                            </tr>
                        }
                    </tbody>
                </table>

                <dl class="tally">
                    <div><dt>{{ t('story.restaurant.results.served') }}</dt><dd>{{ s.served }}</dd></div>
                    <div><dt>{{ t('story.restaurant.results.lost') }}</dt><dd>{{ s.lost }}</dd></div>
                    <div><dt>{{ t('story.restaurant.results.burnt') }}</dt><dd>{{ s.burnt }}</dd></div>
                    <div><dt>{{ t('story.restaurant.results.bestCombo') }}</dt><dd>{{ s.bestCombo }}</dd></div>
                    <div><dt>{{ t('story.restaurant.results.tips') }}</dt><dd><span class="coin" aria-hidden="true">💰</span>{{ s.tips }}</dd></div>
                    <div class="total"><dt>{{ t('story.restaurant.results.takings') }}</dt><dd><span class="coin" aria-hidden="true">💰</span>{{ s.takings }}</dd></div>
                </dl>

                @if (data.mode !== 'weekly') {
                    <ng-container [ngTemplateOutlet]="pay" />
                }

                @if (s.run?.tomorrow; as tomorrow) {
                    <p class="tomorrow">
                        {{ t('story.restaurant.day.tomorrow', { day: tomorrow.day, title: t(tomorrow.titleKey) }) }}
                    </p>
                }
            </div>
            <ng-template #pay>
                <div class="pay" role="status">
                    @for (line of payLines(); track $index) {
                        <p>
                            @if (line.itemId; as itemId) {
                                <app-item-icon class="item-icon" [itemId]="itemId" />
                            }
                            @if (line.poke) {
                                <span class="coin" aria-hidden="true">💰</span>
                            }
                            {{ line.text }}
                        </p>
                    }
                    @if (standing(); as where) {
                        <p class="standing">{{ where }}</p>
                    }
                </div>
            </ng-template>
            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" cdkFocusInitial (click)="close('continue')">
                    {{ continueLabel() }}
                </button>
                @if (data.mode === 'weekly') {
                    <button type="button" libGameBtn variant="secondary" class="board" (click)="openBoard()">
                        {{ t('story.restaurant.weekly.board.title') }}
                    </button>
                }
                @if (data.mode !== 'tutorial') {
                    <button type="button" libGameBtn variant="secondary" (click)="close('leave')">
                        {{ t(leaveKey()) }}
                    </button>
                }
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: min(460px, calc(94vw * var(--ui-dialog-zoom-inv, 1)));
            }
            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                overflow: hidden;
                clip-path: inset(50%);
                white-space: nowrap;
            }
            .cafe-name {
                margin: 0 0 2px;
                font-size: 12px;
                line-height: 1.3;
                letter-spacing: 1px;
                color: var(--pmd-gold, #f8d030);
            }
            .title {
                margin: 0 0 6px;
                font-size: 18px;
            }
            .body {
                display: grid;
                gap: 8px;
                font-size: 13px;
                line-height: 1.4;
            }
            p {
                margin: 0;
            }
            .stars {
                display: flex;
                gap: 10px;
                align-items: baseline;
            }
            .glyphs {
                font-size: 22px;
                line-height: 1;
                color: var(--pmd-gold, #f8d030);
                letter-spacing: 2px;
            }
            .dishes {
                width: 100%;
                border-collapse: collapse;
            }
            .dishes th {
                text-align: left;
                font-weight: normal;
            }
            .dishes td {
                text-align: right;
            }
            .tally {
                margin: 0;
                display: grid;
                grid-template-columns: 1fr 1fr;
                gap: 2px 18px;
            }
            .tally div {
                display: flex;
                justify-content: space-between;
            }
            .tally dd {
                margin: 0;
            }
            .tally .total dd {
                color: var(--pmd-gold, #f8d030);
            }
            .pay p:first-child {
                color: var(--pmd-gold, #f8d030);
                font-size: 15px;
            }
            /* The shops' Poké icon, beside the word it stands for. */
            .coin {
                margin-right: 4px;
            }
            /* Decoration beside the item's name, on the text's own line. */
            .item-icon {
                display: inline-flex;
                width: 18px;
                height: 18px;
                margin-right: 4px;
                vertical-align: middle;
            }
            .tomorrow {
                font-style: italic;
            }
            .actions {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
                justify-content: flex-end;
            }
        `,
    ],
})
export class RestaurantResultsComponent {
    protected readonly dialogRef = inject<DialogRef<RestaurantResultsChoice>>(DialogRef);
    protected readonly data = inject<RestaurantResultsData>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);
    private readonly records = inject(RestaurantRecordsService);
    private readonly dialogs = inject(DialogService);
    private readonly cafeWeekly = inject(CafeWeeklyService);
    /** The café's name (R18): the run's sign — the host's in a party — else this save's own. */
    protected cafeName(): string {
        return this.records.cafeName() ?? this.t(CAFE_NAME_DEFAULT_KEY);
    }

    protected readonly s = this.data.summary;

    protected readonly title = computed(() => {
        const run = this.s.run;
        if (this.data.mode === 'tutorial') return this.t('story.restaurant.tutorial.resultsTitle');
        if (this.data.mode === 'weekly') return this.t('story.restaurant.weekly.resultsTitle', { layout: this.t(this.s.blueprintKey) });
        if (!run) return this.t('story.restaurant.results.title', { layout: this.t(this.s.blueprintKey) });
        if (run.status === 'complete') return this.t('story.restaurant.results.runComplete');
        if (run.status === 'lost') return this.t('story.restaurant.results.dayLost', { day: run.day });
        return this.t('story.restaurant.day.card', { day: run.day, title: this.t(run.titleKey) });
    });

    protected readonly starGlyphs = computed(() => '★'.repeat(this.s.stars) + '☆'.repeat(3 - this.s.stars));

    /** Pay, in the order it matters: what reached the wallet, then why it is that number. */
    protected readonly payLines = computed<PayLine[]>(() => {
        const pay = this.data.payout;
        const lines: PayLine[] = [];
        const say = (key: string, params?: Record<string, string | number>) => lines.push({ text: this.t(key, params) });
        const sayPoke = (key: string, params: Record<string, string | number>) => lines.push({ text: this.t(key, params), poke: true });
        const today = pay.paid - pay.stale;
        const weekly = pay.weekly;
        if (weekly && !weekly.kept) {
            say('story.restaurant.weekly.notKept');
        } else if (weekly && !pay.fresh) {
            say('story.restaurant.weekly.replay');
        } else if (!pay.fresh) {
            say('story.restaurant.results.alreadyPaid');
        } else if (pay.late) {
            sayPoke('story.restaurant.results.late', { money: pay.paid });
        } else if (this.s.run) {
            sayPoke('story.restaurant.results.paidRun', { money: today });
        } else {
            sayPoke('story.restaurant.results.paid', { money: pay.share });
        }
        // The bonus for finishing day 10 is the one time a day pays more than its share.
        if (this.s.run && pay.run && !pay.late && pay.run.total > pay.run.earned) {
            const mult = BALANCE.restaurant.run.completeMult.toFixed(2);
            sayPoke('story.restaurant.results.rate', { share: pay.share, day: this.s.run.day, mult });
        }
        if (pay.capped > 0) sayPoke('story.restaurant.results.capped', { capped: pay.capped });
        if (this.s.chefs > 1 && pay.fresh) {
            say('story.restaurant.results.split', { chefs: this.s.chefs });
        }
        if (pay.runTotal !== null) {
            // On a run's first day the first line has just said it.
            if (!pay.late && pay.runTotal !== today) sayPoke('story.restaurant.results.runSoFar', { money: pay.runTotal });
            say('story.restaurant.results.whenPaid');
        }
        if (pay.run && !pay.late) sayPoke('story.restaurant.results.runPaid', { money: pay.run.total });
        if (pay.stale > 0 && !pay.late) sayPoke('story.restaurant.results.stale', { money: pay.stale });
        if (pay.starItem) {
            const item = itemNameText(pay.starItem, (key, params) => this.t(key, params));
            lines.push({ text: this.t('story.restaurant.results.starItem', { item }), itemId: pay.starItem });
        }
        if (pay.levelAfter > pay.levelBefore) {
            say('story.restaurant.results.levelUp', { level: pay.levelAfter });
            const opened: string[] = [];
            for (let level = pay.levelBefore + 1; level <= pay.levelAfter; level++) opened.push(...levelUnlocks(level));
            if (opened.length > 0) {
                say('story.restaurant.results.unlocked', { list: opened.map(key => this.t(key)).join(', ') });
            }
        }
        if (pay.newBest && pay.fresh) say('story.restaurant.results.newBest');
        if (pay.run?.newBestRun) say('story.restaurant.results.newBestRun');
        if (weekly?.newBest) say('story.restaurant.weekly.newBest');
        if (weekly?.best) say('story.restaurant.weekly.best', { ...weekly.best });
        return lines;
    });

    protected readonly continueLabel = computed(() => {
        const run = this.s.run;
        if (this.data.mode === 'tutorial') return this.t('story.restaurant.tutorial.done');
        if (!run || run.status !== 'on') return this.t('story.restaurant.results.continue');
        if (!this.data.host) return this.t('story.restaurant.results.waitHost');
        return this.t('story.restaurant.results.plan', { day: run.day + 1 });
    });

    /** In a live run, leaving keeps the run — the button says so. */
    protected readonly leaveKey = computed(() =>
        this.s.run?.status === 'on' ? 'story.restaurant.results.saveLeave' : 'story.restaurant.results.leave',
    );

    /** Nothing for a shift that kept no best: Dev tools touched it, or the save could not be written. */
    protected standing(): string {
        const standing = this.data.payout.weekly?.kept ? this.cafeWeekly.standing() : null;
        return standing ? this.t(STANDING_KEYS[standing]) : '';
    }

    protected openBoard(): void {
        this.dialogs.open(WeeklyBoardDialogComponent);
    }

    protected close(choice: RestaurantResultsChoice): void {
        this.dialogRef.close(choice);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
