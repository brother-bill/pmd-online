import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { logText } from '../../../../../testing/log-text';
import { pullPageTrigger } from '../../../../../testing/fake-gamepad';
import { DialogPageInputService } from '../../../../core/services/input/dialog-page-input.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getItemDef, isThrowOnlyItem, ITEM_REGISTRY } from '../../../../shared/config/item-registry';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import type { InventoryItem } from '../../lib/turn-system';
import { QUICK_SLOT_COUNT } from '../../../../shared/lib/quick-slots/quick-slots';
import { QuickSlotsService } from '../../services/quick-slots/quick-slots.service';
import { DungeonQuickItemsComponent } from './dungeon-quick-items.component';
import { HudAnnouncerService } from './hud-announcer.service';
import { tooltipText } from '../../../../../testing/tooltip-text';

/**
 * The quick item strip's pages (owner playtest 2026-12-10, doc 86 §4): page
 * 1 is the eight quick slots, and the rest of the usable bag follows, eight
 * to a page, without the slotted items. Turned by the arrows, PageUp /
 * PageDown, LT / RT, an arrow off a page's end, the wheel and a swipe, and
 * ONE Tab stop. Shift+n presses slot n whatever page shows.
 */

/**
 * Usable items outside the strip's first categories (berries, seeds, orbs),
 * one id per stack, so the strip's order is the bag's and each cell is told
 * apart.
 */
const OTHERS = Object.keys(ITEM_REGISTRY).filter(id => {
    const def = getItemDef(id);
    return def && !isThrowOnlyItem(def) && !['berry', 'seed', 'orb'].includes(def.category);
});

/** `n` stacks that keep the bag's order on the strip: one category throughout. */
function bagOf(n: number): InventoryItem[] {
    expect(OTHERS.length).toBeGreaterThanOrEqual(n);
    return OTHERS.slice(0, n).map(itemKey => ({ itemKey, count: 1 }) as InventoryItem);
}

/** The first two stacks in slots 1 and 2, the rest of the slots empty. */
const SLOTS = Array.from({ length: QUICK_SLOT_COUNT }, (_, i) => (i < 2 ? OTHERS[i] : null));

/**
 * `n` stacks, the first two slotted: page 1 the slots, then `n - 2` stacks
 * of the bag. 17 makes three pages: the slots, eight stacks, seven.
 */
function render(n: number, slots: (string | null)[] = SLOTS) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonQuickItemsComponent],
        providers: [
            { provide: DungeonTurnStore, useValue: { inventory: signal(bagOf(n)) } },
            { provide: QuickSlotsService, useValue: { slots: signal(slots).asReadonly(), load: async () => undefined } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, string | number>) => logText(key, params),
                },
            },
            {
                provide: LibGamepadService,
                useValue: {
                    registerAction: () => undefined,
                    unregisterAction: () => undefined,
                    buttonEvents: () => new Subject(),
                },
            },
            { provide: LibSoundFxService, useValue: { play: () => undefined } },
        ],
    });
    const fixture = TestBed.createComponent(DungeonQuickItemsComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const comp = fixture.componentInstance;
    const flush = () => fixture.detectChanges();
    return {
        fixture,
        host,
        comp,
        flush,
        /** The button at position `n` (1-based) of the page on show. */
        cell: (n: number) => host.querySelector<HTMLElement>(`button[data-strip-cell="${n}"]`)!,
        prev: () => host.querySelector<HTMLButtonElement>('button.prev')!,
        next: () => host.querySelector<HTMLButtonElement>('button.next')!,
        count: () => `${comp.page() + 1}/${comp.pageCount()}`,
        toolbar: () => host.querySelector<HTMLElement>('[role="toolbar"]')!,
        key: (key: string) => {
            const target = (document.activeElement as HTMLElement | null) ?? document.body;
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
            target.dispatchEvent(event);
            flush();
            return event;
        },
    };
}

const nameOf = (stackIndex: number) => getItemDef(OTHERS[stackIndex])!.name;

afterEach(() => {
    TestBed.inject(DialogService).closeAll();
    document.body.querySelectorAll('app-dungeon-quick-items, [ng-version]').forEach(n => n.remove());
    TestBed.resetTestingModule();
});

