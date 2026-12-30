import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Directionality } from '@angular/cdk/bidi';
import { Component, EventEmitter, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGamepadService, type LibGamepadDeviceFamily } from '@singularity/ngx-ui';
import { PMD_CURSOR_PLACEHOLDER_CLASS, PmdCursorListDirective } from './pmd-cursor-list.directive';
import { PmdCursorRailComponent } from './pmd-cursor-rail.component';
import { PmdCursorRowDirective } from './pmd-cursor-row.directive';
import { BALANCE } from '../../config/balance.config';
import { INPUT_ACTIONS } from '../../config/input-bindings.config';
import { DialogPageInputService } from '../../../core/services/input/dialog-page-input.service';
import { InputBindingsService } from '../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { pullPageTrigger } from '../../../../testing/fake-gamepad';
import { enText } from '../../../../testing/en-pack';

/**
 * The cursor-list mechanism (docs/design/29-retro-lists.md).
 *
 * This is testable in jsdom precisely BECAUSE the pattern renders a slice
 * instead of scrolling one: the whole mechanism is index arithmetic and its
 * entire observable surface is DOM attributes and node counts. Nothing here
 * touches `offsetHeight`, `scrollTop`, `scrollIntoView` or a
 * `ResizeObserver` — all of which jsdom either stubs to 0 or does not
 * implement, and all of which the rejected "hide the scrollbar and call
 * scrollIntoView" design would have needed.
 */

/** The real en.json, so a missing `list_nav.*` key fails here. */
const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        enText(key).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) =>
            String(params?.[name] ?? '')),
};

interface Row {
    id: number;
    name: string;
    locked: boolean;
}

const TOTAL = 12;
const PAGE = 4;

@Component({
    standalone: true,
    imports: [PmdCursorListDirective, PmdCursorRowDirective, PmdCursorRailComponent],
    template: `
        <ul
            class="list"
            [appPmdCursorList]="items"
            #list="appPmdCursorList"
            [pageSize]="pageSize"
            ariaLabel="Test entries">
            @for (slot of list.window(); track slot.item.id) {
                <li [appPmdCursorRow]="slot">
                    <button
                        type="button"
                        class="row"
                        [attr.tabindex]="slot.active ? 0 : -1"
                        [attr.aria-current]="slot.active ? 'true' : null"
                        [attr.aria-disabled]="slot.item.locked ? 'true' : null"
                        (focus)="list.pointTo(slot.index)"
                        (click)="activate(slot.item)">
                        {{ slot.item.name }}{{ slot.item.locked ? ' — Locked' : '' }}
                    </button>
                </li>
            }
        </ul>
        <app-pmd-cursor-rail [list]="list" />
    `,
})
class HostComponent {
    readonly pageSize: number = PAGE;
    /** Row 5 is locked — it must stay reachable, just not activatable. */
    readonly items: Row[] = Array.from({ length: TOTAL }, (_, i) => ({
        id: i,
        name: `Item ${i}`,
        locked: i === 5,
    }));
    activated: number | null = null;

    activate(row: Row): void {
        if (row.locked) return;
        this.activated = row.id;
    }
}

