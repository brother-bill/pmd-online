import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { initKitchen } from '../../../../lib/kitchen/kitchen-machine';
import type { KitchenState } from '../../../../lib/kitchen/kitchen-machine';
import { AssetService } from '../../../../../core/services/asset.service';
import { RestaurantCompactHudComponent } from './restaurant-compact-hud.component';
import { RestaurantHudStore } from './restaurant-hud.store';

/**
 * The café's HUD on a phone (owner 2026-11-06, "need to consolidate
 * there"): one bar, up only while the café's camera is close; an order chip
 * per ticket that opens the whole ticket on a tap and closes it on a second
 * (or Escape); Glance and the menu go through the store, which the scene
 * reads.
 */
describe('RestaurantCompactHudComponent', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        document.documentElement.style.removeProperty('--pmd-hud-top-reserve');
    });

    function kitchenWithOrder(): KitchenState {
        const s = initKitchen({ seed: 1, blueprintId: 'diner', menu: ['oran_stew'], chefs: [{ peer: 'me', species: '0004' }] });
        s.phase = 'service';
        s.customers = [{ id: 1, table: 5, phase: 'waiting', patience: 40, patienceMax: 100 } as KitchenState['customers'][number]];
        s.orders = [{ id: 1, group: 1, table: 5, dish: 'oran_stew', placed: 0, served: false, pay: 0, tip: 0 }];
        return s;
    }

    function render(compact: boolean, pausable = true) {
        TestBed.configureTestingModule({
            imports: [RestaurantCompactHudComponent],
            providers: [
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: AssetService, useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` } },
            ],
        });
        const store = TestBed.inject(RestaurantHudStore);
        store.publish({ state: kitchenWithOrder(), self: 0, tables: [5], names: {}, host: 0, pausable });
        store.setCompact(compact);
        const fixture = TestBed.createComponent(RestaurantCompactHudComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        return { fixture, store, host };
    }

    it('is not there at all while the camera frames the whole room', () => {
        const { host } = render(false);
        expect(host.querySelector('.bar')).toBeNull();
        expect(document.documentElement.style.getPropertyValue('--pmd-hud-top-reserve')).toBe('');
    });

    it('shows one chip per open order, named in words, with the dish’s picture', () => {
        const { host } = render(true);
        const chips = host.querySelectorAll<HTMLButtonElement>('button.order');
        expect(chips).toHaveLength(1);
        expect(chips[0].getAttribute('aria-label')).toBe('story.restaurant.hud.ticketLabel');
        expect(chips[0].getAttribute('aria-expanded')).toBe('false');
        expect(chips[0].querySelector<HTMLImageElement>('img.dish')?.src).toMatch(/^https:\/\/cdn\.test\/item\/Dish_/);
        // The deck's dock moves under the bar while it is up.
        expect(document.documentElement.style.getPropertyValue('--pmd-hud-top-reserve')).toBe('56px');
    });

    it('opens the order’s whole ticket on a tap, and closes it on a second tap or Escape', () => {
        const { fixture, host } = render(true);
        const chip = () => host.querySelector<HTMLButtonElement>('button.order')!;
        chip().click();
        fixture.detectChanges();
        expect(chip().getAttribute('aria-expanded')).toBe('true');
        expect(host.querySelector('#cafe-compact-ticket')).not.toBeNull();
        expect(host.querySelectorAll('#cafe-compact-ticket .chain li').length).toBeGreaterThan(2);
        chip().click();
        fixture.detectChanges();
        expect(host.querySelector('#cafe-compact-ticket')).toBeNull();
        chip().click();
        fixture.detectChanges();
        chip().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        fixture.detectChanges();
        expect(host.querySelector('#cafe-compact-ticket')).toBeNull();
    });

    it('toggles Glance and asks for the menu through the store, and has no menu when the pause is not there', () => {
        const { fixture, host, store } = render(true);
        const glance = host.querySelector<HTMLButtonElement>('button[aria-pressed]')!;
        expect(glance.getAttribute('aria-label')).toBe('story.restaurant.hud.glance');
        glance.click();
        fixture.detectChanges();
        expect(store.glance()).toBe(true);
        expect(glance.getAttribute('aria-pressed')).toBe('true');
        host.querySelector<HTMLButtonElement>('button.menu')!.click();
        expect(store.takeMenuRequest()).toBe(true);
        expect(store.takeMenuRequest()).toBe(false);
        store.publish({ ...store.feed()!, pausable: false });
        fixture.detectChanges();
        expect(host.querySelector('button.menu')).toBeNull();
    });
});
