import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { enInstant } from '../../../../testing/en-pack';
import { PortraitLoaderService } from '../../lib/portraits/portrait-loader.service';
import { TypeIconSheetService } from '../type-icon/type-icon-sheet.service';
import { ExclusiveWhoComponent } from './exclusive-who.component';

describe('ExclusiveWhoComponent (owner 2026-12-22)', () => {
    function render(itemId: string, portrait: string | null = 'https://cdn.test/face.png') {
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: enInstant } },
                { provide: TypeIconSheetService, useValue: { ready: () => false, url: '' } },
                {
                    provide: PortraitLoaderService,
                    useValue: {
                        getManifest: async () => (portrait ? { variants: [{ path: '', traits: ['Normal'] }] } : null),
                        preloadTraits: async () => undefined,
                        buildImageUrl: () => portrait,
                    },
                },
            ],
        });
        const fixture = TestBed.createComponent(ExclusiveWhoComponent);
        fixture.componentRef.setInput('itemId', itemId);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const names = () => [...host.querySelectorAll('[role="listitem"]')].map(item => item.textContent!.trim());
        return { fixture, host, names };
    }

    it('says every evolution can use it and names each one, in a list its sentence labels', () => {
        const { host, names } = render('blaze_torc');
        const list = host.querySelector('[role="list"]')!;
        const lead = host.querySelector(`[id="${list.getAttribute('aria-labelledby')}"]`)!;
        expect(lead.textContent).toBe('Every evolution can use it:');
        expect(names()).toEqual(['Torchic', 'Combusken', 'Blaziken']);
        // Every item is a direct child of the list, so a screen reader counts them.
        expect([...list.children].every(child => child.getAttribute('role') === 'listitem')).toBe(true);
        // The faces are decoration: the name beside each says it.
        expect([...host.querySelectorAll('.face')].every(face => face.getAttribute('aria-hidden') === 'true')).toBe(true);
    });

    it('says a single species, and one bound to its Egg, as what they are', () => {
        const one = render('mystic_scarf');
        expect(one.host.querySelector('.lead')!.textContent).toBe('Only this Pokémon can use it:');
        expect(one.names()).toEqual(['Lapras']);
        one.fixture.componentRef.setInput('itemId', 'yellow_jewel');
        one.fixture.detectChanges();
        expect(one.host.querySelector('.lead')!.textContent).toBe('Only the one it hatched with can use it:');
        expect(one.names()).toEqual(['Elekid']);
    });

    it('shows a type item as its type’s icon and name', () => {
        const { host, names } = render('aqua_gem');
        expect(names()).toEqual(['Water']);
        expect(host.querySelector('app-type-icon')!.getAttribute('data-type')).toBe('Water');
        expect(host.querySelector('.face')).toBeNull();
        expect(host.querySelector('.lead')!.textContent).toBe('Any Pokémon of this type can use it:');
    });

    it('keeps the name and an empty square when a portrait never comes', async () => {
        const { fixture, host, names } = render('cruel_ring', null);
        await fixture.whenStable();
        fixture.detectChanges();
        expect(names()).toEqual(['Sneasel', 'Weavile']);
        expect(host.querySelectorAll('.face').length).toBe(2);
        expect(host.querySelector('.face img')).toBeNull();
    });

    it('is nothing at all for any other item', () => {
        const { host } = render('oran_berry');
        expect(host.hidden).toBe(true);
        expect(host.textContent!.trim()).toBe('');
    });
});