describe('the quick strip: the slots first, then pages of the rest of the bag', () => {
    it('opens on the quick slots, with the arrows named, disabled (not hidden) at the ends, and a 1/3 count', () => {
        const view = render(17);
        expect(view.host.querySelectorAll('button[data-quick-slot]')).toHaveLength(8);
        expect(view.prev().getAttribute('aria-label')).toBe('Previous items');
        expect(view.next().getAttribute('aria-label')).toBe('Next items');
        expect(view.prev().disabled).toBe(true);
        expect(view.next().disabled).toBe(false);
        expect(view.count()).toBe('1/3');
        expect(view.toolbar().getAttribute('aria-label')).toBe('Quick slots 1 to 8, page 1 of 3');
        // The tooltip names the key and the pad button too
        expect(tooltipText(view.next())).toBe('Next items (Page Down or Right trigger (RT))');
    });

    it('nothing in the bag but slotted items: one page, both arrows disabled, the toolbar named plainly', () => {
        const view = render(2);
        expect(view.prev().disabled).toBe(true);
        expect(view.next().disabled).toBe(true);
        expect(view.count()).toBe('1/1');
        expect(view.toolbar().getAttribute('aria-label')).toBe('Quick items');
    });

    it('the next arrow shows the rest of the bag without the slotted items, says so politely, and stops at the end', () => {
        const view = render(17);
        const announcer = TestBed.inject(HudAnnouncerService);
        view.next().click();
        view.flush();
        expect(view.count()).toBe('2/3');
        expect(announcer.message()).toBe('Rest of the bag, page 2 of 3');
        expect(view.toolbar().getAttribute('aria-label')).toBe('Rest of the bag, page 2 of 3');
        expect(view.prev().disabled).toBe(false);
        // No quick slot here: the bag's third stack is the first cell
        expect(view.host.querySelector('[data-quick-slot]')).toBeNull();
        expect(view.cell(1).getAttribute('data-bag-index')).toBe('2');
        // No page count: the numbers go on past the eight slots
        expect(view.cell(1).querySelector('.slot-no')!.textContent).toBe('9');
        view.next().click();
        view.flush();
        expect(view.count()).toBe('3/3');
        expect(view.next().disabled).toBe(true);
        // Seven stacks on the last page; the eighth position is no control
        expect(view.host.querySelectorAll('button[data-strip-cell]')).toHaveLength(7);
        expect(view.host.querySelector('.slot.gap')!.tagName).toBe('SPAN');
        view.next().click();
        view.flush();
        expect(view.count()).toBe('3/3');
        view.prev().click();
        view.flush();
        expect(view.count()).toBe('2/3');
    });

    it('a stack of the bag is named for itself, with no key, and a press asks for ITS actions', () => {
        const view = render(17);
        view.next().click();
        view.flush();
        expect(view.cell(1).getAttribute('aria-label')).toBe(`${nameOf(2)}, 1`);
        const stacks: { cell: number; bagIndex: number }[] = [];
        view.comp.useStack.subscribe(u => stacks.push(u));
        view.cell(2).click();
        view.comp.pressCell(4);
        expect(stacks).toEqual([
            { cell: 1, bagIndex: 3 },
            { cell: 4, bagIndex: 6 },
        ]);
    });

    it('Shift+n still presses quick slot n while the bag shows (press), and the page stays', () => {
        const view = render(17);
        view.next().click();
        view.flush();
        const used: { slot: number; bagIndex: number }[] = [];
        const chosen: number[] = [];
        view.comp.use.subscribe(u => used.push(u));
        view.comp.choose.subscribe(c => chosen.push(c.slot));
        view.comp.press(1);
        view.comp.press(5);
        expect(used).toEqual([{ slot: 1, bagIndex: 1 }]);
        expect(chosen).toEqual([5]);
        expect(view.count()).toBe('2/3');
    });

    it('a bag that shrinks pulls the strip back to a page that exists', () => {
        const view = render(17);
        view.next().click();
        view.next().click();
        view.flush();
        const store = TestBed.inject(DungeonTurnStore) as unknown as { inventory: ReturnType<typeof signal<InventoryItem[]>> };
        store.inventory.set(bagOf(5));
        view.flush();
        expect(view.count()).toBe('2/2');
        expect(view.cell(1).getAttribute('data-bag-index')).toBe('2');
    });

    it('a pointer press on either arrow never takes focus', () => {
        const view = render(17);
        for (const el of [view.prev(), view.next()]) {
            const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
            el.dispatchEvent(press);
            expect(press.defaultPrevented).toBe(true);
        }
    });
});

