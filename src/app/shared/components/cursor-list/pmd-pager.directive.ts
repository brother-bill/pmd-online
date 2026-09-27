import { DestroyRef, Directive, ElementRef, inject, output } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { DialogPageInputService } from '../../../core/services/input/dialog-page-input.service';
import type { PageDirection } from '../../../core/services/input/dialog-page-input.service';
import { InputBindingsService } from '../../../core/services/input/input-bindings.service';
import { DIALOG_PAGE_ACTIONS, INPUT_ACTIONS } from '../../config/input-bindings.config';
import { acceptsTypedText } from '../../lib/input/typed-text';

/**
 * `DIALOG_PAGE_*` (LT/RT, PgUp/PgDn) for a pager that is not a cursor list or
 * an icon grid — the register's roster store, the Market's keyset pages, a
 * dungeon log. Put it on the pager's own element and handle `pmdPageTurn`.
 *
 * Those two directives page only while focus is inside them, because that is
 * where their cursor is. A pager like these has no cursor to be inside: the
 * player is on a Buy button, a filter, the dialog's Close. So this answers
 * from anywhere in its DIALOG — exactly while `DialogService` says the pad is
 * driving the pane it sits in, so a panel stacked over it owns the press.
 *
 * It also marks the host `data-pmd-page-owner`, which tells the dialog's own
 * scroll paging to stand down in this pane: one pull turns a page, it does
 * not also scroll the body under it. Text fields keep their keys.
 *
 * Render it only while its pages are what is showing (inside the same `@if`
 * as the page counter); a pager that is in the DOM is a pager that pages.
 */
@Directive({
    selector: '[appPmdPager]',
    standalone: true,
    // Static, so AOT can read it: the value of PMD_PAGE_OWNER_ATTR.
    host: { 'data-pmd-page-owner': '' },
})
export class PmdPagerDirective {
    readonly pmdPageTurn = output<PageDirection>();

    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly documentRef = inject(DOCUMENT);
    private readonly dialogs = inject(DialogService);
    private readonly bindings = inject(InputBindingsService);

    constructor() {
        const pad = inject(DialogPageInputService)
            .turns()
            .subscribe(direction => {
                if (this.drives()) this.pmdPageTurn.emit(direction);
            });
        // Capture, as the tab strip's shoulders: a widget that stops
        // propagation must not silently eat the page keys.
        this.documentRef.addEventListener('keydown', this.onKeydown, true);
        inject(DestroyRef).onDestroy(() => {
            pad.unsubscribe();
            this.documentRef.removeEventListener('keydown', this.onKeydown, true);
        });
    }

    private readonly onKeydown = (event: KeyboardEvent): void => {
        if (event.defaultPrevented || event.isComposing) return;
        if (acceptsTypedText(event.target)) return;
        const page = this.bindings.actionFor(event, DIALOG_PAGE_ACTIONS);
        if (!page || !this.drives()) return;
        event.preventDefault();
        this.pmdPageTurn.emit(page === INPUT_ACTIONS.DIALOG_PAGE_NEXT ? 1 : -1);
    };

    private drives(): boolean {
        return this.dialogs.drivesInput(this.host.nativeElement);
    }
}
