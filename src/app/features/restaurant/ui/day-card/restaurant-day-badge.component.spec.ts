import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { pressActivationKey } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { initKitchen } from '../../lib/kitchen/kitchen-machine';
import { RestaurantHudStore } from '../hud/restaurant-hud.store';
import { RestaurantDayBadgeComponent } from './restaurant-day-badge.component';
import { DAY_ICON_GLYPHS } from './restaurant-day-card.model';
import { appSourceFiles, appSourceText } from '../../../../../testing/app-sources';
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

/**
 * The day's rule was unreadable in the café (owner 2026-12-24): it named no
 * text color, so it took the HUD's dark ink (`.hud`, for the cream panels)
 * onto the navy panel, 1.1:1. Read from the styles themselves, because jsdom
 * resolves neither the tokens nor the HUD around the badge.
 */
describe('the café’s navy panels name their own text color', () => {
    const UI = join(import.meta.dirname, '..');
    const STYLES = readFileSync(join(import.meta.dirname, '../../../../../styles.scss'), 'utf8');
    const AA = 4.5;

    /** The rules of a component's styles, comments out: selector and declarations. */
    function cssRules(text: string): { selector: string; body: string }[] {
        const css = text.slice(text.indexOf('styles: [')).replace(/\/\*[\s\S]*?\*\//g, '');
        return [...css.matchAll(/([^{}`]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector.trim(), body }));
    }

    function declared(body: string, property: string): string | undefined {
        return new RegExp(`(?:^|[;\\s])${property}:\\s*([^;]+);`).exec(body)?.[1].trim();
    }

    /** `#rrggbb` as styles.scss resolves it; anything see-through or inherited is a failure here. */
    function solid(value: string | undefined): string {
        const name = /^var\(--([a-z0-9-]+)/.exec(value ?? '')?.[1];
        const hex = name ? new RegExp(`^\\s*--${name}:\\s*([^;]+);`, 'm').exec(STYLES)?.[1].trim() : value;
        expect(hex, `${value} is one opaque color`).toMatch(/^#[0-9a-f]{6}$/i);
        return hex!;
    }

    function luminance(hex: string): number {
        const [r, g, b] = [1, 3, 5].map(i => {
            const c = parseInt(hex.slice(i, i + 2), 16) / 255;
            return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }

    function contrast(text: string, fill: string): number {
        const [hi, lo] = [luminance(text), luminance(fill)].sort((a, b) => b - a);
        return (hi + 0.05) / (lo + 0.05);
    }

    const badgeRules = cssRules(readFileSync(join(import.meta.dirname, 'restaurant-day-badge.component.ts'), 'utf8'));
    const bodyOf = (selector: string) => badgeRules.find(r => r.selector === selector)!.body;

    it('the day’s rule and its gold notes hold 4.5:1 on an opaque panel', () => {
        const panel = solid(declared(bodyOf('.rule'), 'background'));
        expect(contrast(solid(declared(bodyOf('.rule'), 'color')), panel)).toBeGreaterThanOrEqual(AA);
        expect(contrast(solid(declared(bodyOf('.note'), 'color')), panel)).toBeGreaterThanOrEqual(AA);
    });

    it('the panel opens flush with the badge, 720px wide, and starts below the menu cup it reaches under', () => {
        const rule = bodyOf('.rule');
        expect(declared(rule, 'left')).toBe('0');
        expect(declared(rule, 'box-sizing')).toBe('border-box');
        expect(declared(rule, 'width')).toBe('720px');
        const hud = cssRules(readFileSync(join(UI, 'hud/restaurant-hud.component.ts'), 'utf8'));
        const cup = Math.max(...hud.filter(r => r.selector === '.menu').map(r => parseFloat(declared(r.body, 'height') ?? '0')));
        const gap = Number(/^calc\(100% \+ (\d+)px\)$/.exec(declared(rule, 'top') ?? '')?.[1]);
        expect(parseFloat(declared(bodyOf('.badge'), 'min-height')!) + gap).toBeGreaterThan(cup);
    });

    it('the badge keeps a solid fill under its title at rest, hovered and pressed', () => {
        const badgeBody = bodyOf('.badge');
        for (const property of ['background', '--lib-game-btn-bg-hover', '--lib-game-btn-bg-active']) {
            expect(contrast('#ffffff', solid(declared(badgeBody, property))), property).toBeGreaterThanOrEqual(AA);
        }
    });

    it('no café panel on the navy leaves its text color to whatever is around it', () => {
        const panels = appSourceFiles(UI, { extensions: ['.ts'] })
            .filter(file => !file.endsWith('.spec.ts'))
            .flatMap(file => cssRules(appSourceText(file)).map(rule => ({ ...rule, where: `${relative(UI, file)} ${rule.selector}` })))
            .filter(rule => /var\(--pmd-panel-(?:bg|surface)\b/.test(declared(rule.body, 'background') ?? ''));
        // The badge, its rule, the coach card and the portrait hint: the sweep is reading something.
        expect(panels.length).toBeGreaterThanOrEqual(4);
        expect(panels.filter(rule => !declared(rule.body, 'color')).map(rule => rule.where)).toEqual([]);
    });
});
