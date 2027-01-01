import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    afterRenderEffect,
    inject,
    signal,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { MoveDetailsComponent } from './move-details.component';
import { MOVE_PREVIEW_AVOID, MovePreviewController, moveListOf, placeMovePreview, type PreviewRect } from './move-preview.controller';

/**
 * The move preview card: the move under the pointer, the focus or the last
 * tap (`MovePreviewController`), as `app-move-details` (type, category,
 * power, accuracy, PP, range, targets and the effect text) in a panel that
 * stands beside that move's list (`placeMovePreview`). Any button carrying
 * `appMovePreview` feeds it.
 *
 * A screen mounts ONE, as the last child of the box it may draw over (the
 * Colosseum HUD's whole design-space layer), which must be positioned: the
 * card is placed in that box's own px, read through any transform on it,
 * so it lands beside the move at any UI size. It is kept in the DOM while
 * hidden, so the buttons' `aria-describedby` always resolves.
 *
 * Whatever in that box carries `data-move-preview-avoid` the card keeps clear
 * of: a Confirm it would take the click from, a title it would hide.
 *
 * It holds no control, so the pad's walk and Tab pass over it. The pointer
 * may rest on it (it stays while it does), and a press anywhere but the
 * tapped move or the card lets a tap's card go.
 */
@Component({
    selector: 'app-move-preview',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [MoveDetailsComponent],
    host: {
        class: 'move-preview',
        role: 'tooltip',
        'data-testid': 'move-preview',
        '[attr.hidden]': 'controller.active() ? null : ""',
        '[attr.data-move]': 'controller.move()',
        '(pointerenter)': 'controller.keepHover()',
        '(pointerleave)': 'onPointerLeave($event)',
    },
    template: `<app-move-details [id]="controller.id" [move]="controller.move()" [user]="controller.user()" />`,
    styles: [
        `
            :host {
                position: absolute;
                left: 0;
                top: 0;
                z-index: 20;
                box-sizing: border-box;
                width: 440px;
                padding: 10px 12px;
                pointer-events: auto;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                color: #fff;
                background: rgba(16, 24, 48, 0.98);
                border: 6px solid #f8f8f8;
                border-image: var(--pmd-menu-border);
                border-radius: 8px;
                text-shadow: var(--hud-text-shadow, 1px 1px 0 rgba(0, 0, 0, 0.85));
                -webkit-font-smoothing: none;
            }
            :host([hidden]) {
                display: none;
            }
        `,
    ],
})
export class MovePreviewComponent {
    protected readonly controller = inject(MovePreviewController);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

    /** Bumped by a scroll or a resize while the card is up, so it follows its move. */
    private readonly layout = signal(0);

    constructor() {
        const doc = inject(DOCUMENT);
        const view = doc.defaultView;
        const press = (event: Event) => this.controller.pressed(event.target, this.host);
        const relayout = () => {
            if (this.controller.active()) this.layout.update(n => n + 1);
        };
        // Capture, so a control that stops the press still lets a tap's card go.
        doc.addEventListener('pointerdown', press, true);
        doc.addEventListener('scroll', relayout, { capture: true, passive: true });
        view?.addEventListener('resize', relayout);
        inject(DestroyRef).onDestroy(() => {
            doc.removeEventListener('pointerdown', press, true);
            doc.removeEventListener('scroll', relayout, true);
            view?.removeEventListener('resize', relayout);
        });

        afterRenderEffect({
            earlyRead: () => {
                this.layout();
                const anchor = this.controller.active();
                const box = this.host.offsetParent;
                if (!anchor || !(box instanceof HTMLElement)) return null;
                const boxRect = box.getBoundingClientRect();
                // The box's on-screen size over its own: the overlay's scale.
                const scale = box.offsetWidth > 0 ? boxRect.width / box.offsetWidth : 1;
                const local = (r: DOMRect): PreviewRect => ({
                    left: (r.left - boxRect.left) / scale,
                    top: (r.top - boxRect.top) / scale,
                    width: r.width / scale,
                    height: r.height / scale,
                });
                const avoid = [...box.querySelectorAll(`[${MOVE_PREVIEW_AVOID}]`)]
                    .map(area => area.getBoundingClientRect())
                    // Hidden under another panel: nothing to keep clear of.
                    .filter(area => area.width > 0 && area.height > 0)
                    .map(local);
                return placeMovePreview(
                    local(anchor.element.getBoundingClientRect()),
                    local(moveListOf(anchor.element).getBoundingClientRect()),
                    { width: this.host.offsetWidth, height: this.host.offsetHeight },
                    { width: box.clientWidth, height: box.clientHeight },
                    anchor.sides(),
                    avoid,
                );
            },
            write: placement => {
                const p = placement();
                if (!p) return;
                this.host.style.left = `${Math.round(p.left)}px`;
                this.host.style.top = `${Math.round(p.top)}px`;
                this.host.dataset['side'] = p.side;
            },
        });
    }

    protected onPointerLeave(event: PointerEvent): void {
        if (event.pointerType !== 'touch') this.controller.unhover(event.relatedTarget, this.host);
    }
}
