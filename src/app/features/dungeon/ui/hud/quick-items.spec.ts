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
import { FakeMediaMatcher } from '../../../../../testing/fake-media-matcher';
import { UI_PHONE_LAYOUT_QUERY } from '../../../../shared/config/ui-scale.config';
import { PORTRAIT_QUERY } from '../../services/phone-layout/phone-layout.service';
import {
    QUICK_SLOT_COLUMNS,
    focusablePositions,
    phoneBarControlPx,
    phoneRowSlots,
    quickCells,
    restOfBag,
    slimBarControlPx,
    slimRowShort,
    slimSlotCount,
    stripMove,
    stripPages,
} from './quick-items';
import { DungeonQuickItemsComponent } from './dungeon-quick-items.component';
import { HUD_ANNOUNCE_INTERVAL_MS, HudAnnouncerService } from './hud-announcer.service';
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

    it('an upright phone’s pages are one row of four: slots 1-4, 5-8, then the bag four at a time (doc 69 §7)', () => {
        const quick = quickCells(resolveQuickSlots(slotsOf(), []));
        const rest = Array.from({ length: 5 }, (_, bagIndex) => ({ bagIndex, itemKey: BERRY, count: 1 }));
        const pages = stripPages(quick, rest, QUICK_SLOT_COLUMNS);
        expect(pages.map(page => page.kind)).toEqual(['quick', 'quick', 'bag', 'bag']);
        expect(pages[1].cells.map(cell => (cell?.kind === 'quick' ? cell.cell.slot : -1))).toEqual([4, 5, 6, 7]);
        expect(pages[3].cells.map(cell => (cell?.kind === 'bag' ? cell.stack.bagIndex : null))).toEqual([4, null, null, null]);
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

/** The screen the strip is drawn on: a desktop, or a phone held either way. */
type Screen = 'desktop' | 'phone-portrait' | 'phone-landscape';

function render(bag: InventoryItem[], slots: (string | null)[] = slotsOf(), screen: Screen = 'desktop', extra: Provider[] = []) {
    TestBed.resetTestingModule();
    const inventory = signal(bag);
    const allyEntities = signal<DungeonEntitySnapshot[]>([]);
    const assigned = signal(slots);
    const load = vi.fn(async () => undefined);
    const media = new FakeMediaMatcher({
        [UI_PHONE_LAYOUT_QUERY]: screen !== 'desktop',
        [PORTRAIT_QUERY]: screen === 'phone-portrait',
    });
    TestBed.configureTestingModule({
        imports: [DungeonQuickItemsComponent],
        providers: [
            { provide: DungeonTurnStore, useValue: { inventory, playerEntity: () => null, allyEntities } },
            { provide: QuickSlotsService, useValue: { slots: assigned.asReadonly(), load } },
            media.provider(),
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
        media,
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
        // Every slot wears its number; the arrows are there, disabled, at 1/1
        expect(view.slot(3).querySelector('.slot-no')?.textContent?.trim()).toBe('3');
        expect(view.host.querySelector<HTMLButtonElement>('button.prev')!.disabled).toBe(true);
        expect(view.host.querySelector<HTMLButtonElement>('button.next')!.disabled).toBe(true);
        expect(view.host.querySelector('.page-count')!.textContent!.trim()).toBe('1/1');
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
        const view = render([stack('oran_berry', 3)], slotsOf('oran_berry', 'reviver_seed'), 'desktop', pack.providers);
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

describe('a phone held upright pages ONE row of four: slots 1-4, 5-8, then the bag (doc 69 §7)', () => {
    const drawn = (host: HTMLElement) =>
        Array.from(host.querySelectorAll<HTMLElement>('button[data-strip-cell]')).map(el =>
            el.dataset['quickSlot'] ? `q${el.dataset['quickSlot']}` : `b${el.dataset['bagIndex']}`,
        );
    const next = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('button.next')!;
    const prev = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('button.prev')!;

    afterEach(() => vi.useRealTimers());

    it('slots 1-4, then 5-8, then the rest of the bag four at a time; each turn said once', () => {
        // The announcer speaks once per HUD_ANNOUNCE_INTERVAL_MS: the clock is ours
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
        const view = render([stack(BERRY), stack(SEED), stack(ORB)], slotsOf(BERRY), 'phone-portrait');
        expect(drawn(view.host)).toEqual(['q1', 'q2', 'q3', 'q4']);
        expect(view.comp.pageCount()).toBe(3);
        expect(prev(view.host).disabled).toBe(true);
        expect(next(view.host).getAttribute('aria-label')).toBe('Next items');
        next(view.host).click();
        view.flush();
        expect(drawn(view.host)).toEqual(['q5', 'q6', 'q7', 'q8']);
        expect(view.announced()).toBe('Quick slots 5 to 8, page 2 of 3');
        vi.advanceTimersByTime(HUD_ANNOUNCE_INTERVAL_MS);
        next(view.host).click();
        view.flush();
        // The seed, then the orb; the slotted berry is not here again
        expect(drawn(view.host)).toEqual(['b1', 'b2']);
        expect(view.announced()).toBe('Rest of the bag, page 3 of 3');
        expect(next(view.host).disabled).toBe(true);
        expect(view.host.querySelector('[role="toolbar"]')!.getAttribute('aria-label')).toBe('Rest of the bag, page 3 of 3');
    });

    it('a slot key keeps its slot whichever page shows: slot 5 from slots 1-4, slot 1 from the bag', () => {
        const view = render([stack(BERRY), stack(SEED), stack(ORB)], slotsOf(BERRY, null, null, null, SEED), 'phone-portrait');
        view.comp.press(4);
        expect(view.used).toEqual([{ slot: 4, bagIndex: 1 }]);
        next(view.host).click();
        next(view.host).click();
        view.flush();
        expect(drawn(view.host)).toEqual(['b2']);
        view.comp.press(0);
        expect(view.used).toEqual([{ slot: 4, bagIndex: 1 }, { slot: 0, bagIndex: 0 }]);
    });

    it('a tap on an empty slot of 5-8 chooses its item, and a tap on a bag stack asks for its actions', () => {
        const stacks: { cell: number; bagIndex: number }[] = [];
        const view = render([stack(BERRY), stack(SEED)], slotsOf(), 'phone-portrait');
        view.comp.useStack.subscribe(u => stacks.push(u));
        next(view.host).click();
        view.flush();
        view.slot(6).click();
        expect(view.chosen).toEqual([5]);
        next(view.host).click();
        view.flush();
        view.host.querySelector<HTMLElement>('[data-bag-index="1"]')!.click();
        expect(stacks).toEqual([{ cell: 1, bagIndex: 1 }]);
        expect(view.used).toEqual([]);
    });

    it('the arrows walk off the row onto the next page and back; Up / Down stay (the row has none above or below)', () => {
        const view = render([stack(BERRY)], slotsOf(), 'phone-portrait');
        view.slot(4).focus();
        view.key('ArrowRight');
        expect(document.activeElement).toBe(view.slot(5));
        view.key('ArrowLeft');
        expect(document.activeElement).toBe(view.slot(4));
        expect(view.key('ArrowDown').defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(view.slot(4));
        expect(view.key('ArrowUp').defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(view.slot(4));
        // Off the strip's last cell (the berry, page 3) back round to slot 1
        view.key('End');
        expect(document.activeElement!.getAttribute('data-bag-index')).toBe('0');
        view.key('ArrowRight');
        expect(document.activeElement).toBe(view.slot(1));
    });

    it('a phone turned upright (or back) starts on the slots again: a page of four is not a page of eight', () => {
        const view = render([stack(BERRY), stack(SEED), stack(ORB)], slotsOf(), 'desktop');
        next(view.host).click();
        view.flush();
        expect(drawn(view.host)).toEqual(['b0', 'b1', 'b2']);
        view.media.set(UI_PHONE_LAYOUT_QUERY, true);
        view.media.set(PORTRAIT_QUERY, true);
        view.flush();
        expect(drawn(view.host)).toEqual(['q1', 'q2', 'q3', 'q4']);
        next(view.host).click();
        view.flush();
        expect(drawn(view.host)).toEqual(['q5', 'q6', 'q7', 'q8']);
    });

    it('a phone on its side and a desktop draw all eight slots on page 1', () => {
        for (const screen of ['phone-landscape', 'desktop'] as const) {
            const view = render([], slotsOf(), screen);
            expect(drawn(view.host), screen).toEqual(['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8']);
            view.fixture.destroy();
        }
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
    it('draws as many quick slots as fit beside four moves', () => {
        // The moves keep room for a long name on two lines before a slot is drawn
        const normal = slimBarControlPx(1.3 / 3);
        expect(slimSlotCount(318, normal), '640x360').toBe(1);
        expect(slimSlotCount(396, normal), 'a 812 px phone with a notch').toBe(2);
        expect(slimSlotCount(522, normal), '844x390').toBe(4);
        expect(slimSlotCount(200, normal), 'no room').toBe(0);
        expect(slimSlotCount(2000, normal), 'never past the first four').toBe(4);
        expect(slimSlotCount(522, normal * 2), 'the largest HUD size: the moves come first').toBe(0);
    });

    it("sizes a phone bar's controls by the HUD size, down to 24 CSS px (owner 2026-12-26)", () => {
        // 393 CSS px upright: 1000 design px at the normal size
        const upright = [0.75, 1, 1.25, 1.5, 1.75, 2].map(size => phoneBarControlPx(0.393 * size));
        expect(upright.map(Math.round)).toEqual([24, 30, 37, 45, 52, 60]);
        const sideways = [0.75, 1, 2].map(size => slimBarControlPx((1.3 / 3) * size));
        expect(sideways.map(Math.round)).toEqual([31, 42, 83]);
        expect(phoneBarControlPx(0.1)).toBe(24);
        expect(slimRowShort(sideways[0])).toBe(true);
        expect(slimRowShort(sideways[1])).toBe(false);
    });

    it('gives an upright phone as many quick slots a page as fit, never a set four', () => {
        const at = (size: number) => phoneRowSlots(1000 / size - 16, 1 / (0.393 * size));
        expect([0.75, 1, 1.25, 1.5, 2].map(at)).toEqual([8, 8, 6, 4, 2]);
        expect(phoneRowSlots(40, 2), 'never none').toBe(1);
        expect(phoneRowSlots(0, 2), 'not measured').toBe(4);
    });

    it('is the first quick slots alone: no arrows, count, Bag or Menu, and a key still presses any slot', () => {
        const view = render([stack(BERRY), stack(SEED), stack(ORB)], slotsOf(BERRY, SEED, ORB), 'phone-landscape');
        view.fixture.componentRef.setInput('slimSlots', 2);
        view.flush();
        const row = view.host.querySelector<HTMLElement>('.strip')!;
        expect(row.hidden).toBe(false);
        expect(Array.from(row.querySelectorAll('button'), b => (b as HTMLElement).dataset['quickSlot'])).toEqual(['1', '2']);
        expect(view.host.querySelector('.page-count')).toBeNull();
        expect(view.host.querySelector<HTMLElement>('.system')!.hidden).toBe(true);
        expect(view.comp.pageCount()).toBe(1);
        view.comp.press(2);
        expect(view.used).toEqual([{ slot: 2, bagIndex: 2 }]);
        view.fixture.componentRef.setInput('slimSlots', 0);
        view.flush();
        expect(row.hidden).toBe(true);
    });

    it('marks how many filled slots it leaves out on the last cell, and says R opens them; no button (owner 2026-12-23)', () => {
        const view = render([stack(BERRY), stack(SEED), stack(ORB)], slotsOf(BERRY, SEED, null, null, null, null, null, ORB), 'phone-landscape');
        TestBed.inject(InputDeviceService).use('touch');
        view.fixture.componentRef.setInput('slimSlots', 1);
        view.flush();
        const mark = () => view.host.querySelector('.more-slots');
        expect(mark()?.textContent).toBe('R +2');
        // The touch buttons hidden by their shortcut, through a touch: there is no R to point at
        TestBed.inject(UiSettingsService).setTouchButtonsHidden(true);
        view.flush();
        expect(mark()?.textContent).toBe('RT +2');
        TestBed.inject(UiSettingsService).setTouchButtonsHidden(false);
        view.flush();
        expect(mark()?.textContent).toBe('R +2');
        expect(mark()?.closest('button')).toBeNull();
        expect(view.host.querySelectorAll('.strip button')).toHaveLength(1);
        const described = view.host.querySelector('.slots')!.getAttribute('aria-describedby')!;
        expect(view.host.querySelector(`#${described}`)?.textContent).toBe(logText('dungeon.hud.items.more_slots', { count: 2 }));
        // Every filled slot drawn: nothing left to point at
        view.assigned.set(slotsOf(BERRY));
        view.flush();
        expect(mark()).toBeNull();
        // Nor anywhere but the slim row
        view.assigned.set(slotsOf(BERRY, SEED));
        view.fixture.componentRef.setInput('slimSlots', null);
        view.flush();
        expect(mark()).toBeNull();
    });
});
