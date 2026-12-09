import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { logText } from '../../../../../testing/log-text';
import {
    QUICK_SLOT_COUNT,
    clampPage,
    quickItemPage,
    quickItemSlots,
    quickPageCount,
    quickStripMove,
} from './quick-items';
import { DungeonQuickItemsComponent } from './dungeon-quick-items.component';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import type { InventoryItem } from '../../lib/turn-system';
import { getItemDef, isThrowOnlyItem, ITEM_REGISTRY } from '../../../../shared/config/item-registry';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';

/** The bottom bar's quick items and Bag / Menu (doc 69 §3 [I] [J], ticket H4). */

const firstOf = (category: string) =>
    Object.keys(ITEM_REGISTRY).find(id => getItemDef(id)?.category === category && !isThrowOnlyItem(getItemDef(id)!))!;
const throwOnly = Object.keys(ITEM_REGISTRY).find(id => isThrowOnlyItem(getItemDef(id)!))!;

const BERRY = firstOf('berry');
const SEED = firstOf('seed');
const ORB = firstOf('orb');

const stack = (itemKey: string, count = 1, sticky = false): InventoryItem =>
    ({ itemKey, count, ...(sticky ? { sticky: true } : {}) }) as InventoryItem;

describe('the quick slots fill themselves from the bag', () => {
    it('berries first, then seeds, then orbs, then the rest, the bag’s order inside each', () => {
        const bag = [stack(throwOnly, 9), stack(ORB), stack(SEED), stack(BERRY, 3), stack(BERRY, 2)];
        const slots = quickItemSlots(bag);
        expect(slots.map(s => s.bagIndex)).toEqual([3, 4, 2, 1, 0]);
        expect(slots[0]).toEqual({ bagIndex: 3, itemKey: BERRY, count: 3, throwOnly: false });
        expect(slots[4].throwOnly).toBe(true);
    });

    it('leaves out a sticky stack, an empty one and an id the registry does not know', () => {
        const bag = [stack(BERRY, 1, true), stack(SEED, 0), stack('no-such-item'), stack(ORB)];
        expect(quickItemSlots(bag).map(s => s.bagIndex)).toEqual([3]);
    });

    it('takes every usable stack (the bar pages them), or the first `count` when asked', () => {
        const bag = Array.from({ length: 12 }, () => stack(BERRY));
        expect(quickItemSlots(bag)).toHaveLength(12);
        expect(quickItemSlots(bag, QUICK_SLOT_COUNT)).toHaveLength(8);
        expect(QUICK_SLOT_COUNT).toBe(8);
    });
});

