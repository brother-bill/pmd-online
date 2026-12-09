import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { logText } from '../../../../../testing/log-text';
import { quickCells, quickStripRowMove } from './quick-items';
import { DungeonQuickItemsComponent } from './dungeon-quick-items.component';
import { HudAnnouncerService } from './hud-announcer.service';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import type { InventoryItem } from '../../lib/turn-system';
import { QUICK_SLOT_COUNT, resolveQuickSlots } from '../../lib/quick-slots/quick-slots';
import { quickSlotsStub } from '../../services/quick-slots/quick-slots.testing';
import { getItemDef } from '../../../../shared/config/item-registry';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { DUNGEON_ITEM_ACTIONS, INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';

/**
 * The bottom bar's quick items and Bag / Menu (doc 69 §3 [I] [J], ticket
 * H4): the player's eight quick slots (#6105), always the same eight cells.
 */

const BERRY = 'oran_berry';
const SEED = 'reviver_seed';
const ORB = 'escape_orb';
const THORN = 'iron_thorn';

const nameOf = (id: string) => getItemDef(id)!.name;

const stack = (itemKey: string, count = 1, sticky = false): InventoryItem =>
    ({ itemKey, count, ...(sticky ? { sticky: true } : {}) }) as InventoryItem;

describe('the strip’s cells', () => {
    it('are always eight, in slot order: filled, spent (assigned, none left) or empty', () => {
        const cells = quickCells(resolveQuickSlots([BERRY, SEED, null, ORB], [stack(ORB, 2), stack(BERRY, 3)]));
        expect(cells).toHaveLength(QUICK_SLOT_COUNT);
        expect(QUICK_SLOT_COUNT).toBe(DUNGEON_ITEM_ACTIONS.length);
        expect(cells.map(cell => cell.kind)).toEqual(['filled', 'spent', 'empty', 'filled', 'empty', 'empty', 'empty', 'empty']);
        expect(cells.map(cell => cell.slot)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
        expect(cells[0].resolved).toMatchObject({ itemKey: BERRY, bagIndex: 1, count: 3 });
        expect(cells[3].resolved).toMatchObject({ itemKey: ORB, bagIndex: 0, count: 2 });
        expect(cells[1].resolved).toMatchObject({ itemKey: SEED, bagIndex: null, count: 0 });
    });

    it('a stack only sticky ones are left of is still filled: pressing it gets the bag’s sticky refusal', () => {
        const [cell] = quickCells(resolveQuickSlots([BERRY], [stack(BERRY, 2, true)]));
        expect(cell.kind).toBe('filled');
        expect(cell.resolved).toMatchObject({ bagIndex: 0, sticky: true });
    });
});

describe('Up and Down in the 4x2 grid (doc 86 §3)', () => {
    const all = Array.from({ length: 8 }, () => true);

    it('move a row, and stay put off the grid’s edge', () => {
        expect(quickStripRowMove('ArrowDown', 1, all)).toBe(5);
        expect(quickStripRowMove('ArrowUp', 5, all)).toBe(1);
        expect(quickStripRowMove('ArrowUp', 2, all)).toBe('stay');
        expect(quickStripRowMove('ArrowDown', 6, all)).toBe('stay');
    });

    it('never onto a cell that cannot take focus (a spent one, which the toolbar skips too)', () => {
        const focusable = all.map((_, slot) => slot !== 4);
        expect(quickStripRowMove('ArrowDown', 0, focusable)).toBe('stay');
        expect(quickStripRowMove('ArrowDown', 1, focusable)).toBe(5);
    });

    it('leaves every other key to the roving toolbar', () => {
        for (const key of ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter', 'PageDown']) {
            expect(quickStripRowMove(key, 3, all)).toBeNull();
        }
    });
});

function render(bag: InventoryItem[], assigned: (string | null)[] = []) {
    TestBed.resetTestingModule();
    const quickSlots = quickSlotsStub(assigned);
    const inventory = signal(bag);
    TestBed.configureTestingModule({
        imports: [DungeonQuickItemsComponent],
        providers: [
            { provide: DungeonTurnStore, useValue: { inventory } },
            quickSlots.provider,
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, string | number>) => logText(key, params),
                },
            },
        ],
    });
    const fixture = TestBed.createComponent(DungeonQuickItemsComponent);
    document.body.append(fixture.nativeElement);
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
    return {
        fixture,
        host,
        comp: fixture.componentInstance,
        quickSlots,
        inventory,
        used,
        chosen,
        said: () => TestBed.inject(HudAnnouncerService).message(),
        bagOpens: () => bag$,
        menuOpens: () => menu$,
        flush: () => fixture.detectChanges(),
        slot: (n: number) => host.querySelector<HTMLButtonElement>(`[data-quick-slot="${n}"]`)!,
        key: (key: string) => {
            const target = (document.activeElement as HTMLElement | null) ?? document.body;
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
            target.dispatchEvent(event);
            fixture.detectChanges();
            return event;
        },
    };
}