describe('the quick strip is ONE stop, and its keys page it (doc 86 §2, §3)', () => {
    it('one Tab stop: one cell at tabindex 0, the rest and both arrows out of the Tab order', async () => {
        const view = render(17);
        await view.fixture.whenStable();
        const stops = Array.from(view.host.querySelectorAll<HTMLElement>('.strip [tabindex="0"], .strip button:not([tabindex])'));
        expect(stops).toEqual([view.cell(1)]);
        expect(view.prev().getAttribute('tabindex')).toBe('-1');
        expect(view.next().getAttribute('tabindex')).toBe('-1');
    });

    it('an arrow off the slots’ end continues on the bag, and back', () => {
        const view = render(17);
        view.cell(8).focus();
        view.key('ArrowRight');
        expect(view.count()).toBe('2/3');
        expect(document.activeElement).toBe(view.cell(1));
        expect(document.activeElement!.getAttribute('aria-label')).toContain(nameOf(2));
        view.key('ArrowLeft');
        expect(view.count()).toBe('1/3');
        expect(document.activeElement).toBe(view.cell(8));
        expect(document.activeElement!.getAttribute('data-quick-slot')).toBe('8');
    });

    it('a spent slot at the end of page 1 is stepped over both ways', () => {
        const spent = Array.from({ length: QUICK_SLOT_COUNT }, (_, i) => (i === 7 ? 'oran_berry' : i < 2 ? OTHERS[i] : null));
        const view = render(17, spent);
        expect(view.cell(8).getAttribute('aria-disabled')).toBe('true');
        view.cell(7).focus();
        view.key('ArrowRight');
        expect(view.count()).toBe('2/3');
        expect(document.activeElement).toBe(view.cell(1));
        view.key('ArrowLeft');
        expect(view.count()).toBe('1/3');
        expect(document.activeElement).toBe(view.cell(7));
    });

    it('inside a page the arrows are the toolbar’s, and Down / Up move a row', () => {
        const view = render(17);
        view.next().click();
        view.flush();
        view.cell(2).focus();
        view.key('ArrowRight');
        expect(document.activeElement).toBe(view.cell(3));
        view.key('ArrowDown');
        expect(document.activeElement).toBe(view.cell(7));
        view.key('ArrowUp');
        expect(document.activeElement).toBe(view.cell(3));
        expect(view.key('ArrowUp').defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(view.cell(3));
        expect(view.count()).toBe('2/3');
    });

    it('Home and End reach the first slot and the bag’s last stack', () => {
        const view = render(17);
        view.cell(3).focus();
        view.key('End');
        expect(view.count()).toBe('3/3');
        expect(document.activeElement).toBe(view.cell(7));
        expect(document.activeElement!.getAttribute('aria-label')).toContain(nameOf(16));
        view.key('Home');
        expect(view.count()).toBe('1/3');
        expect(document.activeElement).toBe(view.cell(1));
    });

    it('PageDown / PageUp page while focus is in the strip, keeping the cell (the last one on a short page)', () => {
        const view = render(17);
        view.cell(8).focus();
        expect(view.key('PageDown').defaultPrevented).toBe(true);
        expect(view.count()).toBe('2/3');
        expect(document.activeElement).toBe(view.cell(8));
        view.key('PageDown');
        expect(view.count()).toBe('3/3');
        expect(document.activeElement).toBe(view.cell(7));
        view.key('PageUp');
        expect(view.count()).toBe('2/3');
        expect(document.activeElement).toBe(view.cell(7));
    });

    it('PageDown with focus elsewhere turns nothing: the strip is not spoken to', () => {
        const view = render(17);
        (document.activeElement as HTMLElement | null)?.blur();
        view.key('PageDown');
        expect(view.count()).toBe('1/3');
    });

    it('the pad’s RT / LT page while focus is in the strip, through the one page source', () => {
        const view = render(17);
        const pages = TestBed.inject(DialogPageInputService);
        // The pad's page turns are heard only while someone listens (DialogService does)
        TestBed.inject(DialogService);
        view.cell(1).focus();
        pullPageTrigger(pages, 1);
        view.flush();
        expect(view.count()).toBe('2/3');
        expect(document.activeElement).toBe(view.cell(1));
        pullPageTrigger(pages, -1);
        view.flush();
        expect(view.count()).toBe('1/3');
        // Focus on the floor (nothing in the strip): the trigger is the item wheel's, not ours
        view.cell(1).blur();
        pullPageTrigger(pages, 1);
        view.flush();
        expect(view.count()).toBe('1/3');
    });
});

describe('the wheel and a swipe page the strip (doc 86 §4)', () => {
    it('one page per wheel gesture: the events after its first, inside the gap, turn nothing', () => {
        const view = render(17);
        const strip = view.host.querySelector<HTMLElement>('.strip')!;
        let now = 1000;
        const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
        const wheel = (deltaY: number) => {
            const event = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true });
            strip.dispatchEvent(event);
            view.flush();
            return event;
        };
        expect(wheel(40).defaultPrevented).toBe(true);
        expect(view.count()).toBe('2/3');
        now += 16;
        wheel(40);
        now += 16;
        wheel(40);
        expect(view.count()).toBe('2/3');
        now += BALANCE.quickBarWheelGapMs;
        wheel(-40);
        expect(view.count()).toBe('1/3');
        clock.mockRestore();
    });

    it('a sideways swipe turns a page and the lift’s click presses no cell; a short one is a tap', () => {
        const view = render(17);
        const strip = view.host.querySelector<HTMLElement>('.strip')!;
        const used: number[] = [];
        view.comp.use.subscribe(u => used.push(u.bagIndex));
        view.comp.useStack.subscribe(u => used.push(u.bagIndex));
        const pointer = (type: string, x: number, target: HTMLElement = strip) =>
            target.dispatchEvent(
                Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, clientY: 10 }), {
                    pointerId: 1,
                    pointerType: 'touch',
                }),
            );
        // The click a finger's lift sends (`detail` 1): `element.click()` is a
        // key or pad press (`detail` 0), which DragPage never swallows.
        const lift = (target: HTMLElement) =>
            target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
        pointer('pointerdown', 200, view.cell(2));
        pointer('pointerup', 200 - BALANCE.quickBarSwipeMinPx - 10, view.cell(2));
        lift(view.cell(2));
        view.flush();
        expect(view.count()).toBe('2/3');
        expect(used).toEqual([]);
        // A tap: the stack is pressed
        pointer('pointerdown', 100, view.cell(1));
        pointer('pointerup', 103, view.cell(1));
        lift(view.cell(1));
        expect(view.count()).toBe('2/3');
        expect(used).toEqual([2]);
        // A swipe to the right brings the slots back
        pointer('pointerdown', 100);
        pointer('pointerup', 100 + BALANCE.quickBarSwipeMinPx + 10);
        view.flush();
        expect(view.count()).toBe('1/3');
    });
});