describe('appPmdCursorList', () => {
    let fixture: ComponentFixture<HostComponent>;
    let host: HTMLElement;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [HostComponent],
            providers: [{ provide: TranslationService, useValue: transStub }],
        }).compileComponents();
        fixture = TestBed.createComponent(HostComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        host = fixture.nativeElement as HTMLElement;
        // Focus starts on the cursor row, as it does in the app: the list
        // only ever sees a keydown because a row inside it was focused.
        host.querySelector<HTMLButtonElement>('.row')!.focus();
        fixture.detectChanges();
    });

    function rows(): HTMLElement[] {
        return Array.from(
            host.querySelectorAll<HTMLElement>(`.list li:not(.${PMD_CURSOR_PLACEHOLDER_CLASS})`),
        );
    }

    function buttons(): HTMLButtonElement[] {
        return Array.from(host.querySelectorAll<HTMLButtonElement>('.row'));
    }

    /** The keys a player presses, delivered where the real ones land. */
    async function press(key: string): Promise<void> {
        const target = (document.activeElement as HTMLElement | null) ?? host.querySelector('.list')!;
        target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    }

    /** aria-posinset of the first rendered row — where the window sits. */
    function windowStart(): number {
        return Number(rows()[0].getAttribute('aria-posinset'));
    }

    function counter(): string {
        return host.querySelector('.counter')!.textContent!.trim();
    }

    function chevrons(): HTMLButtonElement[] {
        return Array.from(host.querySelectorAll<HTMLButtonElement>('.chev'));
    }

    it('renders exactly pageSize rows, numbered against the WHOLE list', () => {
        // A window that renumbered positions relative to the slice would have
        // a screen reader say "1 of 4" for row 9.
        expect(rows()).toHaveLength(PAGE);
        expect(rows().map(r => r.getAttribute('aria-posinset'))).toEqual(['1', '2', '3', '4']);
        expect(rows().every(r => r.getAttribute('aria-setsize') === String(TOTAL))).toBe(true);
        expect(host.querySelector('.list')!.getAttribute('role')).toBe('list');
        expect(host.querySelector('.list')!.getAttribute('aria-label')).toBe('Test entries');
    });

    it('turns the whole page at the edge, and NOT before', async () => {
        await press('ArrowDown');
        await press('ArrowDown');
        await press('ArrowDown');
        // Cursor is on the last VISIBLE row; nothing has moved yet.
        expect(windowStart()).toBe(1);
        expect(buttons()[3].getAttribute('aria-current')).toBe('true');

        await press('ArrowDown');
        // …and now the next PAGE is on screen, not the old one slid by a
        // row: a sliding window re-shows rows 2–4 under "Page 2", which is
        // the back-fill the owner could not track (playtest 2026-09-29).
        expect(windowStart()).toBe(PAGE + 1);
        expect(rows()).toHaveLength(PAGE);
        expect(buttons()[0].getAttribute('aria-current')).toBe('true');
        expect(counter()).toBe('Page 2 / 3');
    });

    it('clamps at the top instead of wrapping to the end', async () => {
        await press('ArrowUp');
        expect(windowStart()).toBe(1);
        expect(buttons()[0].getAttribute('aria-current')).toBe('true');
        // Wrapping would make "▲ is hidden" and "Up goes to the bottom" true
        // at the same time, which is the one thing the chevrons must not do.
        expect(chevrons()[0].disabled).toBe(true);
    });

    it('clamps at the bottom too', async () => {
        await press('End');
        await press('ArrowDown');
        expect(buttons().at(-1)!.getAttribute('aria-current')).toBe('true');
        expect(windowStart()).toBe(TOTAL - PAGE + 1);
    });

    it('page jump snaps the window to a boundary and lands on its first row', async () => {
        await press('PageDown');
        // An unaligned offset after a jump is what makes the counter disagree
        // with the window.
        expect(windowStart()).toBe(PAGE + 1);
        expect(buttons()[0].getAttribute('aria-current')).toBe('true');
        expect(counter()).toBe('Page 2 / 3');

        await press('PageUp');
        expect(windowStart()).toBe(1);
        expect(counter()).toBe('Page 1 / 3');
    });

    it('Home and End reach the extremes and pull the window with them', async () => {
        await press('End');
        expect(windowStart()).toBe(TOTAL - PAGE + 1);
        expect(buttons().at(-1)!.getAttribute('aria-current')).toBe('true');

        await press('Home');
        expect(windowStart()).toBe(1);
        expect(buttons()[0].getAttribute('aria-current')).toBe('true');
    });

    it('is ONE tab stop: only the cursor row is tabbable', async () => {
        const tabbable = () => buttons().filter(b => b.getAttribute('tabindex') === '0');
        expect(tabbable()).toHaveLength(1);
        expect(tabbable()[0].getAttribute('aria-current')).toBe('true');
        await press('ArrowDown');
        expect(tabbable()).toHaveLength(1);
        expect(tabbable()[0].getAttribute('aria-current')).toBe('true');
    });

    it('re-focuses the cursor row after the window shifts', async () => {
        for (let i = 0; i < 4; i++) await press('ArrowDown');
        // The row the cursor landed on did not exist when the key was
        // pressed — focusing synchronously would have found nothing, and a
        // move DOM focus never follows is a move no screen reader hears.
        expect(document.activeElement?.textContent?.trim()).toBe('Item 4');
        expect((document.activeElement as HTMLElement).getAttribute('aria-current')).toBe('true');
    });

    it('keeps a locked row focusable and announced, but not activatable', async () => {
        await press('End');
        await press('Home');
        for (let i = 0; i < 5; i++) await press('ArrowDown');
        const cursorRow = document.activeElement as HTMLButtonElement;
        // aria-disabled, not [disabled]: index n must stay row n, or
        // aria-posinset desynchronises from the cursor.
        expect(cursorRow.getAttribute('aria-disabled')).toBe('true');
        expect(cursorRow.disabled).toBe(false);
        expect(cursorRow.textContent).toContain('Locked');
        cursorRow.click();
        expect(fixture.componentInstance.activated).toBeNull();
    });

    it('keeps the page still inside it, and turns back at its top edge', async () => {
        for (let i = 0; i < PAGE + 1; i++) await press('ArrowDown');
        expect(windowStart()).toBe(PAGE + 1);
        await press('ArrowUp');
        expect(windowStart()).toBe(PAGE + 1);
        expect(document.activeElement?.textContent?.trim()).toBe('Item 4');
        await press('ArrowUp');
        // Back onto page 1 whole, landing on its LAST row.
        expect(windowStart()).toBe(1);
        expect(document.activeElement?.textContent?.trim()).toBe('Item 3');
    });

    it('gives the chevrons real names and disables them at the ends', async () => {
        const [up, down] = chevrons();
        expect(up.getAttribute('aria-label')).toBe(enText('list_nav.prev_page'));
        expect(down.getAttribute('aria-label')).toBe(enText('list_nav.next_page'));
        // The glyph itself says nothing to a screen reader (4.1.2).
        expect(up.querySelector('.glyph')!.getAttribute('aria-hidden')).toBe('true');

        expect(up.disabled).toBe(true);
        expect(down.disabled).toBe(false);
        await press('End');
        expect(chevrons()[0].disabled).toBe(false);
        expect(chevrons()[1].disabled).toBe(true);
    });

    it('turns the page when a chevron is tapped, without stealing its focus', async () => {
        const next = chevrons()[1];
        next.focus();
        next.click();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(windowStart()).toBe(PAGE + 1);
        // Yanking focus into the list would mean the player cannot press ▼
        // twice — the one thing a paging control has to allow.
        expect(document.activeElement).toBe(next);
    });

    it('announces page changes only — never a cursor move', async () => {
        const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce').mockResolvedValue();

        await press('ArrowDown');
        // Position is already carried by aria-posinset; a live region on
        // every arrow press is a torrent.
        expect(announce).not.toHaveBeenCalled();

        await press('PageDown');
        expect(announce).toHaveBeenCalledTimes(1);
        expect(announce).toHaveBeenCalledWith('Page 2 of 3', 'polite');
    });

    it('owns no live region of its own — the dialog around it has the one', () => {
        // Through the CDK announcer instead, so a dialog with its own
        // status notice still has exactly one (home-friends e2e).
        expect(host.querySelector('[role="status"], [aria-live]')).toBeNull();
    });

    it('points the list at a description carrying page and total', () => {
        const id = host.querySelector('.list')!.getAttribute('aria-describedby');
        expect(id).toBeTruthy();
        expect(host.querySelector(`#${id}`)!.textContent!.trim()).toBe(
            'Page 1 of 3, 12 entries. Press PgUp for the previous page and PgDn for the next page.',
        );
    });

    // Owner playtest 2026-09-27: LT/RT already paged, and nothing said so.
    describe('the page cue', () => {
        async function use(device: 'keyboard' | 'gamepad' | 'touch'): Promise<void> {
            TestBed.inject(InputDeviceService).use(device);
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
        }

        function cues(): HTMLElement[] {
            return Array.from(host.querySelectorAll<HTMLElement>('.rail .cue'));
        }

        function description(): string {
            const id = host.querySelector('.list')!.getAttribute('aria-describedby');
            return host.querySelector(`#${id}`)!.textContent!.trim();
        }

        it('flanks the chevrons with the pair for the device in hand, hidden from AT', async () => {
            // The pad in hand is an Xbox pad: the glyph prints the family's own label.
            const xbox = signal<LibGamepadDeviceFamily>('xbox').asReadonly();
            Object.defineProperty(TestBed.inject(LibGamepadService), 'deviceFamily', { configurable: true, get: () => xbox });
            await use('keyboard');
            expect(cues().map(cue => cue.textContent!.trim())).toEqual(['PgUp', 'PgDn']);
            await use('gamepad');
            expect(cues().map(cue => cue.textContent!.trim())).toEqual(['LT', 'RT']);
            // Said by name, not as the glyph's letters.
            expect(description()).toBe(
                'Page 1 of 3, 12 entries. Press Left trigger (LT) for the previous page and Right trigger (RT) for the next page.',
            );
            // Decoration: the sentence above is what a screen reader hears.
            for (const cue of cues()) expect(cue.getAttribute('aria-hidden')).toBe('true');
            // …and the counter stays between the chevrons, the cues outside them.
            const order = Array.from(host.querySelector('.rail')!.querySelectorAll('.cue, .chev'));
            expect(order.map(el => (el.classList.contains('cue') ? 'cue' : 'chev'))).toEqual(['cue', 'chev', 'chev', 'cue']);
        });

        it('names the triggers the way a PlayStation pad prints them, to the glyph and to AT alike', async () => {
            const playstation = signal<LibGamepadDeviceFamily>('playstation').asReadonly();
            Object.defineProperty(TestBed.inject(LibGamepadService), 'deviceFamily', { configurable: true, get: () => playstation });
            const dualSense = {
                id: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)',
                index: 0,
                connected: true,
                axes: [0, 0, 0, 0],
                buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === 0 })),
            } as unknown as Gamepad;
            TestBed.inject(InputDeviceService).observeGamepads([dualSense]);
            await use('gamepad');
            expect(cues().map(cue => cue.textContent!.trim())).toEqual(['L2', 'R2']);
            expect(description()).toBe(
                'Page 1 of 3, 12 entries. Press L2 button for the previous page and R2 button for the next page.',
            );
        });

        it('says nothing on touch, where the chevrons are a tap away', async () => {
            await use('touch');
            expect(cues()).toEqual([]);
            expect(description()).toBe('Page 1 of 3, 12 entries');
        });

        it('relabels with a remap, and the remapped key is the one that pages', async () => {
            TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.DIALOG_PAGE_NEXT, {
                keys: ['n'],
            });
            await use('keyboard');
            expect(cues().map(cue => cue.textContent!.trim())).toEqual(['PgUp', 'N']);
            await press('n');
            expect(windowStart()).toBe(PAGE + 1);
            await press('PageDown');
            expect(windowStart()).toBe(PAGE + 1); // no longer bound
        });

        it('LT/RT turn the list of the pane being driven, with focus anywhere in it', async () => {
            const pages = TestBed.inject(DialogPageInputService);
            pullPageTrigger(pages, 1);
            await press('Shift'); // settle, through the same path a key takes
            expect(windowStart()).toBe(PAGE + 1);
            expect(counter()).toBe('Page 2 / 3');
            // Focus leaves the list (a tab, a filter, the canvas): the list
            // still pages while its pane is the one input drives…
            (document.activeElement as HTMLElement).blur();
            const release = TestBed.inject(DialogService).claimInput({ element: host, cancel: () => undefined });
            pullPageTrigger(pages, 1);
            await press('Shift');
            expect(counter()).toBe('Page 3 / 3');
            expect(document.activeElement).toBe(document.body);
            // …and with no pane at all, only a list holding focus is meant.
            release();
            pullPageTrigger(pages, -1);
            await press('Shift');
            expect(counter()).toBe('Page 3 / 3');
        });
    });

    it('the cursor follows focus without stealing it (click into the middle)', async () => {
        buttons()[2].focus();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(buttons()[2].getAttribute('aria-current')).toBe('true');
        // …and the next key press continues from there, not from row 0.
        await press('ArrowDown');
        expect(buttons()[3].getAttribute('aria-current')).toBe('true');
    });

    /**
     * A sideways touch swipe (doc 29 §3.4, `DragPage`): one page per swipe,
     * the lift's click pressing nothing, a mouse drag and a tap left alone,
     * and the vertical pan left to the browser for the dialog's column.
     */
    describe('a sideways swipe', () => {
        const MIN = BALANCE.listDragPageMinPx;

        function pointer(target: Element, type: string, x: number, y: number, pointerType = 'touch'): void {
            target.dispatchEvent(
                new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType, clientX: x, clientY: y }),
            );
        }

        /** Down on `target`, lifted `dx` px sideways, then the click a lift sends (`detail` 1). */
        async function swipe(target: Element, dx: number, pointerType = 'touch', dy = 0): Promise<void> {
            pointer(target, 'pointerdown', 200, 100, pointerType);
            pointer(target, 'pointerup', 200 + dx, 100 + dy, pointerType);
            target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
        }

        function app(): HostComponent {
            return fixture.componentInstance;
        }

        it('leaves the browser the vertical pan only, on the host itself', () => {
            // jsdom's style declaration drops `touch-action` (it knows no such
            // property), so the binding is read where Angular writes it.
            const set = vi.spyOn(CSSStyleDeclaration.prototype, 'setProperty');
            const again = TestBed.createComponent(HostComponent);
            again.detectChanges();
            const list = (again.nativeElement as HTMLElement).querySelector<HTMLElement>('.list')!;
            const written = set.mock.calls
                .filter((_, i) => set.mock.contexts[i] === list.style)
                .map(([name, value]) => `${name}: ${value}`);
            set.mockRestore();
            expect(written).toContain('touch-action: pan-y');
            again.destroy();
        });

        it('a swipe to the left turns ONE page, to the right turns back, and the lift presses no row', async () => {
            await swipe(buttons()[1], -(MIN + 40));
            expect(windowStart()).toBe(PAGE + 1);
            expect(counter()).toBe('Page 2 / 3');
            expect(app().activated).toBeNull();

            await swipe(buttons()[0], MIN + 1);
            expect(windowStart()).toBe(1);
            expect(app().activated).toBeNull();
        });

        it('is mirrored when the list reads right to left', async () => {
            TestBed.resetTestingModule();
            await TestBed.configureTestingModule({
                imports: [HostComponent],
                providers: [
                    { provide: TranslationService, useValue: transStub },
                    { provide: Directionality, useValue: { value: 'rtl', valueSignal: signal('rtl'), change: new EventEmitter() } },
                ],
            }).compileComponents();
            fixture = TestBed.createComponent(HostComponent);
            fixture.detectChanges();
            host = fixture.nativeElement as HTMLElement;
            await swipe(buttons()[0], MIN + 10);
            expect(windowStart()).toBe(PAGE + 1);
        });

        it('a tap, a short slip and a mostly vertical drag turn nothing, and the tap still presses', async () => {
            await swipe(buttons()[2], 0);
            expect(app().activated).toBe(2);
            app().activated = null;

            await swipe(buttons()[1], -(MIN - 1));
            expect(windowStart()).toBe(1);
            expect(app().activated).toBe(1);
            app().activated = null;

            await swipe(buttons()[1], -(MIN + 10), 'touch', MIN + 40);
            expect(windowStart()).toBe(1);
        });

        it('a mouse drag turns nothing: a mouse has the chevrons and the wheel', async () => {
            await swipe(buttons()[1], -(MIN + 80), 'mouse');
            expect(windowStart()).toBe(1);
            // A mouse drag that ends on the row it started on is a click.
            expect(app().activated).toBe(1);
        });

        it('pulls focus to the new page only when focus was already in the list', async () => {
            // Focus on a row (beforeEach): the cursor row follows, as for PgDn.
            await swipe(buttons()[1], -(MIN + 10));
            expect(document.activeElement).toBe(buttons()[0]);
            expect(buttons()[0].textContent).toContain(`Item ${PAGE}`);

            // Focus on the ▼ chevron: a swipe turns the page and leaves it there.
            const next = chevrons()[1];
            next.focus();
            await swipe(buttons()[0], -(MIN + 10));
            expect(windowStart()).toBe(2 * PAGE + 1);
            expect(document.activeElement).toBe(next);
        });

        it('a keyboard press after a swipe is not swallowed', async () => {
            const row = buttons()[1];
            pointer(row, 'pointerdown', 200, 100);
            pointer(row, 'pointerup', 200 - MIN - 10, 100);
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
            // The lift sent no click; the next Enter's click (`detail` 0) presses.
            expect(windowStart()).toBe(PAGE + 1);
            buttons()[0].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }));
            expect(app().activated).toBe(PAGE);
        });
    });

    /**
     * The mouse wheel (`WheelPage`, Discord QoL request 2026-12-18): one page
     * per gesture over the list, down for the next, the scroll canceled, and
     * focus following only when it was already in the list, as for a swipe.
     */
    describe('the wheel', () => {
        let now = 1000;
        beforeEach(() => {
            now = 1000;
            vi.spyOn(performance, 'now').mockImplementation(() => now);
        });
        afterEach(() => vi.restoreAllMocks());

        async function wheel(target: Element, deltaY: number): Promise<WheelEvent> {
            const event = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true });
            target.dispatchEvent(event);
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
            return event;
        }

        it('turns ONE page per gesture, down for the next and up for the previous', async () => {
            const event = await wheel(buttons()[1], 40);
            expect(event.defaultPrevented).toBe(true);
            expect(windowStart()).toBe(PAGE + 1);
            expect(counter()).toBe('Page 2 / 3');
            // The rest of the gesture (a trackpad's inertia) turns nothing more
            now += 16;
            await wheel(buttons()[0], 40);
            now += 16;
            await wheel(buttons()[0], 40);
            expect(counter()).toBe('Page 2 / 3');
            // A fresh gesture up turns back
            now += BALANCE.listWheelGapMs;
            await wheel(buttons()[0], -40);
            expect(counter()).toBe('Page 1 / 3');
            // Nothing before the first page, and the scroll is still the list's
            now += BALANCE.listWheelGapMs;
            expect((await wheel(buttons()[0], -40)).defaultPrevented).toBe(true);
            expect(counter()).toBe('Page 1 / 3');
        });

        it('pulls focus to the new page only when focus was already in the list', async () => {
            await wheel(buttons()[1], 40);
            expect(document.activeElement).toBe(buttons()[0]);
            expect(buttons()[0].textContent).toContain(`Item ${PAGE}`);
        });
    });
});

