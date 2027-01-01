import { ElementRef, computed, effect, inject, untracked } from '@angular/core';
import { DialogService } from './dialog.service';

/**
 * A dialog with pages of its own: while `onPage()` is true, one B or Escape
 * calls `back` (one page) instead of closing the dialog. False on the first
 * page, where both close it as they close any dialog. The X and the backdrop
 * close it from every page.
 *
 * Called from the constructor of the dialog's component, or of a component
 * inside it that has the pages. The page's own lists leave both presses to
 * this: a `lib-game-menu` there has `[gamepadEnabled]="false"` and no
 * `(back)`, or one press would be two steps.
 */
export function injectDialogPageBack(onPage: () => boolean, back: () => void): void {
    const dialogs = inject(DialogService);
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    // One claim for as long as there is a page to go back from, however many.
    const paged = computed(onPage);
    effect(onCleanup => {
        if (!paged()) return;
        const element = host.closest<HTMLElement>('cdk-dialog-container') ?? host;
        onCleanup(untracked(() => dialogs.claimInput({ element, cancel: back, escape: true })));
    });
}
