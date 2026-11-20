import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MenuOverlayComponent } from './menu-overlay.component';
import { MenuControllerService } from '../../../../core/services/menu/menu-controller.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { APP_ROOT } from '../../../../../testing/ui-font-metrics';
import type { MenuOption } from '../menu-option.model';

/**
 * Owner, 2026-11-20: "the description doesn't update when I hover from
 * option to option, only when I click on it". The caption under the main
 * menu follows the cursor, and the cursor moves by key, by pad and by hover
 * (lib-game-menu makes a hovered row the cursor). It changed only on a click
 * because the overlay kept its own copy of the index, synced to the
 * controller by two effects that each undid the other's move.
 *
 * The same request took the old green 9-slice off the caption (a HUD panel
 * now) and off the hub's Tab menu; the last block holds both stylesheets to
 * that.
 */
describe('the main menu caption', () => {
    const menu: MenuOption[] = [
        { label: 'Play', description: 'Start your adventure.', action: () => undefined },
        { label: 'Player Wiki', description: 'Read the game guide.', action: () => undefined },
        { label: 'Settings', description: 'Volume and controls.', action: () => undefined },
    ];
    const settle = () => new Promise<void>(resolve => setTimeout(resolve));

    beforeEach(() => {
        TestBed.configureTestingModule({
            imports: [MenuOverlayComponent],
            providers: [{ provide: DialogService, useValue: { hasOpenDialogs: signal(false) } }],
        });
    });

    afterEach(() => TestBed.inject(MenuControllerService).clear());

    async function mount() {
        const fixture = TestBed.createComponent(MenuOverlayComponent);
        TestBed.inject(MenuControllerService).openMenu(menu);
        fixture.detectChanges();
        await settle();
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const step = async () => {
            fixture.detectChanges();
            await settle();
            fixture.detectChanges();
        };
        return {
            fixture,
            step,
            rows: () => [...root.querySelectorAll<HTMLElement>('.lib-game-menu-item')],
            caption: () => root.querySelector('.menu-overlay-description')?.textContent?.trim(),
            cursor: () => root.querySelector('.lib-game-menu-item.active')?.textContent?.trim(),
        };
    }

    it('follows a hover from row to row, without a click', async () => {
        const menuView = await mount();
        try {
            expect(menuView.caption()).toBe('Start your adventure.');

            menuView.rows()[1].dispatchEvent(new MouseEvent('mouseenter'));
            await menuView.step();
            expect(menuView.caption()).toBe('Read the game guide.');
            expect(menuView.cursor()).toBe('Player Wiki');
            expect(TestBed.inject(MenuControllerService).selectedIndex()).toBe(1);

            menuView.rows()[2].dispatchEvent(new MouseEvent('mouseenter'));
            await menuView.step();
            expect(menuView.caption()).toBe('Volume and controls.');
            expect(menuView.cursor()).toBe('Settings');
        } finally {
            menuView.fixture.destroy();
        }
    });

    it('follows the keyboard cursor, arrows and the S/W aliases alike', async () => {
        const menuView = await mount();
        const press = async (key: string) => {
            (document.activeElement as HTMLElement).dispatchEvent(
                new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
            );
            await menuView.step();
        };
        try {
            expect(document.activeElement?.textContent).toContain('Play');

            await press('ArrowDown');
            expect(menuView.caption()).toBe('Read the game guide.');
            expect(document.activeElement?.textContent).toContain('Player Wiki');

            await press('s');
            expect(menuView.caption()).toBe('Volume and controls.');
            expect(menuView.cursor()).toBe('Settings');

            await press('ArrowUp');
            expect(menuView.caption()).toBe('Read the game guide.');
            expect(TestBed.inject(MenuControllerService).selectedIndex()).toBe(1);
        } finally {
            menuView.fixture.destroy();
        }
    });

    it('starts on the first row of a menu the controller opens over it', async () => {
        const menuView = await mount();
        try {
            menuView.rows()[2].dispatchEvent(new MouseEvent('mouseenter'));
            await menuView.step();
            expect(menuView.caption()).toBe('Volume and controls.');

            TestBed.inject(MenuControllerService).openMenu([
                { label: 'Back', description: 'Go back.', action: () => undefined },
                { label: 'Quit', description: 'Leave.', action: () => undefined },
            ]);
            await menuView.step();
            expect(menuView.caption()).toBe('Go back.');
            expect(menuView.cursor()).toBe('Back');
        } finally {
            menuView.fixture.destroy();
        }
    });
});

describe('the old green menu border on the main menu caption and the hub Tab menu', () => {
    const read = (path: string) => readFileSync(join(APP_ROOT, path), 'utf8');
    const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

    /** The body of the first top-level rule whose selector is exactly `selector`. */
    const rule = (source: string, selector: string): string => {
        const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(withoutComments(source));
        expect(match, `${selector} rule`).not.toBeNull();
        return match![1];
    };

    it('draws the caption as a HUD panel, and leaves the 9-slice to the quiz question box', () => {
        const scss = read('src/app/shared/components/menu/menu-overlay/menu-overlay.component.scss');
        const caption = rule(scss, '.menu-overlay-description');
        expect(caption).not.toMatch(/border-image/);
        expect(caption).toMatch(/border:\s*var\(--hud-panel-border\);/);
        expect(caption).toMatch(/background:\s*var\(--hud-panel-bg\);/);
        // The phone sheet is the same caption: it must not bring a frame back.
        expect(rule(scss, '.menu-sheet .menu-overlay-description')).not.toMatch(/border/);
        // The quiz's question box is a remaining use, by choice (see the PR).
        expect(rule(scss, '.menu-overlay.dock-above .menu-overlay-description')).toMatch(
            /border-image:\s*var\(--lib-game-menu-border-image, none\);/,
        );
    });

    it("frames the hub's Tab menu with the HUD border, over the shared panel's 9-slice", () => {
        const hub = read('src/app/features/town/ui/hub-menu/hub-menu.component.ts');
        const styles = /styles:\s*\[\s*`([\s\S]*?)`/.exec(hub)?.[1] ?? '';
        const panel = rule(styles, '.ground-menu');
        expect(panel).toMatch(/border:\s*var\(--hud-panel-border\);/);
        expect(panel).toMatch(/border-image:\s*none;/);
        // Opaque still (hub UI audit 2026-11-06): the town's canvas text read
        // through the translucent fill.
        expect(panel).toMatch(/background:\s*var\(--pmd-menu-panel-solid-bg\);/);
        // The override only wins because inline styles follow styleUrls in
        // Angular's compiled order, and the shared panel still carries the
        // 9-slice the dungeon's ground menu wears.
        expect(hub.indexOf('styleUrls:')).toBeLessThan(hub.indexOf('styles: ['));
        expect(rule(read('src/app/shared/components/overlays/pmd-menu-panel.scss'), '.ground-menu')).toMatch(
            /border-image:\s*var\(--pmd-menu-border\);/,
        );
    });
});
