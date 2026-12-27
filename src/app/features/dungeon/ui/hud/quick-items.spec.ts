import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal, type Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { pressActivationKey } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { logText } from '../../../../../testing/log-text';
import { switchablePack } from '../../../../../testing/switchable-pack';
import {
    focusablePositions,
    quickCells,
    restOfBag,
    slimBarControlPx,
    slimRowShort,
    slimSlotCount,
    stripMove,
    stripPages,
} from './quick-items';
import { DungeonQuickItemsComponent } from './dungeon-quick-items.component';
import { HudAnnouncerService } from './hud-announcer.service';
import type { DungeonEntitySnapshot } from '../../lib/turn-system/entity-types';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import type { InventoryItem } from '../../lib/turn-system';
import { QUICK_SLOT_COUNT, resolveQuickSlots } from '../../lib/quick-slots/quick-slots';
import { QuickSlotsService } from '../../services/quick-slots/quick-slots.service';
import { getItemDef, isThrowOnlyItem, ITEM_REGISTRY } from '../../../../shared/config/item-registry';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { DUNGEON_ITEM_ACTIONS, INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { tooltipText } from '../../../../../testing/tooltip-text';

/**
 * The bottom bar's quick items and Bag / Menu (doc 69 §3 [I] [J], ticket
 * H4), with the player's own eight slots (#6105, doc 69 D13): always the
 * same eight cells, each filled, assigned with none left, or empty.
 */

const firstOf = (category: string) =>
    Object.keys(ITEM_REGISTRY).find(id => getItemDef(id)?.category === category && !isThrowOnlyItem(getItemDef(id)!))!;

const BERRY = firstOf('berry');
const SEED = firstOf('seed');
const ORB = firstOf('orb');

const stack = (itemKey: string, count = 1, sticky = false): InventoryItem =>
    ({ itemKey, count, ...(sticky ? { sticky: true } : {}) }) as InventoryItem;

/** Eight slots from a partial list, the rest empty. */
const slotsOf = (...ids: (string | null)[]) => Array.from({ length: QUICK_SLOT_COUNT }, (_, i) => ids[i] ?? null);

describe('the strip’s cells', () => {
    it('are always eight, one per item key, each filled, spent or empty', () => {
        expect(QUICK_SLOT_COUNT).toBe(DUNGEON_ITEM_ACTIONS.length);
        const cells = quickCells(resolveQuickSlots(slotsOf(BERRY, null, SEED), [stack(BERRY, 3)]));
        expect(cells).toHaveLength(8);
        expect(cells.map(cell => cell.kind)).toEqual(['filled', 'empty', 'spent', 'empty', 'empty', 'empty', 'empty', 'empty']);
        expect(cells.map(cell => cell.slot)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
        expect(cells[0].item?.bagIndex).toBe(0);
        expect(cells[2].item).toMatchObject({ itemKey: SEED, count: 0, bagIndex: null });
    });

    it('a slot whose only stack is stuck is still filled (the menu refuses it with the bag’s reason)', () => {
        const [cell] = quickCells(resolveQuickSlots(slotsOf(BERRY), [stack(BERRY, 1, true)]));
        expect(cell.kind).toBe('filled');
        expect(cell.item).toMatchObject({ sticky: true, bagIndex: 0 });
    });

    it('the rest of the bag leaves out every slotted item, stuck stacks and empties, berries / seeds / orbs first', () => {
        const OTHER = Object.keys(ITEM_REGISTRY).find(id => {
            const def = getItemDef(id)!;
            return !['berry', 'seed', 'orb'].includes(def.category) && !isThrowOnlyItem(def);
        })!;
        const bag = [stack(OTHER), stack(ORB), stack(BERRY, 99), stack(SEED, 2), stack(BERRY, 4), stack(SEED, 1, true), stack(ORB, 0)];
        // Nothing slotted: every usable stack, by category, the bag's order inside each
        expect(restOfBag(bag, new Set()).map(cell => cell.bagIndex)).toEqual([2, 4, 3, 1, 0]);
        // The berry in a slot: BOTH its stacks leave the later pages
        const rest = restOfBag(bag, new Set([BERRY]));
        expect(rest.map(cell => cell.bagIndex)).toEqual([3, 1, 0]);
        expect(rest[0]).toEqual({ bagIndex: 3, itemKey: SEED, count: 2 });
    });

    it('pages: the eight quick slots, then the rest of the bag eight to a page, the last one padded', () => {
        const quick = quickCells(resolveQuickSlots(slotsOf(), []));
        const rest = Array.from({ length: 11 }, (_, bagIndex) => ({ bagIndex, itemKey: BERRY, count: 1 }));
        const pages = stripPages(quick, rest, 8);
        expect(pages.map(page => page.kind)).toEqual(['quick', 'bag', 'bag']);
        expect(pages[0].cells.map(cell => (cell?.kind === 'quick' ? cell.cell.slot : -1))).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
        expect(pages[2].cells.map(cell => (cell?.kind === 'bag' ? cell.stack.bagIndex : null))).toEqual([8, 9, 10, null, null, null, null, null]);
        // Nothing outside the slots: one page
        expect(stripPages(quick, [], 8)).toHaveLength(1);
    });

    it('a spent quick slot takes no focus; every bag stack does', () => {
        const quick = quickCells(resolveQuickSlots(slotsOf(BERRY, SEED), [stack(BERRY)]));
        const pages = stripPages(quick, [{ bagIndex: 0, itemKey: ORB, count: 1 }], 8);
        expect(focusablePositions(pages[0])).toEqual([0, 2, 3, 4, 5, 6, 7]);
        expect(focusablePositions(pages[1])).toEqual([0]);
    });

    describe('stripMove: the keys the roving toolbar does not answer the strip’s way (doc 86 §3)', () => {
        const arrows = { forward: 'ArrowRight', backward: 'ArrowLeft' };
        // Page 1: slot 8 spent; page 2: three stacks
        const focusable = [[0, 1, 2, 3, 4, 5, 6], [0, 1, 2]];

        it('an arrow off a page’s last focusable cell continues on the next page, and wraps', () => {
            expect(stripMove('ArrowRight', { page: 0, at: 6 }, focusable, arrows)).toEqual({ page: 1, at: 0 });
            expect(stripMove('ArrowRight', { page: 1, at: 2 }, focusable, arrows)).toEqual({ page: 0, at: 0 });
            expect(stripMove('ArrowLeft', { page: 1, at: 0 }, focusable, arrows)).toEqual({ page: 0, at: 6 });
            expect(stripMove('ArrowLeft', { page: 0, at: 0 }, focusable, arrows)).toEqual({ page: 1, at: 2 });
            // Inside a page: the toolbar's own
            expect(stripMove('ArrowRight', { page: 0, at: 3 }, focusable, arrows)).toBeNull();
            expect(stripMove('ArrowLeft', { page: 1, at: 1 }, focusable, arrows)).toBeNull();
        });

        it('Home and End reach the whole strip’s ends; one page in all, every arrow and Home / End are the toolbar’s', () => {
            expect(stripMove('Home', { page: 1, at: 2 }, focusable, arrows)).toEqual({ page: 0, at: 0 });
            expect(stripMove('End', { page: 0, at: 1 }, focusable, arrows)).toEqual({ page: 1, at: 2 });
            for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) {
                expect(stripMove(key, { page: 0, at: key === 'ArrowLeft' ? 0 : 6 }, [focusable[0]], arrows)).toBeNull();
            }
        });

        it('Up / Down move a row, and stay at the edge, onto a spent or missing cell, and on a one-row page', () => {
            expect(stripMove('ArrowDown', { page: 0, at: 1 }, focusable, arrows)).toEqual({ page: 0, at: 5 });
            expect(stripMove('ArrowUp', { page: 0, at: 5 }, focusable, arrows)).toEqual({ page: 0, at: 1 });
            expect(stripMove('ArrowUp', { page: 0, at: 2 }, focusable, arrows)).toBe('stay');
            expect(stripMove('ArrowDown', { page: 0, at: 3 }, focusable, arrows)).toBe('stay');
            expect(stripMove('ArrowDown', { page: 1, at: 0 }, focusable, arrows)).toBe('stay');
            expect(stripMove('PageDown', { page: 0, at: 0 }, focusable, arrows)).toBeNull();
        });
    });
});

function render(bag: InventoryItem[], slots: (string | null)[] = slotsOf(), extra: Provider[] = []) {
    TestBed.resetTestingModule();
    const inventory = signal(bag);
    const allyEntities = signal<DungeonEntitySnapshot[]>([]);
    const assigned = signal(slots);
    const load = vi.fn(async () => undefined);
    TestBed.configureTestingModule({
        imports: [DungeonQuickItemsComponent],
        providers: [
            { provide: DungeonTurnStore, useValue: { inventory, playerEntity: () => null, allyEntities } },
            { provide: QuickSlotsService, useValue: { slots: assigned.asReadonly(), load } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, string | number>) => logText(key, params),
                },
            },
            ...extra,
        ],
    });
    const fixture = TestBed.createComponent(DungeonQuickItemsComponent);
    document.body.appendChild(fixture.nativeElement);
    const used: { slot: number; bagIndex: number }[] = [];
    const chosen: number[] = [];
    let bag$ = 0;
    let menu$ = 0;
    fixture.componentInstance.use.subscribe(i => used.push(i));
    fixture.componentInstance.choose.subscribe(c => chosen.push(c.slot));
    fixture.componentInstance.openBag.subscribe(() => bag$++);
    fixture.componentInstance.openMenu.subscribe(() => menu$++);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const flush = () => fixture.detectChanges();
    return {
        fixture,
        host,
        comp: fixture.componentInstance,
        flush,
        inventory,
        allyEntities,
        assigned,
        load,
        used,
        chosen,
        announced: () => TestBed.inject(HudAnnouncerService).message(),
        bagOpens: () => bag$,
        menuOpens: () => menu$,
        slot: (n: number) => host.querySelector<HTMLElement>(`[data-quick-slot="${n}"]`)!,
        key: (key: string) => {
            const target = (document.activeElement as HTMLElement | null) ?? document.body;
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
            target.dispatchEvent(event);
            flush();
            return event;
        },
    };
}

