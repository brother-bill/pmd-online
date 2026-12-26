import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { RestaurantRecordsService } from '../../services/restaurant-records.service';
import { CAFE_NAME_DEFAULT_KEY } from '../../lib/kitchen/cafe-sign';
import { PmdDialogFrameComponent } from '../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { ItemIconComponent } from '../../../../shared/components/item-icon/item-icon.component';
import { itemNameText } from '../../../../shared/lib/items/item-name';
import { BALANCE } from '../../../../shared/config/balance.config';
import { accessoryKey, milestoneKey, questKey } from './restaurant-summary.model';
import type { RestaurantSummaryData, RestaurantSummaryDay } from './restaurant-summary.model';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * The run summary (doc 45 §16.5): the whole run on one screen when it ends
 * for you — lost, completed or closed. A strip of day tiles (stars per day,
 * the lost day marked), total takings, best combo, the bonus for finishing
 * day 10 and YOUR pay, the quests the run completed, and the milestones it earned
 * with what they gave.
 *
 * It reports; it never computes — the numbers come from `runSummaryOf` and
 * what `RestaurantRecordsService` actually paid. A CDK dialog in the
 * `PmdDialogFrame` chrome, so it is screen space and takes the pad through
 * `DialogService`'s bridge. Every tile says its day, name and stars in words
 * (1.4.1): the glyphs are decoration.
 */
