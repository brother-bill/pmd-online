import { TestBed } from '@angular/core/testing';
import { ShopRefreshService } from './shop-refresh.service';
import { BALANCE } from '../../../shared/config/balance.config';

/** The caller's day — the dialog passes DailyCycleService's key. */
const DAY = '2026-09-27';

describe('ShopRefreshService', () => {
    let service: ShopRefreshService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        service = TestBed.inject(ShopRefreshService);
    });

    it('should be created', () => {
        expect(service).toBeTruthy();
    });

    describe('getCostForNextRefresh', () => {
        it('should charge base cost for first refresh', () => {
            const cost = service.getCostForNextRefresh(0);
            expect(cost).toBe(BALANCE.shopRefresh.baseCost);
        });

        it('should apply exponential multiplier', () => {
            const cost0 = service.getCostForNextRefresh(0);
            const cost1 = service.getCostForNextRefresh(1);
            const cost2 = service.getCostForNextRefresh(2);

            expect(cost1).toBeCloseTo(cost0 * BALANCE.shopRefresh.costMultiplier);
            expect(cost2).toBeCloseTo(cost0 * Math.pow(BALANCE.shopRefresh.costMultiplier, 2));
        });

        it('should escalate quickly to natural cap', () => {
            const costs = [];
            for (let i = 0; i < BALANCE.shopRefresh.maxRefreshesPerDay; i++) {
                costs.push(service.getCostForNextRefresh(i));
            }
            // Each cost is higher than the last
            for (let i = 1; i < costs.length; i++) {
                expect(costs[i]).toBeGreaterThan(costs[i - 1]);
            }
        });
    });

    describe('canRefresh', () => {
        it('should allow refreshes up to the cap', () => {
            for (let i = 0; i < BALANCE.shopRefresh.maxRefreshesPerDay; i++) {
                expect(service.canRefresh(i)).toBe(true);
            }
        });

        it('should deny refresh at the cap', () => {
            expect(service.canRefresh(BALANCE.shopRefresh.maxRefreshesPerDay)).toBe(false);
        });
    });

    describe('refresh count tracking', () => {
        it('should return 0 for no record', () => {
            const count = service.getRefreshCountToday(undefined, 'items', DAY);
            expect(count).toBe(0);
        });

        it('should return 0 for old date', () => {
            const oldRecord = {
                dateUtc: '2020-01-01',
                counts: { items: 2 } as any,
            };
            const count = service.getRefreshCountToday(oldRecord, 'items', DAY);
            expect(count).toBe(0);
        });

        it('should record first refresh', () => {
            const updated = service.recordRefresh(undefined, 'items', DAY);
            expect(updated.counts.items).toBe(1);
        });

        it('should increment on same day', () => {
            let record = service.recordRefresh(undefined, 'items', DAY);
            expect(record.counts.items).toBe(1);

            record = service.recordRefresh(record, 'items', DAY);
            expect(record.counts.items).toBe(2);
        });

        it('should track different shop kinds independently', () => {
            let record = service.recordRefresh(undefined, 'items', DAY);
            record = service.recordRefresh(record, 'tms', DAY);
            record = service.recordRefresh(record, 'wares', DAY);

            expect(service.getRefreshCountToday(record, 'items', DAY)).toBe(1);
            expect(service.getRefreshCountToday(record, 'tms', DAY)).toBe(1);
            expect(service.getRefreshCountToday(record, 'wares', DAY)).toBe(1);
        });

        it('should reset on new day', () => {
            const record = {
                dateUtc: '2020-01-01',
                counts: { items: 5 } as any,
            };
            const updated = service.recordRefresh(record, 'items', DAY);
            expect(updated.counts.items).toBe(1);
            expect(updated.dateUtc).toBe(DAY);
        });

        it('never rewinds a record that is already on a later day', () => {
            // A dialog left open across midnight books its refresh against
            // the day it opened on; that must not wipe tomorrow's count.
            const tomorrow = { dateUtc: '2026-09-28', counts: { items: 1 } };
            expect(service.recordRefresh(tomorrow, 'items', DAY)).toBe(tomorrow);
        });
    });

    describe('the daily cap', () => {
        it('is two — a refresh is a rare convenience, not a slot machine (owner, 2026-09-27)', () => {
            expect(BALANCE.shopRefresh.maxRefreshesPerDay).toBe(2);
            expect(service.canRefresh(1)).toBe(true);
            expect(service.canRefresh(2)).toBe(false);
        });

        it('keeps the cost curve: 100, then 150', () => {
            expect(service.getCostForNextRefresh(0)).toBe(100);
            expect(service.getCostForNextRefresh(1)).toBe(150);
        });
    });
});
