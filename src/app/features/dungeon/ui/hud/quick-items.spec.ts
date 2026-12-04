import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { logText } from '../../../../../testing/log-text';
import { QUICK_SLOT_COUNT, quickItemSlots } from './quick-items';
import { DungeonQuickItemsComponent } from './dungeon-quick-items.component';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import type { InventoryItem } from '../../lib/turn-system';
import { getItemDef, isThrowOnlyItem, ITEM_REGISTRY } from '../../../../shared/config/item-registry';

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

    it('takes the first eight', () => {
        const bag = Array.from({ length: 12 }, () => stack(BERRY));
        expect(quickItemSlots(bag)).toHaveLength(QUICK_SLOT_COUNT);
        expect(QUICK_SLOT_COUNT).toBe(8);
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
        expect(bag.getAttribute('aria-label')).toBe(logText('dungeon.hud.items.bag_aria', { count: 5 }));
        expect(bag.getAttribute('aria-label')).toContain('5');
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
        expect(bag.getAttribute('aria-label')).toBe(logText('dungeon.hud.items.bag_empty_aria'));
        bag.click();
        view.fixture.componentInstance.pressBag();
        expect(view.bagOpens()).toBe(0);
        // The Menu stays live: it is how the player still reaches everything else.
        expect(view.host.querySelector<HTMLButtonElement>('button.menu')!.disabled).toBe(false);
    });
});
