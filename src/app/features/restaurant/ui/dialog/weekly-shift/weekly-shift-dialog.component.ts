import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { getDish } from '../../../../../shared/config/cafe/recipes.config';
import { getBlueprint } from '../../../config/restaurant/blueprints';
import type { WeeklyShift } from '../../../config/weekly-shift.config';
import type { RestaurantWeeklyBest } from '../../../lib/economy/restaurant-records';
import type { KitchenAssists } from '../../../lib/kitchen/kitchen-machine';
import { ASSIST_ROWS } from '../../assists/assist-rows';
import { readWeeklyAssists, writeWeeklyAssists } from '../../assists/weekly-assists';

export interface WeeklyShiftDialogData {
    readonly shift: WeeklyShift;
    /** Your best at it this week; null before you finish one. */
    readonly best: RestaurantWeeklyBest | null;
    /** This week's paid try is spent. */
    readonly paid: boolean;
    /** Milliseconds until the game week turns over and the next shift is dealt. */
    readonly msLeft: number;
}

const DAY_MS = 86_400_000;

/**
 * The Weekly Shift's start card (doc 45 §20.3): the layout, menu, special
 * and upgrades the week fixes, how long it stays, your best so far, and the
 * three assists that change the kitchen (§6.4), which are the player's own
 * and remembered on this device. Whether a try still pays is said before it
 * is cooked, not only after.
 *
 * Closes with the assists to start under; Back, Escape and B close it with
 * nothing. The special is named in words beside its dish (1.4.1).
 */
@Component({
    selector: 'app-weekly-shift-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.restaurant.weekly.title')">
            <h2 class="title" pmdDialogHeader>{{ t('story.restaurant.weekly.title') }}</h2>
            <div class="body">
                <p>{{ t('story.restaurant.weekly.intro') }}</p>
                <p class="left">
                    @if (daysLeft > 1) {
                        {{ t('story.restaurant.weekly.daysLeft', { days: daysLeft }) }}
                    } @else {
                        {{ t('story.restaurant.weekly.lastDay') }}
                    }
                </p>
                <p class="best">
                    @if (data.best; as best) {
                        {{ t('story.restaurant.weekly.best', { takings: best.takings, served: best.served }) }}
                    } @else {
                        {{ t('story.restaurant.weekly.noBest') }}
                    }
                </p>
                <p class="pay">{{ t(data.paid ? 'story.restaurant.weekly.replay' : 'story.restaurant.weekly.firstPays') }}</p>

                <section aria-labelledby="weekly-layout">
                    <h3 id="weekly-layout">{{ t('story.restaurant.lobby.layout') }}</h3>
                    <p class="layout">{{ t(layoutKey) }}</p>
                </section>
                <section aria-labelledby="weekly-menu">
                    <h3 id="weekly-menu">{{ t('story.restaurant.lobby.tab.menu') }}</h3>
                    <ul class="menu">
                        @for (dish of menu; track dish.id) {
                            <li>
                                {{ t(dish.nameKey) }}
                                @if (dish.special) {
                                    <span class="special">{{ t('story.restaurant.weekly.special') }}</span>
                                }
                            </li>
                        }
                    </ul>
                </section>
                <section aria-labelledby="weekly-upgrades">
                    <h3 id="weekly-upgrades">{{ t('story.restaurant.weekly.upgrades') }}</h3>
                    <ul class="upgrades">
                        @for (id of data.shift.upgrades; track id) {
                            <li>{{ t(upgradeKey(id)) }}</li>
                        }
                    </ul>
                </section>
                <section aria-labelledby="weekly-assists">
                    <h3 id="weekly-assists">{{ t('story.restaurant.lobby.assists') }}</h3>
                    @for (row of assistRows; track row.key) {
                        <div class="stepper">
                            <span class="stepper-label">{{ t(row.label) }}</span>
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="assist"
                                [attr.aria-label]="t(row.label) + ': ' + t(row.values[assists()[row.key]])"
                                (click)="stepAssist(row.key, row.values.length)">
                                {{ t(row.values[assists()[row.key]]) }}
                            </button>
                        </div>
                    }
                </section>
            </div>
            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn class="start" cdkFocusInitial (click)="start()">
                    {{ t('story.restaurant.weekly.start') }}
                </button>
                <button type="button" libGameBtn variant="secondary" class="back" (click)="dialogRef.close()">
                    {{ t('story.restaurant.weekly.back') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Screen space (a CDK pane): type in rem (the player's own font size), explicit line-heights. */
            app-pmd-dialog-frame {
                width: min(440px, calc(94vw * var(--ui-dialog-zoom-inv, 1)));
            }
            .body {
                display: grid;
                gap: 8px;
                font-size: max(var(--ui-text-floor, 0px), 0.8125rem);
                line-height: 1.4;
            }
            h3 {
                margin: 0 0 2px;
                font-size: max(var(--ui-text-floor, 0px), 0.875rem);
                line-height: 1.3;
                color: var(--pmd-gold, #f8d030);
            }
            p {
                margin: 0;
            }
            ul {
                margin: 0;
                padding: 0;
                list-style: none;
            }
            .best,
            .special {
                color: var(--pmd-gold, #f8d030);
            }
            .stepper {
                display: flex;
                align-items: center;
                gap: 8px;
                margin: 4px 0;
            }
            .stepper-label {
                flex: 1;
            }
            .assist {
                min-height: 32px;
            }
            .actions {
                display: flex;
                gap: 8px;
                justify-content: flex-end;
            }
        `,
    ],
})
export class WeeklyShiftDialogComponent {
    protected readonly data = inject<WeeklyShiftDialogData>(DIALOG_DATA);
    protected readonly dialogRef = inject<DialogRef<KitchenAssists>>(DialogRef);
    private readonly trans = inject(TranslationService);

    protected readonly assistRows = ASSIST_ROWS;
    protected readonly assists = signal(readWeeklyAssists());
    protected readonly daysLeft = Math.ceil(this.data.msLeft / DAY_MS);
    protected readonly layoutKey = getBlueprint(this.data.shift.blueprintId)?.nameKey ?? this.data.shift.blueprintId;
    protected readonly menu = this.data.shift.menu.map(id => ({
        id,
        nameKey: getDish(id)?.nameKey ?? id,
        special: id === this.data.shift.special,
    }));

    protected upgradeKey(id: string): string {
        return `story.restaurant.upgrade.${id}.name`;
    }

    protected stepAssist(key: keyof KitchenAssists, count: number): void {
        this.assists.update(assists => ({ ...assists, [key]: (assists[key] + 1) % count }));
        writeWeeklyAssists(this.assists());
    }

    protected start(): void {
        this.dialogRef.close(this.assists());
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
