import { DIALOG_DATA } from '@angular/cdk/dialog';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from '../../../../core/services/asset.service';
import { enText } from '../../../../../testing/en-pack';
import { RestaurantRecipesComponent } from './restaurant-recipes.component';
import type { RestaurantRecipesData } from './restaurant-recipes.model';

/** The Recipes page as a player reads it, against the real en.json. */
describe('RestaurantRecipesComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    function render() {
        const data: RestaurantRecipesData = { menu: ['oran_stew', 'steak'], menuFrom: 'today', unlocked: ['oran_stew', 'steak', 'dream_juice'], burnMult: 1 };
        TestBed.configureTestingModule({
            imports: [RestaurantRecipesComponent],
            providers: [
                {
                    provide: TranslationService,
                    useValue: {
                        instant: (key: string, params?: Record<string, unknown>) =>
                            enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name])),
                    },
                },
                { provide: AssetService, useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` } },
                { provide: DIALOG_DATA, useValue: data },
            ],
        });
        const fixture = TestBed.createComponent(RestaurantRecipesComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const card = (id: string) => host.querySelector<HTMLElement>(`[data-dish="${id}"]`)!;
        return { fixture, host, card };
    }

    /** The words as they are read: one space between two elements, which lay out as separate boxes. */
    const words = (el: Node): string => (el.nodeType === Node.TEXT_NODE ? el.textContent! : [...el.childNodes].map(words).join(' ')).replace(/\s+/g, ' ').trim();

    it('says how Oran Stew is made, in words beside every picture', () => {
        const { card } = render();
        const steps = [...card('oran_stew').querySelectorAll('.steps > li')].map(words);
        expect(steps).toEqual([
            '1 Chop on the chopping board Apple',
            '2 Boil in a pot 2× Oran Berry Chopped Apple',
            '3 Put on a clean plate',
        ]);
        expect(card('oran_stew').querySelectorAll('.goes-in app-item-icon')).toHaveLength(3);
        for (const img of card('oran_stew').querySelectorAll('img')) expect(img.alt).toBe('');
    });

    it('says when a steak is rare, medium, well done and burnt', () => {
        const { card } = render();
        expect([...card('steak').querySelectorAll('.bands li')].map(words)).toEqual(['Rare 6 s', 'Medium 12 s', 'Well done 18 s', 'Burnt 26 s']);
    });

    it('heads its sections, and tags only a dish still to open with its café level', () => {
        const { host, card } = render();
        expect([...host.querySelectorAll('h3')].map(words)).toEqual(["On today's menu", "The café's other dishes", 'Dishes a higher café level opens']);
        expect(card('oran_stew').querySelector('.opens')).toBeNull();
        expect(words(card('lum_soup').querySelector('.opens')!)).toBe('Café level 2');
    });

    it('drops a picture that does not load and keeps its word', () => {
        const { fixture, card } = render();
        const picture = '.stage img[src$="hud_icon_pot.png"]';
        card('oran_stew').querySelector(picture)!.dispatchEvent(new Event('error'));
        fixture.detectChanges();
        expect(card('oran_stew').querySelector(picture)).toBeNull();
        expect(words(card('oran_stew'))).toContain('Boil in a pot');
    });
});