afterEach(() => {
    document.body.querySelectorAll('app-dungeon-quick-items, [ng-version]').forEach(n => n.remove());
    TestBed.resetTestingModule();
});

describe('the quick item slots', () => {
    it('reads the player’s slots when the HUD mounts on a floor', () => {
        const view = render([]);
        expect(view.load).toHaveBeenCalledTimes(1);
    });

    it('are ONE roving toolbar named Quick items: eight buttons, every kind of cell a control, one page when the bag holds nothing else', () => {
        const view = render([stack(BERRY, 3)], slotsOf(BERRY, SEED));
        // Two toolbars: the quick strip, and Bag and Menu beside it (doc 86 §6 row 2).
        const toolbars = view.host.querySelectorAll('[role="toolbar"]');
        expect(Array.from(toolbars, bar => bar.getAttribute('aria-label'))).toEqual(['Quick items', 'Bag and menu']);
        const cells = view.host.querySelectorAll('[data-quick-slot]');
        expect(cells).toHaveLength(8);
        for (const cell of cells) expect(cell.tagName).toBe('BUTTON');
        expect(view.slot(1).classList).not.toContain('empty');
        expect(view.slot(2).classList).toContain('spent');
        expect(view.slot(3).classList).toContain('empty');
        // Every slot wears its number; the arrows are there, disabled, and no page count is (owner 2026-12-26)
        expect(view.slot(3).querySelector('.slot-no')?.textContent?.trim()).toBe('3');
        expect(view.host.querySelector<HTMLButtonElement>('button.prev')!.disabled).toBe(true);
        expect(view.host.querySelector<HTMLButtonElement>('button.next')!.disabled).toBe(true);
        expect(view.host.querySelector('.page-count')).toBeNull();
    });

    it('nothing fills itself: a full bag with no slot assigned shows eight empty cells', () => {
        const view = render([stack(BERRY, 3), stack(SEED, 2), stack(ORB)]);
        expect(view.host.querySelectorAll('.slot.empty')).toHaveLength(8);
        expect(view.comp.bagIndexFor(0)).toBeNull();
    });

    it('names each kind of cell with its key (doc 69 §6.1)', () => {
        const view = render([stack(BERRY, 3), stack(ORB, 1, true)], slotsOf(BERRY, SEED, null, ORB));
        const berry = getItemDef(BERRY)!.name;
        expect(view.slot(1).getAttribute('aria-label')).toBe(`${berry}, 3, Shift + 1`);
        expect(tooltipText(view.slot(1))).toBe(`${berry}, 3, Shift + 1`);
        expect(view.slot(1).querySelector('.count')?.getAttribute('aria-hidden')).toBe('true');
        expect(view.slot(2).getAttribute('aria-label')).toBe(`${getItemDef(SEED)!.name}, none left, Shift + 2`);
        expect(view.slot(2).getAttribute('aria-disabled')).toBe('true');
        expect(view.slot(2).querySelector('.count')?.textContent?.trim()).toBe('0');
        expect(view.slot(3).getAttribute('aria-label')).toBe('Quick slot 3, empty, Shift + 3. Choose an item');
        expect(view.slot(3).hasAttribute('aria-disabled')).toBe(false);
        expect(view.slot(4).getAttribute('aria-label')).toBe(`${getItemDef(ORB)!.name}, Stuck, Shift + 4`);
    });

    it('names a slot in the language on screen, and follows a switch while it shows (#7288)', () => {
        const pack = switchablePack('es');
        const view = render([stack('oran_berry', 3)], slotsOf('oran_berry', 'reviver_seed'), pack.providers);
        expect(view.slot(1).getAttribute('aria-label')).toMatch(/^Baya Aranja, 3, /);
        view.comp.press(1);
        expect(view.announced()).toBe('No te queda: Semilla Revivir.');

        pack.language.set('en');
        view.flush();
        expect(view.slot(1).getAttribute('aria-label')).toBe('Oran Berry, 3, Shift + 1');
    });

    it('a slot whose key is unbound leaves the key out of its name', () => {
        const view = render([stack(BERRY, 3)], slotsOf(BERRY));
        TestBed.inject(InputBindingsService).setBinding(DUNGEON_ITEM_ACTIONS[0], { keys: [] });
        TestBed.inject(InputBindingsService).setBinding(DUNGEON_ITEM_ACTIONS[1], { keys: [] });
        view.flush();
        expect(view.slot(1).getAttribute('aria-label')).toBe(`${getItemDef(BERRY)!.name}, 3`);
        expect(view.slot(2).getAttribute('aria-label')).toBe('Quick slot 2, empty. Choose an item');
    });

    it('a click on a filled slot names its slot and THAT bag stack, and press() is the same press', () => {
        const view = render([stack(ORB), stack(BERRY, 2)], slotsOf(BERRY, ORB));
        view.slot(1).click();
        expect(view.used).toEqual([{ slot: 0, bagIndex: 1 }]);
        view.comp.press(1);
        expect(view.used).toEqual([{ slot: 0, bagIndex: 1 }, { slot: 1, bagIndex: 0 }]);
        expect(view.comp.bagIndexFor(0)).toBe(1);
        expect(view.comp.bagIndexFor(5)).toBeNull();
    });

    it('Enter and Space on a filled or an empty slot press it, by the browser’s own click', () => {
        const view = render([stack(BERRY, 2)], slotsOf(BERRY));
        view.slot(1).focus();
        expect(pressActivationKey(view.slot(1), 'Enter')).toBe(true);
        expect(pressActivationKey(view.slot(2), ' ')).toBe(true);
        expect(view.used).toEqual([{ slot: 0, bagIndex: 0 }]);
        expect(view.chosen).toEqual([1]);
    });

    it('an empty slot asks to choose its item, by click and by press()', () => {
        const view = render([stack(BERRY, 2)]);
        view.slot(3).click();
        view.comp.press(7);
        expect(view.chosen).toEqual([2, 7]);
        expect(view.used).toEqual([]);
    });

    it('a slot with none left says “No Oran Berry left.” and asks for nothing', () => {
        const view = render([], slotsOf(BERRY));
        view.slot(1).click();
        view.comp.press(0);
        expect(view.announced()).toBe(`No ${getItemDef(BERRY)!.name} left.`);
        expect(view.used).toEqual([]);
        expect(view.chosen).toEqual([]);
    });

    it('a slot survives its item running out, and fills again when one is picked up', () => {
        const view = render([stack(BERRY, 1)], slotsOf(BERRY));
        expect(view.slot(1).classList).not.toContain('spent');
        const button = view.slot(1);
        view.inventory.set([]);
        view.flush();
        // The same button, now dimmed with 0: the slot still holds the berry
        expect(view.slot(1)).toBe(button);
        expect(view.slot(1).classList).toContain('spent');
        expect(view.slot(1).getAttribute('aria-label')).toContain('none left');
        view.inventory.set([stack(SEED), stack(BERRY, 4)]);
        view.flush();
        expect(view.slot(1).classList).not.toContain('spent');
        expect(view.slot(1).getAttribute('aria-disabled')).toBeNull();
        expect(view.comp.bagIndexFor(0)).toBe(1);
    });

    it('a pointer press never takes focus', () => {
        const view = render([stack(BERRY)], slotsOf(BERRY, SEED));
        for (const el of view.host.querySelectorAll<HTMLButtonElement>('button')) {
            const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
            el.dispatchEvent(press);
            expect(press.defaultPrevented).toBe(true);
        }
    });
});

