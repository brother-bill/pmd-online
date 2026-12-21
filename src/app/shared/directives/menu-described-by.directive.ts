import { Directive, ElementRef, afterRenderEffect, inject, input } from '@angular/core';
import { LibGameMenuComponent } from '@singularity/ngx-ui';

/**
 * Points a `lib-game-menu`'s cursor row at a description with
 * `aria-describedby`, so a screen reader reads the box under the list (the
 * move box, doc 85 §3) with the row it describes: the row under the cursor
 * names the id, every other row names nothing, and a null id clears it.
 *
 * `lib-game-menu` renders its own option buttons and has no input for this
 * yet, so the directive writes the one attribute onto the menu's
 * `.lib-game-menu-item` buttons after each render that moves the cursor or
 * changes the rows. It is a stand-in for that input on the ngx-ui menu and
 * goes when the menu takes one; it adds no element, key or handler.
 *
 * ```html
 * <lib-game-menu [options]="rows()" [appMenuDescribedBy]="boxId" />
 * <app-move-box class="menu-info move-box" [attr.id]="boxId" [move]="move()" />
 * ```
 */
@Directive({
    selector: 'lib-game-menu[appMenuDescribedBy]',
    standalone: true,
})
export class MenuDescribedByDirective {
    /** The described element's id, or null for none. */
    readonly appMenuDescribedBy = input<string | null>(null);

    private readonly menu = inject(LibGameMenuComponent);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    constructor() {
        afterRenderEffect({
            write: () => {
                const id = this.appMenuDescribedBy();
                const active = this.menu.activeIndex();
                this.menu.options();
                const rows = this.host.nativeElement.querySelectorAll<HTMLElement>('.lib-game-menu-item');
                rows.forEach((row, index) => {
                    if (id && index === active) row.setAttribute('aria-describedby', id);
                    else row.removeAttribute('aria-describedby');
                });
            },
        });
    }
}
