import {
    DestroyRef,
    Directive,
    TemplateRef,
    ViewContainerRef,
    effect,
    inject,
    input,
    untracked,
} from '@angular/core';
import { Overlay, type OverlayRef } from '@angular/cdk/overlay';
import { TemplatePortal } from '@angular/cdk/portal';
import { SaveQuestionLayer } from '../../core/services/dialog/save-question-layer';

/**
 * Renders its template IN PLACE, or, while `appPmdBandSheet` is true, out
 * of the design-space overlay into a body-level CDK overlay pane, where the
 * template's own sheet styles can dock it in the band under the canvas.
 *
 * ## Why a portal at all
 *
 * On a portrait phone the canvas is a 16:9 strip (~200px tall at 360 or
 * 390 wide), and `.overlay-wrapper` is both `overflow: hidden` and
 * transformed, so nothing inside it can reach the free screen below the
 * strip: a transformed ancestor is the containing block even for
 * `position: fixed`. The hub's Tab menu and the main menu were drawn inside
 * that strip with 23px rows and ~10px text (hub UI audit 2026-11-06). Moved
 * out to the CDK overlay container, the same template is in SCREEN space and
 * can be laid out against the real viewport.
 *
 * ## What it does not do
 *
 * It is not a dialog: no focus trap, no backdrop, no `role`, nothing for
 * `DialogService.hasOpenDialogs()` to count. Both menus keep their own input
 * model (the Tab menu's cursor is a value, the main menu's lib-game-menu
 * moves real focus) exactly as in place, because the embedded view stays in
 * this directive's view container: its bindings, queries and change
 * detection are the host component's, and only its DOM nodes move. Component
 * styles still apply, since the nodes keep their encapsulation attributes.
 *
 * It never covers a dialog that is already up, the game's or the player's:
 * it opens under it (`SaveQuestionLayer.slipUnderDialogs`), whether the sheet
 * has just opened or a phone was turned under the dialog.
 *
 * Switching (an orientation change while a menu is open) rebuilds the view
 * in the other place, so view state that lives in the DOM (a scroll offset)
 * starts over; state in the component's signals carries across.
 */
@Directive({
    selector: 'ng-template[appPmdBandSheet]',
    standalone: true,
})
export class PmdBandSheetDirective {
    /** True: render into the overlay pane. False: render in place. */
    readonly sheet = input.required<boolean>({ alias: 'appPmdBandSheet' });

    private readonly template = inject(TemplateRef<unknown>);
    private readonly viewContainer = inject(ViewContainerRef);
    private readonly overlay = inject(Overlay);
    private readonly layer = inject(SaveQuestionLayer);
    private overlayRef: OverlayRef | null = null;

    constructor() {
        effect(() => {
            const sheet = this.sheet();
            untracked(() => this.render(sheet));
        });
        inject(DestroyRef).onDestroy(() => this.disposeOverlay());
    }

    private render(sheet: boolean): void {
        this.viewContainer.clear();
        this.disposeOverlay();
        if (!sheet) {
            this.viewContainer.createEmbeddedView(this.template);
            return;
        }
        // No position strategy: the pane is only a host. The template
        // positions itself (`position: fixed` against the viewport, which
        // works here because nothing above the overlay container transforms).
        this.overlayRef = this.overlay.create({ panelClass: 'pmd-band-sheet-pane' });
        this.overlayRef.attach(new TemplatePortal(this.template, this.viewContainer));
        // A dialog that was there first stays over it.
        this.layer.slipUnderDialogs(this.overlayRef);
    }

    private disposeOverlay(): void {
        this.overlayRef?.dispose();
        this.overlayRef = null;
    }
}
