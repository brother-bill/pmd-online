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
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { Directionality } from '@angular/cdk/bidi';
import { LibGameActionBarComponent, LibGameActionBarItemDirective, type LibGameActionBarPoint } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { AssetService } from '../../../../../core/services/asset.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import type { PieceToolbarItemId } from '../../../config/piece-toolbar.config';
import { HomePieceToolbarService, type PieceToolbarAnchor } from '../../../services/home-piece-toolbar.service';

/** Renders a focus request may wait for the bar to measure and show itself. */
const FOCUS_RENDER_TRIES = 6;

/**
 * Client px to the box's own CSS px: the offset from its top-left corner,
 * divided by the zoom it is drawn at (its rect over its layout width), so a
 * zoomed surface lands the bar where the view projected the piece.
 */
export function pieceToolbarLocalPoint(
    anchor: PieceToolbarAnchor,
    box: { readonly left: number; readonly top: number; readonly width: number },
    layoutWidth: number,
): LibGameActionBarPoint {
    const zoom = layoutWidth > 0 && box.width > 0 ? box.width / layoutWidth : 1;
    return { x: (anchor.x - box.left) / zoom, y: (anchor.y - box.top) / zoom };
}

/**
 * The piece toolbar (#4474): `HomePieceToolbarService`'s items as ngx-ui's
 * `lib-game-action-bar`, icon buttons over the piece they act on.
 *
 * - **Where**: above the anchor a view publishes (client px), through the
 *   bar's own placement (`libGameActionBarPlacement`: centred above, flipped
 *   below, clamped). This element is the bar's offset parent, so the box it
 *   is clamped in is this element's, which its host lays out over the room
 *   less the docked palette (`Home3dOverlayComponent`). No anchor, no bar.
 * - **Icons** are `<img>` from `AssetService.getAssetUrl`. An icon that
 *   fails to load shows the item's words instead: never a broken image or
 *   placeholder art. The words are the button's name and tooltip either way.
 * - **Focus**: the service's focus request (an open gesture, a press that
 *   leaves a bar up) focuses the first item once the bar has measured and
 *   shown itself. When the bar goes with focus inside it (Close, Place,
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
    imports: [LibGameActionBarComponent, LibGameActionBarItemDirective],
    template: `
        @if (at(); as point) {
            <lib-game-action-bar
                class="piece-toolbar"
                [ariaLabel]="name()"
                [anchor]="point"
                [prevLabel]="t('scroll_strip.back')"
                [nextLabel]="t('scroll_strip.on')"
                (dismiss)="dismiss()"
                (keydown)="onKeydown($event)"
                (focusin)="hadFocus = true">
                @for (item of toolbar.items(); track item.id) {
                    <button
                        type="button"
                        libGameActionBarItem
                        [class.text-only]="brokenIcons().has(item.iconKey)"
                        [label]="t(item.labelKey)"
                        [pressed]="item.pressed ?? null"
                        [attr.aria-disabled]="item.disabled ? 'true' : null"
                        [attr.data-item]="item.id"
                        (click)="run(item.id)">
                        @if (brokenIcons().has(item.iconKey)) {
                            <span class="words" aria-hidden="true">{{ t(item.labelKey) }}</span>
                        } @else {
                            <img [src]="iconUrl(item.iconKey)" alt="" (error)="iconFailed(item.iconKey)" />
                        }
                    </button>
                }
            </lib-game-action-bar>
        }
    `,
    styles: [
        `
            :host {
                display: block;
            }
            .piece-toolbar {
                pointer-events: auto;
                --lib-game-action-bar-bg: var(--hud-panel-bg, rgba(0, 0, 0, 0.8));
                --lib-game-action-bar-radius: 6px;
            }
            /* An icon that did not load: the item's words, as wide as they
               need, never narrower than the bar's square. */
            .piece-toolbar .lib-game-btn.lib-game-action-bar__item.text-only {
                width: auto;
                min-width: max(44px, var(--lib-game-action-bar-item-size, 44px));
                padding: 0 8px;
            }
            .words {
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.25;
                white-space: nowrap;
            }
        `,
    ],
})
export class HomePieceToolbarComponent {
    protected readonly toolbar = inject(HomePieceToolbarService);
    private readonly assets = inject(AssetService);
    private readonly crashReports = inject(CrashReportService);
    private readonly trans = inject(TranslationService);
    private readonly host: HTMLElement = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly injector = inject(Injector);
    private readonly dir = inject(Directionality, { optional: true });
    private readonly bar = viewChild(LibGameActionBarComponent);

    /** Focus has been inside the bar since it last went: when it goes, focus goes back to the room. */
    protected hadFocus = false;
    private focusPending = false;

    /** The room has to take focus back: the bar went while it held it. */
    readonly left = output<void>();

    /** Icon keys whose image failed: those items show their words. */
    protected readonly brokenIcons = signal<ReadonlySet<string>>(new Set());

    /** The anchor in this box's own px; null with no bar or no anchor (nothing drawn). */
    protected readonly at = computed<LibGameActionBarPoint | null>(() => {
        const anchor = this.toolbar.anchor();
        if (!anchor || this.toolbar.items().length === 0) return null;
        return pieceToolbarLocalPoint(anchor, this.host.getBoundingClientRect(), this.host.clientWidth);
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
            if (seq === seen) return;
            seen = seq;
            this.focusPending = true;
            untracked(() => this.focusWhenShown(FOCUS_RENDER_TRIES));
        });
        // The bar went (or will be drawn nowhere): if it held focus, the room takes it back.
        effect(() => {
            if (this.at()) return;
            untracked(() => {
                this.focusPending = false;
                if (!this.hadFocus) return;
                this.hadFocus = false;
                afterNextRender(() => {
                    const active = this.host.ownerDocument.activeElement;
                    if (!active || active === this.host.ownerDocument.body || !active.isConnected) this.left.emit();
                }, { injector: this.injector });
            });
        });
    }

    protected iconUrl(key: string): string {
        return this.assets.getAssetUrl(key);
    }

    protected iconFailed(key: string): void {
        this.brokenIcons.update(keys => (keys.has(key) ? keys : new Set([...keys, key])));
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
     * Focus the first item once the bar can take it: an anchored bar stays
     * hidden until it has measured, and a hidden button cannot be focused,
     * so each render tries again, a few at most.
     */
    private focusWhenShown(tries: number): void {
        afterNextRender(() => {
            if (!this.focusPending) return;
            const bar = this.bar();
            if (bar?.focusFirst() && this.host.contains(this.host.ownerDocument.activeElement)) {
                this.focusPending = false;
                return;
            }
            if (tries > 1) this.focusWhenShown(tries - 1);
            else this.focusPending = false;
        }, { injector: this.injector });
    }
}
