import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import type { CafeSettings } from '@singularity/pmd-contracts';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { InputDeviceService, type InputDevice } from '../../../../../core/services/input/input-device.service';
import { enText } from '../../../../../../testing/en-pack';
import { fakeInputDevice } from '../../../../../../testing/input-device-drive';
import { ZosmaCafeChefPanelComponent, type ChefPanelCrewEvent } from './zosma-cafe-chef-panel.component';
import { ZosmaCafeOrdersComponent, type CafeMarkEvent } from './zosma-cafe-orders.component';

/**
 * The head chef's side of the counter (doc 75 §2.3, §2.4) and the crew's
 * order book (§2.5): a multi-choice menu listbox held to a service's 3–5
 * dishes, an owned-theme listbox, Open / Closed at once, the crew, and every
 * mark button named for the order it moves.
 */

const trans = {
    instant: (key: string, params?: Record<string, unknown>) =>
        enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? `{{${name}}}`)),
};

const ALIASES: Record<string, string> = { 'w-me': 'Quiet Me', 'w-cook': 'Calm Cook', 'w-amy': 'Brave Amy' };
const aliasOf = (peer: string) => ALIASES[peer] ?? '…';

const SETTINGS: CafeSettings = { name: 'Bolt Bistro', menu: ['steak', 'hotcakes', 'apple_slices'], theme: 'classic', open: 0 };
const UNLOCKED = ['steak', 'hotcakes', 'apple_slices', 'oran_stew', 'sitrus_sizzle', 'dream_juice'];

function providers(walkFocus = vi.fn()) {
    return [
        { provide: TranslationService, useValue: trans },
        { provide: DialogService, useValue: { walkFocus, claimInput: () => () => undefined } },
        { provide: InputDeviceService, useValue: fakeInputDevice(signal<InputDevice>('keyboard')) },
        {
            provide: LibGamepadService,
            useValue: {
                registerAction: vi.fn(),
                unregisterAction: vi.fn(),
                buttonEvents: () => new Subject(),
                analog: () => new Subject(),
            },
        },
    ];
}

function renderPanel(opts: { settings?: CafeSettings; crew?: string[]; requests?: string[]; owned?: string[] } = {}) {
    const walkFocus = vi.fn();
    TestBed.configureTestingModule({ imports: [ZosmaCafeChefPanelComponent], providers: providers(walkFocus) });
    const fixture = TestBed.createComponent(ZosmaCafeChefPanelComponent);
    const set = (name: string, value: unknown) => fixture.componentRef.setInput(name, value);
    set('settings', opts.settings ?? SETTINGS);
    set('unlocked', UNLOCKED);
    set('ownedThemes', opts.owned ?? ['classic', 'mint']);
    set('presetName', 'Bolt Bistro');
    set('crew', opts.crew ?? ['w-me', 'w-cook']);
    set('requests', opts.requests ?? ['w-amy']);
    set('self', 'w-me');
    set('aliasOf', aliasOf);
    const applied: CafeSettings[] = [];
    const crew: ChefPanelCrewEvent[] = [];
    fixture.componentInstance.apply.subscribe(s => applied.push(s));
    fixture.componentInstance.crewChange.subscribe(e => crew.push(e));
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const [menuList, themeList] = Array.from(root.querySelectorAll<HTMLElement>('[role="listbox"]'));
    const menuOptions = () => Array.from(menuList.querySelectorAll<HTMLElement>('[role="option"]'));
    const themeOptions = () => Array.from(themeList.querySelectorAll<HTMLElement>('[role="option"]'));
    const key = (target: HTMLElement, k: string) => {
        target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
        fixture.detectChanges();
    };
    const button = (text: string) =>
        Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent?.trim() === text)!;
    const note = () => root.querySelector(`#${menuList.getAttribute('aria-describedby')}`)?.textContent?.trim();
    return { fixture, root, menuList, themeList, menuOptions, themeOptions, key, button, note, applied, crew, walkFocus };
}

describe('ZosmaCafeChefPanelComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('lists the unlocked dishes as a multi-choice listbox, the menu up now chosen', () => {
        const { menuList, menuOptions, note } = renderPanel();
        expect(menuList.getAttribute('aria-multiselectable')).toBe('true');
        expect(menuOptions()).toHaveLength(UNLOCKED.length);
        expect(menuOptions().filter(o => o.getAttribute('aria-selected') === 'true').map(o => o.dataset['value'])).toEqual(
            SETTINGS.menu,
        );
        // The choice is drawn with a glyph, not colour alone, and counted in words.
        expect(menuOptions()[0].textContent).toContain('✓');
        expect(menuOptions()[3].textContent).toContain('○');
        expect(note()).toBe('3 chosen (3 to 5).');
    });

    it('toggles a dish with Space, and by the pad’s A (a click no pointer made)', () => {
        const { fixture, menuOptions, key, note } = renderPanel();
        // Arrows move the listbox's own cursor; Space toggles where it stands.
        menuOptions()[0].focus();
        for (let i = 0; i < 3; i++) key(document.activeElement as HTMLElement, 'ArrowDown');
        const stew = menuOptions()[3];
        expect(document.activeElement).toBe(stew);
        key(stew, ' ');
        expect(stew.getAttribute('aria-selected')).toBe('true');
        expect(note()).toBe('4 chosen (3 to 5).');
        const fizz = menuOptions()[4];
        fizz.click();
        fixture.detectChanges();
        expect(fizz.getAttribute('aria-selected')).toBe('true');
        expect(note()).toBe('5 chosen, the most a menu holds.');
        // Full: the rest are soft-disabled, still focusable, and A adds nothing.
        const juice = menuOptions()[5];
        expect(juice.getAttribute('aria-disabled')).toBe('true');
        juice.click();
        fixture.detectChanges();
        expect(juice.getAttribute('aria-selected')).not.toBe('true');
    });

    it('puts up a changed menu and theme together, and only a menu a service can cook', () => {
        const { fixture, menuOptions, themeOptions, key, button, note, applied } = renderPanel();
        const save = button('Put up this menu');
        expect(save.getAttribute('aria-disabled')).toBe('true');
        // Mint: the theme list follows the cursor.
        themeOptions()[0].focus();
        key(themeOptions()[0], 'ArrowDown');
        expect(themeOptions()[1].getAttribute('aria-selected')).toBe('true');
        expect(save.getAttribute('aria-disabled')).toBeNull();
        // Two dishes is no menu.
        menuOptions()[0].click();
        fixture.detectChanges();
        expect(note()).toBe('2 chosen: pick 3 to 5 dishes.');
        expect(save.getAttribute('aria-disabled')).toBe('true');
        save.click();
        expect(applied).toEqual([]);
        menuOptions()[3].click();
        fixture.detectChanges();
        save.click();
        expect(applied).toEqual([{ ...SETTINGS, menu: ['hotcakes', 'apple_slices', 'oran_stew'], theme: 'mint' }]);
    });

    it('keeps a menu being picked when a frame changes something else, and follows a new menu from the relay', () => {
        const { fixture, menuOptions, note } = renderPanel();
        menuOptions()[3].click();
        fixture.detectChanges();
        expect(note()).toBe('4 chosen (3 to 5).');
        // An order arrived: the relay sent a whole new state, same settings.
        fixture.componentRef.setInput('settings', { ...SETTINGS, menu: [...SETTINGS.menu] });
        fixture.detectChanges();
        expect(note()).toBe('4 chosen (3 to 5).');
        fixture.componentRef.setInput('settings', { ...SETTINGS, menu: ['oran_stew', 'dream_juice', 'steak'] });
        fixture.detectChanges();
        expect(menuOptions().filter(o => o.getAttribute('aria-selected') === 'true').map(o => o.dataset['value'])).toEqual([
            'steak',
            'oran_stew',
            'dream_juice',
        ]);
    });

    it('offers only owned themes, each described in words', () => {
        const { themeOptions } = renderPanel({ owned: ['classic'] });
        expect(themeOptions()).toHaveLength(1);
        expect(themeOptions()[0].textContent).toContain('Red and cream awning');
    });

    it('opens and closes at once, as a pressed toggle', () => {
        const { root, applied } = renderPanel();
        const toggle = root.querySelector<HTMLButtonElement>('button[aria-pressed]')!;
        expect(toggle.getAttribute('aria-pressed')).toBe('false');
        expect(root.textContent).toContain('Closed to orders.');
        toggle.click();
        expect(applied).toEqual([{ ...SETTINGS, open: 1 }]);
    });

    it('will not open on a menu a service cannot cook, and says why', () => {
        const { root, applied, menuList } = renderPanel({ settings: { ...SETTINGS, menu: [] } });
        const toggle = root.querySelector<HTMLButtonElement>('button[aria-pressed]')!;
        expect(toggle.getAttribute('aria-disabled')).toBe('true');
        expect(toggle.getAttribute('aria-describedby')).toBe(menuList.getAttribute('aria-describedby'));
        toggle.click();
        expect(applied).toEqual([]);
    });

    it('takes on who asked and removes a cook, each button named for the person', () => {
        const { root, crew } = renderPanel();
        expect(root.textContent).toContain('Crew: 2 of 4');
        root.querySelector<HTMLButtonElement>('button[aria-label="Remove Calm Cook from the crew"]')!.click();
        root.querySelector<HTMLButtonElement>('button[aria-label="Take Brave Amy onto the crew"]')!.click();
        expect(crew).toEqual([
            { action: 'remove', peer: 'w-cook' },
            { action: 'accept', peer: 'w-amy' },
        ]);
        // The head chef is never offered a Remove of their own.
        expect(root.textContent).not.toContain('Quiet Me, cook');
    });

    it('takes on nobody into a full crew', () => {
        const { root, crew } = renderPanel({ crew: ['w-me', 'w-a', 'w-b', 'w-c'] });
        const accept = root.querySelector<HTMLButtonElement>('button[aria-label="Take Brave Amy onto the crew"]')!;
        expect(accept.getAttribute('aria-disabled')).toBe('true');
        accept.click();
        expect(crew).toEqual([]);
    });

    it('lets the pad walk out of either list at its end', () => {
        const { menuOptions, key, walkFocus } = renderPanel();
        const last = menuOptions().at(-1)!;
        last.focus();
        key(last, 'ArrowDown');
        expect(walkFocus).toHaveBeenCalledWith(1);
    });
});

describe('ZosmaCafeOrdersComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('shows each open order with its state in words and a named button for each next state', () => {
        TestBed.configureTestingModule({ imports: [ZosmaCafeOrdersComponent], providers: providers() });
        const fixture = TestBed.createComponent(ZosmaCafeOrdersComponent);
        fixture.componentRef.setInput('orders', [
            { id: 'o1', from: 'w-amy', dish: 'steak', st: 'placed' },
            { id: 'o2', from: 'w-cook', dish: 'hotcakes', st: 'cooking' },
            { id: 'o3', from: 'w-amy', dish: 'apple_slices', st: 'served' },
        ]);
        fixture.componentRef.setInput('aliasOf', aliasOf);
        const marks: CafeMarkEvent[] = [];
        fixture.componentInstance.markOrder.subscribe(m => marks.push(m));
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('h3')?.textContent).toContain('Orders (2)');
        const rows = Array.from(root.querySelectorAll('li'));
        expect(rows.map(r => r.querySelector('.what')?.textContent?.trim())).toEqual([
            'Steak for Brave Amy: Ordered',
            'Hotcakes for Calm Cook: Cooking',
        ]);
        expect(Array.from(rows[1].querySelectorAll('button')).map(b => b.getAttribute('aria-label'))).toEqual([
            'Mark Hotcakes for Calm Cook as ready',
            'Mark Hotcakes for Calm Cook as served',
        ]);
        rows[0].querySelector<HTMLButtonElement>('button')!.click();
        rows[1].querySelectorAll<HTMLButtonElement>('button')[0].click();
        expect(marks).toEqual([
            { order: 'o1', st: 'cooking' },
            { order: 'o2', st: 'ready' },
        ]);
    });

    it('says when there are no orders', () => {
        TestBed.configureTestingModule({ imports: [ZosmaCafeOrdersComponent], providers: providers() });
        const fixture = TestBed.createComponent(ZosmaCafeOrdersComponent);
        fixture.componentRef.setInput('orders', []);
        fixture.componentRef.setInput('aliasOf', aliasOf);
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).textContent).toContain('No orders right now.');
    });
});
