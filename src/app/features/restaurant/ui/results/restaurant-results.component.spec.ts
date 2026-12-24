import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import type { RestaurantPayout } from '../../lib/economy/restaurant-records';
import { RestaurantRecordsService } from '../../services/restaurant-records.service';
import { esInstant } from '../../../../../testing/es-pack';
import { RestaurantResultsComponent } from './restaurant-results.component';
import type { RestaurantResultsData, RestaurantResultsRun } from './restaurant-results.model';

/**
 * The day result's pay lines (doc 45 §16.4). A run day's share is held by
 * Spinda, not paid, and a player who read only "banked" waited for Poké
 * that never came (Discord #bugs 2026-12-18). While the run goes on, the
 * card says what pays the bank; once the run has ended, it says what it paid.
 */
describe('RestaurantResultsComponent pay lines', () => {
    afterEach(() => TestBed.resetTestingModule());

    const PAYOUT: RestaurantPayout = {
        share: 120,
        capped: 0,
        fresh: true,
        paid: 0,
        bank: 340,
        run: null,
        stale: 0,
        starItem: null,
        levelBefore: 0,
        levelAfter: 0,
        newBest: false,
    };

    function render(payout: RestaurantPayout, status: RestaurantResultsRun['status'] | null, instant: typeof esInstant = key => key): HTMLElement {
        const data: RestaurantResultsData = {
            mode: status === null ? 'weekly' : 'run',
            host: true,
            payout,
            summary: {
                blueprintKey: 'story.restaurant.blueprint.diner',
                dishes: [],
                served: 4,
                lost: 0,
                burnt: 0,
                bestCombo: '×1.0',
                tips: 0,
                takings: 120,
                stars: 1,
                chefs: 1,
                run: status === null ? null : { day: 2, titleKey: 'story.restaurant.day.2.title', limit: 3, status, tomorrow: null },
            },
        };
        TestBed.configureTestingModule({
            imports: [RestaurantResultsComponent],
            providers: [
                { provide: TranslationService, useValue: { instant } },
                { provide: RestaurantRecordsService, useValue: { cafeName: signal<string | null>(null) } },
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: DIALOG_DATA, useValue: data },
            ],
        });
        const fixture = TestBed.createComponent(RestaurantResultsComponent);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    function payLines(payout: RestaurantPayout, status: RestaurantResultsRun['status'] | null): string[] {
        const host = render(payout, status);
        return [...host.querySelectorAll('.pay p')].map(p => p.textContent?.trim() ?? '');
    }

    it('says the share is held, how much, and what pays it while the run goes on', () => {
        expect(payLines(PAYOUT, 'on')).toEqual([
            'story.restaurant.results.banked',
            'story.restaurant.results.bank',
            'story.restaurant.results.whenPaid',
        ]);
    });

    it('says what the run paid once it has ended, with no promise of later pay', () => {
        const lines = payLines(
            { ...PAYOUT, bank: null, paid: 368, run: { pay: 368, banked: 460, mult: 0.8, completed: false, newBestRun: false } },
            'lost',
        );
        expect(lines).toEqual(['story.restaurant.results.lastShare', 'story.restaurant.results.runPaid']);
    });

    describe('the Weekly Shift (§20.3)', () => {
        const WEEKLY: RestaurantPayout = { ...PAYOUT, bank: null, paid: 120, weekly: { kept: true, newBest: true, best: { takings: 120, served: 4 } } };

        it('says what the first try paid, and your best of the week', () => {
            expect(payLines(WEEKLY, null)).toEqual([
                'story.restaurant.results.paid',
                'story.restaurant.weekly.newBest',
                'story.restaurant.weekly.best',
            ]);
        });

        it('says a replay pays nothing, and still shows the best that stands', () => {
            const replay = { ...WEEKLY, share: 0, paid: 0, fresh: false, weekly: { kept: true, newBest: false, best: { takings: 640, served: 12 } } };
            expect(payLines(replay, null)).toEqual(['story.restaurant.weekly.replay', 'story.restaurant.weekly.best']);
        });

        it('says a shift Dev tools touched was not kept', () => {
            const touched = { ...WEEKLY, share: 0, paid: 0, fresh: false, weekly: { kept: false, newBest: false, best: null } };
            expect(payLines(touched, null)).toEqual(['story.restaurant.weekly.notKept']);
        });
    });

    it('names the star reward in Spanish, with its picture on that line only', () => {
        const host = render({ ...PAYOUT, starItem: 'sitrus_berry' }, 'on', esInstant);
        const withIcon = [...host.querySelectorAll('.pay p')].filter(p => p.querySelector('app-item-icon'));
        expect(withIcon.map(p => p.textContent?.trim())).toEqual([
            `¡Tres estrellas! Spinda te da ${esInstant('item_names.id.sitrus_berry')}.`,
        ]);
        expect(esInstant('item_names.id.sitrus_berry')).not.toMatch(/Sitrus|item_names/);
        // Decoration: the line already says the name.
        expect(withIcon[0].querySelector('img')?.getAttribute('alt')).toBe('');
    });
});