describe('the strip is ONE stop, Up / Down a row (doc 86 §2, §3)', () => {
    it('one Tab stop, the empty cells included in the toolbar, the spent ones out of it', async () => {
        const view = render([stack(BERRY)], slotsOf(null, SEED, BERRY));
        await view.fixture.whenStable();
        const stops = Array.from(view.host.querySelectorAll<HTMLElement>('.strip [tabindex="0"], .strip button:not([tabindex])'));
        expect(stops).toEqual([view.slot(1)]);
        expect(view.slot(2).getAttribute('tabindex')).toBe('-1');
    });

    it('Left / Right walk all eight and wrap, stepping over a spent cell', () => {
        const view = render([stack(BERRY)], slotsOf(BERRY, SEED));
        view.slot(1).focus();
        view.key('ArrowRight');
        expect(document.activeElement).toBe(view.slot(3));
        view.key('End');
        expect(document.activeElement).toBe(view.slot(8));
        view.key('ArrowRight');
        expect(document.activeElement).toBe(view.slot(1));
    });

    it('Down / Up move a row; at the edge, or onto a spent cell, they stay (and are still ours)', () => {
        const view = render([stack(BERRY)], slotsOf(null, null, null, null, null, SEED));
        view.slot(1).focus();
        expect(view.key('ArrowDown').defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(view.slot(5));
        view.key('ArrowUp');
        expect(document.activeElement).toBe(view.slot(1));
        expect(view.key('ArrowUp').defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(view.slot(1));
        view.slot(2).focus();
        expect(view.key('ArrowDown').defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(view.slot(2));
    });
});

describe('the Bag and Menu buttons', () => {
    it('are buttons named for what they open, the Bag with its item count', () => {
        const view = render([stack(BERRY, 3), stack(SEED, 2)]);
        const bag = view.host.querySelector<HTMLButtonElement>('button.bag')!;
        const menu = view.host.querySelector<HTMLButtonElement>('button.menu')!;
        expect(bag.getAttribute('aria-label')).toBe('Bag, 5 items (I)');
        expect(tooltipText(bag)).toBe('Bag (I)');
        expect(menu.textContent?.trim()).toContain('Menu');
        bag.click();
        menu.click();
        expect(view.bagOpens()).toBe(1);
        expect(view.menuOpens()).toBe(1);
    });

    it('greys the Bag out while the bag is empty: disabled, says so, opens nothing (owner 2026-11-03)', () => {
        const view = render([]);
        const bag = view.host.querySelector<HTMLButtonElement>('button.bag')!;
        expect(bag.disabled).toBe(true);
        expect(bag.getAttribute('aria-label')).toBe('Bag, empty (I)');
        expect(tooltipText(bag)).toBe('The bag is empty (I)');
        bag.click();
        view.fixture.componentInstance.pressBag();
        expect(view.bagOpens()).toBe(0);
        // The Menu stays live: it is how the player still reaches everything else.
        expect(view.host.querySelector<HTMLButtonElement>('button.menu')!.disabled).toBe(false);
    });

    it('keeps the Bag live over an empty bag while the team holds an item, which it lists (owner 2026-12-24)', () => {
        const view = render([]);
        view.allyEntities.set([{ id: 'mate', speciesName: 'Pikachu', heldItem: 'power_band' } as DungeonEntitySnapshot]);
        view.fixture.detectChanges();
        view.host.querySelector<HTMLButtonElement>('button.bag')!.click();
        expect(view.bagOpens()).toBe(1);
    });

    it("names the bag key in the Bag's title and name, and follows a remap (#6105, doc 69 §6.2)", () => {
        const view = render([stack(BERRY, 3)]);
        const bag = view.host.querySelector<HTMLButtonElement>('button.bag')!;
        expect(tooltipText(bag)).toBe('Bag (I)');
        TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.DUNGEON_BAG, { keys: ['k'] });
        view.fixture.detectChanges();
        expect(tooltipText(bag)).toBe('Bag (K)');
        expect(bag.getAttribute('aria-label')).toBe('Bag, 3 items (K)');
        // No key bound: the plain name
        TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.DUNGEON_BAG, { keys: [] });
        view.fixture.detectChanges();
        expect(tooltipText(bag)).toBe('Bag');
        expect(bag.getAttribute('aria-label')).toBe('Bag, 3 items');
    });
});

describe('the slim row of a touch phone on its side (doc 69 §7, owner 2026-12-23)', () => {
    it('draws as many quick slots as fit beside four moves and the bag', () => {
        // The moves keep room for a long name on two lines, and Bag its place, before a slot is drawn
        const normal = slimBarControlPx(1.3 / 3);
        expect(slimSlotCount(318, normal), '640x360').toBe(0);
        expect(slimSlotCount(396, normal), 'a 812 px phone with a notch').toBe(1);
        expect(slimSlotCount(522, normal), '844x390').toBe(4);
        expect(slimSlotCount(522, normal, 2), 'with a Menu button too').toBe(3);
        expect(slimSlotCount(200, normal), 'no room').toBe(0);
        expect(slimSlotCount(2000, normal), 'never past the first four').toBe(4);
        expect(slimSlotCount(522, normal * 2), 'the largest HUD size: the moves come first').toBe(0);
    });

    it("sizes its controls by the HUD size, down to 24 CSS px (owner 2026-12-26)", () => {
        const sideways = [0.75, 1, 2].map(size => slimBarControlPx((1.3 / 3) * size));
        expect(sideways.map(Math.round)).toEqual([31, 42, 83]);
        expect(slimBarControlPx(0.1)).toBe(24);
        expect(slimRowShort(sideways[0])).toBe(true);
        expect(slimRowShort(sideways[1])).toBe(false);
    });

    it('is the bag and the first quick slots: no arrows or count, Menu only without START, and a key still presses any slot', () => {
        const view = render([stack(BERRY), stack(SEED), stack(ORB)], slotsOf(BERRY, SEED, ORB));
        view.fixture.componentRef.setInput('slimSlots', 2);
        view.flush();
        const row = view.host.querySelector<HTMLElement>('.strip')!;
        expect(row.hidden).toBe(false);
        expect(Array.from(row.querySelectorAll('button'), b => (b as HTMLElement).dataset['quickSlot'])).toEqual(['1', '2']);
        expect(view.host.querySelector('.page-count')).toBeNull();
        expect(view.host.querySelector<HTMLElement>('.system')!.hidden).toBe(false);
        expect(view.host.querySelector('.system .bag')).not.toBeNull();
        expect(view.comp.pageCount()).toBe(1);
        view.comp.press(2);
        expect(view.used).toEqual([{ slot: 2, bagIndex: 2 }]);
        view.fixture.componentRef.setInput('slimSlots', 0);
        view.flush();
        expect(row.hidden).toBe(true);
    });

    it('always has the items button over Bag, which opens all eight and gives the row back when it shuts (owner 2026-12-27)', () => {
        const view = render([stack(BERRY), stack(SEED), stack(ORB)], slotsOf(BERRY, SEED, null, null, null, null, null, ORB));
        const strip = view.host.querySelector<HTMLElement>('.strip')!;
        const drawn = () => (strip.hidden ? 0 : strip.querySelectorAll('button[data-quick-slot]').length);
        for (const slots of [0, 2]) {
            view.fixture.componentRef.setInput('slimSlots', slots);
            view.flush();
            const button = view.host.querySelector<HTMLButtonElement>('.system .quick')!;
            expect(button.nextElementSibling?.classList.contains('bag')).toBe(true);
            expect(button.getAttribute('aria-expanded')).toBe('false');
            expect(drawn(), `${slots} beside the moves`).toBe(slots);
            // A slot the row has no room for hands focus to the button
            expect(view.comp.quickSlotButton(7)).toBe(button);
            button.focus();
            button.click();
            view.flush();
            expect(button.getAttribute('aria-expanded')).toBe('true');
            expect(drawn()).toBe(8);
            expect(document.activeElement?.getAttribute('data-quick-slot')).toBe('1');
            strip.querySelector<HTMLButtonElement>('button[data-quick-slot="8"]')!.click();
            view.flush();
            expect(view.used.at(-1)).toEqual({ slot: 7, bagIndex: 2 });
            expect(drawn()).toBe(slots);
            expect(document.activeElement).toBe(button);
        }
        // Beside eight slots in the bar there is no such button
        view.fixture.componentRef.setInput('slimSlots', null);
        view.flush();
        expect(view.host.querySelector('.system .quick')).toBeNull();
    });

    it('leaves Tab one stop on the pair when the bag runs out', () => {
        const view = render([stack(BERRY)], slotsOf(BERRY));
        view.fixture.componentRef.setInput('slimSlots', 0);
        view.flush();
        view.host.querySelector<HTMLButtonElement>('.system .bag')!.focus();
        view.inventory.set([]);
        view.flush();
        const stops = Array.from(view.host.querySelectorAll<HTMLButtonElement>('.system button')).filter(b => b.tabIndex === 0);
        expect(stops.map(b => b.classList.contains('quick'))).toEqual([true]);
    });
});
