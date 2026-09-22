import { ApplicationRef, Component, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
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
];

/** How wide the grid below is — a 4xN grid, the shape doc 29 specs against. */
const COLUMNS = 4;

/**
 * The markup contract, minus everything a real dialog adds: a 4x2 grid of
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
    readonly rows = [CELLS.slice(0, COLUMNS), CELLS.slice(COLUMNS)];
    readonly cursor = signal(0);
    readonly disabled = signal(false);
    readonly empty = signal(false);
    readonly detail = computed(() => (this.empty() ? null : this.cells[this.cursor()]));
}

describe('PmdHoverDetailDirective', () => {
    let fixture: ReturnType<typeof TestBed.createComponent<HoverHostComponent>>;
    let media: FakeMediaMatcher;

    async function render(finePointer = true): Promise<HTMLElement> {
        media = new FakeMediaMatcher({ [FINE_POINTER_QUERY]: finePointer });
        await TestBed.configureTestingModule({
            imports: [HoverHostComponent],
            providers: [media.provider()],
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
     * Job 1042's second half: "browsing is fluid from ANY direction". The
     * card is never over a cell now, so the pointer reaches it and comes
     * back across a real gap — and the cell it lands on must not pay the
     * open delay a second time, or every direction change stutters.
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

    /** Content that scrolled out from under the card is content it is now lying about. */
    it('dismisses on scroll', async () => {
        const el = await render();
        hover(el, 0);
        vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
        flush();
        document.dispatchEvent(new Event('scroll'));
        flush();
        expect(cardText()).toBeNull();
    });

    /**
     * The plumbing half of job 1042. `hover-detail-placement.spec.ts` owns
     * the arithmetic against real measured grids; what is checked here is
     * that the directive hands that function the right four boxes — the grid
     * CONTAINER, the union of the cells, the hovered cell and the card — and
     * not, as the code it replaced did, the cell alone.
     *
     * jsdom has no layout, so every rect is stubbed. The card's is stubbed
     * after a first open has created it, which is also how the real thing
     * measures: off-screen in its holder, one cursor move behind.
     */
    describe('placement', () => {
        /** A 4x2 grid of 60px cells at (40, 100), in a container to (984, 600). */
        const CONTAINER = { left: 40, top: 100, right: 984, bottom: 600 };
        const CARD = { width: 300, height: 120 };
        const STRIDE = 66;
        const SIZE = 60;

        function stub(element: Element, rect: PlacementRect): void {
            element.getBoundingClientRect = () =>
                ({
                    ...rect,
                    width: rect.right - rect.left,
                    height: rect.bottom - rect.top,
                }) as DOMRect;
        }

        function layout(el: HTMLElement): void {
            stub(el.querySelector('.grid')!, CONTAINER);
            [...el.querySelectorAll('[role="gridcell"]')].forEach((cell, index) => {
                const row = Math.floor(index / COLUMNS);
                const column = index % COLUMNS;
                stub(cell, {
                    left: CONTAINER.left + column * STRIDE,
                    right: CONTAINER.left + column * STRIDE + SIZE,
                    top: CONTAINER.top + row * STRIDE,
                    bottom: CONTAINER.top + row * STRIDE + SIZE,
                });
            });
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

        it('puts the card under the LAST row of cells, over none of them', async () => {
            const el = await render();
            await open(el, 1);
            const placed = directive().placement()!;
            expect(placed.side).toBe('below');
            expect(placed.fits).toBe(true);
            // The cells stop at 226; the container runs on to 600. Under the
            // cells, not under the container — that difference is the whole
            // point of measuring the union.
            expect(placed.top).toBe(226 + BALANCE.hoverDetailGapPx);
            for (const cell of el.querySelectorAll('[role="gridcell"]')) {
                expect(cell.getBoundingClientRect().bottom).toBeLessThanOrEqual(placed.top);
            }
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

        it('follows the keyboard the same way', async () => {
            const el = await render();
            await open(el, 0);
            const fromPointer = directive().placement()!;

            directive().dismiss();
            widget(el, 2).focus();
            vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
            flush();
            const fromFocus = directive().placement()!;

            expect(fromFocus.top).toBe(fromPointer.top);
            expect(fromFocus.left).toBe(52);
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
