import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { CafeOrder } from '@singularity/pmd-contracts';
import { getDish } from '../../../../../shared/config/cafe/recipes.config';
import { isOpenOrder } from '../../../lib/kitchen/zosma-cafe';

/** Literal keys, so `validate:story-keys` sees each order state. */
export const CAFE_ORDER_STATE_KEYS: Readonly<Record<CafeOrder['st'], string>> = {
    placed: 'story.zosma.cafe.order.state.placed',
    cooking: 'story.zosma.cafe.order.state.cooking',
    ready: 'story.zosma.cafe.order.state.ready',
    served: 'story.zosma.cafe.order.state.served',
};

/** The crew's mark buttons, by the state an order moves to (doc 75 §2.5). */
const MARK_KEYS = {
    cooking: 'story.zosma.cafe.orders.markCooking',
    ready: 'story.zosma.cafe.orders.markReady',
    served: 'story.zosma.cafe.orders.markServed',
} as const;
const MARK_ARIA_KEYS = {
    cooking: 'story.zosma.cafe.orders.markCookingAria',
    ready: 'story.zosma.cafe.orders.markReadyAria',
    served: 'story.zosma.cafe.orders.markServedAria',
} as const;

export type CafeMark = keyof typeof MARK_KEYS;

/** The marks the crew may give an order now: forward only, as `cafeCanMarkOrder` allows. */
const NEXT: Readonly<Record<CafeOrder['st'], readonly CafeMark[]>> = {
    placed: ['cooking'],
    cooking: ['ready', 'served'],
    ready: ['served'],
    served: [],
};

/** A crew member's mark: the order, and the state it moves to. */
export interface CafeMarkEvent {
    order: string;
    st: CafeMark;
}

/**
 * The café's order book as the crew sees it (doc 75 §2.5): each open order,
 * who placed it (a party-mate by team name, anyone else by pseudonym), its
 * state in words, and a button for each next state. A plain list of native buttons, so Tab,
 * the pad's walk and a tap all reach each one, and every button's name says
 * which order it moves and where ("Mark Steak for Bea as cooking"), so a
 * screen reader never hears three bare "Cooking" buttons in a row.
 */
@Component({
    selector: 'app-zosma-cafe-orders',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective],
    template: `
        <h3 class="heading" [id]="headingId">{{ t('story.zosma.cafe.orders.heading', { n: open().length }) }}</h3>
        @if (open().length === 0) {
            <p class="empty">{{ t('story.zosma.cafe.orders.empty') }}</p>
        } @else {
            <ul class="orders" [attr.aria-labelledby]="headingId">
                @for (row of rows(); track row.id) {
                    <li class="order">
                        <span class="what">{{ row.line }}</span>
                        <span class="actions">
                            @for (mark of row.marks; track mark.st) {
                                <button
                                    type="button"
                                    libGameBtn
                                    variant="secondary"
                                    class="small"
                                    [attr.aria-label]="mark.aria"
                                    (click)="markOrder.emit({ order: row.id, st: mark.st })">
                                    {{ mark.label }}
                                </button>
                            }
                        </span>
                    </li>
                }
            </ul>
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
            .empty {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), 0.75rem);
                line-height: 1.5;
            }
            .orders {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: 4px;
            }
            .order {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: space-between;
                gap: 6px;
                font-size: max(var(--ui-text-floor, 0px), 0.75rem);
                line-height: 1.5;
            }
            .actions {
                display: flex;
                gap: 4px;
            }
            .lib-game-btn.small {
                font-size: max(var(--ui-text-floor, 0px), 0.6875rem);
                padding: 6px 10px;
                min-height: 32px;
            }
        `,
    ],
})
export class ZosmaCafeOrdersComponent {
    private readonly trans = inject(TranslationService);

    readonly orders = input.required<readonly CafeOrder[]>();
    /** A world peer's name: a party-mate's team name, anyone else's pseudonym. */
    readonly aliasOf = input.required<(peer: string) => string>();
    readonly markOrder = output<CafeMarkEvent>();

    private static nextId = 0;
    protected readonly headingId = `zosma-cafe-orders-${ZosmaCafeOrdersComponent.nextId++}`;

    protected readonly open = computed(() => this.orders().filter(isOpenOrder));
    protected readonly rows = computed(() =>
        this.open().map(order => {
            const dish = this.dishName(order.dish);
            const name = this.aliasOf()(order.from);
            return {
                id: order.id,
                line: this.t('story.zosma.cafe.orders.line', {
                    dish,
                    name,
                    state: this.t(CAFE_ORDER_STATE_KEYS[order.st]),
                }),
                marks: NEXT[order.st].map(st => ({
                    st,
                    label: this.t(MARK_KEYS[st]),
                    aria: this.t(MARK_ARIA_KEYS[st], { dish, name }),
                })),
            };
        }),
    );

    private dishName(id: string): string {
        const dish = getDish(id);
        return dish ? this.t(dish.nameKey) : id;
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }
}
