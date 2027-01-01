import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { esInstant } from '../../../../../testing/es-pack';
import { getFurniturePiece } from '../../../../shared/config/furniture-registry';
import { RestaurantRecordsService } from '../../services/restaurant-records.service';
import { RestaurantSummaryComponent } from './restaurant-summary.component';
import type { RestaurantSummaryData } from './restaurant-summary.model';

function render(data: RestaurantSummaryData, instant: typeof esInstant): HTMLElement {
    TestBed.configureTestingModule({
        imports: [RestaurantSummaryComponent],
        providers: [
            { provide: TranslationService, useValue: { instant } },
            { provide: RestaurantRecordsService, useValue: { cafeName: signal<string | null>(null) } },
            { provide: DialogRef, useValue: { close: vi.fn() } },
            { provide: DIALOG_DATA, useValue: data },
        ],
    });
    const fixture = TestBed.createComponent(RestaurantSummaryComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
}

/** What the run paid (doc 45 §16.4): a multiplier only where day 10's bonus is in it. */
describe('RestaurantSummaryComponent pay lines', () => {
    afterEach(() => TestBed.resetTestingModule());

    const shown = (pay: RestaurantSummaryData['pay'], status: RestaurantSummaryData['status']) => {
        const host = render(
            { status, remix: false, days: [], survived: 3, takings: 900, bestCombo: null, pay, quests: [], milestones: [] },
            key => key,
        );
        return {
            lines: [...host.querySelectorAll('.pay p')].map(p => p.textContent?.replace(/\s+/g, ' ').trim()),
            bonus: host.querySelector('.tally')!.textContent!.includes('story.restaurant.summary.mult'),
        };
    };

    it('says a run that ended early paid its shares, with no multiplier', () => {
        expect(shown({ total: 900, earned: 900, newBestRun: false }, 'lost')).toEqual({
            lines: ['💰 story.restaurant.summary.pay', '💰 story.restaurant.summary.payDaily'],
            bonus: false,
        });
    });

    it('shows the sum when day 10’s bonus is in it', () => {
        expect(shown({ total: 1080, earned: 900, newBestRun: false }, 'complete')).toEqual({
            lines: ['💰 story.restaurant.summary.pay', '💰 story.restaurant.summary.payWhy'],
            bonus: true,
        });
    });

    it('says what the save could not take yet', () => {
        expect(shown({ total: 900, earned: 900, late: 300, newBestRun: false }, 'lost').lines[1]).toBe('💰 story.restaurant.results.late');
    });
});

/** On a phone the frame pins the header child that holds the title, and only that one. */
describe('RestaurantSummaryComponent header', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('keeps the café’s name in the title’s own header child', () => {
        const host = render(
            {
                status: 'lost', remix: false, days: [], survived: 3, takings: 900, bestCombo: null,
                pay: { total: 900, earned: 900, newBestRun: false }, quests: [], milestones: [],
            },
            key => key,
        );
        const header = [...host.querySelector('.frame-head')!.children].filter(child => child.querySelector('h2') || child.matches('h2, .cafe-name'));
        expect(header).toHaveLength(1);
        expect([...header[0].children].map(child => child.className)).toEqual(['cafe-name', 'title']);
    });
});

/** The run summary's milestone rewards: named in the player's language, each piece with its picture. */
describe('RestaurantSummaryComponent milestone rewards', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('names the pieces in Spanish and draws one picture per piece, none for an accessory', () => {
        const data: RestaurantSummaryData = {
            status: 'complete',
            remix: false,
            days: [],
            survived: 10,
            takings: 900,
            bestCombo: null,
            pay: { total: 100, earned: 100, newBestRun: false },
            quests: [],
            milestones: [
                { id: 'runs_10', furniture: [{ itemId: 'stump_table_indoors', qty: 2 }], accessories: [] },
                { id: 'serve_critic', furniture: [], accessories: ['critic-beret'] },
            ],
        };
        const notes = [...render(data, esInstant).querySelectorAll('section .note')];
        const table = esInstant(getFurniturePiece('stump_table_indoors')!.nameKey);
        expect(notes.map(note => note.textContent?.trim())).toEqual([`Da: ${table} ×2`, 'Da: Boina de crítico']);
        expect(notes.map(note => note.querySelectorAll('app-item-icon').length)).toEqual([1, 0]);
    });
});
