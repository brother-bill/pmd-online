import { ApplicationRef, Component, computed, signal } from '@angular/core';
import type { Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { OVERLAY_DEFAULT_CONFIG } from '@angular/cdk/overlay';
import { onTestFinished } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { FakeMediaMatcher } from '../../../../testing/fake-media-matcher';
import { PmdHoverDetailDirective } from './pmd-hover-detail.directive';
import type { PlacementRect } from './hover-detail-placement';
import { FINE_POINTER_QUERY } from './pmd-pointer-media.service';

const CELLS = [
    { title: 'Oran Berry', subtitle: '×12', body: 'Restores 100 HP.' },
    { title: 'Reviver Seed', subtitle: '×2', body: 'Revives the holder once.' },
    { title: 'Blast Seed', subtitle: '×1', body: 'Deals 55 damage.' },
    { title: 'Sleep Seed', subtitle: '×3', body: 'Puts the target to sleep.' },
    { title: 'Max Elixir', subtitle: '×1', body: 'Restores every move.' },
    { title: 'Big Apple', subtitle: '×2', body: 'Fills the belly right up.' },
    { title: 'Cheri Berry', subtitle: '×4', body: 'Cures paralysis.' },
    { title: 'Stun Seed', subtitle: '×2', body: 'Paralyses the target.' },
    { title: 'Pecha Berry', subtitle: '×1', body: 'Cures poison.' },
    { title: 'Warp Seed', subtitle: '×2', body: 'Warps the target away.' },
    { title: 'Gold Ribbon', subtitle: '×1', body: 'Keeps the belly from emptying.' },
    { title: 'Iron Thorn', subtitle: '×9', body: 'Thrown to deal damage.' },
];

/** How wide the grid below is — a 4xN grid, the shape doc 29 specs against. */
const COLUMNS = 4;

/**
 * The markup contract, minus everything a real dialog adds: a 4x3 grid of
 * cells whose consumer moves a cursor on hover and on focus, exactly as the
 * storage and shop grids do.
 */
@Component({
    standalone: true,
    imports: [PmdHoverDetailDirective],
    template: `
        <ul
            class="grid"
            role="grid"
            #hover="appPmdHoverDetail"
            [appPmdHoverDetail]="detail()"
            [hoverDetailDisabled]="disabled()">
            @for (row of rows; track $index; let r = $index) {
            <li role="row">
                @for (cell of row; track cell.title; let c = $index) {
                <span role="gridcell">
                    <button
                        type="button"
                        (pointerenter)="cursor.set(r * 4 + c)"
                        (focus)="cursor.set(r * 4 + c)">
                        {{ cell.title }}
                    </button>
                </span>
                }
            </li>
            }
        </ul>
    `,
})
class HoverHostComponent {
    readonly cells = CELLS;
    readonly rows = [0, 1, 2].map(row => CELLS.slice(row * COLUMNS, (row + 1) * COLUMNS));
    readonly cursor = signal(0);
    readonly disabled = signal(false);
    readonly empty = signal(false);
    readonly detail = computed(() => (this.empty() ? null : this.cells[this.cursor()]));
}

describe('PmdHoverDetailDirective', () => {
    let fixture: ReturnType<typeof TestBed.createComponent<HoverHostComponent>>;
    let media: FakeMediaMatcher;

    async function render(finePointer = true, providers: Provider[] = []): Promise<HTMLElement> {
        media = new FakeMediaMatcher({ [FINE_POINTER_QUERY]: finePointer });
        await TestBed.configureTestingModule({
            imports: [HoverHostComponent],
            providers: [media.provider(), ...providers],
        }).compileComponents();
        fixture = TestBed.createComponent(HoverHostComponent);
        flush();
        return fixture.nativeElement as HTMLElement;
    }

    /**
     * The card is attached to the ApplicationRef rather than to this
     * fixture's view — it lives in the overlay container, outside the
     * component tree — so refreshing the fixture alone never renders it.
     */
    function flush(): void {
        fixture.detectChanges();
        TestBed.inject(ApplicationRef).tick();
    }

    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        fixture?.destroy();
        vi.useRealTimers();
    });

    /** jsdom has no `PointerEvent`, but it has the type the gates read. */
    function pointer(target: Element, type: string, pointerType = 'mouse'): void {
        const event = new Event(type, { bubbles: type === 'pointerover' });
        Object.defineProperty(event, 'pointerType', { value: pointerType });
        target.dispatchEvent(event);
    }

    function widget(el: HTMLElement, index: number): HTMLElement {
        return [...el.querySelectorAll<HTMLElement>('[role="gridcell"] button')][index];
    }

    /** Hover cell `index` the way a mouse does: over the grid, into the cell. */
    function hover(el: HTMLElement, index: number): void {
        const button = widget(el, index);
        pointer(button, 'pointerover');
        pointer(button, 'pointerenter');
        flush();
    }

    function card(): HTMLElement | null {
        return document.querySelector<HTMLElement>('app-pmd-hover-detail-panel');
    }

    /** The card as the player reads it — null when no popout is up. */
    function cardText(): string | null {
        const panel = card();
        return panel?.isConnected && panel.closest('.cdk-overlay-pane')
            ? panel.textContent!.replace(/\s+/g, ' ').trim()
            : null;
    }

    it('waits out the open delay once, then follows the pointer with none', async () => {
        const el = await render();
        hover(el, 0);
        vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs - 1);
        flush();
        expect(cardText()).toBeNull();

        vi.advanceTimersByTime(1);
        flush();
        expect(cardText()).toContain('Oran Berry');
        expect(cardText()).toContain('Restores 100 HP.');

        // Cell to cell: the card re-anchors in the same task. Paying the
        // delay again is what would make sweeping a row flicker.
        hover(el, 1);
        expect(cardText()).toContain('Reviver Seed');
    });

    it('opens nothing at all on a coarse pointer', async () => {
        const el = await render(false);
        hover(el, 0);
        vi.advanceTimersByTime(10_000);
        flush();
        expect(cardText()).toBeNull();
        // …and focus, the other way in, is just as quiet.
        widget(el, 0).focus();
        vi.advanceTimersByTime(10_000);
        flush();
        expect(cardText()).toBeNull();
    });

    it('never fires for a tap, even on a hybrid device that reports both', async () => {
        const el = await render();
        pointer(widget(el, 0), 'pointerover', 'touch');
        vi.advanceTimersByTime(10_000);
        flush();
        expect(cardText()).toBeNull();
    });

    /**
     * 1.4.13 Persistent: nothing times the popout out, and hovering on does
     * not restart any clock that would remove it.
     */
    it('stays up for as long as the pointer rests on the cell', async () => {
        const el = await render();
        hover(el, 0);
        vi.advanceTimersByTime(60_000);
        flush();
        expect(cardText()).toContain('Oran Berry');
    });

    /**
     * 1.4.13 Hoverable: the pointer has to be able to leave the cell and
     * arrive on the card. It crosses a `BALANCE.hoverDetailGapPx` gap to get
     * there, so leaving the grid starts a grace rather than closing outright.
     */
    it('survives the trip from the cell onto the card, and ends when that is left', async () => {
        const el = await render();
        hover(el, 0);
        vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
        flush();

        el.querySelector('.grid')!.dispatchEvent(new Event('pointerleave'));
        vi.advanceTimersByTime(BALANCE.hoverDetailDismissGraceMs - 1);
        flush();
        expect(cardText()).toContain('Oran Berry');

        card()!.dispatchEvent(new Event('pointerenter'));
        vi.advanceTimersByTime(60_000);
        flush();
        expect(cardText()).toContain('Oran Berry');

        // Leaving the card is the same grace in reverse — see the next test
        // for why it is not an immediate close.
        card()!.dispatchEvent(new Event('pointerleave'));
        vi.advanceTimersByTime(BALANCE.hoverDetailDismissGraceMs);
        flush();
        expect(cardText()).toBeNull();
    });

    /**
     * The card lies over the row under the hovered cell, so leaving it is
     * how the pointer reaches the cells it covers — and the cell it lands on
     * must not pay the open delay a second time, or every direction change
     * stutters.
     */
    it('re-anchors instantly when the pointer leaves the card for another cell', async () => {
        const el = await render();
        hover(el, 0);
        vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
        flush();

        el.querySelector('.grid')!.dispatchEvent(new Event('pointerleave'));
        card()!.dispatchEvent(new Event('pointerenter'));
        flush();
        expect(cardText()).toContain('Oran Berry');

        // Back into the grid, onto a DIFFERENT cell, inside the grace.
        card()!.dispatchEvent(new Event('pointerleave'));
        vi.advanceTimersByTime(BALANCE.hoverDetailDismissGraceMs - 1);
        hover(el, 1);
        expect(cardText()).toContain('Reviver Seed');

        // …and the dismissal the card started is cancelled, not merely
        // outrun: nothing closes once the grace would have elapsed.
        vi.advanceTimersByTime(BALANCE.hoverDetailDismissGraceMs);
        flush();
        expect(cardText()).toContain('Reviver Seed');
    });

    it('closes when the pointer leaves the grid and does not come back', async () => {
        const el = await render();
        hover(el, 0);
        vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
        flush();
        el.querySelector('.grid')!.dispatchEvent(new Event('pointerleave'));
        vi.advanceTimersByTime(BALANCE.hoverDetailDismissGraceMs);
        flush();
        expect(cardText()).toBeNull();
    });

    /**
     * 1.4.13 Dismissible — and dismissible WITHOUT losing the dialog under
     * it, which is the half that is easy to get wrong: Escape has to be
     * consumed while a popout is up and left alone the rest of the time.
     */
    it('lets Escape dismiss the popout without reaching the dialog', async () => {
        const el = await render();
        hover(el, 0);
        vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
        flush();

        const reachedDocument = vi.fn();
        document.addEventListener('keydown', reachedDocument);
        const escape = () => {
            const event = new KeyboardEvent('keydown', {
                key: 'Escape',
                bubbles: true,
                cancelable: true,
            });
            widget(el, 0).dispatchEvent(event);
            flush();
            return event;
        };

        const consumed = escape();
        expect(consumed.defaultPrevented).toBe(true);
        expect(reachedDocument).not.toHaveBeenCalled();
        expect(cardText()).toBeNull();

        // With nothing up, Escape belongs to the dialog again.
        const passed = escape();
        document.removeEventListener('keydown', reachedDocument);
        expect(passed.defaultPrevented).toBe(false);
        expect(reachedDocument).toHaveBeenCalledTimes(1);
    });

    /**
     * The keyboard and the controller path — the d-pad arrives at a grid as
     * real keydowns, so moving DOM focus is all either of them does.
     */
    it('follows focus, and lets go when focus leaves the grid', async () => {
        const el = await render();
        widget(el, 1).focus();
        flush();
        vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
        flush();
        expect(cardText()).toContain('Reviver Seed');

        const outside = document.createElement('button');
        document.body.appendChild(outside);
        widget(el, 1).dispatchEvent(
            new FocusEvent('focusout', { bubbles: true, relatedTarget: outside }),
        );
        vi.advanceTimersByTime(BALANCE.hoverDetailDismissGraceMs);
        flush();
        expect(cardText()).toBeNull();
        outside.remove();
    });

    /** Moving between cells is not leaving the grid. */
    it('keeps the popout while focus moves from one cell to the next', async () => {
        const el = await render();
        widget(el, 0).focus();
        vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
        flush();
        widget(el, 0).dispatchEvent(
            new FocusEvent('focusout', { bubbles: true, relatedTarget: widget(el, 1) }),
        );
        widget(el, 1).focus();
        vi.advanceTimersByTime(BALANCE.hoverDetailDismissGraceMs);
        flush();
        expect(cardText()).toContain('Reviver Seed');
    });

    it('carries no accessible content of its own', async () => {
        const el = await render();
        hover(el, 0);
        vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
        flush();
        const panel = card()!;
        expect(panel.getAttribute('aria-hidden')).toBe('true');
        expect(panel.querySelectorAll('a, button, input, [tabindex]')).toHaveLength(0);
    });

    it('goes away when the grid is disabled, when it empties, and on a press', async () => {
        const el = await render();
        const open = () => {
            hover(el, 0);
            vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
            flush();
            expect(cardText()).toContain('Oran Berry');
        };

        open();
        fixture.componentInstance.disabled.set(true);
        flush();
        expect(cardText()).toBeNull();

        fixture.componentInstance.disabled.set(false);
        open();
        fixture.componentInstance.empty.set(true);
        flush();
        expect(cardText()).toBeNull();

        fixture.componentInstance.empty.set(false);
        open();
        widget(el, 0).dispatchEvent(new Event('pointerdown', { bubbles: true }));
        flush();
        expect(cardText()).toBeNull();
    });

    /**
     * jsdom has no popover API, so CDK falls back to the overlay container
     * there. This gives it one — enough for CDK to take the top-layer path,
     * and to record which hosts were promoted, in order. `:popover-open` is
     * the browser's to prove (`scripts/probe-hover-detail.cjs`).
     */
    function fakeTopLayer(): HTMLElement[] {
        const shown: HTMLElement[] = [];
        const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
        proto['showPopover'] = function (this: HTMLElement) {
            shown.push(this);
        };
        onTestFinished(() => {
            delete proto['showPopover'];
        });
        return shown;
    }

    /**
     * The owner's report (2026-09-23): the card painted UNDER the storage
     * grid. A dialog is a top-layer popover, and only a later popover paints
     * over one — so the card has to be one even when the app's default says
     * otherwise, which is what `provideLibUi()` does.
     */
    it('joins the browser top layer after the dialog, whatever the app default', async () => {
        const shown = fakeTopLayer();
        const el = await render(true, [
            { provide: OVERLAY_DEFAULT_CONFIG, useValue: { usePopover: false } },
        ]);
        // The dialog the grid lives in, already in the top layer.
        const dialog = document.createElement('div');
        dialog.setAttribute('popover', 'manual');
        document.body.appendChild(dialog);
        (dialog as unknown as { showPopover(): void }).showPopover();
        onTestFinished(() => dialog.remove());

        hover(el, 0);
        vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
        flush();

        const host = card()!.closest('.cdk-overlay-pane')!.parentElement!;
        expect(host.getAttribute('popover')).toBe('manual');
        expect(host.classList).toContain('cdk-overlay-popover');
        // Promoted, and promoted LAST: the top layer paints in that order.
        expect(shown.at(-1)).toBe(host);
        expect(shown.indexOf(dialog)).toBeLessThan(shown.indexOf(host));

        // A re-anchor is a new pane, so it goes on top again.
        hover(el, 1);
        const moved = card()!.closest('.cdk-overlay-pane')!.parentElement!;
        expect(shown.at(-1)).toBe(moved);
    });

    /**
     * The plumbing half of the placement. `hover-detail-placement.spec.ts`
     * owns the arithmetic against real measured grids; what is checked here
     * is that the directive measures the HOVERED CELL, hands CDK that cell
     * as the origin, and re-measures when the page moves under it.
     *
     * jsdom has no layout, so every rect is stubbed. The card's is stubbed
     * after a first open has created it, which is also how the real thing
     * measures: off-screen in its holder, one cursor move behind.
     */
    describe('placement', () => {
        /** A 4x3 grid of 60px cells at (40, 100), in a container to (984, 700). */
        const CONTAINER = { left: 40, top: 100, right: 984, bottom: 700 };
        const CARD = { width: 300, height: 120 };
        const STRIDE = 66;
        const SIZE = 60;
        const GAP = BALANCE.hoverDetailGapPx;

        function stub(element: Element, rect: PlacementRect): void {
            element.getBoundingClientRect = () =>
                ({
                    ...rect,
                    width: rect.right - rect.left,
                    height: rect.bottom - rect.top,
                }) as DOMRect;
        }

        function cellRect(index: number, shiftY = 0): PlacementRect {
            const row = Math.floor(index / COLUMNS);
            const column = index % COLUMNS;
            return {
                left: CONTAINER.left + column * STRIDE,
                right: CONTAINER.left + column * STRIDE + SIZE,
                top: CONTAINER.top + row * STRIDE + shiftY,
                bottom: CONTAINER.top + row * STRIDE + SIZE + shiftY,
            };
        }

        function layout(el: HTMLElement, shiftY = 0): void {
            stub(el.querySelector('.grid')!, CONTAINER);
            el.querySelectorAll('[role="gridcell"]').forEach((cell, index) =>
                stub(cell, cellRect(index, shiftY)),
            );
        }

        function directive(): PmdHoverDetailDirective {
            return fixture.debugElement
                .query(By.directive(PmdHoverDetailDirective))
                .injector.get(PmdHoverDetailDirective);
        }

        /** Open once to build the card, stub its box, then re-anchor. */
        async function open(el: HTMLElement, index: number): Promise<void> {
            layout(el);
            hover(el, 0);
            vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
            flush();
            stub(card()!, { left: 0, top: 0, right: CARD.width, bottom: CARD.height });
            directive().dismiss();
            hover(el, index);
            vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
            flush();
        }

        /**
         * Row 1 and row 3, the owner's report: the card goes under the row
         * being read, not under the grid's last row.
         */
        it('puts the card directly under the hovered cell, in row 1 and in row 3', async () => {
            const el = await render();
            await open(el, 1);
            let placed = directive().placement()!;
            expect(placed.side).toBe('below');
            expect(placed.top).toBe(cellRect(1).bottom + GAP);

            await open(el, 9);
            placed = directive().placement()!;
            expect(placed.side).toBe('below');
            expect(placed.top).toBe(cellRect(9).bottom + GAP);
        });

        it('anchors the overlay to the cell, never over it', async () => {
            const el = await render();
            await open(el, 5);
            const placed = directive().placement()!;
            const cell = cellRect(5);
            const overlapsCell =
                placed.left < cell.right &&
                cell.left < placed.left + CARD.width &&
                placed.top < cell.bottom &&
                cell.top < placed.top + CARD.height;
            expect(overlapsCell).toBe(false);
        });

        it('flips above the cell at the bottom of the viewport', async () => {
            const el = await render();
            // jsdom's viewport is 768 tall. Push the grid down so row 3
            // ends 40px from the bottom: a 120px card has no room under it.
            const shift = window.innerHeight - 40 - cellRect(9).bottom;
            await open(el, 0);
            layout(el, shift);
            directive().dismiss();
            hover(el, 9);
            vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
            flush();
            const placed = directive().placement()!;
            expect(placed.side).toBe('above');
            expect(placed.top + CARD.height).toBe(cellRect(9, shift).top - GAP);
        });

        it('tracks the hovered column and clamps into the grid', async () => {
            const el = await render();
            // Column 2 of row 0: cell 172..232, centre 202, card half 150.
            await open(el, 2);
            expect(directive().placement()!.left).toBe(52);

            // Column 0 cannot be centred on without leaving the grid, so the
            // clamp holds the card at the grid's own left edge.
            await open(el, 0);
            expect(directive().placement()!.left).toBe(CONTAINER.left);
        });

        /** Focus is hover for a keyboard or a pad: the same card, the same place. */
        it('follows the keyboard the same way', async () => {
            const el = await render();
            await open(el, 2);
            const fromPointer = directive().placement()!;

            directive().dismiss();
            widget(el, 2).focus();
            vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
            flush();
            expect(directive().placement()).toEqual(fromPointer);
            expect(cardText()).toContain('Blast Seed');
        });

        /**
         * The card is attached to its cell, so a page that moves under it is
         * followed rather than abandoned — and a cell that has gone out of
         * view takes the card with it.
         */
        it('re-measures on scroll and on resize, and lets go of a cell scrolled away', async () => {
            const el = await render();
            await open(el, 4);
            expect(directive().placement()!.top).toBe(cellRect(4).bottom + GAP);

            layout(el, -30);
            document.dispatchEvent(new Event('scroll'));
            flush();
            expect(cardText()).toContain('Max Elixir');
            expect(directive().placement()!.top).toBe(cellRect(4, -30).bottom + GAP);

            layout(el, 12);
            window.dispatchEvent(new Event('resize'));
            flush();
            expect(directive().placement()!.top).toBe(cellRect(4, 12).bottom + GAP);

            // Row 2 scrolled clean out of the top of the grid's box.
            layout(el, -(STRIDE * 2 + SIZE));
            document.dispatchEvent(new Event('scroll'));
            flush();
            expect(cardText()).toBeNull();
        });

        it('stops publishing a placement once the popout is gone', async () => {
            const el = await render();
            await open(el, 1);
            expect(directive().placement()).not.toBeNull();
            directive().dismiss();
            flush();
            expect(directive().placement()).toBeNull();
        });
    });

    it('turns itself off when the pointer stops being a fine one', async () => {
        const el = await render();
        hover(el, 0);
        vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
        flush();
        expect(cardText()).toContain('Oran Berry');

        media.set(FINE_POINTER_QUERY, false);
        flush();
        expect(cardText()).toBeNull();
    });
});
