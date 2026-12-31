import { DialogRef } from '@angular/cdk/dialog';
import { signal } from '@angular/core';
import type { Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService, pressActivationKey } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { UI_DIALOG_FILL_QUERY } from '../../../../shared/config/ui-scale.config';
import { FakeMediaMatcher } from '../../../../../testing/fake-media-matcher';
import { RestaurantPlanningService } from '../../services/restaurant-planning.service';
import { PLANNING_TABS, PLANNING_TAB_KEYS } from '../../services/restaurant-planning';
import type { PlanningTab } from '../../services/restaurant-planning';
import { RestaurantRecordsService } from '../../services/restaurant-records.service';
import { getBlueprint } from '../../config/restaurant/blueprints';
import { layoutOf } from '../../lib/kitchen/kitchen-layout';
import { NO_ASSISTS, initKitchen } from '../../lib/kitchen/kitchen-machine';
import type { KitchenHostInput } from '../../lib/kitchen/kitchen-protocol';
import type { RestaurantCheckpoint } from '../../lib/kitchen/kitchen-run';
import { runIdOf } from '../../lib/kitchen/kitchen-run';
import { FakeEditorPad } from '../../../../../testing/home-editor-fakes';
import { esInstant } from '../../../../../testing/en-pack';
import { RestaurantPlanningComponent } from './restaurant-planning.component';

/**
 * The planning screen's controls are ngx-ui's (audit PMD-08). Every row the
 * panel offers (an upgrade, a palette piece, a dish, a radio track) and the
 * layout editor's cursor pane is a `libGameBtn` card, so the gold focus
 * ring, the picked row (`aria-pressed`) and the greyed-out row
 * (`aria-disabled`, still reachable so its reason can be read) are the lib's
 * states, not a look this component drew for itself. Rendered against the
 * REAL planning service, fed a real kitchen in planning, so each row is the
 * one a player gets.
 */

const DINER = getBlueprint('diner')!;
const MENU = ['apple_slices', 'oran_stew', 'sitrus_sizzle'];
const DISHES = [
    'apple_slices', 'oran_stew', 'sitrus_sizzle', 'dream_juice', 'gummi_salad', 'cheri_chili',
    'blaze_fritter', 'aspear_sorbet', 'leppa_smoothie', 'lum_soup', 'wonder_parfait',
];

function checkpoint(upgrades: string[] = []): RestaurantCheckpoint {
    return {
        v: 1,
        runId: runIdOf(4_5011),
        day: 2,
        savedAt: 0,
        remix: false,
        blueprintId: 'diner',
        palette: { tileset: '', variant: '' },
        layout: layoutOf(DINER),
        menu: [...MENU],
        upgrades,
        till: 1000,
        radio: { playlist: ['a', 'b'], at: 0 },
        assists: { ...NO_ASSISTS },
        rng: 777,
        ledger: [{ day: 1, takings: 1000, served: 12, lost: 1, limit: 4, stars: 2, mods: [] }],
        cooks: [],
    };
}

interface Rendered {
    fixture: ComponentFixture<RestaurantPlanningComponent>;
    root: HTMLElement;
    planning: RestaurantPlanningService;
    sent: KitchenHostInput[];
    open(tab: PlanningTab): void;
    /** Every button the panel's body and footer offer (the tab strip and frame are their own components). */
    controls(): HTMLButtonElement[];
    rows(): HTMLButtonElement[];
}

