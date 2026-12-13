import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HomeYardPlotsService, yardPlotNameKey, yardPlotRefusalKey } from './home-yard-plots.service';
import { HomeService } from './home.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { YARD_PLOTS, campYardLimit, yardHolds } from '../../../shared/config/home/yard-plots.config';
import { CAMP_IDS, sanitizeBaseTerrain } from '../../../shared/config/terrain-registry';
import { growHomeRooms } from '../../../shared/lib/home-layout/home-growth';

type Purchase = 'bought' | 'stale' | 'short';

function setup(seed: { tier?: number; yard?: { w: number; h: number }; banked?: number; purchase?: Purchase; terrain?: string }) {
    const tier = seed.tier;
    const home = {
        id: 'main',
        ...(tier === undefined ? {} : { tier, rooms: growHomeRooms(tier, [], seed.yard) }),
        ...(seed.terrain === undefined ? {} : { terrain: seed.terrain }),
    };
    const buyYardPlot = vi.fn(async (): Promise<Purchase> => seed.purchase ?? 'bought');
    const syncDirty = vi.fn();
    const publishDirty = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            {
                provide: SaveService,
                useValue: {
                    getHome: async () => home,
                    getProfile: async () => ({ money: 0, bankMoney: seed.banked ?? 0 }),
                    buyYardPlot,
                },
            },
            { provide: SyncService, useValue: { markDirty: syncDirty } },
            { provide: HomeService, useValue: { markDirty: publishDirty } },
        ],
    });
    return { service: TestBed.inject(HomeYardPlotsService), buyYardPlot, syncDirty, publishDirty };
}

afterEach(() => TestBed.resetTestingModule());

