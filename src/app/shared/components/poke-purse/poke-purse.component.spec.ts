import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { enInstant } from '../../../../testing/en-pack';
import { PokePurseComponent, pokePurseText } from './poke-purse.component';

/**
 * The purse line in a menu's title strip (Discord feedback 2026-12-04: "it
 * is hard to even notice if you have money"): "Carried 1,240 P" on screen,
 * "Carried: 1,240 Poké" to a screen reader, and the bank beside it only
 * when it holds anything. Copy is the shipped en.json.
 */
describe('pokePurseText', () => {
    const t = (key: string, params: Record<string, string>) => enInstant(key, params);

    it('groups the digits and spells the amount out for a screen reader', () => {
        const text = pokePurseText(t, 'en', 1240, 3500);
        expect(text.carried).toBe('Carried 1,240 P');
        expect(text.carriedAria).toBe('Carried: 1,240 Poké');
        expect(text.banked).toBe('Bank 3,500 P');
        expect(text.bankedAria).toBe('Banked: 3,500 Poké');
    });

    it('drops the bank half when nothing is banked, and still says an empty purse', () => {
        const text = pokePurseText(t, 'en', 0, 0);
        expect(text.carried).toBe('Carried 0 P');
        expect(text.carriedAria).toBe('Carried: 0 Poké');
        expect(text.banked).toBeNull();
        expect(text.bankedAria).toBeNull();
    });

    it('reads a missing, broken or negative field as 0, and a fraction as whole Poké', () => {
        expect(pokePurseText(t, 'en', undefined, undefined).carried).toBe('Carried 0 P');
        expect(pokePurseText(t, 'en', Number.NaN, null).carried).toBe('Carried 0 P');
        expect(pokePurseText(t, 'en', -5, -1).banked).toBeNull();
        expect(pokePurseText(t, 'en', 12.9, 0).carried).toBe('Carried 12 P');
    });

    it('groups digits the way the page language writes them', () => {
        expect(pokePurseText(t, 'es', 12345, 0).carried).toBe(`Carried ${(12345).toLocaleString('es')} P`);
        // A tag the runtime cannot parse falls back to English grouping.
        expect(pokePurseText(t, 'not a tag!', 1240, 0).carried).toBe('Carried 1,240 P');
    });
});

@Component({
    standalone: true,
    imports: [PokePurseComponent],
    template: `<app-poke-purse [carried]="carried()" [banked]="banked()" />`,
})
class PurseHostComponent {
    readonly carried = signal(1240);
    readonly banked = signal(0);
}

describe('PokePurseComponent', () => {
    function render() {
        TestBed.configureTestingModule({
            imports: [PurseHostComponent],
            providers: [
                {
                    provide: TranslationService,
                    useValue: { instant: (key: string, params?: Record<string, unknown>) => enInstant(key, params) },
                },
            ],
        });
        const fixture = TestBed.createComponent(PurseHostComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        return {
            fixture,
            part: (id: 'carried' | 'banked') => host.querySelector<HTMLElement>(`[data-testid="purse-${id}"]`),
        };
    }

    it('shows the short form to the eye and the spelled-out one to a screen reader', () => {
        const view = render();
        const carried = view.part('carried');
        expect(carried?.querySelector('[aria-hidden="true"]')?.textContent?.trim()).toBe('Carried 1,240 P');
        expect(carried?.querySelector('.sr-only')?.textContent?.trim()).toBe('Carried: 1,240 Poké');
        expect(view.part('banked')).toBeNull();
    });

    it('follows its inputs, and shows the bank once it holds Poké', () => {
        const view = render();
        view.fixture.componentInstance.carried.set(0);
        view.fixture.componentInstance.banked.set(3500);
        view.fixture.detectChanges();
        expect(view.part('carried')?.querySelector('.sr-only')?.textContent?.trim()).toBe('Carried: 0 Poké');
        const banked = view.part('banked');
        expect(banked?.querySelector('[aria-hidden="true"]')?.textContent?.trim()).toBe('Bank 3,500 P');
        expect(banked?.querySelector('.sr-only')?.textContent?.trim()).toBe('Banked: 3,500 Poké');
    });
});
