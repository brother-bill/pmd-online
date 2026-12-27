import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    effect,
    inject,
    input,
    output,
    signal,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { Listbox, Option } from '@angular/aria/listbox';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { CafeOrder } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { getDish } from '../../../../../shared/config/cafe/recipes.config';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { CAFE_MEAL_KEYS, cafeMealBuff } from '../../../../../shared/config/cafe/cafe-meals.config';
import { cafeMealBellyBonus } from '../../../../../shared/lib/cafe-meal/cafe-meal';
import type { CafeMealOutcome } from '../../../services/zosma-cafe-meal.service';
import { isOpenOrder } from '../../../lib/kitchen/zosma-cafe';
import { bridgeListboxPad } from './listbox-pad-bridge';
import { CAFE_ORDER_STATE_KEYS } from './zosma-cafe-orders.component';

/**
 * The visitor's order board (doc 75 §2.5): the head chef's menu, Order, and
 * then the one order this visitor may have open, with Cancel while it is
 * only placed.
 *
 * Shown by the counter only while the café is open with its head chef
 * present (`cafeIsServing`); it does not decide that itself.
 *
 * The menu is an Angular Aria listbox, single choice, selection following
 * the cursor: arrows (or the d-pad, forwarded as arrows) move AND choose, so
 * a pad needs no extra press, and Home, End and typing a dish's first
 * letters jump. The choice is said in words on the Order button ("Order
 * Steak") as well as by the listbox's `aria-selected`, and drawn with a
 * glyph rather than colour. With an order open the listbox goes read-only
 * and says why: one order at a time.
 *
 * The price is said up front, paid when the order is served (doc 75 §2.6),
 * and Order is offered only while the carried Poké covers it. The chosen
 * dish's meal is said in words under the list (§4.3), and once served, what
 * became of it: eaten and paid, or not, and why.
 */
/** What became of a served order's meal, said after "Your Steak was served." */
export const CAFE_MEAL_OUTCOME_KEYS: Readonly<Record<CafeMealOutcome, string>> = {
    eaten: 'story.zosma.cafe.board.eaten',
    short: 'story.zosma.cafe.board.unpaid',
    failed: 'story.zosma.cafe.board.failed',
};