describe('the strip low on space (HudBarShape cards)', () => {
    const renderCards = (n: number, inPanel = false) => {
        const view = render(n);
        view.fixture.componentRef.setInput('shape', 'cards');
        view.fixture.componentRef.setInput('inPanel', inPanel);
        view.flush();
        return view;
    };
    const parts = (host: HTMLElement) => ({
        button: host.querySelector<HTMLElement>('.sys.quick')!,
        strip: host.querySelector<HTMLElement>('.strip')!,
    });

    it('draws no page count; the page stays in the name, and the numbers go on past the eight slots', () => {
        const view = renderCards(17);
        expect(view.host.querySelector('.page-count')).toBeNull();
        expect(view.toolbar().getAttribute('aria-label')).toBe('Quick slots 1 to 8, page 1 of 3');
        view.next().click();
        view.flush();
        expect(view.toolbar().getAttribute('aria-label')).toBe('Rest of the bag, page 2 of 3');
        expect(view.cell(1).querySelector('.slot-no')!.textContent).toBe('9');
        expect(view.cell(8).querySelector('.slot-no')!.textContent).toBe('16');
        // The number is a place, not a key: the name gives none.
        expect(view.cell(1).getAttribute('aria-label')).toBe(`${nameOf(2)}, 1`);
    });

    it('Bag and Menu are icons that keep their names and say them to a mouse', () => {
        const view = render(17);
        const menu = view.host.querySelector<HTMLElement>('.sys.menu')!;
        expect(tooltipText(menu), 'with its word beside it').toBeFalsy();
        view.fixture.componentRef.setInput('shape', 'cards');
        view.flush();
        const bag = view.host.querySelector<HTMLElement>('.sys.bag')!;
        expect(bag.getAttribute('aria-label')).toContain('17 items');
        expect(tooltipText(bag)).toContain('Bag');
        expect(menu.textContent!.trim()).toBe('Menu');
        expect(tooltipText(menu)).toBe('Menu');
    });

    it('the eight slots are in the bar or behind one button, never both (owner 2026-12-27)', () => {
        const view = renderCards(17);
        expect(parts(view.host).strip.hidden).toBe(false);
        expect(parts(view.host).button).toBeNull();
        view.fixture.componentRef.setInput('inPanel', true);
        view.flush();
        expect(parts(view.host).strip.hidden).toBe(true);
        expect(parts(view.host).button).not.toBeNull();
        // The room is back: the slots are simply there, whatever was open
        parts(view.host).button.click();
        view.fixture.componentRef.setInput('inPanel', false);
        view.flush();
        expect(parts(view.host).button).toBeNull();
        expect(parts(view.host).strip.hidden).toBe(false);
        expect(view.host.querySelector('.shade')).toBeNull();
    });

    it('the button opens all eight, takes focus into them, and Escape closes them and nothing else', () => {
        const view = renderCards(17, true);
        const { button, strip } = parts(view.host);
        expect(button.getAttribute('aria-label')).toBe('Quick items');
        expect(button.getAttribute('aria-expanded')).toBe('false');

        button.focus();
        button.click();
        view.flush();
        expect(button.getAttribute('aria-expanded')).toBe('true');
        expect(strip.hidden).toBe(false);
        expect(view.host.querySelectorAll('button[data-quick-slot]')).toHaveLength(8);
        expect(document.activeElement).toBe(view.cell(1));

        let heard = 0;
        const listen = (event: KeyboardEvent) => { if (event.key === 'Escape') heard++; };
        document.addEventListener('keydown', listen);
        view.key('Escape');
        document.removeEventListener('keydown', listen);
        expect(heard, 'the menu must not open on it').toBe(0);
        expect(strip.hidden).toBe(true);
        expect(document.activeElement).toBe(button);
        // The pad's B: the same, and nothing to shut the second time
        button.click();
        view.flush();
        expect(view.comp.shutPanel()).toBe(true);
        expect(view.comp.shutPanel()).toBe(false);
    });

    it('a pressed slot closes them, and so does a press beside them, which goes no further', () => {
        const view = renderCards(17, true);
        const { button, strip } = parts(view.host);
        const used: number[] = [];
        view.comp.use.subscribe(u => used.push(u.slot));
        button.click();
        view.flush();
        view.cell(2).click();
        view.flush();
        expect(used).toEqual([1]);
        expect(strip.hidden).toBe(true);
        // On the floor: the shade takes the whole press, down and click
        button.click();
        view.flush();
        const shade = view.host.querySelector<HTMLElement>('.shade')!;
        shade.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
        view.flush();
        expect(strip.hidden, 'still there for the click').toBe(false);
        shade.click();
        view.flush();
        expect(strip.hidden).toBe(true);
        expect(view.host.querySelector('.shade')).toBeNull();
        // Outside the HUD
        button.click();
        view.flush();
        document.body.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
        view.flush();
        expect(strip.hidden).toBe(true);
    });
});

