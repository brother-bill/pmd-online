import { Directive, ElementRef, inject } from '@angular/core';

/**
 * The last row of a dialog's BODY that is its footer all the same: a form's
 * Save and Cancel, which must stay inside the form, or answers that sit under
 * a table's columns. On a phone's filled screen the frame draws it as it draws
 * a projected `[pmdDialogFooter]` (full width, at the foot of the screen);
 * anywhere else it changes nothing. One per dialog, as the last thing in the
 * body or in the body's last child.
 */
@Directive({
    selector: '[appPmdDialogFootRow]',
    standalone: true,
    host: { class: 'pmd-frame-foot-row' },
})
export class PmdDialogFootRowDirective {
    readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
}