describe('appPmdCursorList — a declared count in a column that scrolls', () => {
    @Component({
        standalone: true,
        imports: [PmdCursorListDirective, PmdCursorRowDirective],
        template: `
            <div data-pmd-scroll-region>
                <ul [appPmdCursorList]="items" #list="appPmdCursorList" [pageSize]="2">
                    @for (slot of list.window(); track slot.item) {
                        <li [appPmdCursorRow]="slot"><button type="button">{{ slot.item }}</button></li>
                    }
                </ul>
            </div>
        `,
    })
    class ColumnHostComponent {
        readonly items = ['Item 1', 'Item 2', 'Item 3'];
    }

    it('leaves the wheel to the column, and turns no page', () => {
        TestBed.configureTestingModule({
            imports: [ColumnHostComponent],
            providers: [{ provide: TranslationService, useValue: transStub }],
        });
        const fixture = TestBed.createComponent(ColumnHostComponent);
        fixture.detectChanges();
        const button = (fixture.nativeElement as HTMLElement).querySelector('button')!;
        const event = new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true });
        button.dispatchEvent(event);
        fixture.detectChanges();
        expect(event.defaultPrevented).toBe(false);
        expect((fixture.nativeElement as HTMLElement).querySelector('button')!.textContent).toBe('Item 1');
    });
});

