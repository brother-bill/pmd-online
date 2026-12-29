import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    Injector,
    afterNextRender,
    computed,
    effect,
    inject,
    output,
    untracked,
    viewChild,
} from '@angular/core';
import { Directionality } from '@angular/cdk/bidi';
import {
    LibGameActionBarComponent,
    LibGameActionBarItemDirective,
    LibIconComponent,
    type LibGameActionBarRect,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import type { PieceToolbarItemId } from '../../../config/piece-toolbar.config';
import { HomePieceToolbarService, type PieceToolbarAnchor } from '../../../services/home-piece-toolbar.service';

/** Renders a DRAWN bar gets to measure and show itself before a focus request gives up on it. */
const FOCUS_RENDER_TRIES = 6;

/** What a player moves focus to on purpose, as against the page or the room, where focus rests. */
const CONTROL_SELECTOR = 'a[href], button, input, select, textarea, [role="option"], [role="tab"]';

/**
 * Real px between the piece's drawn top and the bar, at every zoom (the bar
 * restates it through the surface's zoom): inside the 8-16 px the piece
 * toolbar is held to, so the bar reads as the piece's.
 */
export const PIECE_TOOLBAR_GAP_PX = 12;

/**
 * The zoom this box is drawn at: its client rect's width over its layout
 * width (the full view's `zoom`), 1 when either is unknown.
 */
export function pieceToolbarZoom(box: { readonly width: number }, layoutWidth: number): number {
    return layoutWidth > 0 && box.width > 0 ? box.width / layoutWidth : 1;
}

/**
 * The piece's client-px box in this box's own CSS px: the offset from its
 * top-left corner, divided by the zoom it is drawn at, so a zoomed surface
 * lands the bar where the view projected the piece.
 */
export function pieceToolbarLocalBox(
    anchor: PieceToolbarAnchor,
    box: { readonly left: number; readonly top: number },
    zoom: number,
): LibGameActionBarRect {
    return {
        left: (anchor.left - box.left) / zoom,
        top: (anchor.top - box.top) / zoom,
        right: (anchor.right - box.left) / zoom,
        bottom: (anchor.bottom - box.top) / zoom,
    };
}

/** Where the bar stands, in this box's px: the piece's box and the gap off it. */
interface PieceToolbarPlacement {
    readonly box: LibGameActionBarRect;
    readonly gap: number;
}

/**
 * The piece toolbar (#4474): `HomePieceToolbarService`'s items as ngx-ui's
 * `lib-game-action-bar`, icon buttons over the piece they act on.
 *
 * - **Where**: right over the piece. A view publishes the piece's box on
 *   screen (client px, every corner projected, each frame the camera
 *   moves), and the bar's own placement (`libGameActionBarPlacement`) centres
 *   on it, `PIECE_TOOLBAR_GAP_PX` real px above its top, flipped below its
 *   base when there is no room, clamped. This element is the bar's offset
 *   parent, so the box it is clamped in is this element's, which its host
 *   lays out over the room less the docked palette
 *   (`Home3dOverlayComponent`). No anchor, no bar.
 * - **Icons** are ngx-ui's `lib-icon` (Material Symbols, the camera
 *   strip's family; `PIECE_TOOLBAR_ITEMS`). Each button is named by its
 *   words (`aria-label`) and shows them as its tooltip, on hover, on focus
 *   and on a long press.
 * - **Size** is the camera strip's (`View3dCameraToolsComponent`): one font
 *   size off `--ui-magnification`, restated through the full view's zoom,
 *   buttons 1.6em and never under 44 REAL px (2.5.8), gold icons 1.2em,
 *   the HUD panel look. The bar hugs its buttons and, wider than its box
 *   (a phone), scrolls like a carousel (the bar's strip).
 * - **Focus**: the service's focus request (an open gesture, a press that
 *   leaves a bar up) focuses the first item once the bar has measured and
 *   shown itself. It waits for the bar however long that takes: the anchor
 *   comes with the view's next drawn frame, and a slow computer renders this
 *   component many times between two of those. It is dropped when the bar is
 *   no longer wanted, or the player has moved focus to another control. When the bar goes with focus inside it (Close, Place,
 *   Escape), `left` asks the host to put focus back on the room.
 * - **Escape** (and the bar's own dismiss) closes the menu over a piece,
 *   or puts the piece in hand back, and is consumed here, so the surface
 *   behind does not close as well.
 *
 * - **The pad** is the docked editor's, never the bar's own (its `gamepad`
 *   stays off): the editor is the one input owner, so this hands the bar's
 *   host API (`step`, `activateFocused`) to `HomePieceToolbarService` while
 *   the bar is drawn, and the editor's left/right, A and B reach it there.
 *   Keyboard arrows inside the bar are the bar's roving focus, which
 *   consumes them, so the editor never moves the cursor on them too.
 *
 * No UI state lives here: every press is `HomePieceToolbarService.run`.
 */
@Component({
    selector: 'app-home-piece-toolbar',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameActionBarComponent, LibGameActionBarItemDirective, LibIconComponent],
    template: `
        @if (at(); as place) {
            <lib-game-action-bar
                class="piece-toolbar pmd-hud-panel"
                [ariaLabel]="name()"
                [anchor]="place.box"
                [gap]="place.gap"
                [prevLabel]="t('scroll_strip.back')"
                [nextLabel]="t('scroll_strip.on')"
                (dismiss)="dismiss()"
                (keydown)="onKeydown($event)"
                (focusin)="hadFocus = true">
                @for (item of toolbar.items(); track item.id) {
                    <button
                        type="button"
                        libGameActionBarItem
                        class="pmd-hud-btn"
                        [label]="t(item.labelKey)"
                        [pressed]="item.pressed ?? null"
                        [attr.aria-disabled]="item.disabled ? 'true' : null"
                        [attr.data-item]="item.id"
                        (click)="run(item.id)">
                        <lib-icon [name]="item.icon" />
                    </button>
                }
            </lib-game-action-bar>
        }
    `,
    styles: [
        `
            /* The camera strip's size and look (view-3d-camera-tools):
               ONE font size, the strip's on screen, and every other length
               em off it; the tap floor is 44 REAL px (2.5.8). The two are
               host tokens, so each mount restates them for its space:
               these defaults are the 3D surface's (the full view's zoom,
               restated through its inverse; a plain 44px inside that zoom
               drew 132px buttons at 2560x1440), and the 2D room's host
               (home-editor, design space) gives its own. The panel look is
               .pmd-hud-panel; its background and radius are restated as
               the bar's own tokens, which the bar's rule reads. */
            :host {
                display: block;
                --piece-toolbar-font: calc(max(var(--pmd-hud-text-floor, 12px), calc(12px * var(--ui-magnification, 3))) * var(--ui-dialog-zoom-inv, 0.3333));
                --piece-toolbar-tap: calc(44px * var(--ui-dialog-zoom-inv, 0.3333));
            }
            .piece-toolbar {
                pointer-events: auto;
                font-size: var(--piece-toolbar-font);
                line-height: 1.25;
                --lib-game-action-bar-bg: linear-gradient(175deg, var(--dhud-panel-top, #18306b) 0%, var(--dhud-panel-bg, #0b1633) 70%);
                --lib-game-action-bar-radius: 0.45em;
                --lib-game-action-bar-padding: 0.3em;
                --lib-game-action-bar-gap: 0.3em;
                --lib-game-action-bar-item-min: var(--piece-toolbar-tap);
                --lib-game-action-bar-item-size: 1.6em;
                --lib-game-action-bar-icon-size: 1.2em;
            }
            .piece-toolbar lib-icon {
                color: var(--pmd-gold, #ffd76a);
            }
        `,
    ],
})
export class HomePieceToolbarComponent {
    protected readonly toolbar = inject(HomePieceToolbarService);
    private readonly crashReports = inject(CrashReportService);
    private readonly trans = inject(TranslationService);
    private readonly host: HTMLElement = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly injector = inject(Injector);
    private readonly dir = inject(Directionality, { optional: true });
    private readonly bar = viewChild(LibGameActionBarComponent);