describe('the slim row (HudBarShape row, owner 2026-12-27)', () => {
    /** jsdom has no layout: the slots' box is 40px a cell, four cells wide. */
    const renderRow = (filled: number, cells = 4) => {
        const view = render(filled + 3, OTHERS.slice(0, 8).map((id, i) => (i < filled ? id : null)));
        const box = view.host.querySelector<HTMLElement>('.slots')!;
        let left = 0;
        Object.defineProperties(box, {
            scrollWidth: { get: () => 40 * box.querySelectorAll('.slot').length },
            clientWidth: { value: 40 * cells },
            scrollLeft: { get: () => left, set: (to: number) => { left = Math.max(0, Math.min(to, box.scrollWidth - 40 * cells)); } },
        });
        view.fixture.componentRef.setInput('rowCells', cells);
        view.fixture.componentRef.setInput('shape', 'row');
        view.flush();
        view.flush();
        const arrow = (side: 'before' | 'after') => view.host.querySelector<HTMLButtonElement>(`.edge.${side}`);
        return { ...view, arrow, first: () => left / 40, press: (side: 'before' | 'after') => { arrow(side)!.click(); view.flush(); } };
    };

    it('draws the slots that hold an item, then Bag and Menu, always there and never in what scrolls', () => {
        const view = renderRow(6);
        expect(Array.from(view.host.querySelectorAll('.slot-no'), el => el.textContent)).toEqual(['1', '2', '3', '4', '5', '6']);
        for (const name of ['bag', 'menu']) {
            const button = view.host.querySelector<HTMLElement>(`.sys.${name}`)!;
            expect(button.closest('.slots, .strip, [hidden]'), name).toBeNull();
        }
        expect(view.host.querySelector('.page-count, .pager, .sys.quick')).toBeNull();
    });

    it('an arrow stands only on a side with more, and goes on by the items in sight', () => {
        const view = renderRow(8);
        expect([view.arrow('before'), !!view.arrow('after')]).toEqual([null, true]);
        expect(view.arrow('after')!.getAttribute('aria-label')).toBe('Next items');
        expect(view.arrow('after')!.tabIndex, 'a stop of its own').toBe(0);
        view.press('after');
        expect(view.first()).toBe(2);
        expect([!!view.arrow('before'), !!view.arrow('after')]).toEqual([true, true]);
        view.press('after');
        expect(view.first()).toBe(4);
        expect([!!view.arrow('before'), view.arrow('after')]).toEqual([true, null]);
        view.press('before');
        view.press('before');
        expect([view.first(), view.arrow('before')]).toEqual([0, null]);
    });

    it('has no arrows where every item is in sight, nor with none at all', () => {
        for (const filled of [4, 1, 0]) {
            const view = renderRow(filled);
            expect(view.host.querySelectorAll('.edge'), `${filled} items`).toHaveLength(0);
            expect(view.host.querySelector<HTMLElement>('.strip')!.hidden).toBe(filled === 0);
            view.fixture.destroy();
        }
    });

    it('focus scrolls its item clear of the arrows, and Page Down moves it on with the items', () => {
        const view = renderRow(8);
        view.cell(3).focus();
        expect(view.first()).toBe(0);
        view.key('ArrowRight');
        expect(document.activeElement).toBe(view.cell(4));
        expect(view.first(), 'cell 3 is under the left arrow, cell 6 under the right').toBe(2 - 1);
        view.comp.pageBy(1);
        view.flush();
        expect(view.first()).toBe(3);
        expect(document.activeElement).toBe(view.cell(5));
        expect(view.key('ArrowDown').defaultPrevented, 'one row').toBe(true);
        expect(document.activeElement).toBe(view.cell(5));
    });

    it('an arrow that goes away under focus hands it to the last item on that side', () => {
        const view = renderRow(6);
        view.arrow('after')!.focus();
        view.press('after');
        expect(view.arrow('after')).toBeNull();
        expect(document.activeElement).toBe(view.cell(6));
    });
});