describe('appPmdCursorList — the wheel over a list of one page', () => {
    @Component({
        standalone: true,
        imports: [PmdCursorListDirective, PmdCursorRowDirective],
        template: `
            <ul class="list" [appPmdCursorList]="items" #list="appPmdCursorList" [pageSize]="4">
                @for (slot of list.window(); track slot.item) {
                    <li [appPmdCursorRow]="slot">
                        <button type="button" class="row" [attr.tabindex]="slot.active ? 0 : -1">{{ slot.item }}</button>
                    </li>
                }
            </ul>
        `,
    })
    class OnePageHostComponent {
        readonly items = ['Item 1', 'Item 2', 'Item 3'];
    }

    it('leaves the wheel to whatever scrolls under it', async () => {
        await TestBed.configureTestingModule({
            imports: [OnePageHostComponent],
            providers: [{ provide: TranslationService, useValue: transStub }],
        }).compileComponents();
        const fixture = TestBed.createComponent(OnePageHostComponent);
        fixture.detectChanges();
        const list = (fixture.nativeElement as HTMLElement).querySelector('.list')!;
        const event = new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true });
        list.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
    });
});

/**
 * A short last page: its own items and nothing else, padded to the page's
 * height with placeholders (owner, 2026-09-29: six items at four a page
 * showed items 3–6 on page 2, so 3 and 4 were on both pages).
 */
