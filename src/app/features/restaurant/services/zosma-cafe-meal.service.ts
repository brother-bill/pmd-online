import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import type { CafeServedEvent } from '../lib/kitchen/zosma-cafe';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { SaveService } from '../../../core/services/save/save.service';
import { RestaurantRecordsService } from './restaurant-records.service';
import { ZosmaCafeService } from './zosma-cafe.service';

/** What became of this visitor's served order: eaten and paid, not affordable any more, or a failed write. */
export type CafeMealOutcome = 'eaten' | 'short' | 'failed';

/**
 * A Zosma café order turning `served`, on this client (#4189, doc 75 §2.6,
 * §4.3): the visitor pays and eats, the crew earns its wage. Nothing moves
 * between players, so api-time has no part in it.
 *
 *  - **My order** (`mine`): `BALANCE.cafeMeal.price` goes to a SINK
 *    (`SaveService.spendMoney`, the affordability check and the debit in one
 *    mutation), and then the meal stamp is written
 *    (`RestaurantRecordsService.eatMeal`), replacing any meal before it. A
 *    balance that no longer covers the price eats nothing. A stamp that fails
 *    to write hands the Poké back.
 *  - **Someone else's order, me on the crew** (`crew && !mine`): one wage
 *    (`creditWage`), under the day's cap.
 *
 * Pay on serve, so a canceled order costs nothing. The served events are
 * `ZosmaCafeService.onServed`'s (once per order this client saw turn served),
 * which this service listens to from the moment it exists; the café room's
 * scene builds it, as that room is the only place an order is served.
 */
@Injectable({ providedIn: 'root' })
export class ZosmaCafeMealService {
    private readonly cafe = inject(ZosmaCafeService);
    private readonly save = inject(SaveService);
    private readonly records = inject(RestaurantRecordsService);
    private readonly crashReports = inject(CrashReportService);

    private readonly _money = signal<number | null>(null);
    /** This player's carried Poké as last read (`refreshMoney`), or `null` before the first read. */
    readonly money = this._money.asReadonly();

    private readonly _lastMeal = signal<{ order: string; dish: string; outcome: CafeMealOutcome } | null>(null);
    /** What the last of my served orders came to, for the order board to say. */
    readonly lastMeal = this._lastMeal.asReadonly();

    constructor() {
        const listener = (event: CafeServedEvent): void => {
            this.served(event).catch(this.crashReports.reportRejection('zosma-cafe/served'));
        };
        this.cafe.onServed = listener;
        inject(DestroyRef).onDestroy(() => {
            if (this.cafe.onServed === listener) this.cafe.onServed = undefined;
        });
    }

    /** Whether the meal's price is covered by the balance last read: what the order board offers Order on. */
    canAfford(): boolean {
        const money = this._money();
        return money !== null && money >= BALANCE.cafeMeal.price;
    }

    /** Read the carried Poké again (the counter calls it as it opens). */
    async refreshMoney(): Promise<void> {
        this._money.set((await this.save.getProfile()).money);
    }

    /** One order turned served (see the class doc). */
    async served(event: CafeServedEvent): Promise<void> {
        if (event.mine) await this.eat(event.order.id, event.order.dish);
        else if (event.crew) await this.records.creditWage();
    }

    private async eat(order: string, dish: string): Promise<void> {
        const price = BALANCE.cafeMeal.price;
        if (!(await this.save.spendMoney(price))) {
            this._lastMeal.set({ order, dish, outcome: 'short' });
            await this.refreshMoney();
            return;
        }
        try {
            await this.records.eatMeal(dish);
            this._lastMeal.set({ order, dish, outcome: 'eaten' });
        } catch (error) {
            this.crashReports.reportRejection('zosma-cafe/eat-meal')(error);
            await this.save.earnMoney(price);
            this._lastMeal.set({ order, dish, outcome: 'failed' });
        }
        await this.refreshMoney();
    }
}
