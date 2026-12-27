import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    afterNextRender,
    inject,
    input,
    output,
    viewChild,
} from '@angular/core';
import { CdkTrapFocus } from '@angular/cdk/a11y';

import { DialogService } from '../../../../core/services/dialog/dialog.service';

/**
 * The chrome every full-view surface shares — a game screen that covers the
 * canvas instead of sitting in a dialog (owner playtest 2026-09-27, first for
 * Whiscash Pond, then for the 3D café, which is gone; the home's 3D view
 * wears it now). It is opened through a
 * `FullViewHost` service and mounted by `phaser-game.component.html` —
 * screen space, a sibling of the canvas rather than a CDK pane — and it
 * still does what a pane did for the dialog it replaces:
 *
 * - **Magnification**: the root carries `zoom: var(--ui-magnification)`, so
 *   content authored for a pane (px lengths, `--ui-dialog-zoom-inv` touch
 *   floors) reads exactly as it did there. Content must not use `vw`/`vh` or
 *   `env()`, the two things zoom would scale wrongly.
 * - **"The UI is up"**: `DialogService.holdModal()`, so the walker, the Tab
 *   menu, the chat hotkeys and the emote wheel all stand down.
 * - **The pad**: one `claimInput` for the whole surface — the d-pad walks its
 *   controls, A clicks, B is `dismiss`. `guardConfirm`, because the A that
 *   walked up to the station may still be down when the surface takes focus.
 *   A surface that opens a panel over itself claims again for that panel, so
 *   B reaches the panel first.
 * - **Keyboard**: Escape is `dismiss` too, but only for a key aimed at the
 *   surface (or at nothing) and not already handled — a CDK prompt raised
 *   over it owns its own Escape. Tab is trapped (`cdkTrapFocus`), and focus
 *   returns to wherever it was when the surface goes.
 * - **Screen readers**: the root is a modal `dialog` named by the heading
 *   the content labels it with (`labelledBy`), and described by what
 *   `describedBy` names, if anything.
 *
 * What `dismiss` MEANS is the surface's: the pond shuts an open panel first,
 * then leaves; the home view goes back to the 2D editor.
 */
@Component({
    selector: 'app-full-view',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [CdkTrapFocus],
    host: {
        '(document:keydown)': 'onDocumentKeydown($event)',
    },
    template: `
        <div
            #root
            class="full-view"
            role="dialog"
            aria-modal="true"
            data-lib-focus-target
            [attr.aria-labelledby]="labelledBy()"
            [attr.aria-describedby]="describedBy()"
            [attr.aria-owns]="owns()"
            tabindex="-1"
            cdkTrapFocus>
            <ng-content />
        </div>
    `,
    styles: [
        `
            /* Screen space, over everything the canvas carries (the touch
               deck is 50, the chat 45, the banners 70) and under the CDK
               overlay container (1000), so a prompt the surface raises — the
               pond's make-room panel — still lands on top of it. */
            :host {
                position: fixed;
                inset: 0;
                z-index: var(--pmd-z-full-view);
                display: block;
            }
            /* The pane's zoom (see the component docblock). A percentage
               size is not multiplied by zoom; only lengths are. Relative,
               so a surface can lay panels over its whole box. */
            .full-view {
                position: relative;
                width: 100%;
                height: 100%;
                zoom: var(--ui-magnification, 3);
                display: flex;
                flex-direction: column;
                /* The surface covers the whole screen, notch and home
                   indicator included (owner 2026-11-30, an iPhone 13 Pro on
                   its side: the notch covered Done and the decorate browser),
                   so its content stands inside the safe area. env() is a
                   device length that the zoom multiplies like any other, so
                   it is restated through the zoom's inverse. The background
                   still runs edge to edge. */
                box-sizing: border-box;
                padding: calc(env(safe-area-inset-top, 0px) * var(--ui-dialog-zoom-inv, 1))
                    calc(env(safe-area-inset-right, 0px) * var(--ui-dialog-zoom-inv, 1))
                    calc(env(safe-area-inset-bottom, 0px) * var(--ui-dialog-zoom-inv, 1))
                    calc(env(safe-area-inset-left, 0px) * var(--ui-dialog-zoom-inv, 1));
                background: var(--full-view-bg, #0b1422);
                color: #fff;
                /* The game's font for everything on the surface (owner
                   2026-11-20: the pond's title and buttons drew in the
                   browser's default face). A dialog frame set its own; the
                   chrome around it did not. */
                font-family: var(--font-family-base);
            }
        `,
    ],
})
export class FullViewComponent {
    /** Id of the heading that names the surface. */
    readonly labelledBy = input.required<string>();
    /** Id of what describes it, read as the surface opens (may be `hidden`). */
    readonly describedBy = input<string | null>(null);
    /** Id of a live region outside the surface that must still be heard while it is up, as CDK's announcer is by its dialogs. */
    readonly owns = input<string | null>(null);
    /**
     * The content reads its own keys and pad (`DialogInputClaim.selfDriven`):
     * the dialog bridges' focus walk, A click and B cancel stand down. The
     * home's 3D view, whose docked editor drives a cursor (ticket #1583).
     * Escape still dismisses.
     */
    readonly selfDriven = input(false);
    /** Escape or the pad's B, aimed at the surface. */
    readonly dismiss = output<void>();

    private readonly dialogs = inject(DialogService);
    private readonly root = viewChild.required<ElementRef<HTMLElement>>('root');

    constructor() {
        const doc = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement.ownerDocument;
        const returnFocus = doc.activeElement as HTMLElement | null;
        const releaseModal = this.dialogs.holdModal();
        let releaseClaim = (): void => undefined;

        afterNextRender(() => {
            const root = this.root().nativeElement;
            releaseClaim = this.dialogs.claimInput({
                element: root,
                cancel: () => this.dismiss.emit(),
                guardConfirm: true,
                selfDriven: this.selfDriven(),
            });
            // The surface first, so a reader hears its name; the content
            // moves focus on (the lake's Cast, the home's room) once its
            // chunk has arrived. On a later visit the chunk is already here
            // and the content's hook has run first: its focus stays.
            if (!root.contains(doc.activeElement)) root.focus();
        });

        inject(DestroyRef).onDestroy(() => {
            releaseClaim();
            releaseModal();
            if (returnFocus?.isConnected && returnFocus !== doc.body) returnFocus.focus();
        });
    }

    /** The surface's root: the element the pad claim is scoped to. */
    get element(): HTMLElement {
        return this.root().nativeElement;
    }

    protected onDocumentKeydown(event: KeyboardEvent): void {
        if (event.key !== 'Escape' || event.defaultPrevented || event.repeat) return;
        const root = this.root().nativeElement;
        const doc = root.ownerDocument;
        const target = event.target as Node | null;
        if (target && target !== doc.body && target !== doc.documentElement && !root.contains(target)) return;
        event.preventDefault();
        this.dismiss.emit();
    }
}