function render(
    host = true,
    upgrades: string[] = [],
    instant: (key: string) => string = key => key,
    providers: Provider[] = [],
): Rendered {
    TestBed.configureTestingModule({
        imports: [RestaurantPlanningComponent],
        providers: [
            { provide: TranslationService, useValue: { instant } },
            { provide: LibGamepadService, useValue: new FakeEditorPad() },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            {
                provide: DialogService,
                useValue: {
                    hasOpenDialogs: () => false,
                    ignoreHeldConfirm: vi.fn(),
                    handledPadPress: () => false,
                    drivesInput: () => true,
                    claimInput: () => () => undefined,
                    confirm: vi.fn(async () => false),
                },
            },
            { provide: RestaurantRecordsService, useValue: { renameCafe: vi.fn(async () => undefined) } },
            { provide: DialogRef, useValue: { close: vi.fn(), disableClose: false } },
            ...providers,
        ],
    });
    const planning = TestBed.inject(RestaurantPlanningService);
    const sent: KitchenHostInput[] = [];
    planning.attach(input => sent.push(input));
    planning.publish({
        state: initKitchen({
            seed: 1,
            blueprintId: 'diner',
            menu: MENU,
            chefs: [{ peer: 'aaa', species: 'Pikachu' }],
            resume: checkpoint(upgrades),
            run: { dishes: DISHES },
        }),
        host,
        cafeLevel: 0,
    });
    const fixture = TestBed.createComponent(RestaurantPlanningComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    return {
        fixture,
        root,
        planning,
        sent,
        open(tab) {
            const label = PLANNING_TAB_KEYS[tab];
            const button = Array.from(root.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find(el =>
                el.textContent?.includes(label),
            );
            if (!button) throw new Error(`no tab ${tab}`);
            button.click();
            fixture.detectChanges();
        },
        controls: () =>
            Array.from(root.querySelectorAll<HTMLButtonElement>('.tab-panel button, .editor button, .actions button')),
        rows: () => Array.from(root.querySelectorAll<HTMLButtonElement>('.tab-panel button.pick')),
    };
}

afterEach(() => {
    TestBed.resetTestingModule();
    TestBed.inject(RestaurantPlanningService).clear();
});

describe('RestaurantPlanningComponent: ngx-ui controls (PMD-08)', () => {
    it('every button on every tab, the editor and its palette included, is a libGameBtn', () => {
        const view = render(true, ['extra_table']);
        const seen: string[] = [];
        for (const tab of ['ledger', 'tomorrow', 'upgrades', 'menu', 'radio', 'layout'] as const) {
            view.open(tab);
            if (tab === 'layout') {
                view.root.querySelector<HTMLButtonElement>('.row-actions button')!.click();
                view.fixture.detectChanges();
                expect(view.planning.draft()).not.toBeNull();
                // The expanded editor: palette, tools and footer as well as the strip.
                view.root.querySelector<HTMLButtonElement>('.edit-actions button.toggle')!.click();
                view.fixture.detectChanges();
            }
            for (const button of view.controls()) {
                seen.push(tab);
                expect(button.classList.contains('lib-game-btn'), `${tab}: ${button.outerHTML.slice(0, 80)}`).toBe(true);
                expect(button.type).toBe('button');
            }
        }
        // The tabs with rows were actually walked, not skipped by an empty render.
        for (const tab of ['upgrades', 'menu', 'radio', 'layout']) expect(seen).toContain(tab);
        view.planning.stopEditing();
    });

    it('rows are card buttons: upgrades, dishes and radio tracks', () => {
        const view = render();
        for (const tab of ['upgrades', 'menu', 'radio'] as const) {
            view.open(tab);
            expect(view.rows().length, tab).toBeGreaterThan(0);
            for (const row of view.rows()) expect(row.getAttribute('data-variant'), tab).toBe('card');
        }
    });

    it('the layout editor’s palette and cursor pane are card buttons, and the pane still owns the arrows', () => {
        // A bought extra table is what puts a piece on the palette.
        const view = render(true, ['extra_table']);
        view.open('layout');
        view.root.querySelector<HTMLButtonElement>('.row-actions button')!.click();
        view.fixture.detectChanges();
        view.root.querySelector<HTMLButtonElement>('.edit-actions button.toggle')!.click();
        view.fixture.detectChanges();

        const palette = Array.from(view.root.querySelectorAll<HTMLButtonElement>('.palette button'));
        expect(palette.length).toBeGreaterThan(0);
        for (const piece of palette) expect(piece.getAttribute('data-variant')).toBe('card');

        const pane = view.root.querySelector<HTMLButtonElement>('button.cursor-pane')!;
        expect(pane.classList.contains('lib-game-btn')).toBe(true);
        expect(pane.getAttribute('data-variant')).toBe('card');
        expect(pane.hasAttribute('data-pmd-arrow-owner')).toBe(true);

        const before = view.planning.draft()!.cursor;
        pane.focus();
        expect(document.activeElement).toBe(pane);
        const arrow = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
        pane.dispatchEvent(arrow);
        expect(arrow.defaultPrevented).toBe(true);
        expect(view.planning.draft()!.cursor).toBe(before + 1);
        view.planning.stopEditing();
    });

    it('the picked radio track is the lib’s selected state (aria-pressed), and a pick is one host input', () => {
        const view = render();
        view.open('radio');
        const pressed = () => view.rows().map(row => row.getAttribute('aria-pressed'));
        expect(pressed()).toEqual(['true', 'false', 'false']);

        view.rows()[2].click();
        expect(view.sent).toEqual([{ kind: 'radio', at: 2 }]);
    });

    it('a dish lists its ingredients in the player’s language', () => {
        const view = render(true, [], esInstant);
        view.root.querySelectorAll<HTMLButtonElement>('[role="tab"]')[PLANNING_TABS.indexOf('menu')].click();
        view.fixture.detectChanges();
        const lines = Array.from(view.root.querySelectorAll('.pick-desc')).map(el => el.textContent!.trim());
        expect(lines).toContain('Baya Aranja · Manzana');
    });

    it('the dish picked to swap out is pressed until it is picked again', () => {
        const view = render();
        view.open('menu');
        const current = () => Array.from(view.root.querySelectorAll<HTMLButtonElement>('button.pick[aria-pressed]'));
        expect(current().map(row => row.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'false']);

        current()[1].click();
        view.fixture.detectChanges();
        expect(current().map(row => row.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false']);

        current()[1].click();
        view.fixture.detectChanges();
        expect(current().map(row => row.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'false']);
    });

    it('one filled button, Open the doors, and Close the café last', () => {
        const view = render();
        const footer = Array.from(view.root.querySelectorAll('.actions button'));
        expect(footer.map(button => [button.textContent!.trim().split('.').pop(), button.getAttribute('data-variant')])).toEqual([
            ['open', 'primary'],
            ['walk', 'secondary'],
            ['retire', 'secondary'],
        ]);
    });

    it('a guest’s rows are greyed out with aria-disabled, never `disabled`: still focusable, and inert', () => {
        const view = render(false);
        for (const tab of ['upgrades', 'menu', 'radio'] as const) {
            view.open(tab);
            for (const row of view.rows()) {
                expect(row.getAttribute('aria-disabled'), tab).toBe('true');
                expect(row.disabled, tab).toBe(false);
                row.focus();
                expect(document.activeElement, tab).toBe(row);
                row.click();
            }
        }
        expect(view.sent).toEqual([]);
    });

    it('a host buys an upgrade they can afford with one press, and a locked one stays reachable but refuses', () => {
        const view = render();
        view.open('upgrades');
        const shop = view.planning.shop();
        const buyable = shop.findIndex(row => row.status === 'buy');
        const locked = shop.findIndex(row => row.status === 'locked');
        expect(buyable).toBeGreaterThanOrEqual(0);
        expect(locked).toBeGreaterThanOrEqual(0);

        const rows = view.rows();
        expect(rows[buyable].getAttribute('aria-disabled')).toBeNull();
        expect(rows[locked].getAttribute('aria-disabled')).toBe('true');

        rows[locked].click();
        expect(view.sent).toEqual([]);
        rows[buyable].click();
        expect(view.sent).toEqual([{ kind: 'buy', u: shop[buyable].id }]);
    });
});

/**
 * While a draft exists the panel is a slim strip (#4264 item 6): the room
 * being rearranged stays in view, and the full editor is one press away.
 */
describe('RestaurantPlanningComponent: the compact edit strip', () => {
    function startDraft(view: Rendered): void {
        view.open('layout');
        view.root.querySelector<HTMLButtonElement>('.row-actions button')!.click();
        view.fixture.detectChanges();
        expect(view.planning.draft()).not.toBeNull();
    }
    const toggle = (view: Rendered) => view.root.querySelector<HTMLButtonElement>('.edit-actions button.toggle')!;
    const buttons = (view: Rendered) => Array.from(view.root.querySelectorAll<HTMLButtonElement>('button'));

    it('starting a draft renders the strip: held piece, cursor cell, verdict, Done, Discard and a collapsed toggle', () => {
        const view = render(true, ['extra_table']);
        startDraft(view);
        const host = view.fixture.nativeElement as HTMLElement;
        expect(host.classList.contains('compact')).toBe(true);

        // The tabs, the instructions, the palette, the tool row and the footer stand down.
        expect(view.root.querySelector('app-pmd-tab-strip')).toBeNull();
        expect(view.root.querySelector('[role="tabpanel"]')).toBeNull();
        expect(view.root.querySelector('.how')).toBeNull();
        expect(view.root.querySelector('.palette')).toBeNull();
        expect(view.root.querySelector('.legend')).toBeNull();
        expect(view.root.querySelector('.actions')).toBeNull();

        const pane = view.root.querySelector<HTMLButtonElement>('button.cursor-pane')!;
        expect(pane.querySelector('.held')!.textContent).toContain('story.restaurant.planning.layout.emptyHand');
        expect(pane.querySelector('.under')!.textContent).toContain('story.restaurant.planning.layout.under');
        expect(pane.querySelector('.verdict')!.textContent!.trim()).not.toBe('');
        expect(pane.getAttribute('aria-label')).toContain(pane.querySelector('.verdict')!.textContent!.replace(/[✔✖]/, '').trim());
        // The echo is still the live region.
        expect(view.root.querySelector('.echo')!.getAttribute('aria-live')).toBe('polite');

        const labels = Array.from(view.root.querySelectorAll('.edit-actions button')).map(b => b.textContent!.trim());
        expect(labels.some(l => l.includes('story.restaurant.planning.layout.done'))).toBe(true);
        expect(labels.some(l => l.includes('story.restaurant.planning.layout.discard'))).toBe(true);
        expect(toggle(view).getAttribute('aria-expanded')).toBe('false');
        expect(toggle(view).textContent).toContain('story.restaurant.planning.layout.expand');
        view.planning.stopEditing();
    });

    it('a phone keeps the strip instead of filling its screen, and a finger gets the tools on it', () => {
        const touch = signal<'touch' | 'keyboard'>('keyboard');
        const media = new FakeMediaMatcher({ [UI_DIALOG_FILL_QUERY]: true });
        const view = render(true, ['extra_table'], key => key, [
            media.provider(),
            { provide: InputDeviceService, useValue: { device: touch, binding: () => 'E', spokenBinding: () => 'E' } },
        ]);
        const frame = view.root.querySelector('app-pmd-dialog-frame')!;
        expect(frame.classList).toContain('pmd-frame-fill');
        startDraft(view);
        // The room is under it, in view: the panel is a strip there too.
        expect(frame.classList).not.toContain('pmd-frame-fill');
        expect(view.root.querySelector('.tools')).toBeNull();
        touch.set('touch');
        view.fixture.detectChanges();
        expect(view.root.querySelectorAll('.tools button')).toHaveLength(3);

        // Open, it fills the screen; a piece taken off the palette folds it back to the room.
        toggle(view).click();
        view.fixture.detectChanges();
        expect(frame.classList).toContain('pmd-frame-fill');
        view.root.querySelector<HTMLButtonElement>('.palette button')!.click();
        view.fixture.detectChanges();
        expect(view.planning.draft()!.held).toBeTruthy();
        expect(frame.classList).not.toContain('pmd-frame-fill');
        view.planning.stopEditing();
    });

    it('Enter and Space on the toggle expand and collapse it in place, focus kept', () => {
        const view = render(true, ['extra_table']);
        startDraft(view);
        const button = toggle(view);
        button.focus();

        expect(pressActivationKey(button, 'Enter')).toBe(true);
        view.fixture.detectChanges();
        expect(toggle(view)).toBe(button);
        expect(document.activeElement).toBe(button);
        expect(button.getAttribute('aria-expanded')).toBe('true');
        expect(button.textContent).toContain('story.restaurant.planning.layout.collapse');
        expect((view.fixture.nativeElement as HTMLElement).classList.contains('compact')).toBe(false);
        // The full editor is back: instructions, palette, legend, tools and footer.
        expect(view.root.querySelector('.how')).not.toBeNull();
        expect(view.root.querySelectorAll('.palette button').length).toBeGreaterThan(0);
        expect(view.root.querySelector('.actions')).not.toBeNull();
        for (const id of button.getAttribute('aria-controls')!.split(' ')) {
            expect(view.root.querySelector(`#${id}`), id).not.toBeNull();
        }
        // The tabs stay down for the whole edit.
        expect(view.root.querySelector('app-pmd-tab-strip')).toBeNull();

        expect(pressActivationKey(button, ' ')).toBe(true);
        view.fixture.detectChanges();
        expect(button.getAttribute('aria-expanded')).toBe('false');
        expect(button.hasAttribute('aria-controls')).toBe(false);
        expect(view.root.querySelector('.palette')).toBeNull();

        expect(pressActivationKey(button, ' ')).toBe(true);
        view.fixture.detectChanges();
        expect(button.getAttribute('aria-expanded')).toBe('true');
        view.planning.stopEditing();
    });

    it('every control, collapsed and expanded, is a lib control', () => {
        const view = render(true, ['extra_table']);
        startDraft(view);
        for (const shape of ['collapsed', 'expanded'] as const) {
            if (shape === 'expanded') {
                toggle(view).click();
                view.fixture.detectChanges();
            }
            const all = buttons(view);
            expect(all.length, shape).toBeGreaterThan(0);
            for (const button of all) {
                expect(button.classList.contains('lib-game-btn'), `${shape}: ${button.outerHTML.slice(0, 80)}`).toBe(true);
                expect(button.type, shape).toBe('button');
            }
        }
        view.planning.stopEditing();
    });

    it('a new edit starts collapsed again, and leaving it brings the tabs back', () => {
        const view = render(true, ['extra_table']);
        startDraft(view);
        toggle(view).click();
        view.fixture.detectChanges();
        expect(toggle(view).getAttribute('aria-expanded')).toBe('true');

        view.root.querySelector<HTMLButtonElement>('.edit-actions button.discard')!.click();
        view.fixture.detectChanges();
        expect(view.planning.draft()).toBeNull();
        expect(view.root.querySelector('app-pmd-tab-strip')).not.toBeNull();
        const panel = view.root.querySelector('[role="tabpanel"]')!;
        expect(panel.id).not.toBe('');
        expect(view.root.querySelector(`[aria-controls="${panel.id}"]`)).not.toBeNull();

        startDraft(view);
        expect(toggle(view).getAttribute('aria-expanded')).toBe('false');
        expect((view.fixture.nativeElement as HTMLElement).classList.contains('compact')).toBe(true);
        view.planning.stopEditing();
    });

    it('holding a piece, the verdict reads the drop check for the cursor cell', () => {
        const view = render(true, ['extra_table']);
        startDraft(view);
        toggle(view).click();
        view.fixture.detectChanges();
        view.root.querySelector<HTMLButtonElement>('.palette button')!.click();
        view.fixture.detectChanges();
        expect(view.planning.draft()!.held).toBeTruthy();
        const verdict = view.root.querySelector('button.cursor-pane .verdict')!;
        const text = verdict.textContent!;
        const known = [
            'story.restaurant.planning.layout.verdict.canPut',
            'story.restaurant.planning.layout.verdict.canSwap',
            'story.restaurant.planning.layout.echo.',
        ];
        expect(known.some(key => text.includes(key)), text).toBe(true);
        expect(text).not.toContain('verdict.canPick');
        view.planning.stopEditing();
    });
});
