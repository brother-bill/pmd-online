import { DestroyRef, Directive, ElementRef, inject, output } from '@angular/core';
import type { PageDirection } from '../../../core/services/input/dialog-page-input.service';
import { PageOwnerService } from '../../../core/services/input/page-owner.service';

/**
 * `DIALOG_PAGE_*` (LT/RT, PgUp/PgDn) for a pager that is not a cursor list or
 * an icon grid — the register's roster store, the Market's keyset pages, a
 * dungeon log, Kangaskhan's quantity card. Put it on the pager's own element
 * and handle `pmdPageTurn`.
 *
 * It is a page owner like those two (`PageOwnerService`): it answers while it
 * is the active owner of the pane input is driving — the one holding focus,
 * else the only one there. A pager like these has no cursor to be inside:
 * the player is on a Buy button, a filter, the dialog's Close, and the pager
 * still turns. A panel stacked over it owns the press.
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

    constructor() {
        const unpage = inject(PageOwnerService).register({
            element: inject<ElementRef<HTMLElement>>(ElementRef).nativeElement,
            pageBy: direction => this.pmdPageTurn.emit(direction),
        });
        inject(DestroyRef).onDestroy(unpage);
    }
}