describe('the quick strip’s pages (doc 86 §4)', () => {
    const slots = quickItemSlots(Array.from({ length: 19 }, () => stack(BERRY)));

    it('are eight cells each, never fewer than one page, and snap: the last one pads with empty cells', () => {
        expect(quickPageCount(0)).toBe(1);
        expect(quickPageCount(8)).toBe(1);
        expect(quickPageCount(9)).toBe(2);
        expect(quickPageCount(19)).toBe(3);
        expect(quickItemPage(slots, 0).map(c => c?.bagIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
        expect(quickItemPage(slots, 2).map(c => c?.bagIndex ?? null)).toEqual([16, 17, 18, null, null, null, null, null]);
    });

    it('hold a page asked for out of range to the pages there are (a bag that shrank)', () => {
        expect(clampPage(5, 3)).toBe(2);
        expect(clampPage(-1, 3)).toBe(0);
        expect(clampPage(2, 0)).toBe(0);
        expect(quickItemPage(slots, 9)[0]?.bagIndex).toBe(16);
    });
});

describe('the quick strip’s keys the roving toolbar leaves to it (doc 86 §3)', () => {
    const arrows = { forward: 'ArrowRight', backward: 'ArrowLeft' };
    // Three pages: 8, 8 and 3 items
    const counts = [8, 8, 3];

    it('an arrow inside a page is the toolbar’s own move', () => {
        expect(quickStripMove('ArrowRight', { page: 0, slot: 3 }, counts, arrows)).toBeNull();
        expect(quickStripMove('ArrowLeft', { page: 1, slot: 3 }, counts, arrows)).toBeNull();
    });

    it('an arrow off a page’s end continues on the next or previous page', () => {
        expect(quickStripMove('ArrowRight', { page: 0, slot: 7 }, counts, arrows)).toEqual({ page: 1, slot: 0 });
        expect(quickStripMove('ArrowLeft', { page: 1, slot: 0 }, counts, arrows)).toEqual({ page: 0, slot: 7 });
        expect(quickStripMove('ArrowLeft', { page: 2, slot: 0 }, counts, arrows)).toEqual({ page: 1, slot: 7 });
    });

    it('off the strip’s very ends the arrows wrap round it, as the toolbar wraps round one page', () => {
        expect(quickStripMove('ArrowRight', { page: 2, slot: 2 }, counts, arrows)).toEqual({ page: 0, slot: 0 });
        expect(quickStripMove('ArrowLeft', { page: 0, slot: 0 }, counts, arrows)).toEqual({ page: 2, slot: 2 });
    });

    it('Home and End reach the whole strip’s first and last item', () => {
        expect(quickStripMove('Home', { page: 2, slot: 1 }, counts, arrows)).toEqual({ page: 0, slot: 0 });
        expect(quickStripMove('End', { page: 0, slot: 1 }, counts, arrows)).toEqual({ page: 2, slot: 2 });
    });

    it('one page in all: every arrow, Home and End are the toolbar’s', () => {
        for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) {
            expect(quickStripMove(key, { page: 0, slot: 4 }, [5], arrows)).toBeNull();
        }
    });

    it('Up and Down move a row of the grid, and stay put off its edge', () => {
        expect(quickStripMove('ArrowDown', { page: 0, slot: 1 }, counts, arrows)).toEqual({ page: 0, slot: 5 });
        expect(quickStripMove('ArrowUp', { page: 0, slot: 5 }, counts, arrows)).toEqual({ page: 0, slot: 1 });
        expect(quickStripMove('ArrowUp', { page: 0, slot: 2 }, counts, arrows)).toBe('stay');
        // The short last page: nothing under slot 1
        expect(quickStripMove('ArrowDown', { page: 2, slot: 1 }, counts, arrows)).toBe('stay');
    });

    it('right to left: the arrows swap', () => {
        const rtl = { forward: 'ArrowLeft', backward: 'ArrowRight' };
        expect(quickStripMove('ArrowLeft', { page: 0, slot: 7 }, counts, rtl)).toEqual({ page: 1, slot: 0 });
    });
});

function render(bag: InventoryItem[]) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonQuickItemsComponent],
        providers: [
            { provide: DungeonTurnStore, useValue: { inventory: signal(bag) } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, string | number>) => logText(key, params),
                },
            },
        ],
    });
    const fixture = TestBed.createComponent(DungeonQuickItemsComponent);
    const used: { slot: number; bagIndex: number }[] = [];
    let bag$ = 0;
    let menu$ = 0;
    fixture.componentInstance.use.subscribe(i => used.push(i));
    fixture.componentInstance.openBag.subscribe(() => bag$++);
    fixture.componentInstance.openMenu.subscribe(() => menu$++);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    return {
        fixture,
        host,
        used,
        bagOpens: () => bag$,
        menuOpens: () => menu$,
        slot: (n: number) => host.querySelector<HTMLElement>(`[data-quick-slot="${n}"]`)!,
    };
}

describe('the quick item slots', () => {
    it('are ONE roving toolbar named Quick items, eight cells, empty ones not controls', () => {
        const view = render([stack(BERRY, 3)]);
        const toolbars = view.host.querySelectorAll('[role="toolbar"]');
        expect(toolbars).toHaveLength(1);
        expect(toolbars[0].getAttribute('aria-label')).toBe('Quick items');
        expect(view.host.querySelectorAll('[data-quick-slot]')).toHaveLength(8);
        expect(view.slot(1).tagName).toBe('BUTTON');
        expect(view.slot(2).tagName).toBe('SPAN');
        expect(view.slot(2).classList).toContain('empty');
    });

    it('names a slot with the item, its count and its key (doc 69 §6.1)', () => {
        const view = render([stack(BERRY, 3)]);
        const name = getItemDef(BERRY)!.name;
        expect(view.slot(1).getAttribute('aria-label')).toBe(`${name}, 3, Shift + 1`);
        expect(view.slot(1).getAttribute('title')).toBe(`${name}, 3, Shift + 1`);
        expect(view.slot(1).querySelector('.count')?.getAttribute('aria-hidden')).toBe('true');
    });

    it('a click names its slot and THAT bag stack, and the overlay’s key reaches the same slot', () => {
        const view = render([stack(ORB), stack(BERRY, 2)]);
        view.slot(1).click();
        expect(view.used).toEqual([{ slot: 0, bagIndex: 1 }]);
        expect(view.fixture.componentInstance.bagIndexFor(1)).toBe(0);
        expect(view.fixture.componentInstance.bagIndexFor(5)).toBeNull();
    });

    it('a pointer press never takes focus', () => {
        const view = render([stack(BERRY)]);
        for (const el of view.host.querySelectorAll<HTMLButtonElement>('button')) {
            const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
            el.dispatchEvent(press);
            expect(press.defaultPrevented).toBe(true);
        }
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
