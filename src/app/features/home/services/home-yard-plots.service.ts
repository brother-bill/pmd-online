import { Injectable, inject } from '@angular/core';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { yardPlotPrice } from '../../../shared/config/home/yard-plots.config';
import type { YardPlot, YardPlotId } from '../../../shared/config/home/yard-plots.config';
import { EXTERIOR_ID, nextYardPlot, savedSize, yardShape } from '../../../shared/lib/home-layout/placement';
import { HomeService } from './home.service';

/**
 * Yard upgrades at Persian's counter (#4606, part 2): the base camp's yard
 * bought up a size at a time, past what the house tier gives.
 *
 * One row is on sale at a time: the first offered `YARD_PLOTS` row the yard
 * does not already hold (`nextYardPlot`). So a tier-4 owner, whose own yard
 * is already 13×13, is offered 15×15 directly once that row is on sale.
 *
 * Only past the cabin deed (tier 1 or more): the tier-0 campsite is a tent
 * on bare ground, with no editable yard to grow.
 *
 * Not recorded in the unlock ledger, by decision: this is a money purchase
 * like a terrain re-pick, and a new ledger kind would be a contract change
 * and an api-time deploy. The bank's own receipt (`deedPurchase`) is what
 * makes it recoverable.
 */

export type YardPlotRefusal = 'no-next-plot' | 'needs-cabin' | 'not-enough-banked';

export type YardPlotResult =
    | { ok: true; plot: YardPlot }
    | { ok: false; reason: YardPlotRefusal };

/** Persian's line for each refusal. Literal keys, so the i18n gate reads them. */
const REFUSAL_KEYS: Readonly<Record<YardPlotRefusal, string>> = {
    'no-next-plot': 'story.home.yard.refused.no-next-plot',
    'needs-cabin': 'story.home.yard.refused.needs-cabin',
    'not-enough-banked': 'story.home.yard.refused.not-enough-banked',
};

export function yardPlotRefusalKey(reason: YardPlotRefusal): string {
    return REFUSAL_KEYS[reason];
}

/** Each row's name at the counter. Literal keys, as above. */
const NAME_KEYS: Readonly<Record<YardPlotId, string>> = {
    ring: 'story.home.yard.plot.ring',
    'farm-strip': 'story.home.yard.plot.farm-strip',
    wide: 'story.home.yard.plot.wide',
    full: 'story.home.yard.plot.full',
};

export function yardPlotNameKey(id: YardPlotId): string {
    return NAME_KEYS[id];
}

/** What the counter shows about the yard: where it stands and what is next. */
export interface YardPlotStanding {
    /** The yard as it is now (`yardShape`: the tier's size or the bought one). */
    current: { w: number; h: number };
    /** The next row on sale, or none when the yard is as big as Persian sells. */
    next?: YardPlotOffer;
}

export interface YardPlotOffer {
    plot: YardPlot;
    price: number;
    /** The vault covers it. Buy stays live either way; Persian says why. */
    affordable: boolean;
}

@Injectable({ providedIn: 'root' })
export class HomeYardPlotsService {
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly homes = inject(HomeService);

    /**
     * The yard section's state, or null before the cabin deed (no yard to
     * sell for).
     */
    async standing(): Promise<YardPlotStanding | null> {
        const [home, profile] = await Promise.all([this.save.getHome(), this.save.getProfile()]);
        const tier = home.tier ?? -1;
        if (tier < 1) return null;
        const yard = savedSize((home.rooms ?? []).find(room => room['id'] === EXTERIOR_ID));
        const current = yardShape(tier, yard);
        const plot = nextYardPlot(tier, yard);
        if (!plot) return { current };
        const price = yardPlotPrice(plot.id);
        return {
            current,
            next: { plot, price, affordable: (profile.bankMoney ?? 0) >= price },
        };
    }

    /** Buy the row on offer. Paid from the bank; refunded if the yard cannot grow. */
    async buy(id: YardPlotId): Promise<YardPlotResult> {
        const home = await this.save.getHome();
        const tier = home.tier ?? -1;
        if (tier < 1) return { ok: false, reason: 'needs-cabin' };
        const yard = savedSize((home.rooms ?? []).find(room => room['id'] === EXTERIOR_ID));
        const plot = nextYardPlot(tier, yard);
        if (plot?.id !== id) return { ok: false, reason: 'no-next-plot' };
        const purchase = await this.save.buyYardPlot(plot.id, yardPlotPrice(plot.id));
        if (purchase === 'stale') return { ok: false, reason: 'no-next-plot' };
        if (purchase === 'short') return { ok: false, reason: 'not-enough-banked' };
        // The bigger yard goes to the cloud save and to the published home.
        this.sync.markDirty();
        this.homes.markDirty();
        return { ok: true, plot };
    }
}