describe('HomeYardPlotsService (#4606)', () => {
    it('offers nothing before the cabin deed: a campsite has no yard to grow', async () => {
        for (const tier of [undefined, 0]) {
            expect(await setup({ tier }).service.standing()).toBeNull();
            TestBed.resetTestingModule();
        }
    });

    it('offers the ring to a cabin with its own 7×7 yard, priced from BALANCE', async () => {
        const { service } = setup({ tier: 1, banked: BALANCE.yardPlots.ring.price });
        expect(await service.standing()).toEqual({
            current: { w: 7, h: 7 },
            next: { plot: YARD_PLOTS[0], price: BALANCE.yardPlots.ring.price, affordable: true },
        });
    });

    it('says when the vault is short, without hiding the offer', async () => {
        const { service } = setup({ tier: 1, banked: BALANCE.yardPlots.ring.price - 1 });
        expect((await service.standing())?.next?.affordable).toBe(false);
    });

    it('offers only the next row the yard does not hold', async () => {
        const { service } = setup({ tier: 2, yard: { w: 9, h: 9 } });
        expect((await service.standing())?.next?.plot.id).toBe('farm-strip');
    });

    it('skips what the tier already gives: a tier-4 yard is past every row on sale', async () => {
        // Tier 4's own yard is 13×13 and so holds `wide`. The only row past it
        // is `full`, which is not on sale yet; once it is, it is offered here
        // directly, never the smaller rows.
        const offered: string[] = YARD_PLOTS.filter(plot => plot.offered).map(plot => plot.id);
        const { service } = setup({ tier: 4 });
        const standing = await service.standing();
        expect(standing?.current).toEqual({ w: 13, h: 13 });
        expect(standing?.next?.plot.id).toBe(offered.includes('full') ? 'full' : undefined);
    });

    it('stops at the camp\'s limit, and names the ground on every camp below the largest (#6142)', async () => {
        // 19×19 on Forest, Snow, Cliff, Canyon and Cave Stop, 17×17 on the
        // Spring, 15×15 on the Garden; a stored value that is no camp reads
        // as the camp it resolves to.
        for (const terrain of [undefined, ...CAMP_IDS, 'tiny-woods-not-a-camp']) {
            const camp = sanitizeBaseTerrain(terrain);
            const limit = campYardLimit(camp);
            const current = { w: limit.w, h: limit.h };
            const { service, buyYardPlot } = setup({ tier: 1, yard: current, terrain, banked: 1_000_000 });
            expect(await service.standing(), String(terrain)).toEqual(limit.id === 'grand' ? { current } : { current, stoppedBy: camp });
            for (const id of YARD_PLOTS.filter(plot => !yardHolds(limit, plot)).map(plot => plot.id)) {
                expect(await service.buy(id), `${String(terrain)} ${id}`).toEqual({ ok: false, reason: 'no-next-plot' });
            }
            expect(buyYardPlot).not.toHaveBeenCalled();
            TestBed.resetTestingModule();
        }
    });

    it('offers the 17×17 next to a 15×15 yard on a camp that sells it, and the 19×19 only after it (#6142)', async () => {
        for (const terrain of [undefined, ...CAMP_IDS, 'tiny-woods-not-a-camp']) {
            const camp = sanitizeBaseTerrain(terrain);
            const sellsBroad = yardHolds(campYardLimit(camp), { w: 17, h: 17 });
            const { service, buyYardPlot } = setup({ tier: 1, yard: { w: 15, h: 15 }, terrain, banked: 1_000_000 });
            const standing = await service.standing();
            if (sellsBroad) {
                // Snow, Cliff, Canyon, Cave Stop and the Spring.
                expect(standing?.next?.plot.id, String(terrain)).toBe('broad');
                expect(await service.buy('grand'), String(terrain)).toEqual({ ok: false, reason: 'no-next-plot' });
            } else {
                expect(standing, String(terrain)).toEqual({ current: { w: 15, h: 15 }, stoppedBy: camp });
                for (const id of ['broad', 'grand'] as const) {
                    expect(await service.buy(id), `${String(terrain)} ${id}`).toEqual({ ok: false, reason: 'no-next-plot' });
                }
            }
            expect(buyYardPlot).not.toHaveBeenCalled();
            TestBed.resetTestingModule();
        }
    });

    it('buys the row on offer, then marks the save and the published home dirty', async () => {
        const { service, buyYardPlot, syncDirty, publishDirty } = setup({ tier: 1 });
        expect(await service.buy('ring')).toEqual({ ok: true, plot: YARD_PLOTS[0] });
        expect(buyYardPlot).toHaveBeenCalledWith('ring', BALANCE.yardPlots.ring.price);
        expect(syncDirty).toHaveBeenCalled();
        expect(publishDirty).toHaveBeenCalled();
    });

    it('refuses a campsite before the save is asked', async () => {
        const { service, buyYardPlot } = setup({ tier: 0 });
        expect(await service.buy('ring')).toEqual({ ok: false, reason: 'needs-cabin' });
        expect(buyYardPlot).not.toHaveBeenCalled();
    });

    it('refuses a row that is not the next one, before the save is asked', async () => {
        const { service, buyYardPlot } = setup({ tier: 1 });
        expect(await service.buy('wide')).toEqual({ ok: false, reason: 'no-next-plot' });
        expect(buyYardPlot).not.toHaveBeenCalled();
    });

    it('maps the save answers to Persian refusals, and publishes nothing for them', async () => {
        for (const [purchase, reason] of [['short', 'not-enough-banked'], ['stale', 'no-next-plot']] as const) {
            const { service, publishDirty } = setup({ tier: 1, purchase });
            expect(await service.buy('ring')).toEqual({ ok: false, reason });
            expect(publishDirty).not.toHaveBeenCalled();
            TestBed.resetTestingModule();
        }
    });

    it('keys every row name and refusal', () => {
        for (const plot of YARD_PLOTS) expect(yardPlotNameKey(plot.id)).toBe(`story.home.yard.plot.${plot.id}`);
        for (const reason of ['no-next-plot', 'needs-cabin', 'not-enough-banked'] as const) {
            expect(yardPlotRefusalKey(reason)).toBe(`story.home.yard.refused.${reason}`);
        }
    });
});
