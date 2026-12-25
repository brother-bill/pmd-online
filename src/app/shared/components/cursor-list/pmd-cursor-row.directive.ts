import { DestroyRef, Directive, ElementRef, inject, input } from '@angular/core';
import type { PmdCursorRowLike, PmdCursorSlot } from './pmd-cursor-list.directive';
import { PmdCursorListDirective } from './pmd-cursor-list.directive';

/** What a row hands DOM focus to — the row itself, or its first control. */
const FOCUSABLE =
    'button:not([disabled]), [href], input:not([disabled]), ' +
    'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * One row of an `appPmdCursorList`. Goes on the `<li>` and takes the slot:
 * `<li [appPmdCursorRow]="slot">`.
 *
 * It exists to own the two attributes that must never drift from the
 * window — `aria-posinset` and `aria-setsize`, both ABSOLUTE, so a screen
 * reader says "91 of 104" for the ninety-first dungeon rather than "5 of 6"
 * for the fifth rendered row. Both are valid on `listitem` and neither is
 * valid on `button`, which is why they live here and not on the row's
 * control. A consumer cannot forget them because it never writes them.
 *
 * The row also registers itself with the list, which is how a move that
 * shifts the window finds the freshly-rendered node to focus.
 */
@Directive({
    selector: '[appPmdCursorRow]',
    standalone: true,
    exportAs: 'appPmdCursorRow',
    host: {
        '[attr.aria-posinset]': 'slot().index + 1',
        '[attr.aria-setsize]': 'list.total()',
        '[class.pmd-cursor-active]': 'slot().active',
    },
})
export class PmdCursorRowDirective<T> implements PmdCursorRowLike {
    readonly slot = input.required<PmdCursorSlot<T>>({ alias: 'appPmdCursorRow' });

    protected readonly list = inject(PmdCursorListDirective);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    constructor() {
        this.list.registerRow(this);
        inject(DestroyRef).onDestroy(() => this.list.unregisterRow(this));
    }

    index(): number {
        return this.slot().index;
    }

    holdsFocus(): boolean {
        const element = this.host.nativeElement;
        return element.contains(element.ownerDocument.activeElement);
    }

    focus(): void {
        const element = this.host.nativeElement;
        const target = element.matches(FOCUSABLE)
            ? element
            : element.querySelector<HTMLElement>(FOCUSABLE);
        target?.focus();
    }
}
