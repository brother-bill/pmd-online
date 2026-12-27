import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { initKitchen } from '../../lib/kitchen/kitchen-machine';
import type { KitchenState } from '../../lib/kitchen/kitchen-machine';
import { FakeMediaMatcher } from '../../../../../testing/fake-media-matcher';
import { AssetService } from '../../../../core/services/asset.service';
import { esInstant } from '../../../../../testing/en-pack';
import { RestaurantCompactHudComponent } from './restaurant-compact-hud.component';
import { RestaurantHudStore } from './restaurant-hud.store';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';

/**
 * The café's HUD on a phone (owner 2026-11-06, "need to consolidate
 * there"): one bar, up only while the café's camera is close; an order chip
 * per ticket that opens the whole ticket on a tap and closes it on a second
 * (or Escape); Glance and the menu go through the store, which the scene
 * reads.
 */
describe('RestaurantCompactHudComponent', () => {
    beforeEach(() => localStorage.removeItem('pmd:ui-settings'));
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

    function render(compact: boolean, pausable = true, instant: (key: string, params?: Record<string, unknown>) => string = key => key, narrow = false, upright = false) {
        TestBed.configureTestingModule({
            imports: [RestaurantCompactHudComponent],
            providers: [
                { provide: TranslationService, useValue: { instant } },
                new FakeMediaMatcher({ '(max-width: 500px)': narrow, '(orientation: portrait)': upright }).provider(),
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
        expect(host.classList).not.toContain('two-rows');
    });

    it('held upright, gives the orders a row of their own and keeps the dock under both', () => {
        const { host } = render(true, true, key => key, true);
        expect(host.classList).toContain('two-rows');
        expect(document.documentElement.style.getPropertyValue('--pmd-hud-top-reserve')).toBe('104px');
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

    it('folds the open slip to its head by a tap on it, keeps the fold for the next order, and moves by the chat’s handles', () => {
        const { fixture, host } = render(true);
        host.querySelector<HTMLButtonElement>('button.order')!.click();
        fixture.detectChanges();
        const head = () => host.querySelector<HTMLButtonElement>('#cafe-compact-ticket .ticket-fold')!;
        expect(head().getAttribute('aria-expanded')).toBe('true');
        expect(host.querySelectorAll('#cafe-compact-ticket .handle')).toHaveLength(2);
        head().click();
        fixture.detectChanges();
        expect(head().getAttribute('aria-expanded')).toBe('false');
        expect(host.querySelector('#cafe-compact-ticket .steps')).toBeNull();
        expect(host.querySelector('#cafe-compact-ticket .chain')).toBeNull();
        // What is left still says whose it is, what it is and how long there is.
        expect(head().textContent).toContain('story.restaurant.dish.oran_stew');
        expect(head().textContent).toMatch(/\d+s/);
        expect(TestBed.inject(UiSettingsService).panel('cafe-sideways')).toEqual({ folded: true });
    });

    it('keeps one place for the phone held upright and another for it on its side', () => {
        const { fixture, host } = render(true, true, key => key, true, true);
        host.querySelector<HTMLButtonElement>('button.order')!.click();
        fixture.detectChanges();
        host.querySelector<HTMLButtonElement>('#cafe-compact-ticket .ticket-fold')!.click();
        const settings = TestBed.inject(UiSettingsService);
        expect(settings.panel('cafe-upright')).toEqual({ folded: true });
        expect(settings.panel('cafe-sideways')).toEqual({});
    });

    it('says each step of the order, and the crate to go to, in the player’s language', () => {
        const { fixture, host } = render(true, true, esInstant);
        host.querySelector<HTMLButtonElement>('button.order')!.click();
        fixture.detectChanges();
        const words = (selector: string) =>
            Array.from(host.querySelectorAll(`#cafe-compact-ticket ${selector}`)).map(el => el.textContent!.trim());
        expect(words('.steps li')).toEqual(['2× Baya Aranja', 'Manzana en trozos']);
        expect(words('.chain li.next')).toEqual(['Caja: Baya Aranja']);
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

    it('names the faced station and what a press does there, under the bar, with a slip open too', () => {
        const { fixture, host, store } = render(true);
        expect(host.querySelector('.facing')).toBeNull();
        store.setFacing('Juice press');
        store.setFacingPrompt('[A] Take');
        fixture.detectChanges();
        expect(host.querySelector('.facing-name')?.textContent?.trim()).toBe('Juice press');
        expect(host.querySelector('.facing-prompt')?.textContent?.trim()).toBe('[A] Take');
        host.querySelector<HTMLButtonElement>('button.order')!.click();
        fixture.detectChanges();
        // The slip keeps below the line, so the cook still reads what a press does.
        expect(host.querySelector('.facing')).not.toBeNull();
        // Leaving the phone view forgets it.
        store.setCompact(false);
        expect(store.facing()).toBeNull();
        expect(store.facingPrompt()).toBeNull();
    });

    it('keeps each order’s table badge inside its chip, which the scrolling strip clips to', () => {
        const { host } = render(true);
        const badge = host.querySelector<HTMLElement>('button.order .table')!;
        expect(getComputedStyle(badge).position).toBe('absolute');
        expect(getComputedStyle(badge).top).toBe('0px');
        expect(getComputedStyle(badge).left).toBe('0px');
    });
});
