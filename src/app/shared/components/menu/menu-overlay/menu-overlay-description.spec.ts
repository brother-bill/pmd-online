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
 * now) and off the hub's Tab menu, and a second one the same day took it off
 * the personality quiz's question and answers ("the personality quiz should
 * also lose the old green border too"). The owner's playtest of 2026-11-22
 * took it off the main menu's options box and the dungeon's Action menu
 * ("get rid of the green tacky looking old border"); the last block holds
 * the stylesheets to all of that.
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

describe('the old green menu border, gone from the main menu, the quiz and both Tab menus', () => {
    const read = (path: string) => readFileSync(join(APP_ROOT, path), 'utf8');
    const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

    /** The body of the first top-level rule whose selector is exactly `selector`. */
    const rule = (source: string, selector: string): string => {
        const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(withoutComments(source));
        expect(match, `${selector} rule`).not.toBeNull();
        return match![1];
    };

    const scss = () => read('src/app/shared/components/menu/menu-overlay/menu-overlay.component.scss');

    it('draws the caption as a panel of the shared surface (owner 2026-11-23)', () => {
        const caption = rule(scss(), '.menu-overlay-description');
        expect(caption).not.toMatch(/border-image/);
        expect(caption).toMatch(/border:\s*var\(--hud-panel-border\);/);
        expect(caption).toMatch(/background:\s*var\(--pmd-panel-surface\);/);
        // The phone sheet is the same caption: it must not bring a frame back.
        expect(rule(scss(), '.menu-sheet .menu-overlay-description')).not.toMatch(/border/);
    });

    it("draws the quiz's question box as that same HUD panel, with nothing of its own on top", () => {
        // The dock's rule sets the question's size and place only: a border,
        // padding, fill or 9-slice here would draw over the shared panel
        // (and ui-scale.config.spec reads the question's frame from it).
        const question = rule(scss(), '.menu-overlay.dock-above .menu-overlay-description');
        expect(question).not.toMatch(/border|padding|background|text-shadow|image-rendering/);
    });

    it("frames the options box with the HUD panel, the main menu's and the quiz's answers alike", () => {
        const options = rule(scss(), '.menu-overlay-menu');
        expect(options).toMatch(/--lib-game-menu-border-image:\s*none;/);
        // The navy gradient on the host, the lib's own panel clear under it
        // (a gradient there tiles into its 18px band).
        expect(options).toMatch(/--lib-game-menu-bg:\s*transparent;/);
        expect(options).toMatch(/background:\s*var\(--pmd-panel-surface\);/);
        expect(options).toMatch(/border:\s*var\(--hud-panel-border\);/);
        expect(options).toMatch(/border-radius:\s*8px;/);
        expect(options).not.toMatch(/(?:^|[;\s])border-image:/);
        // No dock or sheet brings a frame of its own back over it.
        for (const selector of ['.menu-overlay.dock-above .menu-overlay-menu', '.menu-sheet .menu-overlay-menu']) {
            const block = new RegExp(`(?:^|\\n)\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`)
                .exec(withoutComments(scss()))?.[1] ?? '';
            expect(block, selector).not.toMatch(/border|--lib-game-menu-bg/);
        }
        // ...and the overlay no longer publishes the 9-slice to the lib.
        const overlay = read('src/app/shared/components/menu/menu-overlay/menu-overlay.component.ts');
        expect(overlay).not.toMatch(/--lib-game-menu-border-image|borderState\$|borderImage/);
    });

    it('leaves no border-image on any quiz surface', () => {
        // The question, the answers and the quiz overlay around them. The
        // verdict and the partner pick are dialogs on PmdDialogFrame's
        // modern frame (its "classic" 9-slice is opt-in), so they carry
        // none either.
        const quizRules = withoutComments(scss())
            .split('}')
            .filter(block => /\.dock-above/.test(block.split('{')[0] ?? ''));
        expect(quizRules.length, 'dock-above rules').toBeGreaterThan(3);
        for (const block of quizRules) {
            expect(block).not.toMatch(/border-image:\s*var\(--(?:lib-game-menu-border-image|pmd-menu-border)/);
        }
        const overlay = read(
            'src/app/features/story/ui/personality-quiz-overlay/personality-quiz-overlay.component.ts',
        );
        expect(overlay).not.toMatch(/border-image|--pmd-menu-border|borderState\$/);
        for (const dialog of [
            'src/app/features/story/ui/dialog/story-text-dialog/story-text-dialog.component.ts',
            'src/app/features/story/ui/dialog/partner-select-dialog/partner-select-dialog.component.ts',
        ]) {
            const source = read(dialog);
            expect(source, dialog).toMatch(/<app-pmd-dialog-frame/);
            expect(source, dialog).not.toMatch(/variant="classic"|border-image|--pmd-menu-border/);
        }
    });

    it("frames both Tab menus (the hub's and the dungeon's Action menu) with the panel surface's hairline", () => {
        const shared = rule(read('src/app/shared/components/overlays/pmd-menu-panel.scss'), '.ground-menu');
        expect(shared).toMatch(/border:\s*1px solid var\(--pmd-panel-frame\);/);
        expect(shared).toMatch(/border-radius:\s*12px;/);
        expect(shared).not.toMatch(/border-image|--pmd-menu-border/);
        const hub = read('src/app/features/town/ui/hub-menu/hub-menu.component.ts');
        const ground = read('src/app/features/dungeon/ui/hud/dungeon-ground-menu.component.ts');
        for (const [name, source] of [['hub', hub], ['ground', ground]] as const) {
            const styles = /styles:\s*\[\s*`([\s\S]*?)`/.exec(source)?.[1] ?? '';
            // Neither puts a frame of its own back over the shared one.
            expect(withoutComments(styles), name).not.toMatch(/border-image|--pmd-menu-border/);
        }
        // Opaque in town too (hub UI audit 2026-11-06: the town's canvas
        // text read through a translucent fill): the shared surface is
        // opaque, so neither menu carries a fill of its own any more.
        expect(shared).toMatch(/background:\s*var\(--pmd-panel-surface\);/);
        for (const source of [hub, ground]) {
            const styles = /styles:\s*\[\s*`([\s\S]*?)`/.exec(source)?.[1] ?? '';
            expect(withoutComments(styles)).not.toMatch(/\.ground-menu(?:\.[\w-]+)*\s*\{[^}]*background/);
        }
    });
});
