import type { Injector } from '@angular/core';
import { afterNextRender } from '@angular/core';
import { PMD_SCROLL_REGION_ATTR } from '../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';

/**
 * Put a dialog's scroll back at its top once the new tab is drawn. A tab
 * opened with the old one's scroll kept could show an empty panel: the
 * chef's table's Chefs tab, one line long, after a scroll down its menu.
 */
export function openTabAtTop(dialog: HTMLElement, injector: Injector): void {
    afterNextRender(
        {
            write: () => {
                for (const region of dialog.querySelectorAll(`[${PMD_SCROLL_REGION_ATTR}]`)) region.scrollTop = 0;
            },
        },
        { injector },
    );
}
