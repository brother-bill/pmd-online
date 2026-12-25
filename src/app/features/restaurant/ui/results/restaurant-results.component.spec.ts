import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import type { RestaurantPayout } from '../../lib/economy/restaurant-records';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { CafeWeeklyService, type CafeWeeklyStanding } from '../../services/cafe-weekly.service';
import { RestaurantRecordsService } from '../../services/restaurant-records.service';
import { WeeklyBoardDialogComponent } from '../dialog/weekly-board/weekly-board-dialog.component';
import { esInstant } from '../../../../../testing/es-pack';
import { RestaurantResultsComponent } from './restaurant-results.component';
import type { RestaurantResultsData, RestaurantResultsRun } from './restaurant-results.model';

/**
 * The day result's pay lines (doc 45 §16.4): what went into the wallet as
 * the day closed, the sum on the day that adds the run's bonus, and what the
 * run has paid. Every amount carries the shops' coin (owner, 2026-12-24).
 */
describe('RestaurantResultsComponent pay lines', () => {
    afterEach(() => TestBed.resetTestingModule());

    const PAYOUT: RestaurantPayout = {
        share: 120,
        capped: 0,
        fresh: true,
        paid: 120,
        runTotal: 340,
        run: null,
        stale: 0,
        starItem: null,
        levelBefore: 0,
        levelAfter: 0,
        newBest: false,
    };

    const standing = signal<CafeWeeklyStanding | null>(null);
    const open = vi.fn();
    beforeEach(() => {
        standing.set(null);
        open.mockClear();
    });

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
                { provide: CafeWeeklyService, useValue: { standing } },
                { provide: DialogService, useValue: { open } },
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
        return [...host.querySelectorAll('.pay p')].map(p => p.textContent?.replace(/\s+/g, ' ').trim() ?? '');
    }

    it('says what went into the wallet, what the run has paid, and when a day pays', () => {
        expect(payLines(PAYOUT, 'on')).toEqual([
            '💰 story.restaurant.results.paidRun',
            '💰 story.restaurant.results.runSoFar',
            'story.restaurant.results.whenPaid',
        ]);
    });

    it('does not repeat a first day’s pay as the run’s', () => {
        expect(payLines({ ...PAYOUT, runTotal: 120 }, 'on')).toEqual([
            '💰 story.restaurant.results.paidRun',
            'story.restaurant.results.whenPaid',
        ]);
    });

    it('gives the sum on the day that adds the bonus for finishing day 10, and on no other', () => {
        const over = { total: 1200, earned: 1000, completed: true, newBestRun: false };
        const bonus = { ...PAYOUT, paid: 320, runTotal: null, run: over };
        expect(payLines(bonus, 'complete')).toEqual([
            '💰 story.restaurant.results.paidRun',
            '💰 story.restaurant.results.rate',
            '💰 story.restaurant.results.runPaid',
        ]);
    });

    it('gives what an earlier run was owed its own line, never as a reason for the day’s pay', () => {
        const lines = payLines({ ...PAYOUT, paid: 150, stale: 30 }, 'on');
        expect(lines).toContain('💰 story.restaurant.results.stale');
        expect(lines).not.toContain('💰 story.restaurant.results.rate');
    });

    it('says so when the wallet could not be written, and claims no Poké that is not there', () => {
        expect(payLines({ ...PAYOUT, late: true, stale: 30 }, 'on')).toEqual([
            '💰 story.restaurant.results.late',
            'story.restaurant.results.whenPaid',
        ]);
    });

    it('has one filled button, the way on', () => {
        const host = render(PAYOUT, 'on');
        const filled = [...host.querySelectorAll('.actions button[data-variant="primary"]')];
        expect(filled.map(button => button.textContent?.trim())).toEqual(['story.restaurant.results.plan']);
    });

    it('hides the coin from a screen reader, which hears the word', () => {
        const coins = [...render(PAYOUT, 'on').querySelectorAll('.coin')];
        expect(coins.length).toBeGreaterThan(0);
        expect(coins.every(coin => coin.getAttribute('aria-hidden') === 'true')).toBe(true);
    });

    it('says what the run paid once it has ended, with no promise of later pay', () => {
        const lines = payLines(
            { ...PAYOUT, runTotal: null, run: { total: 460, earned: 460, completed: false, newBestRun: false } },
            'lost',
        );
        expect(lines).toEqual(['💰 story.restaurant.results.paidRun', '💰 story.restaurant.results.runPaid']);
    });

    describe('the Weekly Shift (§20.3)', () => {
        const WEEKLY: RestaurantPayout = { ...PAYOUT, runTotal: null, weekly: { kept: true, newBest: true, best: { takings: 120, served: 4 } } };

        it('says what the first try paid, and your best of the week', () => {
            expect(payLines(WEEKLY, null)).toEqual([
                '💰 story.restaurant.results.paid',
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
            TestBed.resetTestingModule();
            // An earlier best's place on the board is not this shift's news.
            standing.set('sent');
            expect(render(touched, null).querySelector('.standing')).toBeNull();
        });

        it('says where the best stands with the friends board, as the answer comes in', () => {
            standing.set('waiting');
            const root = render(WEEKLY, null);
            const line = root.querySelector('.standing')!;
            expect(line.closest('[role="status"]')).not.toBeNull();
            // Above the dishes: a computer's and a sideways phone's scroll hid it below them.
            expect(line.compareDocumentPosition(root.querySelector('.dishes')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
            expect(line.textContent).toBe('story.restaurant.weekly.board.standing.waiting');
            standing.set('sent');
            TestBed.tick();
            expect(line.textContent).toBe('story.restaurant.weekly.board.standing.sent');
        });

        it('opens the friends board, which no other result offers', () => {
            render(WEEKLY, null).querySelector<HTMLButtonElement>('.board')!.click();
            expect(open).toHaveBeenCalledWith(WeeklyBoardDialogComponent);
            TestBed.resetTestingModule();
            expect(render(PAYOUT, 'on').querySelector('.board, .standing')).toBeNull();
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
