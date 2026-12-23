import { ApplicationRef, Component, computed, signal } from '@angular/core';
import type { Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { OVERLAY_DEFAULT_CONFIG } from '@angular/cdk/overlay';
import { TranslateService } from '@ngx-translate/core';
import { LibGamepadService } from '@singularity/ngx-ui';
import { Subject } from 'rxjs';
import { onTestFinished } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { FakeMediaMatcher } from '../../../../testing/fake-media-matcher';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import type { DialogInputClaim } from '../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { PmdHoverDetailDirective } from './pmd-hover-detail.directive';
import type { PmdHoverDetail } from './pmd-hover-detail.directive';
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
            [hoverDetailDisabled]="disabled()"
            [hoverDetailPreview]="preview()">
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
        <!-- The dialog's next tab stop after the grid — a footer's Close. -->
        <button type="button" class="after-grid">Close</button>
    `,
})
class HoverHostComponent {
    readonly cells = CELLS;
    readonly rows = [0, 1, 2].map(row => CELLS.slice(row * COLUMNS, (row + 1) * COLUMNS));
    readonly cursor = signal(0);
    readonly disabled = signal(false);
    /** Off: the shortcuts only, the way the Kecleon counter uses it. */
    readonly preview = signal(true);
    readonly empty = signal(false);
    /**
     * Off by default, so every test above the actions block is the card as
     * it was before it had any. On, each cell offers what a storage cell
     * does: take one (the primary) and take all — recorded, not performed.
     */
    readonly withActions = signal(false);
    /** Every move a card or a shortcut made, as "<verb> <title>". */
    readonly moves: string[] = [];
    /** A pile the primary move refuses (a stuck one): shown, disabled. */
    readonly refused = signal(false);
    /** What a move does to the grid besides being recorded, if anything. */
    afterMove: (() => void) | null = null;

    private record(move: string): void {
        this.moves.push(move);
        this.afterMove?.();
    }
    readonly detail = computed<PmdHoverDetail | null>(() => {
        if (this.empty()) return null;
        const cell = this.cells[this.cursor()];
        if (!this.withActions()) return cell;
        return {
            ...cell,
            actions: [
                {
                    label: 'Withdraw',
                    ariaLabel: `Withdraw one ${cell.title}`,
                    primary: true,
                    disabled: this.refused(),
                    run: () => this.record(`one ${cell.title}`),
                },
                { label: 'Withdraw all', run: () => this.record(`all ${cell.title}`) },
            ],
        };
    });
}

describe('PmdHoverDetailDirective', () => {
    let fixture: ReturnType<typeof TestBed.createComponent<HoverHostComponent>>;
    let media: FakeMediaMatcher;

    /** The pad, as a stream the test pushes presses into. */
    let pad: Subject<{ action: string; type: 'down' | 'up' }>;
    /** The claims the card made on the pad, and whether each is still held. */
    let claims: { claim: DialogInputClaim; held: boolean }[];

    async function render(finePointer = true, providers: Provider[] = []): Promise<HTMLElement> {
        media = new FakeMediaMatcher({ [FINE_POINTER_QUERY]: finePointer });
        pad = new Subject();
        claims = [];
        await TestBed.configureTestingModule({
            imports: [HoverHostComponent],
            providers: [
                media.provider(),
                {
                    provide: TranslateService,
                    useValue: {
                        instant: (key: string, params?: Record<string, unknown>) =>
                            params ? `${key} ${JSON.stringify(params)}` : key,
                    },
                },
                {
                    provide: LibGamepadService,
                    useValue: {
                        registerAction: vi.fn(),
                        unregisterAction: vi.fn(),
                        buttonEvents: () => pad,
                    },
                },
                // The pad's router, reduced to the two questions the card
                // asks it: is this grid's dialog the one being driven, and
                // may I have the pad while focus is in me.
                {
                    provide: DialogService,
                    useValue: {
                        drivesInput: () => true,
                        claimInput: (claim: DialogInputClaim) => {
                            const entry = { claim, held: true };
                            claims.push(entry);
                            return () => (entry.held = false);
                        },
                    },
                },
                ...providers,
            ],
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

    /**
     * A cell's menu gives focus back to its cell and opens a dialog in the
     * same press, so the cell's open delay is still running when the dialog
     * lands. A card opened then sits above that dialog and takes its first
     * Escape.
     */
    it('does not open over a dialog that opened from its grid during the delay', async () => {
        let covered = false;
        const drivesInput = vi.fn((element: Element | null) => !covered && !!element?.matches('.grid'));
        const el = await render(true, [
            { provide: DialogService, useValue: { drivesInput, claimInput: () => () => undefined } },
        ]);

        for (const enter of [() => widget(el, 0).focus(), () => hover(el, 1)]) {
            enter();
            vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs - 1);
            covered = true;
            vi.advanceTimersByTime(10_000);
            flush();
            expect(cardText()).toBeNull();
            covered = false;
        }

        // The dialog on top has closed: the same cell previews again.
        hover(el, 1);
        vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
        flush();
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
        onTestFinished(() => outside.remove());
        widget(el, 1).dispatchEvent(
            new FocusEvent('focusout', { bubbles: true, relatedTarget: outside }),
        );
        vi.advanceTimersByTime(BALANCE.hoverDetailDismissGraceMs);
        flush();
        expect(cardText()).toBeNull();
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

    it('carries no accessible content of its own when it has no actions', async () => {
        const el = await render();
        hover(el, 0);
        vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
        flush();
        const panel = card()!;
        // The words are hidden; with no actions there is nothing else.
        expect(panel.querySelector('.info')!.getAttribute('aria-hidden')).toBe('true');
        expect(panel.querySelector('.actions')).toBeNull();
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

    /**
     * The owner's ask (2026-09-29): "can we add the withdraw and deposit
     * buttons in the panel that appears when hovering too? … Should be
     * reachable via controller too."
     */
    describe('actions', () => {
        async function renderWithActions(finePointer = true): Promise<HTMLElement> {
            const el = await render(finePointer);
            fixture.componentInstance.withActions.set(true);
            flush();
            return el;
        }

        function moves(): string[] {
            return fixture.componentInstance.moves;
        }

        function cardButtons(): HTMLButtonElement[] {
            return [...(card()?.querySelectorAll<HTMLButtonElement>('.actions button') ?? [])];
        }

        /** Let an action's promise settle and its after-render hook run. */
        async function settleAction(): Promise<void> {
            await Promise.resolve();
            await Promise.resolve();
            flush();
        }

        function key(target: Element, name: string, init: KeyboardEventInit = {}): KeyboardEvent {
            const event = new KeyboardEvent('keydown', {
                key: name,
                bubbles: true,
                cancelable: true,
                ...init,
            });
            target.dispatchEvent(event);
            flush();
            return event;
        }

        function press(action: string): void {
            pad.next({ action, type: 'down' });
            pad.next({ action, type: 'up' });
            flush();
        }

        it('draws them as real, named buttons outside the hidden description', async () => {
            const el = await renderWithActions();
            hover(el, 0);
            vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
            flush();

            const group = card()!.querySelector('.actions')!;
            expect(group.getAttribute('role')).toBe('group');
            expect(group.getAttribute('aria-label')).toContain('story.common.hoverDetail.actions');
            expect(group.getAttribute('aria-label')).toContain('Oran Berry');
            expect(group.closest('[aria-hidden="true"]')).toBeNull();
            const [one, all] = cardButtons();
            expect(one.classList).toContain('lib-game-btn');
            expect(one.textContent!.trim()).toBe('Withdraw');
            expect(one.getAttribute('aria-label')).toBe('Withdraw one Oran Berry');
            expect(one.classList).toContain('primary');
            expect(all.classList).not.toContain('primary');
        });

        /** Hover → onto the card → click: the whole mouse path, gap and all. */
        it('lets a mouse travel from the cell onto the card and click Withdraw there', async () => {
            const el = await renderWithActions();
            hover(el, 5);
            vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
            flush();

            // Off the cell, across the gap, onto the card — inside the grace.
            el.querySelector('.grid')!.dispatchEvent(new Event('pointerleave'));
            vi.advanceTimersByTime(BALANCE.hoverDetailDismissGraceMs - 1);
            card()!.dispatchEvent(new Event('pointerenter'));
            vi.advanceTimersByTime(60_000);
            flush();
            expect(cardText()).toContain('Big Apple');

            // A mouse press does not take focus off wherever it was.
            const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
            cardButtons()[0].dispatchEvent(down);
            expect(down.defaultPrevented).toBe(true);
            cardButtons()[0].click();
            await settleAction();
            expect(moves()).toEqual(['one Big Apple']);

            cardButtons()[1].click();
            await settleAction();
            expect(moves()).toEqual(['one Big Apple', 'all Big Apple']);
            // The card is still there for the next press.
            expect(cardText()).toContain('Big Apple');
        });

        it('runs the primary action on the focused cell with F, once per press', async () => {
            const el = await renderWithActions();
            widget(el, 2).focus();
            flush();

            const event = key(widget(el, 2), 'f');
            expect(event.defaultPrevented).toBe(true);
            await settleAction();
            expect(moves()).toEqual(['one Blast Seed']);

            // A held key is one move, not a stream of them.
            key(widget(el, 2), 'f', { repeat: true });
            await settleAction();
            expect(moves()).toEqual(['one Blast Seed']);
            // No card had to be open for it.
            expect(cardText()).toBeNull();
        });

        it('runs the primary action on the focused cell with the pad’s Y', async () => {
            const el = await renderWithActions();
            widget(el, 3).focus();
            flush();

            press('pmdHoverDetailPrimary');
            await settleAction();
            expect(moves()).toEqual(['one Sleep Seed']);

            // Held: the lib re-emits "down" and none of those are presses.
            pad.next({ action: 'pmdHoverDetailPrimary', type: 'down' });
            pad.next({ action: 'pmdHoverDetailPrimary', type: 'down' });
            await settleAction();
            expect(moves()).toEqual(['one Sleep Seed', 'one Sleep Seed']);
        });

        it('does nothing on Y or F when focus is not on one of its cells', async () => {
            await renderWithActions();
            press('pmdHoverDetailPrimary');
            const outside = document.createElement('button');
            document.body.appendChild(outside);
            onTestFinished(() => outside.remove());
            outside.focus();
            key(outside, 'f');
            await settleAction();
            expect(moves()).toEqual([]);
        });

        /** X → into the card → A on the button → B back to the cell. */
        it('moves focus into the card on X, presses there, and comes back on B', async () => {
            const el = await renderWithActions();
            widget(el, 1).focus();
            flush();

            press('pmdHoverDetailActions');
            // Opened at once — X is a request, not a pointer sweeping past.
            expect(cardText()).toContain('Reviver Seed');
            const [one, all] = cardButtons();
            expect(document.activeElement).toBe(one);
            // …and while it is there, the pad is the card's.
            expect(claims).toHaveLength(1);
            expect(claims[0].claim.element).toBe(card());
            expect(claims[0].held).toBe(true);

            // The d-pad walk is DialogService's; A clicks what has focus.
            all.focus();
            flush();
            all.click();
            await settleAction();
            expect(moves()).toEqual(['all Reviver Seed']);
            expect(document.activeElement).toBe(all);

            // B: the claim's cancel. Back on the cell, the card still up.
            claims[0].claim.cancel();
            flush();
            expect(document.activeElement).toBe(widget(el, 1));
            expect(claims[0].held).toBe(false);
            vi.advanceTimersByTime(BALANCE.hoverDetailDismissGraceMs);
            flush();
            expect(cardText()).toContain('Reviver Seed');
        });

        it('does the same from the keyboard: R in, Tab along, Escape out', async () => {
            const el = await renderWithActions();
            widget(el, 0).focus();
            flush();

            key(widget(el, 0), 'r');
            const [one, all] = cardButtons();
            expect(document.activeElement).toBe(one);

            key(one, 'Tab');
            expect(document.activeElement).toBe(all);
            key(all, 'Tab', { shiftKey: true });
            expect(document.activeElement).toBe(one);

            const reachedDocument = vi.fn();
            document.addEventListener('keydown', reachedDocument);
            const escape = key(one, 'Escape');
            document.removeEventListener('keydown', reachedDocument);
            // Back to the cell — and the dialog under it never heard it.
            expect(escape.defaultPrevented).toBe(true);
            expect(reachedDocument).not.toHaveBeenCalled();
            expect(document.activeElement).toBe(widget(el, 0));
            expect(cardText()).toContain('Oran Berry');
        });

        /**
         * Owner, 2026-10-21: "if I press arrow key it should move me to the
         * next item, but if i press tab, it should allow me to reach the
         * panel button". Tab used to go to the dialog's next stop (the
         * footer), and focus leaving the grid closed the card under it.
         */
        describe('Tab', () => {
            /** Focus cell `index` and let its card come up, as a keyboard does. */
            async function focusWithCard(index: number): Promise<HTMLElement> {
                const el = await renderWithActions();
                widget(el, index).focus();
                flush();
                vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
                flush();
                return el;
            }

            /** What a Tab the directive declines does: the next stop takes focus. */
            function browserTab(from: HTMLElement, to: HTMLElement): void {
                from.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: to }));
                to.focus();
                flush();
            }

            it('goes from the focused cell into its card, on the first button, and keeps it up', async () => {
                const el = await focusWithCard(4);
                expect(cardText()).toContain('Max Elixir');

                const tab = key(widget(el, 4), 'Tab');
                expect(tab.defaultPrevented).toBe(true);
                const [one] = cardButtons();
                expect(document.activeElement).toBe(one);
                // The press meant to reach the card does not close it.
                vi.advanceTimersByTime(BALANCE.hoverDetailDismissGraceMs * 4);
                flush();
                expect(cardText()).toContain('Max Elixir');
                // …and the card has the pad, as X gives it.
                expect(claims.at(-1)?.held).toBe(true);

                one.click();
                await Promise.resolve();
                await Promise.resolve();
                flush();
                expect(moves()).toEqual(['one Max Elixir']);
            });

            it('enters a card that is still on its way up', async () => {
                const el = await renderWithActions();
                widget(el, 2).focus();
                flush();
                expect(cardText()).toBeNull();

                key(widget(el, 2), 'Tab');
                expect(document.activeElement).toBe(cardButtons()[0]);
                expect(cardText()).toContain('Blast Seed');
            });

            it('comes back to the cell on Shift+Tab from the first button', async () => {
                const el = await focusWithCard(1);
                key(widget(el, 1), 'Tab');
                const [one] = cardButtons();

                const back = key(one, 'Tab', { shiftKey: true });
                expect(back.defaultPrevented).toBe(true);
                expect(document.activeElement).toBe(widget(el, 1));
                vi.advanceTimersByTime(BALANCE.hoverDetailDismissGraceMs);
                flush();
                expect(cardText()).toContain('Reviver Seed');
            });

            it('cycles the card on Tab from the last button, keeping the card up, and Escape leads out — no trap', async () => {
                const el = await focusWithCard(0);
                key(widget(el, 0), 'Tab');
                const [one, all] = cardButtons();
                key(one, 'Tab');
                expect(document.activeElement).toBe(all);

                const wrap = key(all, 'Tab');
                expect(wrap.defaultPrevented).toBe(true);
                expect(document.activeElement).toBe(one);
                vi.advanceTimersByTime(BALANCE.hoverDetailDismissGraceMs * 4);
                flush();
                expect(cardText()).toContain('Oran Berry');

                key(one, 'Escape');
                expect(document.activeElement).toBe(widget(el, 0));
            });

            it('is the browser’s again once Escape has put the card away', async () => {
                const el = await focusWithCard(3);
                key(widget(el, 3), 'Escape');
                expect(cardText()).toBeNull();

                const tab = key(widget(el, 3), 'Tab');
                expect(tab.defaultPrevented).toBe(false);
                browserTab(widget(el, 3), el.querySelector<HTMLElement>('.after-grid')!);
                expect(cardText()).toBeNull();
            });

            it('leaves Shift+Tab on a cell, and a card with nothing to press, to the browser', async () => {
                const el = await focusWithCard(5);
                expect(key(widget(el, 5), 'Tab', { shiftKey: true }).defaultPrevented).toBe(false);

                fixture.componentInstance.withActions.set(false);
                flush();
                const tab = key(widget(el, 5), 'Tab');
                expect(tab.defaultPrevented).toBe(false);
                expect(el.contains(document.activeElement)).toBe(true);
            });

            it('never takes Tab while the grid is disabled', async () => {
                const el = await focusWithCard(6);
                fixture.componentInstance.disabled.set(true);
                flush();
                expect(key(widget(el, 6), 'Tab').defaultPrevented).toBe(false);
            });
        });

        it('prints the shortcuts in the current device’s words, only from a focused cell', async () => {
            const el = await renderWithActions();
            hover(el, 0);
            vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
            flush();
            // A mouse hover: the keys would do nothing here, so none are named.
            expect(card()!.querySelector('.hint')).toBeNull();

            widget(el, 0).focus();
            flush();
            const hint = () => card()!.querySelector('.hint')!.textContent!;
            expect(hint()).toContain('story.common.hoverDetail.hint');
            expect(hint()).toContain('"primary":"F"');
            expect(hint()).toContain('"more":"R"');
            expect(hint()).toContain('"action":"Withdraw"');

            TestBed.inject(InputDeviceService).use('gamepad');
            flush();
            expect(hint()).toContain('"primary":"Ⓨ"');
            expect(hint()).toContain('"more":"Ⓧ"');
        });

        /**
         * The acted-on cell can disappear under the card — the last copy
         * withdrawn. The card lets go of it, and focus that was in the card
         * lands on whatever took the cell's place rather than on body.
         */
        it('lets go of a cell that an action removed, and puts focus back in the grid', async () => {
            const el = await renderWithActions();
            widget(el, 0).focus();
            flush();
            key(widget(el, 0), 'r');
            expect(document.activeElement).toBe(cardButtons()[0]);

            // The move takes the anchored cell out of the document.
            const anchor = el.querySelectorAll('[role="gridcell"]')[0];
            const parent = anchor.parentElement!;
            fixture.componentInstance.afterMove = () => anchor.remove();
            cardButtons()[0].click();
            await settleAction();
            expect(cardText()).toBeNull();
            // The cell now at index 0 is the one that slid into its place.
            expect(document.activeElement).toBe(widget(el, 0));
            parent.prepend(anchor);
        });

        it('opens nothing on X for a coarse pointer, and Y still works there', async () => {
            const el = await renderWithActions(false);
            widget(el, 4).focus();
            flush();
            press('pmdHoverDetailActions');
            expect(cardText()).toBeNull();
            expect(document.activeElement).toBe(widget(el, 4));
            press('pmdHoverDetailPrimary');
            await settleAction();
            expect(moves()).toEqual(['one Max Elixir']);
        });

        /**
         * The Kecleon counter's Buy panel already follows the cursor, so a
         * card there would repeat it (owner playtest 2026-11-13). Without
         * the card, F and Y still buy; hover, focus, X and Tab open nothing.
         */
        it('keeps F and Y but opens no card when the preview is off', async () => {
            const el = await renderWithActions();
            fixture.componentInstance.preview.set(false);
            flush();

            hover(el, 1);
            vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
            flush();
            expect(cardText()).toBeNull();

            widget(el, 2).focus();
            flush();
            vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
            flush();
            expect(cardText()).toBeNull();
            press('pmdHoverDetailActions');
            const tab = key(widget(el, 2), 'Tab');
            expect(tab.defaultPrevented).toBe(false);
            expect(cardText()).toBeNull();
            expect(document.activeElement).toBe(widget(el, 2));

            key(widget(el, 2), 'f');
            await settleAction();
            press('pmdHoverDetailPrimary');
            await settleAction();
            expect(moves()).toEqual(['one Blast Seed', 'one Blast Seed']);
        });

        it('puts an open card away when the preview is turned off', async () => {
            const el = await renderWithActions();
            hover(el, 0);
            vi.advanceTimersByTime(BALANCE.hoverDetailOpenDelayMs);
            flush();
            expect(cardText()).not.toBeNull();
            fixture.componentInstance.preview.set(false);
            flush();
            expect(cardText()).toBeNull();
        });

        it('stands down while the grid is disabled (a menu is open over it)', async () => {
            const el = await renderWithActions();
            widget(el, 0).focus();
            fixture.componentInstance.disabled.set(true);
            flush();
            key(widget(el, 0), 'f');
            press('pmdHoverDetailActions');
            await settleAction();
            expect(moves()).toEqual([]);
            expect(cardText()).toBeNull();
        });

        it('never runs a disabled action, from a key or from the card', async () => {
            const el = await renderWithActions();
            fixture.componentInstance.refused.set(true);
            widget(el, 0).focus();
            flush();
            key(widget(el, 0), 'f');
            await settleAction();
            expect(moves()).toEqual([]);

            // X skips the refused button and lands on the one that works.
            key(widget(el, 0), 'r');
            const [one, all] = cardButtons();
            expect(one.disabled).toBe(true);
            expect(document.activeElement).toBe(all);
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
