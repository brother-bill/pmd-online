import { ChangeDetectionStrategy, Component, inject, model, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { wardrobeKey } from '../../../../../shared/config/accessories.config';
import { DOJO_PRIZES } from '../../../../../shared/config/dojo/dojo.config';
import type { DojoPrize } from '../../../../../shared/config/dojo/dojo.config';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { dojoPrizesOwned } from '../../../../../shared/lib/records/dojo-tickets';
import type { PmdDojoRecord } from '../../../../../shared/lib/records/dojo-tickets';
import { PmdCursorListDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { AutoScrollOverflowDirective } from '../../../../../shared/directives/auto-scroll-overflow.directive';
import { DojoPrizeService } from '../../../services/dojo-prize.service';
import type { DojoDelivery, DojoPurchase } from '../../../services/dojo-prize.service';

/** What the notice says of a bought prize: where it went. */
const DELIVERED: Readonly<Record<DojoDelivery, string>> = {
    bag: 'story.dojo.prizes.bought-bag',
    storage: 'story.dojo.prizes.bought-storage',
    wardrobe: 'story.dojo.prizes.bought-wardrobe',
    home: 'story.dojo.prizes.bought-home',
    owed: 'story.dojo.prizes.bought-owed',
    delivered: 'story.dojo.prizes.bought',
};

/**
 * Marowak's prize wall (doc 25 §2.2, §6): the dojo dialog's Prizes tab, on
 * the pattern of Munchlax's (`YardPrizeWallComponent`). One windowed cursor
 * list over `DOJO_PRIZES`, so a prize added there is on the wall with no
 * change here but its line in the packs (`story.dojo.prizes.about.<id>`,
 * which `i18n-keys.spec.ts` asks for).
 *
 * Each row says in words what its button can do: the price, and then
 * "already yours" or how many tickets are missing (WCAG 1.4.1). The button
 * stays focusable when it cannot buy (`aria-disabled`, never `[disabled]`),
 * and a press on it is answered in the live region.
 *
 * The dojo record is the dialog's own (`record`, two-way), so the ticket
 * count on the Mazes tab follows a purchase.
 */
@Component({
    selector: 'app-dojo-prize-wall',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibGameButtonDirective,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
        AutoScrollOverflowDirective,
    ],
    template: `
        <!-- The notice stands over the list, beside the balance it changes:
             under the list it was below the fold on an 844x390 phone. Always
             in the DOM: a live region that appears together with its first
             message is one many screen readers never announce. -->
        <div class="bar">
            <p class="balance">{{ t('story.dojo.prizes.balance', { n: tickets() }) }}</p>
            <p class="notice" role="status" aria-live="polite">{{ notice() }}</p>
        </div>
        <div class="pane">
            <ul
                class="rows"
                [appPmdCursorList]="prizes"
                pageSize="auto"
                #list="appPmdCursorList"
                [ariaLabel]="t('story.dojo.prizes.list')">
                @for (slot of list.window(); track slot.item.id) { @let prize = slot.item;
                <li class="row" [appPmdCursorRow]="slot">
                    <span class="lines">
                        <span class="row-title" appAutoScrollLine>{{ nameOf(prize) }}</span>
                        <span class="row-detail" appAutoScrollLine>{{ aboutLine(prize) }}</span>
                        <span class="row-state" appAutoScrollLine>{{ stateLine(prize) }}</span>
                    </span>
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        [attr.aria-disabled]="buyable(prize) ? null : 'true'"
                        [attr.aria-label]="actionAria(prize)"
                        [attr.aria-current]="slot.active ? 'true' : null"
                        [attr.tabindex]="slot.active ? 0 : -1"
                        (pointerenter)="hoverRow($event, list, slot.index)"
                        (focus)="list.pointTo(slot.index)"
                        (click)="buy(prize)">
                        {{ owned(prize) ? t('story.dojo.prizes.owned-action') : t('story.dojo.prizes.buy') }}
                    </button>
                </li>
                }
            </ul>
            <app-pmd-cursor-rail [list]="list" />
        </div>
    `,
    styles: [
        `
            /* The dialog gives this element its height; the list takes what
               the line over it leaves. */
            :host {
                display: flex;
                flex-direction: column;
                min-height: 0;
            }

            .bar {
                display: flex;
                flex-wrap: wrap;
                align-items: baseline;
                gap: 2px 12px;
                margin-bottom: 4px;
            }

            .balance {
                flex: none;
                margin: 0;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.3;
                color: var(--pmd-info);
            }

            .pane {
                display: flex;
                flex-direction: column;
                flex: 1 1 0;
                min-height: 0;
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .row {
                display: flex;
                align-items: center;
                gap: 8px;
                padding: 4px;
                border-bottom: 1px solid rgba(255, 255, 255, 0.12);
            }

            .row.pmd-cursor-active {
                background: rgba(128, 216, 255, 0.14);
            }

            .lines {
                display: flex;
                flex-direction: column;
                flex: 1 1 auto;
                min-width: 0;
            }

            .row-title {
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .row-detail,
            .row-state {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            .row-detail {
                opacity: 0.8;
            }

            .row-state {
                color: var(--pmd-gold);
            }

            .action {
                flex: none;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                padding: 6px 10px;
            }

            .action[aria-disabled='true'] {
                opacity: 0.6;
            }

            /* Room for two lines, so a result never takes a row off the list. */
            .notice {
                flex: 1 1 calc(180px * var(--ui-font-scale, 1));
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                min-height: 2.6em;
                color: var(--pmd-info);
            }
        `,
    ],
})
export class DojoPrizeWallComponent {
    private readonly trans = inject(TranslationService);
    private readonly wall = inject(DojoPrizeService);
    private readonly crashReports = inject(CrashReportService);

    /** The dojo record, null until the dialog has read it. */
    readonly record = model<PmdDojoRecord | null>(null);

    protected readonly prizes = DOJO_PRIZES;
    protected readonly notice = signal('');
    /** One purchase at a time: a double tap must not read as "already yours". */
    private busy = false;

    constructor() {
        // Anything paid for but never handed over (a tab that closed between
        // the two) is delivered on the way in.
        this.wall.reconcile().catch(this.crashReports.reportRejection('DojoPrizeWall.reconcile'));
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    protected tickets(): number {
        return this.record()?.tickets ?? 0;
    }

    protected nameOf(prize: DojoPrize): string {
        return prize.kind === 'furniture'
            ? itemNameText(prize.furnitureId, (key, params) => this.t(key, params))
            : this.t(wardrobeKey(prize.accessoryId));
    }

    protected aboutLine(prize: DojoPrize): string {
        return this.t(`story.dojo.prizes.about.${prize.id}`);
    }

    protected owned(prize: DojoPrize): boolean {
        return dojoPrizesOwned(this.record()).includes(prize.id);
    }

    protected buyable(prize: DojoPrize): boolean {
        return !this.owned(prize) && this.tickets() >= prize.cost;
    }

    /** Price first, then what stands between the player and the prize. */
    protected stateLine(prize: DojoPrize): string {
        if (this.owned(prize)) return this.t('story.dojo.prizes.owned');
        const price = this.t('story.dojo.prizes.price', { n: prize.cost });
        const short = prize.cost - this.tickets();
        return short > 0 ? `${price} · ${this.t('story.dojo.prizes.short', { n: short })}` : price;
    }

    protected actionAria(prize: DojoPrize): string {
        const name = this.nameOf(prize);
        return this.buyable(prize)
            ? this.t('story.dojo.prizes.buy-a11y', { name, n: prize.cost })
            : `${name} — ${this.stateLine(prize)}`;
    }

    /** Mouse hover moves the cursor; a tap does not (doc 29 §3.4). */
    protected hoverRow(event: PointerEvent, list: { pointTo(i: number): void }, index: number): void {
        if (event.pointerType !== 'mouse') return;
        list.pointTo(index);
    }

    protected async buy(prize: DojoPrize): Promise<void> {
        if (this.busy) return;
        this.busy = true;
        try {
            const result = await this.wall.buy(prize.id);
            this.record.set(result.record);
            this.notice.set(this.describe(result, prize));
        } catch (error) {
            this.crashReports.reportRejection('DojoPrizeWall.buy')(error);
            await this.explainFailure(prize);
        } finally {
            this.busy = false;
        }
    }

    /** The purchase threw: the record says whether the tickets were spent. */
    private async explainFailure(prize: DojoPrize): Promise<void> {
        const record = await this.wall.ledger().catch(() => null);
        if (record) this.record.set(record);
        const key = this.owned(prize) ? 'story.dojo.prizes.failed-paid' : 'story.dojo.prizes.failed';
        this.notice.set(this.t(key, { name: this.nameOf(prize) }));
    }

    private describe(result: DojoPurchase, prize: DojoPrize): string {
        const name = this.nameOf(prize);
        if (result.ok) {
            const left = this.t('story.dojo.prizes.left', { n: result.record.tickets });
            return `${this.t(DELIVERED[result.delivery], { name })} ${left}`;
        }
        switch (result.reason) {
            case 'short':
                return this.t('story.dojo.prizes.refused-short', { name, n: result.short });
            case 'owned':
                return this.t('story.dojo.prizes.refused-owned', { name });
            case 'unknown':
                return this.t('story.dojo.prizes.refused-unknown', { name });
        }
    }
}