describe('appPmdCursorList — a short last page', () => {
    @Component({
        standalone: true,
        imports: [PmdCursorListDirective, PmdCursorRowDirective, PmdCursorRailComponent],
        template: `
            <ul class="list" [appPmdCursorList]="items()" #list="appPmdCursorList" [pageSize]="4">
                @for (slot of list.window(); track slot.item) {
                    <li [appPmdCursorRow]="slot">
                        <button type="button" class="row"
                            [attr.tabindex]="slot.active ? 0 : -1"
                            [attr.aria-current]="slot.active ? 'true' : null"
                            (focus)="list.pointTo(slot.index)">{{ slot.item }}</button>
                    </li>
                }
            </ul>
            <app-pmd-cursor-rail [list]="list" />
        `,
    })
    class ShortHostComponent {
        readonly items = signal(['Item 1', 'Item 2', 'Item 3', 'Item 4', 'Item 5', 'Item 6']);
    }

    let fixture: ComponentFixture<ShortHostComponent>;
    let host: HTMLElement;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [ShortHostComponent],
            providers: [{ provide: TranslationService, useValue: transStub }],
        }).compileComponents();
        fixture = TestBed.createComponent(ShortHostComponent);
        await settle();
        host = fixture.nativeElement as HTMLElement;
        host.querySelector<HTMLButtonElement>('.row')!.focus();
        await settle();
    });

    async function settle(): Promise<void> {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    }

    async function press(key: string): Promise<void> {
        (document.activeElement as HTMLElement).dispatchEvent(
            new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
        );
        await settle();
    }

    /** What is on screen, in order: an item's name, or '·' for a placeholder. */
    function shown(): string[] {
        return Array.from(host.querySelector('.list')!.children).map(el =>
            el.classList.contains(PMD_CURSOR_PLACEHOLDER_CLASS) ? '·' : el.textContent!.trim(),
        );
    }

    function placeholders(): HTMLElement[] {
        return Array.from(host.querySelectorAll<HTMLElement>(`.${PMD_CURSOR_PLACEHOLDER_CLASS}`));
    }

    function counter(): string {
        return host.querySelector('.counter')!.textContent!.trim();
    }

    it('page 2 shows exactly items 5–6, then two empty placeholders', async () => {
        expect(shown()).toEqual(['Item 1', 'Item 2', 'Item 3', 'Item 4']);
        await press('PageDown');
        expect(shown()).toEqual(['Item 5', 'Item 6', '·', '·']);
        expect(counter()).toBe('Page 2 / 2');
    });

    it('the placeholders are not rows: hidden from AT, unfocusable, uncounted', async () => {
        await press('PageDown');
        expect(placeholders()).toHaveLength(2);
        for (const filler of placeholders()) {
            expect(filler.getAttribute('aria-hidden')).toBe('true');
            expect(filler.hasAttribute('inert')).toBe(true);
            expect(filler.style.visibility).toBe('hidden');
            expect(filler.children).toHaveLength(0);
            expect(filler.hasAttribute('aria-posinset')).toBe(false);
            expect(filler.hasAttribute('tabindex')).toBe(false);
        }
        // "5 of 6", never "5 of 8".
        const real = host.querySelectorAll(`.list li:not(.${PMD_CURSOR_PLACEHOLDER_CLASS})`);
        expect(Array.from(real).map(li => li.getAttribute('aria-setsize'))).toEqual(['6', '6']);
        // Down from the last real row goes nowhere — no step onto a blank.
        await press('ArrowDown');
        await press('ArrowDown');
        expect(document.activeElement?.textContent?.trim()).toBe('Item 6');
    });

    it('Down from item 4 lands on item 5, on page 2', async () => {
        for (let i = 0; i < 3; i++) await press('ArrowDown');
        expect(document.activeElement?.textContent?.trim()).toBe('Item 4');
        await press('ArrowDown');
        expect(document.activeElement?.textContent?.trim()).toBe('Item 5');
        expect(shown()).toEqual(['Item 5', 'Item 6', '·', '·']);
        expect(counter()).toBe('Page 2 / 2');
    });

    it('Up from item 5 goes back to page 1, with items 1–4 and no placeholders', async () => {
        await press('PageDown');
        expect(document.activeElement?.textContent?.trim()).toBe('Item 5');
        await press('ArrowUp');
        expect(document.activeElement?.textContent?.trim()).toBe('Item 4');
        expect(shown()).toEqual(['Item 1', 'Item 2', 'Item 3', 'Item 4']);
        expect(counter()).toBe('Page 1 / 2');
    });

    it('a list that shrinks on the last page keeps the page and re-pads it', async () => {
        await press('End');
        expect(document.activeElement?.textContent?.trim()).toBe('Item 6');
        fixture.componentInstance.items.update(items => items.slice(0, 5));
        await settle();
        expect(shown()).toEqual(['Item 5', '·', '·', '·']);
    });

    it('an emptied last page moves back one page', async () => {
        await press('PageDown');
        fixture.componentInstance.items.update(items => items.slice(0, 4));
        await settle();
        // The cursor clamps onto item 4, and the page follows it home.
        expect(shown()).toEqual(['Item 1', 'Item 2', 'Item 3', 'Item 4']);
        expect(counter()).toBe('Page 1 / 1');
        expect(host.querySelector('[aria-current="true"]')!.textContent!.trim()).toBe('Item 4');
    });

    it('a list that fits one page is not padded', async () => {
        fixture.componentInstance.items.set(['Item 1', 'Item 2']);
        await settle();
        expect(shown()).toEqual(['Item 1', 'Item 2']);
    });
});