@Component({
    selector: 'app-zosma-cafe-order-board',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, Listbox, Option],
    template: `
        <h3 class="heading" [id]="headingId">{{ t('story.zosma.cafe.board.heading') }}</h3>
        @if (dishes().length === 0) {
            <p class="note">{{ t('story.zosma.cafe.board.noMenu') }}</p>
        } @else {
            <p class="note price">{{ t('story.zosma.cafe.board.price', { price }) }}</p>
            <ul
                #list
                class="menu"
                ngListbox
                data-pmd-arrow-owner
                focusMode="roving"
                selectionMode="follow"
                [readonly]="openOrder() !== null"
                [attr.aria-labelledby]="headingId"
                [attr.aria-describedby]="openOrder() ? noteId : null"
                [(values)]="choice">
                @for (dish of dishes(); track dish.id) {
                    <li class="dish" ngOption #opt="ngOption" [value]="dish.id" [label]="dish.name" [attr.data-value]="dish.id">
                        <span class="mark" aria-hidden="true">{{ opt.selected() ? '▶' : '·' }}</span>
                        {{ dish.name }}
                    </li>
                }
            </ul>
            @if (mealLine(); as line) {
                <p class="note meal">{{ line }}</p>
            }
        }
        @if (openOrder(); as order) {
            <p class="status" [id]="noteId">
                {{ t('story.zosma.cafe.board.yours', { dish: dishName(order.dish), state: stateName(order) }) }}
                {{ t('story.zosma.cafe.board.oneAtATime') }}
            </p>
            @if (order.st === 'placed') {
                <button type="button" libGameBtn variant="secondary" class="cancel" (click)="cancelOrder.emit(order.id)">
                    {{ t('story.zosma.cafe.board.cancel', { dish: dishName(order.dish) }) }}
                </button>
            }
        } @else {
            @if (servedOrder(); as served) {
                <p class="status">
                    {{ t('story.zosma.cafe.board.served', { dish: dishName(served.dish) }) }}
                    @if (mealOutcomeKey(served); as outcome) {
                        {{ t(outcome, { price }) }}
                    }
                </p>
            }
            @if (short()) {
                <p class="note short">{{ t('story.zosma.cafe.board.short', { price, money: money() }) }}</p>
            }
            @if (dishes().length > 0) {
                <button
                    type="button"
                    libGameBtn
                    class="order"
                    [attr.aria-disabled]="!canOrder() || null"
                    (click)="placeOrder()">
                    {{ orderLabel() }}
                </button>
            }
        }
    `,
    styles: [
        `
            :host {
                display: block;
            }
            .heading {
                margin: 8px 0 4px;
                font-size: max(var(--ui-text-floor, 0px), 0.8125rem);
                line-height: 1.4;
                color: var(--pmd-gold);
            }
            .note,
            .status {
                margin: 4px 0;
                font-size: max(var(--ui-text-floor, 0px), 0.75rem);
                line-height: 1.5;
            }
            .menu {
                list-style: none;
                margin: 0 0 6px;
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: 2px;
            }
            .dish {
                display: flex;
                align-items: center;
                gap: 6px;
                min-height: 32px;
                padding: 2px 8px;
                font-size: max(var(--ui-text-floor, 0px), 0.75rem);
                line-height: 1.5;
                cursor: pointer;
            }
            .mark {
                width: 1em;
                color: var(--pmd-gold);
            }
            [aria-disabled='true'] {
                opacity: 0.5;
                cursor: default;
            }
        `,
    ],
})
export class ZosmaCafeOrderBoardComponent {
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);

    /** The dishes on the menu, in the head chef's order (`cafeMenu`). */
    readonly menu = input.required<readonly string[]>();
    /** This visitor's order: open, or the last one served, or none. */
    readonly myOrder = input<CafeOrder | null>(null);
    /** Whether the café would take an order of `dish` from us now (`cafeCanOrder`). */
    readonly canOrderDish = input.required<(dish: string) => boolean>();
    /** This visitor's carried Poké, or `null` before it is read: no Order until it is known to cover the price. */
    readonly money = input<number | null>(null);
    /** What the last of this visitor's served orders came to (`ZosmaCafeMealService.lastMeal`). */
    readonly lastMeal = input<{ order: string; outcome: CafeMealOutcome } | null>(null);
    readonly order = output<string>();
    readonly cancelOrder = output<string>();

    private static nextId = 0;
    protected readonly headingId = `zosma-cafe-board-${ZosmaCafeOrderBoardComponent.nextId}`;
    protected readonly noteId = `zosma-cafe-board-note-${ZosmaCafeOrderBoardComponent.nextId++}`;

    protected readonly dishes = computed(() => this.menu().map(id => ({ id, name: this.dishName(id) })));
    protected readonly choice = signal<string[]>([]);
    protected readonly openOrder = computed(() => {
        const order = this.myOrder();
        return order && isOpenOrder(order) ? order : null;
    });
    protected readonly servedOrder = computed(() => {
        const order = this.myOrder();
        return order && !isOpenOrder(order) ? order : null;
    });
    private readonly chosen = computed(() => {
        const id = this.choice()[0];
        return id !== undefined && this.menu().includes(id) ? id : null;
    });
    /** A dish's price, paid on serve into a sink (doc 75 §2.6). */
    protected readonly price = BALANCE.cafeMeal.price;
    /** The carried Poké is known and does not cover the price. */
    protected readonly short = computed(() => {
        const money = this.money();
        return money !== null && money < this.price;
    });
    protected readonly canOrder = computed(() => {
        const dish = this.chosen();
        const money = this.money();
        return dish !== null && money !== null && money >= this.price && this.canOrderDish()(dish);
    });
    /** What the chosen dish's meal does, in words (doc 75 §4.3). */
    protected readonly mealLine = computed(() => {
        const dish = this.chosen();
        const buff = dish === null ? null : cafeMealBuff(dish);
        if (dish === null || buff === null) return null;
        return this.t(CAFE_MEAL_KEYS[buff].board, {
            dish: this.dishName(dish),
            bonus: cafeMealBellyBonus(dish),
            floors: BALANCE.cafeMeal.floors,
        });
    });
    protected readonly orderLabel = computed(() => {
        const dish = this.chosen();
        return dish === null
            ? this.t('story.zosma.cafe.board.pick')
            : this.t('story.zosma.cafe.board.order', { dish: this.dishName(dish) });
    });

    private readonly list = viewChild<ElementRef<HTMLElement>>('list');

    constructor() {
        // The first dish is chosen to start with, so Order always names one.
        effect(() => {
            const menu = this.menu();
            if (this.chosen() === null && menu.length > 0) this.choice.set([menu[0]]);
        });
        let unbridge: (() => void) | null = null;
        effect(() => {
            unbridge?.();
            const list = this.list()?.nativeElement;
            unbridge = list ? bridgeListboxPad(list, direction => this.dialogs.walkFocus(direction)) : null;
        });
        inject(DestroyRef).onDestroy(() => unbridge?.());
    }

    protected placeOrder(): void {
        const dish = this.chosen();
        if (dish !== null && this.canOrder()) this.order.emit(dish);
    }

    protected dishName(id: string): string {
        const dish = getDish(id);
        return dish ? this.t(dish.nameKey) : id;
    }

    /** The line for what became of a served order's meal, when this client saw it served. */
    protected mealOutcomeKey(order: CafeOrder): string | null {
        const meal = this.lastMeal();
        return meal?.order === order.id ? CAFE_MEAL_OUTCOME_KEYS[meal.outcome] : null;
    }

    protected stateName(order: CafeOrder): string {
        return this.t(CAFE_ORDER_STATE_KEYS[order.st]);
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }
}
