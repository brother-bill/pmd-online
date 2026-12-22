import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { packText } from '../../../../../../testing/switchable-pack';
import { SecretBazaarDialogComponent } from './secret-bazaar-dialog.component';
import { DungeonTurnStore } from '../../../lib/turn-system/dungeon-turn.store';
import type { BazaarSheet } from '../../../lib/secret-bazaar';

/**
 * The bazaar's purse line carries the run bag's used/max (#1580): slots off
 * the run store, not the sheet, so it is the bag a buy here fills.
 */
describe('SecretBazaarDialogComponent — the bag counter', () => {
    const SHEET: BazaarSheet = {
        kind: 'heal',
        species: 'Kirlia',
        money: 120,
        offers: [],
    };

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [SecretBazaarDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: DIALOG_DATA, useValue: SHEET },
                {
                    provide: TranslationService,
                    useValue: {
                        instant: (key: string, params?: Record<string, unknown>) =>
                            key.startsWith('capacity.') && params
                                ? `${key}:${params['used']}/${params['max']}`
                                : key,
                    },
                },
            ],
        }).compileComponents();
    });

    it("shows the run bag's slots beside the purse, and follows the store", () => {
        const store = TestBed.inject(DungeonTurnStore);
        store.setBagCap(12);
        store.addToInventory('oran_berry', 1);
        store.addToInventory('power_band', 1);
        const fixture = TestBed.createComponent(SecretBazaarDialogComponent);
        fixture.detectChanges();
        const el = fixture.nativeElement as HTMLElement;
        const shown = () => el.querySelector('.total .capacity [aria-hidden="true"]')!.textContent!.trim();

        expect(shown()).toBe('capacity.bag:2/12');
        expect(el.querySelector('.total .capacity .sr-only')!.textContent!.trim()).toBe(
            'capacity.aria.bag:2/12',
        );

        store.addToInventory('power_band', 1);
        fixture.detectChanges();
        expect(shown()).toBe('capacity.bag:3/12');
        fixture.destroy();
    });
});

describe('SecretBazaarDialogComponent — the item in an offer', () => {
    it("is named in the player's language, beside its count", async () => {
        const sheet: BazaarSheet = {
            kind: 'wares',
            species: 'Kecleon',
            money: 500,
            offers: [
                { id: 'buy:oran_berry', labelKey: 'story.bazaar.offer.buyMany', labelParams: { item: 'Oran Berry', count: 3 }, price: 90 },
                { id: 'belly', labelKey: 'story.bazaar.offer.belly', price: 40 },
            ],
        };
        await TestBed.configureTestingModule({
            imports: [SecretBazaarDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: DIALOG_DATA, useValue: sheet },
                {
                    provide: TranslationService,
                    useValue: { instant: (key: string, params?: object) => packText('es', key, params) },
                },
            ],
        }).compileComponents();
        const fixture = TestBed.createComponent(SecretBazaarDialogComponent);
        fixture.detectChanges();
        const rows = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.action')]
            .map(row => row.textContent?.replace(/\s+/g, ' ').trim());
        expect(rows).toEqual(['Comprar: Baya Aranja ×3 · 90P', 'Llenar la barriga · 40P']);
        fixture.destroy();
    });
});
