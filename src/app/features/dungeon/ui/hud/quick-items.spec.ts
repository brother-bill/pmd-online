import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { pressActivationKey } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { logText } from '../../../../../testing/log-text';
import { QUICK_SLOT_COLUMNS, quickCells, quickGridMove } from './quick-items';
import { DungeonQuickItemsComponent } from './dungeon-quick-items.component';
import { HudAnnouncerService } from './hud-announcer.service';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import type { InventoryItem } from '../../lib/turn-system';
import { QUICK_SLOT_COUNT, resolveQuickSlots } from '../../lib/quick-slots/quick-slots';
import { QuickSlotsService } from '../../services/quick-slots/quick-slots.service';
import { getItemDef, isThrowOnlyItem, ITEM_REGISTRY } from '../../../../shared/config/item-registry';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { DUNGEON_ITEM_ACTIONS, INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';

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

    it('Up / Down move a row of the 4x2 grid and stay at its edges; every other key is the toolbar’s', () => {
        expect(QUICK_SLOT_COLUMNS).toBe(4);
        expect(quickGridMove('ArrowDown', 1)).toBe(5);
        expect(quickGridMove('ArrowUp', 5)).toBe(1);
        expect(quickGridMove('ArrowUp', 2)).toBe('stay');
        expect(quickGridMove('ArrowDown', 6)).toBe('stay');
        for (const key of ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageDown']) {
            expect(quickGridMove(key, 3)).toBeNull();
        }
    });
});

function render(bag: InventoryItem[], slots: (string | null)[] = slotsOf()) {
    TestBed.resetTestingModule();
    const inventory = signal(bag);
    const assigned = signal(slots);
    const load = vi.fn(async () => undefined);
    TestBed.configureTestingModule({
        imports: [DungeonQuickItemsComponent],
        providers: [
            { provide: DungeonTurnStore, useValue: { inventory } },
            { provide: QuickSlotsService, useValue: { slots: assigned.asReadonly(), load } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, string | number>) => logText(key, params),
                },
            },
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

    it('are ONE roving toolbar named Quick items: eight buttons, every kind of cell a control, no pages', () => {
        const view = render([stack(BERRY, 3)], slotsOf(BERRY, SEED));
        const toolbars = view.host.querySelectorAll('[role="toolbar"]');
        expect(toolbars).toHaveLength(1);
        expect(toolbars[0].getAttribute('aria-label')).toBe('Quick items');
        const cells = view.host.querySelectorAll('[data-quick-slot]');
        expect(cells).toHaveLength(8);
        for (const cell of cells) expect(cell.tagName).toBe('BUTTON');
        expect(view.slot(1).classList).not.toContain('empty');
        expect(view.slot(2).classList).toContain('spent');
        expect(view.slot(3).classList).toContain('empty');
        expect(view.host.querySelector('button.prev, button.next, .page-count')).toBeNull();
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
        expect(view.slot(1).getAttribute('title')).toBe(`${berry}, 3, Shift + 1`);
        expect(view.slot(1).querySelector('.count')?.getAttribute('aria-hidden')).toBe('true');
        expect(view.slot(2).getAttribute('aria-label')).toBe(`${getItemDef(SEED)!.name}, none left, Shift + 2`);
        expect(view.slot(2).getAttribute('aria-disabled')).toBe('true');
        expect(view.slot(2).querySelector('.count')?.textContent?.trim()).toBe('0');
        expect(view.slot(3).getAttribute('aria-label')).toBe('Quick slot 3, empty, Shift + 3. Choose an item');
        expect(view.slot(3).hasAttribute('aria-disabled')).toBe(false);
        expect(view.slot(4).getAttribute('aria-label')).toBe(`${getItemDef(ORB)!.name}, Stuck, Shift + 4`);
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
        expect(bag.title).toBe('Bag (I)');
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
        expect(bag.title).toBe('The bag is empty (I)');
        bag.click();
        view.fixture.componentInstance.pressBag();
        expect(view.bagOpens()).toBe(0);
        // The Menu stays live: it is how the player still reaches everything else.
        expect(view.host.querySelector<HTMLButtonElement>('button.menu')!.disabled).toBe(false);
    });

    it("names the bag key in the Bag's title and name, and follows a remap (#6105, doc 69 §6.2)", () => {
        const view = render([stack(BERRY, 3)]);
        const bag = view.host.querySelector<HTMLButtonElement>('button.bag')!;
        expect(bag.title).toBe('Bag (I)');
        TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.DUNGEON_BAG, { keys: ['k'] });
        view.fixture.detectChanges();
        expect(bag.title).toBe('Bag (K)');
        expect(bag.getAttribute('aria-label')).toBe('Bag, 3 items (K)');
        // No key bound: the plain name
        TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.DUNGEON_BAG, { keys: [] });
        view.fixture.detectChanges();
        expect(bag.title).toBe('Bag');
        expect(bag.getAttribute('aria-label')).toBe('Bag, 3 items');
    });
});