    /** Focus has been inside the bar since it last went: when it goes, focus goes back to the room. */
    protected hadFocus = false;
    private focusPending = false;
    /** What held focus as the bar was asked to take it. */
    private focusedAtRequest: Element | null = null;
    /** A bar is drawn (`at`, without where: it moves with the camera). */
    private readonly drawn = computed(() => this.at() !== null);

    /** The room has to take focus back: the bar went while it held it. */
    readonly left = output<void>();

    /** The piece's box and the gap, in this box's own px; null with no bar or no anchor (nothing drawn). */
    protected readonly at = computed<PieceToolbarPlacement | null>(() => {
        const anchor = this.toolbar.anchor();
        if (!anchor || this.toolbar.items().length === 0) return null;
        const rect = this.host.getBoundingClientRect();
        const zoom = pieceToolbarZoom(rect, this.host.clientWidth);
        return { box: pieceToolbarLocalBox(anchor, rect, zoom), gap: PIECE_TOOLBAR_GAP_PX / zoom };
    });

    /** "Actions for Table", "Placing Lamp". */
    protected readonly name = computed(() => {
        const name = this.toolbar.name();
        if (!name) return '';
        return this.t(name.key, { item: name.itemKey ? this.t(name.itemKey) : '' });
    });

    constructor() {
        // The drawn bar's host API, for the pad the docked editor reads.
        effect(onCleanup => {
            const bar = this.bar();
            if (!bar) return;
            const detach = this.toolbar.attachHost({
                // Visual left/right: in RTL the next item is to the left.
                step: direction => bar.step(this.dir?.value === 'rtl' ? -direction : direction),
                activate: () => bar.activateFocused(),
            });
            onCleanup(detach);
        });
        let seen = untracked(this.toolbar.focusRequest);
        effect(() => {
            const seq = this.toolbar.focusRequest();
            const wanted = this.toolbar.mode() !== null;
            const drawn = this.drawn();
            if (seq !== seen) {
                seen = seq;
                this.focusPending = true;
                this.focusedAtRequest = this.host.ownerDocument.activeElement;
            }
            if (!wanted) this.focusPending = false;
            // Not drawn yet: the frame that brings the anchor runs this again.
            if (drawn && this.focusPending) untracked(() => this.focusWhenShown(FOCUS_RENDER_TRIES));
        });
        // The bar went: if it held focus, the room takes it back.
        effect(() => {
            if (this.at()) return;
            untracked(() => {
                if (!this.hadFocus) return;
                this.hadFocus = false;
                afterNextRender(() => {
                    const active = this.host.ownerDocument.activeElement;
                    if (!active || active === this.host.ownerDocument.body || !active.isConnected) this.left.emit();
                }, { injector: this.injector });
            });
        });
    }