@Component({
    selector: 'app-restaurant-summary',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ItemIconComponent, LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="title()">
            <div pmdDialogHeader>
                <p class="cafe-name">{{ cafeName() }}</p>
                <h2 class="title">{{ title() }}</h2>
            </div>
            <div class="body">
                <ol class="days" [attr.aria-label]="t('story.restaurant.summary.daysLabel')">
                    @for (tile of d.days; track tile.day) {
                        <li
                            class="tile"
                            [class.lost]="tile.lost"
                            [class.unplayed]="tile.stars === null && !tile.lost"
                            [attr.aria-label]="tileLabel(tile)">
                            <span class="n" aria-hidden="true">{{ tile.day }}</span>
                            <span class="glyphs" aria-hidden="true">{{ tileGlyphs(tile) }}</span>
                        </li>
                    }
                </ol>

                <dl class="tally">
                    <div><dt>{{ t('story.restaurant.summary.survived') }}</dt><dd>{{ d.survived }}</dd></div>
                    <div><dt>{{ t('story.restaurant.summary.takings') }}</dt><dd><span class="coin" aria-hidden="true">💰</span>{{ d.takings }}</dd></div>
                    @if (d.bestCombo) {
                        <div><dt>{{ t('story.restaurant.summary.bestCombo') }}</dt><dd>{{ d.bestCombo }}</dd></div>
                    }
                    @if (bonus) {
                        <div><dt>{{ t('story.restaurant.summary.mult') }}</dt><dd>×{{ completeMult }}</dd></div>
                    }
                </dl>

                <div class="pay" role="status">
                    @for (line of payLines(); track $index) {
                        <p>
                            @if (line.poke) {
                                <span class="coin" aria-hidden="true">💰</span>
                            }
                            {{ line.text }}
                        </p>
                    }
                </div>

                @if (d.quests.length > 0) {
                    <section>
                        <h3>{{ t('story.restaurant.summary.quests') }}</h3>
                        <ul>
                            @for (q of d.quests; track q.id) {
                                <li>
                                    {{ t(questKey(q.id), q.params) }}
                                    <span class="note">{{
                                        t(q.claimed ? 'story.restaurant.quest.claimed' : 'story.restaurant.summary.claimAtBoard')
                                    }}</span>
                                </li>
                            }
                        </ul>
                    </section>
                }

                @if (d.milestones.length > 0) {
                    <section>
                        <h3>{{ t('story.restaurant.summary.milestones') }}</h3>
                        <ul>
                            @for (m of d.milestones; track m.id) {
                                <li>
                                    <span class="gold">{{ t(milestoneKey(m.id)) }}</span>
                                    @if (rewardLine(m); as line) {
                                        <span class="note">
                                            @for (f of m.furniture; track f.itemId) {
                                                <app-item-icon class="item-icon" [itemId]="f.itemId" />
                                            }
                                            {{ line }}
                                        </span>
                                    }
                                </li>
                            }
                        </ul>
                    </section>
                }
            </div>
            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" cdkFocusInitial (click)="close()">
                    {{ t('story.restaurant.summary.continue') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: min(520px, calc(94vw * var(--ui-dialog-zoom-inv, 1)));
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
                gap: 10px;
                font-size: 13px;
                line-height: 1.4;
            }
            p,
            ul,
            h3 {
                margin: 0;
            }
            h3 {
                font-size: 14px;
                font-weight: normal;
                color: var(--pmd-gold, #f8d030);
            }
            ul {
                padding-left: 18px;
                display: grid;
                gap: 2px;
            }
            .days {
                list-style: none;
                margin: 0;
                padding: 0;
                display: grid;
                grid-template-columns: repeat(5, 1fr);
                gap: 4px;
            }
            .tile {
                display: grid;
                justify-items: center;
                gap: 2px;
                padding: 4px 2px;
                /* A colour, not --pmd-menu-border: that token is a
                   border-IMAGE value (url(...) 8), which makes a border
                   shorthand invalid, so the declaration was dropped and no
                   edge drawn. White at 0.5 is >= 4.6:1 against both the dialog
                   frame's navy and this element's own fill (WCAG 1.4.11);
                   --hud-panel-border, at 0.28, is only 2.5:1. */
                border: 1px solid rgba(255, 255, 255, 0.5);
                border-radius: 4px;
                background: rgba(255, 255, 255, 0.06);
            }
            .tile .n {
                font-size: 11px;
                line-height: 1;
            }
            .tile .glyphs {
                font-size: 14px;
                line-height: 1;
                color: var(--pmd-gold, #f8d030);
                letter-spacing: 1px;
            }
            .tile.lost {
                border-color: #e05a4a;
                border-width: 2px;
            }
            .tile.lost .glyphs {
                color: #ff9a8a;
            }
            .tile.unplayed {
                opacity: 0.5;
                border-style: dashed;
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
            .pay p:first-child,
            .gold {
                color: var(--pmd-gold, #f8d030);
            }
            .pay p:first-child {
                font-size: 15px;
            }
            .note {
                opacity: 0.8;
                margin-left: 6px;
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
            .actions {
                display: flex;
                justify-content: flex-end;
            }
        `,
    ],
})
export class RestaurantSummaryComponent {
    private readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly d = inject<RestaurantSummaryData>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);
    private readonly records = inject(RestaurantRecordsService);
    /** The café's name (R18): the run's sign — the host's in a party — else this save's own. */
    protected cafeName(): string {
        return this.records.cafeName() ?? this.t(CAFE_NAME_DEFAULT_KEY);
    }

    /** The run finished day 10, whose bonus is the only pay that is not a day's share. */
    protected readonly bonus = this.d.pay.total > this.d.pay.earned;
    protected readonly completeMult = BALANCE.restaurant.run.completeMult.toFixed(2);
    protected readonly questKey = questKey;
    protected readonly milestoneKey = milestoneKey;

    protected readonly title = computed(() => {
        switch (this.d.status) {
            case 'complete':
                return this.t(this.d.remix ? 'story.restaurant.summary.completeRemix' : 'story.restaurant.summary.complete');
            case 'retired':
                return this.t('story.restaurant.summary.retired', { days: this.d.survived });
            default:
                return this.t('story.restaurant.summary.lost', { day: this.d.survived + 1 });
        }
    });

    protected readonly payLines = computed(() => {
        const pay = this.d.pay;
        const lines: { text: string; poke?: true }[] = [];
        if (pay.total === 0) {
            lines.push({ text: this.t('story.restaurant.summary.nothingOwed') });
        } else {
            lines.push({ text: this.t('story.restaurant.summary.pay', { money: pay.total }), poke: true });
            const why = pay.late
                ? this.t('story.restaurant.results.late', { money: pay.late })
                : this.bonus
                  ? this.t('story.restaurant.summary.payWhy', { earned: pay.earned, mult: this.completeMult })
                  : this.t('story.restaurant.summary.payDaily', { earned: pay.earned });
            lines.push({ text: why, poke: true });
        }
        if (pay.newBestRun) lines.push({ text: this.t('story.restaurant.results.newBestRun') });
        return lines;
    });

    protected tileGlyphs(tile: RestaurantSummaryDay): string {
        if (tile.lost) return '✗';
        if (tile.stars === null) return '·';
        return '★'.repeat(tile.stars) + '☆'.repeat(3 - tile.stars);
    }

    protected tileLabel(tile: RestaurantSummaryDay): string {
        const name = this.t(tile.titleKey);
        if (tile.lost) return this.t('story.restaurant.summary.tileLost', { day: tile.day, title: name });
        if (tile.stars === null) return this.t('story.restaurant.summary.tileUnplayed', { day: tile.day, title: name });
        return this.t('story.restaurant.summary.tile', { day: tile.day, title: name, stars: tile.stars });
    }

    /** What a milestone gave: furniture for home, and accessories for the wardrobe. */
    protected rewardLine(m: { furniture: { itemId: string; qty: number }[]; accessories: string[] }): string {
        const names = [
            ...m.furniture.map(f => {
                const name = itemNameText(f.itemId, (key, params) => this.t(key, params));
                return f.qty > 1 ? `${name} ×${f.qty}` : name;
            }),
            ...m.accessories.map(id => this.t(accessoryKey(id))),
        ];
        return names.length > 0 ? this.t('story.restaurant.reward.gives', { items: names.join(', ') }) : '';
    }

    protected close(): void {
        this.dialogRef.close();
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
