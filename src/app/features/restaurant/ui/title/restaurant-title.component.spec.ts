import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from '../../../../core/services/asset.service';
import { RestaurantRecordsService } from '../../services/restaurant-records.service';
import { RestaurantTitleComponent } from './restaurant-title.component';
import type { RestaurantTitleData } from './restaurant-title.model';

/**
 * The title card's emblem is a CDN file (`feature/cafe/v2/ui/emblem_32.png`).
 * Until it is there, or while the CDN is down, the card must not show the
 * browser's broken-image box beside the café's name (#1341's review): it
 * draws Spinda's face in vectors instead.
 */
describe('RestaurantTitleComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    const NO_RUN: RestaurantTitleData = { continueDay: null, continueLayoutKey: null, firstVisit: false };

    function render(data: RestaurantTitleData = NO_RUN) {
        TestBed.configureTestingModule({
            imports: [RestaurantTitleComponent],
            providers: [
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: AssetService, useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` } },
                { provide: RestaurantRecordsService, useValue: { cafeName: signal<string | null>(null) } },
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: DIALOG_DATA, useValue: data },
            ],
        });
        const fixture = TestBed.createComponent(RestaurantTitleComponent);
        fixture.detectChanges();
        return { fixture, host: fixture.nativeElement as HTMLElement, close: TestBed.inject(DialogRef).close as ReturnType<typeof vi.fn> };
    }

    it('closes with juiceBar when the Juice Bar row is pressed', () => {
        const { host, close } = render();
        const rows = [...host.querySelectorAll<HTMLButtonElement>('.menu button')];
        expect(rows.map(row => row.textContent?.trim())).toContain('story.restaurant.title.juiceBar');
        rows.find(row => row.textContent?.trim() === 'story.restaurant.title.juiceBar')!.click();
        expect(close).toHaveBeenCalledWith('juiceBar');
    });

    it('closes with recipes when the Recipes row is pressed', () => {
        const { host, close } = render();
        host.querySelector<HTMLButtonElement>('.menu button[data-choice="recipes"]')!.click();
        expect(close).toHaveBeenCalledWith('recipes');
    });

    it('shows on the Continue row the Poké that run has paid so far (§16.4)', () => {
        const { host } = render({ continueDay: 4, continueLayoutKey: 'story.restaurant.blueprint.diner', firstVisit: false, continuePaid: 340 });
        const lead = host.querySelector<HTMLButtonElement>('.menu button')!;
        const lines = [...lead.querySelectorAll('.lines > span')].map(span => span.textContent?.trim());
        expect(lines).toEqual(['story.restaurant.title.continue', 'story.restaurant.blueprint.diner', '💰story.restaurant.title.paidSoFar']);
    });

    it('one filled button leads, and every other choice is a tile, in the order the d-pad walks', () => {
        const { host } = render({ continueDay: 4, continueLayoutKey: null, firstVisit: false });
        const buttons = [...host.querySelectorAll<HTMLButtonElement>('.menu button')];
        expect(buttons.map(button => button.dataset['choice'])).toEqual([
            'continue', 'new', 'together', 'weekly', 'recipes', 'juiceBar', 'records', 'settings',
        ]);
        expect(buttons.filter(button => button.dataset['variant'] === 'primary').map(button => button.dataset['choice'])).toEqual(['continue']);
        expect(host.querySelectorAll('.tiles button')).toHaveLength(6);
    });

    it('leads with New run when there is nothing to continue', () => {
        const { host } = render();
        const lead = host.querySelector<HTMLButtonElement>('.menu button[data-variant="primary"]')!;
        expect(lead.dataset['choice']).toBe('new');
        expect(host.querySelectorAll('.cook button')).toHaveLength(1);
    });

    it('every choice has a picture, hidden from a screen reader, and a failed one leaves no broken image', () => {
        const { host } = render({ continueDay: 4, continueLayoutKey: null, firstVisit: false });
        for (const button of host.querySelectorAll<HTMLButtonElement>('.menu button')) {
            const art = button.querySelector('.art');
            expect(art?.getAttribute('aria-hidden'), button.dataset['choice']).toBe('true');
            expect(art!.childElementCount > 0 || !!art!.textContent?.trim(), button.dataset['choice']).toBe(true);
        }
        const image = host.querySelector<HTMLImageElement>('.plate img')!;
        image.dispatchEvent(new Event('error'));
        expect(image.hidden).toBe(true);
    });

    it('shows the emblem image from the café’s CDN folder', () => {
        const { host } = render();
        const img = host.querySelector<HTMLImageElement>('img.emblem');
        expect(img?.src).toBe('https://cdn.test/feature/cafe/v2/ui/emblem_32.png');
        expect(img?.alt).toBe('');
        expect(host.querySelector('[data-testid="cafe-emblem-fallback"]')).toBeNull();
    });

    it('swaps a failed emblem for the vector stand-in, never a broken image', () => {
        const { fixture, host } = render();
        host.querySelector('img.emblem')!.dispatchEvent(new Event('error'));
        fixture.detectChanges();
        expect(host.querySelector('img.emblem')).toBeNull();
        const fallback = host.querySelector('[data-testid="cafe-emblem-fallback"]');
        expect(fallback).not.toBeNull();
        expect(fallback!.getAttribute('aria-hidden')).toBe('true');
        // The name beside it is still the card's heading.
        expect(host.querySelector('h2.logotype')?.textContent?.trim()).toBeTruthy();
    });
});
