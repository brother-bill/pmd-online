import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { YardPrizeService } from '../../../services/yard-prize.service';
import type { YardPurchase } from '../../../services/yard-prize.service';
import { yardPrizesOffered } from '../../../config/yard-prizes';
import type { YardPrize } from '../../../config/yard-prizes';
import { furnitureConverts, warePicture } from '../../../../../shared/config/pack-assets';
import type { YardRecords } from '../../../../../shared/lib/minigames/yard-tickets';
import { PmdCursorListDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { AutoScrollOverflowDirective } from '../../../../../shared/directives/auto-scroll-overflow.directive';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * Munchlax's prize wall (doc 26 §5) — the table dialog's second tab.
 *
 * One windowed cursor list, one row per prize: its name, its one-liner, and
 * a state line that says in words what the button can do — the price, and
 * then "owned" or "N more needed". Nothing is carried by
 * colour or by a disabled look alone (WCAG 1.4.1).
 *
 * The buy button stays focusable when it cannot buy (`aria-disabled`, never
 * `[disabled]`), for the dojo ladder's reason: a row that cannot take focus
 * breaks the cursor's "index n is row n". Pressing it anyway is answered in
 * the notice line — a refusal the player can read, not a button that is
 * silently dead.
 */
@Component({
    selector: 'app-yard-prize-wall',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, 
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
        AutoScrollOverflowDirective,
    ],
    template: `
        <p class="balance">{{ t('story.yard.prizes.balance', { n: tickets() }) }}</p>
        <div class="pane">
            <ul
                class="rows"
                [appPmdCursorList]="prizes"
                pageSize="auto"
                #list="appPmdCursorList"
                [ariaLabel]="t('story.yard.prizes.list')">
                @for (slot of list.window(); track slot.item.id) { @let prize = slot.item;
                <li class="row" [appPmdCursorRow]="slot">
                    @if (pictured) {
                    <span class="picture">@if (pictureOf(prize); as src) { <img [src]="src" alt="" loading="lazy" /> }</span>
                    }
                    <span class="lines">
                        <span class="row-title" appAutoScrollLine>{{ t(prize.nameKey) }}</span>
                        <span class="row-detail" appAutoScrollLine>{{ t(prize.blurbKey) }}</span>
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
                        {{ actionLabel(prize) }}
                    </button>
                </li>
                }
            </ul>
            <app-pmd-cursor-rail [list]="list" />
        </div>
        <!-- Always in the DOM: a live region that appears together with its
             first message is one many screen readers never announce. -->
        <p class="notice" role="status" aria-live="polite">{{ notice() }}</p>
    `,
    styles: [
        `
            :host {
                display: flex;
                flex-direction: column;
                flex: 1 1 auto;
                min-height: 0;
            }

            .balance {
                margin: 0 0 8px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.3;
                color: var(--pmd-info);
            }

            /* The list takes whatever the dialog leaves it and windows its
               rows to fit (pageSize auto measures this box). */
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
                padding: 4px 0;
            }

            .picture {
                flex: none;
                width: 40px;
                height: 40px;
            }

            .picture img {
                width: 100%;
                height: 100%;
            }

            .lines {
                display: flex;
                flex-direction: column;
                flex: 1 1 auto;
                min-width: 0;
                gap: 2px;
            }

            .row-title {
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .row-detail,
            .row-state {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                opacity: 0.8;
            }

            .row-state {
                color: var(--pmd-gold-bright, #ffd54f);
                opacity: 1;
            }

            .action {
                flex: none;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                padding: 6px 10px;
            }

            .action[aria-disabled='true'] {
                opacity: 0.6;
            }

            .notice {
                margin: 6px 0 0;
                min-height: calc(14px * var(--ui-font-scale, 1));
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                color: var(--pmd-info);
            }
        `,
    ],
})
export class YardPrizeWallComponent {
    private readonly trans = inject(TranslationService);
    private readonly wall = inject(YardPrizeService);

    protected readonly prizes = yardPrizesOffered();
    /** With the packs' pieces on the wall each has its picture; the name beside it says the same. */
    protected readonly pictured = furnitureConverts();
    protected readonly pictureOf = ({ ware }: YardPrize): string | null => (ware ? warePicture(ware) : null);
    protected readonly ledger = signal<YardRecords | null>(null);
    protected readonly notice = signal('');
    /** One purchase at a time: a double tap must not read as "already yours". */
    private busy = false;

    constructor() {
        void this.load();
    }

    private async load(): Promise<void> {
        // Reconcile, not just read: anything paid for but never handed over
        // (a tab that closed between the two) is delivered on the way in.
        this.ledger.set(await this.wall.reconcile());
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    protected tickets(): number {
        return this.ledger()?.tickets ?? 0;
    }

    protected owned(prize: YardPrize): boolean {
        return this.ledger()?.prizes.includes(prize.id) ?? false;
    }

    protected buyable(prize: YardPrize): boolean {
        return !this.owned(prize) && this.tickets() >= prize.cost;
    }

    /** Price first, then what stands between the player and the prize. */
    protected stateLine(prize: YardPrize): string {
        if (this.owned(prize)) return this.t('story.yard.prizes.owned');
        const price = this.t('story.yard.prizes.price', { n: prize.cost });
        const short = prize.cost - this.tickets();
        return short > 0 ? `${price} · ${this.t('story.yard.prizes.short', { n: short })}` : price;
    }

    protected actionLabel(prize: YardPrize): string {
        if (this.owned(prize)) return this.t('story.yard.prizes.owned-action');
        return this.t('story.yard.prizes.buy');
    }

    protected actionAria(prize: YardPrize): string {
        const name = this.t(prize.nameKey);
        return this.buyable(prize)
            ? this.t('story.yard.prizes.buy-a11y', { name, n: prize.cost })
            : `${name} — ${this.stateLine(prize)}`;
    }

    /** Mouse hover moves the cursor; a tap does not (doc 29 §3.4). */
    protected hoverRow(event: PointerEvent, list: { pointTo(i: number): void }, index: number): void {
        if (event.pointerType !== 'mouse') return;
        list.pointTo(index);
    }

    protected async buy(prize: YardPrize): Promise<void> {
        if (this.busy) return;
        this.busy = true;
        try {
            const result = await this.wall.buy(prize.id);
            this.ledger.set(result.records);
            this.notice.set(this.describe(result, prize));
        } finally {
            this.busy = false;
        }
    }

    private describe(result: YardPurchase, prize: YardPrize): string {
        const name = this.t(prize.nameKey);
        if (!result.ok) {
            switch (result.reason) {
                case 'short':
                    return this.t('story.yard.prizes.refused-short', { name, n: result.short });
                case 'owned':
                    return this.t('story.yard.prizes.refused-owned', { name });
                case 'unknown':
                    return this.t('story.yard.prizes.refused-unknown', { name });
            }
        }
        const left = this.t('story.yard.prizes.left', { n: result.records.tickets });
        const delivered = {
            bag: 'story.yard.prizes.bought-bag',
            storage: 'story.yard.prizes.bought-storage',
            delivered: 'story.yard.prizes.bought',
            owed: 'story.yard.prizes.bought-owed',
            home: 'packRooms.wares.bought',
            unlocked: 'story.yard.prizes.bought-phrase',
        }[result.delivery];
        return `${this.t(delivered, { name })} ${left}`;
    }
}
