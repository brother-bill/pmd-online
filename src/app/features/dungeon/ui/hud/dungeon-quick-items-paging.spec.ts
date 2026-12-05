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
import { DungeonQuickItemsComponent } from './dungeon-quick-items.component';
import { HudAnnouncerService } from './hud-announcer.service';

/**
 * The quick item strip's pages (doc 86 §4, owner 2026-12-04): every usable
 * stack, eight to a page, turned by ‹ ›, PageUp / PageDown, LT / RT, an
 * arrow off a page's end, the wheel and a swipe, and ONE Tab stop.
 */

/**
 * Usable items outside the bar's first categories (berries, seeds, orbs),
 * one id per stack, so the bar's order is the bag's and each slot is told
 * apart.
 */
const OTHERS = Object.keys(ITEM_REGISTRY).filter(id => {
    const def = getItemDef(id);
    return def && !isThrowOnlyItem(def) && !['berry', 'seed', 'orb'].includes(def.category);
});

/** `n` stacks that keep the bag's order in the bar: one category throughout. */
function bagOf(n: number): InventoryItem[] {
    expect(OTHERS.length).toBeGreaterThanOrEqual(n);
    return OTHERS.slice(0, n).map(itemKey => ({ itemKey, count: 1 }) as InventoryItem);
}

