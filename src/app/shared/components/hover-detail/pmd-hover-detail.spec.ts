import { ApplicationRef, Component, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BALANCE } from '../../config/balance.config';
import { FakeMediaMatcher } from '../../../../testing/fake-media-matcher';
import { PmdHoverDetailDirective } from './pmd-hover-detail.directive';
import { FINE_POINTER_QUERY } from './pmd-pointer-media.service';

const CELLS = [
    { title: 'Oran Berry', subtitle: '×12', body: 'Restores 100 HP.' },
    { title: 'Reviver Seed', subtitle: '×2', body: 'Revives the holder once.' },
];

/**
 * The markup contract, minus everything a real dialog adds: a grid of cells
 * whose consumer moves a cursor on hover and on focus, exactly as the storage
 * and shop grids do.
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
            @for (cell of cells; track cell.title; let i = $index) {
            <li role="row">
                <span role="gridcell">
                    <button
                        type="button"
                        (pointerenter)="cursor.set(i)"
                        (focus)="cursor.set(i)">
                        {{ cell.title }}
                    </button>
                </span>
            </li>
            }
        </ul>
    `,
})
class HoverHostComponent {
    readonly cells = CELLS;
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
     * arrive on the card. It crosses an 8px gap to get there, so leaving the
     * grid starts a grace rather than closing outright.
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

        card()!.dispatchEvent(new Event('pointerleave'));
        flush();
        expect(cardText()).toBeNull();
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