    protected run(id: PieceToolbarItemId): void {
        this.toolbar.run(id).catch(this.crashReports.reportRejection('home-editor/piece-toolbar'));
    }

    /** Escape or the bar's dismiss: close the menu over a piece, or put the piece in hand back. */
    protected dismiss(): void {
        const mode = this.toolbar.mode();
        if (mode) this.run(mode === 'carrying' ? 'put-back' : 'close');
    }

    /** The bar's Escape is the bar's: the surface behind must not close on it too. */
    protected onKeydown(event: KeyboardEvent): void {
        if (event.key === 'Escape') event.preventDefault();
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /**
     * Focus the first item of the drawn bar once it can take it: an anchored
     * bar stays hidden until it has measured, and a hidden button cannot be
     * focused, so each render tries again, a few at most. A bar that goes
     * meanwhile keeps the request for the next one drawn.
     */
    private focusWhenShown(tries: number): void {
        afterNextRender(() => {
            if (!this.focusPending || !untracked(this.drawn)) return;
            if (this.playerMovedFocus()) {
                this.focusPending = false;
                return;
            }
            const bar = this.bar();
            if (bar?.focusFirst() && this.host.contains(this.host.ownerDocument.activeElement)) {
                this.focusPending = false;
                return;
            }
            if (tries > 1) this.focusWhenShown(tries - 1);
            else this.focusPending = false;
        }, { injector: this.injector });
    }

    /** Focus is on another control than when the bar was asked to take it: the player's choice, which stands. */
    private playerMovedFocus(): boolean {
        const active = this.host.ownerDocument.activeElement;
        return !!active && active !== this.focusedAtRequest && !this.host.contains(active) && active.matches(CONTROL_SELECTOR);
    }
}