function render(n: number) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonQuickItemsComponent],
        providers: [
            { provide: DungeonTurnStore, useValue: { inventory: signal(bagOf(n)) } },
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
        slot: (n: number) => host.querySelector<HTMLElement>(`[data-quick-slot="${n}"]`)!,
        prev: () => host.querySelector<HTMLButtonElement>('button.prev')!,
        next: () => host.querySelector<HTMLButtonElement>('button.next')!,
        count: () => host.querySelector('.page-count')!.textContent!.trim(),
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

describe('the quick strip pages through every usable stack', () => {
    it('shows eight to a page, with ‹ › named, disabled (not hidden) at the ends, and a 1/3 count', () => {
        const view = render(19);
        expect(view.host.querySelectorAll('button[data-quick-slot]')).toHaveLength(8);
        expect(view.prev().getAttribute('aria-label')).toBe('Previous items');
        expect(view.next().getAttribute('aria-label')).toBe('Next items');
        expect(view.prev().disabled).toBe(true);
        expect(view.next().disabled).toBe(false);
        expect(view.count()).toBe('1/3');
        expect(view.toolbar().getAttribute('aria-label')).toBe('Quick items, page 1 of 3');
        // The tooltip names the key and the pad button too
        expect(view.next().title).toBe('Next items (Page Down or Right trigger (RT))');
    });

    it('one page in all: both arrows disabled, the toolbar named plainly', () => {
        const view = render(3);
        expect(view.prev().disabled).toBe(true);
        expect(view.next().disabled).toBe(true);
        expect(view.count()).toBe('1/1');
        expect(view.toolbar().getAttribute('aria-label')).toBe('Quick items');
    });

    it('› turns the page, says "Items page 2 of 3" politely, and the last page disables it', () => {
        const view = render(19);
        const announcer = TestBed.inject(HudAnnouncerService);
        view.next().click();
        view.flush();
        expect(view.count()).toBe('2/3');
        expect(announcer.message()).toBe('Items page 2 of 3');
        expect(view.prev().disabled).toBe(false);
        view.next().click();
        view.flush();
        expect(view.count()).toBe('3/3');
        expect(view.next().disabled).toBe(true);
        // Three stacks on the last page; the rest are empty cells, not controls
        expect(view.host.querySelectorAll('button[data-quick-slot]')).toHaveLength(3);
        view.next().click();
        view.flush();
        expect(view.count()).toBe('3/3');
        view.prev().click();
        view.flush();
        expect(view.count()).toBe('2/3');
    });

    it('Shift+1-8 press the page on show, and each slot’s name says its key there', () => {
        const view = render(12);
        view.next().click();
        view.flush();
        // Cell 1 of page 2 is the ninth stack
        expect(view.comp.bagIndexFor(0)).toBe(8);
        expect(view.comp.bagIndexFor(3)).toBe(11);
        expect(view.comp.bagIndexFor(4)).toBeNull();
        expect(view.slot(1).getAttribute('aria-label')).toBe(`${nameOf(8)}, 1, Shift + 1`);
        const used: number[] = [];
        view.comp.use.subscribe(u => used.push(u.bagIndex));
        view.slot(2).click();
        expect(used).toEqual([9]);
    });

    it('a bag that shrinks pulls the strip back to a page that exists', () => {
        const view = render(12);
        view.next().click();
        view.flush();
        const store = TestBed.inject(DungeonTurnStore) as unknown as { inventory: ReturnType<typeof signal<InventoryItem[]>> };
        store.inventory.set(bagOf(5));
        view.flush();
        expect(view.count()).toBe('1/1');
        expect(view.comp.bagIndexFor(0)).toBe(0);
    });

    it('a pointer press on ‹ or › never takes focus', () => {
        const view = render(12);
        for (const el of [view.prev(), view.next()]) {
            const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
            el.dispatchEvent(press);
            expect(press.defaultPrevented).toBe(true);
        }
    });
});

describe('the quick strip is ONE stop, and its keys page it (doc 86 §2, §3)', () => {
    it('one Tab stop: one slot at tabindex 0, the rest and ‹ › out of the Tab order', async () => {
        const view = render(19);
        await view.fixture.whenStable();
        const stops = Array.from(view.host.querySelectorAll<HTMLElement>('.strip [tabindex="0"], .strip button:not([tabindex])'));
        expect(stops).toEqual([view.slot(1)]);
        expect(view.prev().getAttribute('tabindex')).toBe('-1');
        expect(view.next().getAttribute('tabindex')).toBe('-1');
    });

    it('an arrow off a page’s end continues on the next page, and back', () => {
        const view = render(19);
        view.slot(8).focus();
        view.key('ArrowRight');
        expect(view.count()).toBe('2/3');
        expect(document.activeElement).toBe(view.slot(1));
        expect(document.activeElement!.getAttribute('aria-label')).toContain(nameOf(8));
        view.key('ArrowLeft');
        expect(view.count()).toBe('1/3');
        expect(document.activeElement).toBe(view.slot(8));
        expect(document.activeElement!.getAttribute('aria-label')).toContain(nameOf(7));
    });

    it('inside a page the arrows are the toolbar’s, and Down / Up move a row', () => {
        const view = render(19);
        view.slot(2).focus();
        view.key('ArrowRight');
        expect(document.activeElement).toBe(view.slot(3));
        view.key('ArrowDown');
        expect(document.activeElement).toBe(view.slot(7));
        view.key('ArrowUp');
        expect(document.activeElement).toBe(view.slot(3));
        expect(view.key('ArrowUp').defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(view.slot(3));
        expect(view.count()).toBe('1/3');
    });

    it('Home and End reach the first and last item of the whole strip', () => {
        const view = render(19);
        view.slot(3).focus();
        view.key('End');
        expect(view.count()).toBe('3/3');
        expect(document.activeElement).toBe(view.slot(3));
        expect(document.activeElement!.getAttribute('aria-label')).toContain(nameOf(18));
        view.key('Home');
        expect(view.count()).toBe('1/3');
        expect(document.activeElement).toBe(view.slot(1));
    });

    it('PageDown / PageUp page while focus is in the strip, keeping the cell (the last filled one on a short page)', () => {
        const view = render(19);
        view.slot(6).focus();
        expect(view.key('PageDown').defaultPrevented).toBe(true);
        expect(view.count()).toBe('2/3');
        expect(document.activeElement).toBe(view.slot(6));
        view.key('PageDown');
        expect(view.count()).toBe('3/3');
        expect(document.activeElement).toBe(view.slot(3));
        view.key('PageUp');
        expect(view.count()).toBe('2/3');
        expect(document.activeElement).toBe(view.slot(3));
    });

    it('PageDown with focus elsewhere turns nothing: the strip is not spoken to', () => {
        const view = render(19);
        (document.activeElement as HTMLElement | null)?.blur();
        view.key('PageDown');
        expect(view.count()).toBe('1/3');
    });

    it('the pad’s RT / LT page while focus is in the strip, through the one page source', () => {
        const view = render(19);
        const pages = TestBed.inject(DialogPageInputService);
        // The pad's page turns are heard only while someone listens (DialogService does)
        TestBed.inject(DialogService);
        view.slot(1).focus();
        pullPageTrigger(pages, 1);
        view.flush();
        expect(view.count()).toBe('2/3');
        expect(document.activeElement).toBe(view.slot(1));
        pullPageTrigger(pages, -1);
        view.flush();
        expect(view.count()).toBe('1/3');
        // Focus on the floor (nothing in the strip): the trigger is the move wheel's, not ours
        view.slot(1).blur();
        pullPageTrigger(pages, 1);
        view.flush();
        expect(view.count()).toBe('1/3');
    });
});

describe('the wheel and a swipe page the strip (doc 86 §4)', () => {
    it('one page per wheel gesture: the events after its first, inside the gap, turn nothing', () => {
        const view = render(19);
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

    it('a sideways swipe turns a page and the lift’s click presses no slot; a short one is a tap', () => {
        const view = render(19);
        const strip = view.host.querySelector<HTMLElement>('.strip')!;
        const used: number[] = [];
        view.comp.use.subscribe(u => used.push(u.bagIndex));
        const pointer = (type: string, x: number, target: HTMLElement = strip) =>
            target.dispatchEvent(
                Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, clientY: 10 }), {
                    pointerId: 1,
                    pointerType: 'touch',
                }),
            );
        pointer('pointerdown', 200, view.slot(2));
        pointer('pointerup', 200 - BALANCE.quickBarSwipeMinPx - 10, view.slot(2));
        view.slot(2).click();
        view.flush();
        expect(view.count()).toBe('2/3');
        expect(used).toEqual([]);
        // A tap: the slot is pressed
        pointer('pointerdown', 100, view.slot(1));
        pointer('pointerup', 103, view.slot(1));
        view.slot(1).click();
        expect(view.count()).toBe('2/3');
        expect(used).toEqual([8]);
        // A swipe to the right brings the previous page back
        pointer('pointerdown', 100);
        pointer('pointerup', 100 + BALANCE.quickBarSwipeMinPx + 10);
        view.flush();
        expect(view.count()).toBe('1/3');
    });
});
