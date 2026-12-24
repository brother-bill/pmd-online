import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { esInstant } from '../../../../../testing/es-pack';
import { getFurnitureDef } from '../../../../shared/config/furniture-registry';
import { RestaurantRecordsService } from '../../services/restaurant-records.service';
import { RestaurantSummaryComponent } from './restaurant-summary.component';
import type { RestaurantSummaryData } from './restaurant-summary.model';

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
            pay: { total: 100, earned: 100, mult: 1, newBestRun: false },
            quests: [],
            milestones: [
                { id: 'runs_10', furniture: [{ itemId: 'stump_table_indoors', qty: 2 }], accessories: [] },
                { id: 'serve_critic', furniture: [], accessories: ['critic-beret'] },
            ],
        };
        TestBed.configureTestingModule({
            imports: [RestaurantSummaryComponent],
            providers: [
                { provide: TranslationService, useValue: { instant: esInstant } },
                { provide: RestaurantRecordsService, useValue: { cafeName: signal<string | null>(null) } },
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: DIALOG_DATA, useValue: data },
            ],
        });
        const fixture = TestBed.createComponent(RestaurantSummaryComponent);
        fixture.detectChanges();
        const notes = [...(fixture.nativeElement as HTMLElement).querySelectorAll('section .note')];
        const table = esInstant(getFurnitureDef('stump_table_indoors')!.nameKey);
        expect(notes.map(note => note.textContent?.trim())).toEqual([`Da: ${table} ×2`, 'Da: Boina de crítico']);
        expect(notes.map(note => note.querySelectorAll('app-item-icon').length)).toEqual([1, 0]);
    });
});
