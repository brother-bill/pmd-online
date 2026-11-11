import { DialogRef } from '@angular/cdk/dialog';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { RestaurantPlanningService } from '../../../../../core/services/restaurant/restaurant-planning.service';
import { PLANNING_TAB_KEYS } from '../../../../../core/services/restaurant/restaurant-planning';
import type { PlanningTab } from '../../../../../core/services/restaurant/restaurant-planning';
import { RestaurantRecordsService } from '../../../../../core/services/restaurant/restaurant-records.service';
import { getBlueprint } from '../../../../config/restaurant/blueprints';
import { layoutOf } from '../../../../lib/kitchen/kitchen-layout';
import { NO_ASSISTS, initKitchen } from '../../../../lib/kitchen/kitchen-machine';
import type { KitchenHostInput } from '../../../../lib/kitchen/kitchen-protocol';
import type { RestaurantCheckpoint } from '../../../../lib/kitchen/kitchen-run';
import { runIdOf } from '../../../../lib/kitchen/kitchen-run';
import { FakeEditorPad } from '../../../../../../testing/home-editor-fakes';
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

function render(host = true, upgrades: string[] = []): Rendered {
    TestBed.configureTestingModule({
        imports: [RestaurantPlanningComponent],
        providers: [
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: LibGamepadService, useValue: new FakeEditorPad() },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            {
                provide: DialogService,
                useValue: {
                    hasOpenDialogs: () => false,
                    handledPadPress: () => false,
                    drivesInput: () => true,
                    claimInput: () => () => undefined,
                    confirm: vi.fn(async () => false),
                },
            },
            { provide: RestaurantRecordsService, useValue: { renameCafe: vi.fn(async () => undefined) } },
            { provide: DialogRef, useValue: { close: vi.fn(), disableClose: false } },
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
        controls: () => Array.from(root.querySelectorAll<HTMLButtonElement>('.tab-panel button, .actions button')),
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