/**
 * `pageSize="auto"` (doc 29 ticket R1) — the window is what FITS.
 *
 * jsdom has no layout: with every box 0 the measurement declines and the
 * fallback stands. So these tests supply the layout by hand —
 * stub the rows' rects and the container's height, and the arithmetic
 * (stride between rows, the last row's unpaid margin, the space a sibling
 * takes) is exactly what the browser feeds it.
 */
describe('appPmdCursorList pageSize="auto"', () => {
    const ROW_H = 20;
    const ROW_GAP = 4;
    /** What the fake container reports; changed per test, then re-measured. */
    let containerHeight = 100;
    /** Every live ResizeObserver callback, so a test can fire one. */
    let resizeCallbacks: (() => void)[] = [];

    @Component({
        standalone: true,
        imports: [PmdCursorListDirective, PmdCursorRowDirective, PmdCursorRailComponent],
        // The sibling stands in for the dungeon gate's title and rail:
        // space inside the container that the list does not get.
        template: `
            <div class="sib"></div>
            <ul class="list" [appPmdCursorList]="items" #list="appPmdCursorList">
                @for (slot of list.window(); track slot.item) {
                    <li [appPmdCursorRow]="slot" style="margin-bottom: 4px">
                        <button [attr.tabindex]="slot.active ? 0 : -1"
                            (focus)="list.pointTo(slot.index)">{{ slot.item }}</button>
                        <button class="second" [attr.tabindex]="slot.active ? 0 : -1"
                            (focus)="list.pointTo(slot.index)"></button>
                    </li>
                }
            </ul>
            <app-pmd-cursor-rail [list]="list" />
        `,
    })
    class AutoHostComponent {
        readonly items: string[] = Array.from({ length: 12 }, (_, i) => `Item ${i}`);
    }

    let fixture: ComponentFixture<AutoHostComponent>;
    let host: HTMLElement;

    beforeEach(async () => {
        containerHeight = 100;
        resizeCallbacks = [];
        // jsdom has no ResizeObserver — supply one the tests can fire, so
        // the re-measure path under test is the one the browser takes.
        (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
            constructor(callback: () => void) {
                resizeCallbacks.push(callback);
            }
            observe(): void {}
            unobserve(): void {}
            disconnect(): void {}
        };
        // Prototype-level stubs, because the rows are re-created every time
        // the window changes and a per-element spy would not survive. These
        // are the same two properties the directive reads — offsetHeight and
        // offsetTop, never a rect, since a zoomed pane makes the two
        // families of geometry disagree.
        for (const [prop, value] of [
            ['offsetHeight', (el: HTMLElement) => (el.tagName === 'LI' ? ROW_H : 0)],
            [
                'offsetTop',
                (el: HTMLElement) =>
                    el.tagName === 'LI'
                        ? Array.prototype.indexOf.call(el.parentElement!.children, el) *
                          (ROW_H + ROW_GAP)
                        : 0,
            ],
        ] as [string, (el: HTMLElement) => number][]) {
            vi.spyOn(HTMLElement.prototype, prop as 'offsetHeight', 'get').mockImplementation(
                function (this: HTMLElement) {
                    return value(this);
                },
            );
        }

        await TestBed.configureTestingModule({
            imports: [AutoHostComponent],
            providers: [{ provide: TranslationService, useValue: transStub }],
        }).compileComponents();
        fixture = TestBed.createComponent(AutoHostComponent);
        host = fixture.nativeElement as HTMLElement;
        fixture.detectChanges();
        // The list measures its OWN box (it is the flex child that grows),
        // and jsdom reports 0 for every one of them. The <ul> survives a
        // window change — only its rows are re-created — so the stub can
        // live on the element itself.
        Object.defineProperty(host.querySelector('.list')!, 'clientHeight', {
            get: () => containerHeight,
        });
        await resize(containerHeight);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        delete (globalThis as unknown as { ResizeObserver?: unknown }).ResizeObserver;
    });

    async function settle(): Promise<void> {
        for (let i = 0; i < 3; i++) {
            fixture.detectChanges();
            await fixture.whenStable();
        }
        fixture.detectChanges();
    }

    /** A resize of the list's box, delivered the way the browser does. */
    async function resize(height: number): Promise<void> {
        containerHeight = height;
        for (const callback of resizeCallbacks) callback();
        await settle();
    }

    function rendered(): number {
        return host.querySelectorAll(`.list li:not(.${PMD_CURSOR_PLACEHOLDER_CLASS})`).length;
    }

    function windowStart(): number {
        return Number(host.querySelector('.list li')!.getAttribute('aria-posinset'));
    }

    it('renders the rows that fit, not the declared default', () => {
        // 100px of box, 24px stride, and the last row does not pay its
        // bottom margin: 4 rows (96px) fit, 5 (120px) do not.
        expect(rendered()).toBe(4);
        expect(rendered()).not.toBe(BALANCE.cursorListWindow);
    });

    it('re-measures when the box is resized', async () => {
        await resize(52);
        // 52px: two rows (44px) fit, three (68px) do not.
        expect(rendered()).toBe(2);
        // …and back up again, so this is a measurement and not a ratchet.
        await resize(100);
        expect(rendered()).toBe(4);
    });

    it('settles on one row when a second height fits but its gap does not', async () => {
        await resize(42);
        expect(rendered()).toBe(1);
        await resize(100);
        expect(rendered()).toBe(4);
    });

    it('keeps the focused cursor rendered when resizing a later window', async () => {
        const first = host.querySelector<HTMLButtonElement>('.list button')!;
        first.focus();
        first.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }));
        await settle();
        const focused = document.activeElement;
        expect(focused?.textContent).toBe('Item 4');
        await resize(25);
        expect(rendered()).toBe(1);
        expect(document.activeElement?.textContent).toBe('Item 4');
        await resize(148);
        expect(rendered()).toBe(6);
        expect(document.activeElement?.textContent).toBe('Item 4');
    });

    it("focus on a second control in the cursor's row stays there when the window is re-measured", async () => {
        // The gate's favorite star: pressing the first one adds a tab over
        // the list, which changes how many rows fit (2026-12-24).
        const second = host.querySelectorAll<HTMLButtonElement>('.list .second')[1];
        second.focus();
        await settle();
        await resize(52);
        expect(rendered()).toBe(2);
        expect(document.activeElement).toBe(second);
        // A move still takes focus to the row it lands on.
        second.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
        await settle();
        expect(document.activeElement?.textContent).toBe('Item 0');
    });

    it('a new measured size keeps the window page-aligned around the cursor', async () => {
        const first = host.querySelector<HTMLButtonElement>('.list button')!;
        first.focus();
        for (let i = 0; i < 2; i++) {
            (document.activeElement as HTMLElement).dispatchEvent(
                new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }),
            );
            await settle();
        }
        // Four to a page: the cursor on item 8 (index 8), page 3 = 8–11.
        expect(document.activeElement?.textContent).toBe('Item 8');
        expect(windowStart()).toBe(9);
        // 117px: five rows fit. Index 8 is on page 2 of five-row pages,
        // which starts at index 5 — not at 4 (where a slid window would
        // leave it) and not at 7 (the last full window).
        await resize(117);
        expect(rendered()).toBe(5);
        expect(windowStart()).toBe(6);
        expect(document.activeElement?.textContent).toBe('Item 8');
        // …and the page after it holds the last two, padded to five.
        (document.activeElement as HTMLElement).dispatchEvent(
            new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }),
        );
        await settle();
        expect(windowStart()).toBe(11);
        expect(rendered()).toBe(2);
        const fillers = host.querySelectorAll<HTMLElement>(`.${PMD_CURSOR_PLACEHOLDER_CLASS}`);
        expect(fillers).toHaveLength(3);
        // Each placeholder is a real row's height, so the page keeps its own.
        expect(fillers[0].style.height).toBe(`${ROW_H}px`);
        expect(fillers[0].style.marginBottom).toBe('4px');
    });

    it('never reports zero rows, however little room there is', async () => {
        await resize(3);
        expect(rendered()).toBe(1);
    });

    it('declines rather than collapsing when the container gives it no box', async () => {
        // The failure mode that matters: a consumer whose panel is sized by
        // its own content hands the list a zero box. Reporting "one row"
        // there would be self-fulfilling — one row makes the panel shorter
        // still — so a zero box measures nothing at all and the declared
        // default stands. A second fixture, because this has to be the
        // state the list STARTS in.
        containerHeight = 0;
        const unbounded = TestBed.createComponent(AutoHostComponent);
        unbounded.detectChanges();
        Object.defineProperty(unbounded.nativeElement.querySelector('.list'), 'clientHeight', {
            get: () => containerHeight,
        });
        for (const callback of resizeCallbacks) callback();
        for (let i = 0; i < 3; i++) {
            unbounded.detectChanges();
            await unbounded.whenStable();
        }
        expect(unbounded.nativeElement.querySelectorAll('.list li').length).toBe(
            BALANCE.cursorListWindow,
        );
    });

    it('the page counter is derived from the measured window, not the declared one', async () => {
        await resize(52);
        // 12 items, 2 to a window.
        const list = host.querySelector('.list')!;
        const described = document.getElementById(list.getAttribute('aria-describedby')!);
        expect(described!.textContent!.trim()).toMatch(/^Page 1 of 6, 12 entries\./);
    });
});

