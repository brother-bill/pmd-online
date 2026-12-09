import { DestroyRef, Directive, TemplateRef, inject, input } from '@angular/core';

import { HudDockService, type HudDockSide } from './hud-dock.service';

/**
 * Puts the template it sits on into the HUD dock (`app-hud-dock`) for as
 * long as the template's place in its own component exists, so an `@if`
 * around it is how an item comes and goes:
 *
 * ```html
 * @if (insideHouse()) {
 *     <ng-template appHudDockItem [dockOrder]="20">
 *         <button type="button" libGameBtn variant="secondary" (click)="decorate()">…</button>
 *     </ng-template>
 * }
 * ```
 *
 * The template is rendered by the dock but still belongs to the component
 * that declared it: its bindings, its `viewChild` queries and its
 * component styles all stay that component's. It inherits the dock's font
 * (one size off `--ui-magnification`, `font-family: var(--ui-font-family)`),
 * so it authors every length in `em`, and real px only for a 2.5.8 target
 * floor. `dockOrder` is listed in `HudDockService`.
 */
@Directive({
    selector: 'ng-template[appHudDockItem]',
    standalone: true,
})
export class HudDockItemDirective {
    /** Lower is nearer the corner. */
    readonly dockOrder = input(100);
    /** Where it docks: `end` (the bottom-right row, the default), `start` or `float` (`HudDockSide`). */
    readonly dockSide = input<HudDockSide>('end');

    constructor() {
        const remove = inject(HudDockService).register(inject(TemplateRef), this.dockOrder, this.dockSide);
        inject(DestroyRef).onDestroy(remove);
    }
}
