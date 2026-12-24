import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { pressActivationKey } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { initKitchen } from '../../lib/kitchen/kitchen-machine';
import { RestaurantHudStore } from '../hud/restaurant-hud.store';
import { RestaurantDayBadgeComponent } from './restaurant-day-badge.component';
import { DAY_ICON_GLYPHS } from './restaurant-day-card.model';
import { enText } from '../../../../../testing/en-pack';

/**
 * The day's HUD badge as a control: ngx-ui's game button (so its focus ring
 * and hover are the library's), named for the day's rule, and pressed by
 * Enter and Space alike, which toggles the rule open and shut. Rendered
 * against the REAL en.json, on day 2 (Picky Eaters, the "?" glyph).
 */

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? `{{${name}}}`)),
};

const MENU = ['apple_slices', 'oran_stew', 'sitrus_sizzle'];

function render(): HTMLElement {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [RestaurantDayBadgeComponent],
        providers: [{ provide: TranslationService, useValue: transStub }],
    });
    const state = initKitchen({ seed: 3, blueprintId: 'diner', menu: MENU, chefs: [{ peer: 'aaa', species: 'Pikachu' }], run: { dishes: MENU } });
    state.run!.day = 2;
    TestBed.inject(RestaurantHudStore).publish({ state, self: 0, tables: [], names: {}, host: 0 });
    const fixture = TestBed.createComponent(RestaurantDayBadgeComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
}

const badge = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('button')!;
const rule = (el: HTMLElement) => el.querySelector<HTMLElement>('#restaurant-day-rule')!;

describe('RestaurantDayBadgeComponent', () => {
    it('is a lib game button whose accessible name names the day’s rule', () => {
        const el = render();
        const button = badge(el);
        expect(button.hasAttribute('libGameBtn')).toBe(true);
        expect(button.classList).toContain('lib-game-btn');
        expect(button.type).toBe('button');
        const title = enText('story.restaurant.day.2.title');
        expect(button.getAttribute('aria-label')).toBe(enText('story.restaurant.daycard.badge').replace('{{title}}', title));
        expect(button.getAttribute('aria-label')).toContain(title);
        expect(button.getAttribute('aria-controls')).toBe('restaurant-day-rule');
        expect(button.querySelector('.glyph')!.textContent!.trim()).toBe(DAY_ICON_GLYPHS['day-picky']);
        // Only the icon stands over the room; the panel it opens has the day's name and rule.
        expect(button.textContent!.trim()).toBe(DAY_ICON_GLYPHS['day-picky']);
        expect(rule(el).textContent).toContain(title);
        expect(rule(el).textContent).toContain(enText('story.restaurant.day.2.rule'));
    });

    it('draws the library’s strong focus ring over the busy room', () => {
        expect(badge(render()).closest('.lib-game-focus-strong')).not.toBeNull();
    });

    for (const [name, key] of [
        ['Enter', 'Enter'],
        ['Space', ' '],
    ] as const) {
        it(`${name} opens the rule and ${name} again closes it`, () => {
            const el = render();
            const button = badge(el);
            expect(button.getAttribute('aria-expanded')).toBe('false');
            expect(rule(el).hidden).toBe(true);

            expect(pressActivationKey(button, key)).toBe(true);
            TestBed.tick();
            expect(button.getAttribute('aria-expanded')).toBe('true');
            expect(rule(el).hidden).toBe(false);

            expect(pressActivationKey(button, key)).toBe(true);
            TestBed.tick();
            expect(button.getAttribute('aria-expanded')).toBe('false');
            expect(rule(el).hidden).toBe(true);
        });
    }
});