/** The list that scrolls (doc 29 §8a): every row, in the consumer's own scroll region. */
@Component({
    standalone: true,
    imports: [PmdCursorListDirective, PmdCursorRowDirective],
    template: `
        <div class="region" data-pmd-scroll-region>
            <ul class="list" [appPmdCursorList]="items()" pageSize="all" #list="appPmdCursorList" ariaLabel="Test entries">
                @for (slot of list.window(); track slot.item) {
                    <li [appPmdCursorRow]="slot">
                        <button type="button" class="row" [attr.tabindex]="slot.active ? 0 : -1" (focus)="list.pointTo(slot.index)">{{ slot.item }}</button>
                    </li>
                }
            </ul>
        </div>
    `,
})
class ScrollingHostComponent {
    readonly items = signal(Array.from({ length: 40 }, (_, i) => `Item ${i}`));
}

describe('appPmdCursorList — pageSize="all", the list that scrolls', () => {
    /** Rows 20px apart in a 100px region, drawn at twice their size, as a dialog's zoom does. */
    const ROW = 20;
    const VIEW = 100;
    const ZOOM = 2;
    let fixture: ComponentFixture<ScrollingHostComponent>;
    let region: HTMLElement;
    let rects: ReturnType<typeof vi.spyOn>;

    beforeEach(async () => {
        TestBed.configureTestingModule({ imports: [ScrollingHostComponent], providers: [{ provide: TranslationService, useValue: transStub }] });
        rects = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            if (this.classList.contains('region')) return new DOMRect(0, 0, 200, VIEW * ZOOM);
            const index = [...(this.parentElement?.children ?? [])].indexOf(this);
            return new DOMRect(0, (index * ROW - (region?.scrollTop ?? 0)) * ZOOM, 200, ROW * ZOOM);
        });
        fixture = TestBed.createComponent(ScrollingHostComponent);
        region = fixture.nativeElement.querySelector('.region');
        Object.defineProperty(region, 'clientHeight', { configurable: true, value: VIEW });
        await settle();
        fixture.nativeElement.querySelector('.row').focus();
        await settle();
    });

    afterEach(() => rects.mockRestore());

    async function settle(): Promise<void> {
        for (let i = 0; i < 2; i++) {
            fixture.detectChanges();
            await fixture.whenStable();
        }
    }

    async function press(key: string): Promise<void> {
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        await settle();
    }

    const focused = () => document.activeElement!.textContent;

    it('renders every row, numbered in the whole list, with one tab stop and no empty rows', () => {
        const rows = [...fixture.nativeElement.querySelectorAll('.list li')] as HTMLElement[];
        expect(rows).toHaveLength(40);
        expect(rows[39].getAttribute('aria-posinset')).toBe('40');
        expect(fixture.nativeElement.querySelectorAll('.list [tabindex="0"]')).toHaveLength(1);
    });

    it('scrolls the region just enough to keep the row under the cursor in view, both ways', async () => {
        for (let i = 0; i < 4; i++) await press('ArrowDown');
        expect(region.scrollTop).toBe(0);
        await press('ArrowDown');
        expect(focused()).toBe('Item 5');
        expect(region.scrollTop).toBe(ROW);
        await press('End');
        expect(region.scrollTop).toBe(40 * ROW - VIEW);
        await press('Home');
        expect(region.scrollTop).toBe(0);
    });

    it('a page turn moves by the rows in view, and stops at the ends', async () => {
        await press('PageDown');
        expect(focused()).toBe('Item 5');
        await press('PageUp');
        await press('PageUp');
        expect(focused()).toBe('Item 0');
    });

    it('keeps the row and the page clear of a title and a footer pinned over the region', async () => {
        const real = window.getComputedStyle.bind(window);
        const styles = vi.spyOn(window, 'getComputedStyle').mockImplementation((of, pseudo) => {
            const style = real(of, pseudo);
            return of === region ? Object.assign(Object.create(style), { scrollPaddingTop: '20px', scrollPaddingBottom: '40px' }) : style;
        });
        // 100px less 20 and 40: rows 1 and 2 show, so row 3 is one row off.
        for (let i = 0; i < 3; i++) await press('ArrowDown');
        expect(region.scrollTop).toBe(ROW);
        // Two rows show, so a page is two.
        await press('PageDown');
        expect(focused()).toBe('Item 5');
        styles.mockRestore();
    });

    it('another list under it starts from the cursor, not from where the last one was scrolled', async () => {
        region.scrollTop = 300;
        fixture.componentInstance.items.set(Array.from({ length: 30 }, (_, i) => `Other ${i}`));
        await settle();
        expect(region.scrollTop).toBe(0);
    });
});
