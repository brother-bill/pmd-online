import { ElementRef, Injector, afterNextRender, inject } from '@angular/core';
import type { WritableSignal } from '@angular/core';

/** What the moves need of the shelf's grid (`PmdIconGridDirective`). */
interface ShelfGrid {
    pointTo(index: number): void;
    restoreCursor(index: number): void;
}

export interface ShelfFocusOptions {
    /** The grid on show; none while the shelf is not drawn. */
    readonly grid: () => ShelfGrid | undefined;
    /** The cursor of that grid: the consumer's, which its pane reads. */
    readonly cursor: () => WritableSignal<number>;
    /**
     * Put focus in the pane, for a pane that does not start on its number,
     * its field or its first move that is not refused.
     */
    readonly enter?: () => void;
}

/** The cursor and focus moves of one `app-pmd-item-shelf`. */
export interface ShelfFocus {
    /** Every way of reaching a tile ends here, so one cursor serves all of them. */
    point(index: number): void;
    /**
     * A tile was pressed (a click, a tap, Enter, Space or the pad's A): point
     * at it, and put focus in the pane, so the next press acts. A pane with
     * nothing to press leaves focus on the tile, and says why.
     */
    open(index: number): void;
    /**
     * Focus back on the cursor's tile, not the page's first (doc 29 §6b):
     * Escape or B from the pane (`(back)`), or a move that emptied it.
     */
    back(): void;
    /** Whether focus is in the pane now. */
    inPane(): boolean;
}

/**
 * The moves between a shelf and its pane, which every dialog on
 * `app-pmd-item-shelf` needs and wrote for itself:
 *
 * ```ts
 * protected readonly shelfFocus = injectShelfFocus({ grid: () => this.grid(), cursor: () => this.cursor });
 * ```
 * ```html
 * <app-pmd-item-shelf … (back)="shelfFocus.back()">
 *   … <button appPmdItemTile (focus)="shelfFocus.point(slot.index)" (click)="shelfFocus.open(slot.index)" …>
 * ```
 *
 * Beside the shelf and not inside it: a dialog moves its cursor while no shelf
 * is drawn (a new tab, a list that was emptied), and sets it and sends focus
 * there in one step, before the shelf could have heard.
 */
export function injectShelfFocus({ grid, cursor, enter }: ShelfFocusOptions): ShelfFocus {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const injector = inject(Injector);
    const enterPane = enter ?? (() => paneStart(host)?.focus());
    const point = (index: number): void => {
        cursor().set(index);
        grid()?.pointTo(index);
    };
    return {
        point,
        open(index) {
            point(index);
            // The READ phase, the last of a render: ngGrid puts focus back on
            // its active cell in an afterRenderEffect of the same render a
            // press causes, and a hook that ran before it lost the focus to it
            // (a mouse click left focus on the cell, measured in Chromium
            // 2026-11-13).
            afterNextRender({ read: enterPane }, { injector });
        },
        back() {
            const index = cursor()();
            afterNextRender(() => grid()?.restoreCursor(index), { injector });
        },
        inPane() {
            const active = host.ownerDocument.activeElement;
            return !!active && !!host.querySelector('.panel')?.contains(active);
        },
    };
}

/** How many, or a field to fill in; else the first move that is not refused. */
function paneStart(host: HTMLElement): HTMLElement | null {
    const pane = host.querySelector('.panel-actions');
    if (!pane) return null;
    return (
        pane.querySelector<HTMLElement>('[role="spinbutton"]') ??
        pane.querySelector<HTMLElement>('input') ??
        pane.querySelector<HTMLElement>('button.action:not([disabled])')
    );
}