afterEach(() => {
    document.body.querySelectorAll('app-dungeon-quick-items, [ng-version]').forEach(n => n.remove());
    TestBed.resetTestingModule();
});

describe('the quick item slots', () => {
    it('read the player’s slots from the save when the HUD mounts', () => {
        const view = render([]);
        expect(view.quickSlots.loads()).toBe(1);
    });

    it('are ONE roving toolbar named Quick items, eight buttons whatever they hold, no pager', () => {
        const view = render([stack(BERRY, 3)], [BERRY]);
        const toolbars = view.host.querySelectorAll('[role="toolbar"]');
        expect(toolbars).toHaveLength(1);
        expect(toolbars[0].getAttribute('aria-label')).toBe('Quick items');
        const cells = view.host.querySelectorAll<HTMLButtonElement>('[data-quick-slot]');
        expect(cells).toHaveLength(8);
        for (const cell of cells) {
            expect(cell.tagName).toBe('BUTTON');
            expect(cell.hasAttribute('libgamebtn')).toBe(true);
            expect(toolbars[0].contains(cell)).toBe(true);
        }
        // Paging is gone: no ‹ ›, no count
        expect(view.host.querySelector('.pager, .prev, .next, .page-count')).toBeNull();
    });

    it('never fill themselves from the bag: a full bag with nothing assigned is eight empty slots', () => {
        const view = render([stack(BERRY, 3), stack(SEED), stack(ORB)]);
        for (let n = 1; n <= 8; n++) expect(view.slot(n).classList).toContain('empty');
        expect(view.comp.bagIndexFor(0)).toBeNull();
    });

    it('name each kind with its key (doc 69 §6.1)', () => {
        const view = render([stack(BERRY, 3)], [BERRY, SEED, null]);
        expect(view.slot(1).getAttribute('aria-label')).toBe(`${nameOf(BERRY)}, 3, Shift + 1`);
        expect(view.slot(1).title).toBe(`${nameOf(BERRY)}, 3, Shift + 1`);
        expect(view.slot(1).querySelector('.count')?.getAttribute('aria-hidden')).toBe('true');
        expect(view.slot(2).getAttribute('aria-label')).toBe(`${nameOf(SEED)}, none left, Shift + 2`);
        expect(view.slot(3).getAttribute('aria-label')).toBe('Quick slot 3, empty, Shift + 3. Choose an item');
    });

    it('name the key the player bound, and say so when a slot has none', () => {
        const view = render([stack(BERRY, 3)], [BERRY, SEED, null]);
        const bindings = TestBed.inject(InputBindingsService);
        for (const action of DUNGEON_ITEM_ACTIONS.slice(0, 3)) bindings.setBinding(action, { keys: [] });
        view.flush();
        expect(view.slot(1).getAttribute('aria-label')).toBe(`${nameOf(BERRY)}, 3`);
        expect(view.slot(2).getAttribute('aria-label')).toBe(`${nameOf(SEED)}, none left`);
        expect(view.slot(3).getAttribute('aria-label')).toBe('Quick slot 3, empty. Choose an item');
    });

    it('a spent slot is dimmed with its 0, aria-disabled, and no Tab stop', () => {
        const view = render([stack(BERRY)], [SEED, BERRY]);
        const spent = view.slot(1);
        expect(spent.classList).toContain('spent');
        expect(spent.getAttribute('aria-disabled')).toBe('true');
        expect(spent.disabled).toBe(false);
        expect(spent.tabIndex).toBe(-1);
        expect(spent.querySelector('.count')?.textContent?.trim()).toBe('0');
        expect(view.slot(2).getAttribute('aria-disabled')).toBeNull();
    });

    it('a stack only sticky ones are left of says Stuck where the count goes', () => {
        const view = render([stack(BERRY, 2, true)], [BERRY]);
        expect(view.slot(1).getAttribute('aria-label')).toBe(`${nameOf(BERRY)}, Stuck, Shift + 1`);
        expect(view.slot(1).getAttribute('aria-disabled')).toBeNull();
    });

    it('a filled slot’s press names its slot and the bag stack it holds', () => {
        const view = render([stack(ORB), stack(BERRY, 2)], [BERRY, null, ORB]);
        view.slot(1).click();
        view.comp.press(2);
        expect(view.used).toEqual([
            { slot: 0, bagIndex: 1 },
            { slot: 2, bagIndex: 0 },
        ]);
        expect(view.chosen).toEqual([]);
        expect(view.comp.bagIndexFor(0)).toBe(1);
        expect(view.comp.bagIndexFor(2)).toBe(0);
        expect(view.comp.bagIndexFor(1)).toBeNull();
    });

    it('an empty slot’s press asks to choose an item for THAT slot', () => {
        const view = render([stack(BERRY)], [BERRY]);
        view.slot(4).click();
        view.comp.press(7);
        expect(view.chosen).toEqual([3, 7]);
        expect(view.used).toEqual([]);
    });

    it('a spent slot’s press says “No Oran Berry left.” and opens nothing', () => {
        const view = render([], [BERRY]);
        view.slot(1).click();
        expect(view.said()).toBe(`No ${nameOf(BERRY)} left.`);
        view.comp.press(0);
        expect(view.used).toEqual([]);
        expect(view.chosen).toEqual([]);
    });

    it('a slot survives its item running out, and fills again when one is picked up', () => {
        const view = render([stack(BERRY, 1)], [BERRY]);
        expect(view.slot(1).classList).not.toContain('spent');
        view.inventory.set([]);
        view.flush();
        expect(view.slot(1).classList).toContain('spent');
        expect(view.slot(1).getAttribute('aria-label')).toBe(`${nameOf(BERRY)}, none left, Shift + 1`);
        expect(view.quickSlots.slots()[0]).toBe(BERRY);
        view.inventory.set([stack(THORN, 4), stack(BERRY, 2)]);
        view.flush();
        expect(view.slot(1).classList).not.toContain('spent');
        expect(view.comp.bagIndexFor(0)).toBe(1);
    });

    it('sorting the bag leaves every slot on its item, the bag index following it', () => {
        const view = render([stack(THORN), stack(ORB), stack(BERRY, 3)], [BERRY, ORB]);
        expect([view.comp.bagIndexFor(0), view.comp.bagIndexFor(1)]).toEqual([2, 1]);
        view.inventory.set([stack(BERRY, 3), stack(ORB), stack(THORN)]);
        view.flush();
        expect([view.comp.bagIndexFor(0), view.comp.bagIndexFor(1)]).toEqual([0, 1]);
        expect(view.slot(1).getAttribute('aria-label')).toBe(`${nameOf(BERRY)}, 3, Shift + 1`);
    });

    it('a pointer press never takes focus', () => {
        const view = render([stack(BERRY)], [BERRY, SEED]);
        for (const el of view.host.querySelectorAll<HTMLButtonElement>('button')) {
            const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
            el.dispatchEvent(press);
            expect(press.defaultPrevented).toBe(true);
        }
    });

    it('Up and Down move a row; off the edge they go nowhere but are still the strip’s', async () => {
        const view = render([stack(BERRY)], [BERRY]);
        await view.fixture.whenStable();
        view.slot(2).focus();
        expect(view.key('ArrowDown').defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(view.slot(6));
        expect(view.key('ArrowDown').defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(view.slot(6));
        view.key('ArrowUp');
        expect(document.activeElement).toBe(view.slot(2));
        // Left and Right are the toolbar's, over every slot that takes focus
        view.key('ArrowRight');
        expect(document.activeElement).toBe(view.slot(3));
    });

    it('the roving toolbar skips a spent slot, and keeps one Tab stop as a slot turns spent', async () => {
        const view = render([stack(BERRY), stack(ORB)], [BERRY, SEED, ORB]);
        await view.fixture.whenStable();
        view.slot(1).focus();
        view.key('ArrowRight');
        expect(document.activeElement).toBe(view.slot(3));
        // The stop is on slot 3; slot 1 runs out
        view.inventory.set([stack(ORB)]);
        view.flush();
        await view.fixture.whenStable();
        await Promise.resolve();
        const stops = [...view.host.querySelectorAll<HTMLElement>('[data-quick-slot]')].filter(el => el.tabIndex === 0);
        expect(stops).toHaveLength(1);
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
        view.comp.pressBag();
        expect(view.bagOpens()).toBe(0);
        // The Menu stays live: it is how the player still reaches everything else.
        expect(view.host.querySelector<HTMLButtonElement>('button.menu')!.disabled).toBe(false);
    });

    it("names the bag key in the Bag's title and name, and follows a remap (#6105, doc 69 §6.2)", () => {
        const view = render([stack(BERRY, 3)]);
        const bag = view.host.querySelector<HTMLButtonElement>('button.bag')!;
        expect(bag.title).toBe('Bag (I)');
        TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.DUNGEON_BAG, { keys: ['k'] });
        view.flush();
        expect(bag.title).toBe('Bag (K)');
        expect(bag.getAttribute('aria-label')).toBe('Bag, 3 items (K)');
        // No key bound: the plain name
        TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.DUNGEON_BAG, { keys: [] });
        view.flush();
        expect(bag.title).toBe('Bag');
        expect(bag.getAttribute('aria-label')).toBe('Bag, 3 items');
    });
});
