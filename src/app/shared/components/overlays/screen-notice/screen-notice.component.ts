import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGameButtonDirective, LibGamepadButton, LibGamepadInputDevice, LibGamepadService } from '@singularity/ngx-ui';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { ScreenNoticeService } from '../../../../core/services/screen-notice/screen-notice.service';
import { BALANCE } from '../../../config/balance.config';
import {
    NO_INSETS,
    SCREEN_NOTICE_AVOID_ATTR,
    placeScreenNotice,
    type NoticeInsets,
    type NoticeRect,
    type ScreenNoticePlacement,
} from '../../../lib/screen-notice/screen-notice-placement';

/** A field Escape belongs to: typed text, or anything editable. */
function isTextField(element: HTMLElement): boolean {
    if (element.isContentEditable) return true;
    if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) return true;
    return element instanceof HTMLInputElement && !['button', 'checkbox', 'radio', 'range', 'submit', 'reset'].includes(element.type);
}

/** The pad action that takes a notice down. */
const PAD_DISMISS = 'pmdScreenNoticeDismiss';

/**
 * START: the game menu's button, where Settings is (which is what the
 * step-down line points at). Every face button, shoulder, trigger and stick
 * click is already a verb in a 3D view (the camp's A, X, Y, L3, R3, the
 * triggers' zoom, LB's emote ring, RB's Quick Chat), so the notice takes the
 * one press that already means "out of the game for a moment": it goes, and
 * the menu opens as ever.
 */
export const SCREEN_NOTICE_PAD_BUTTON = LibGamepadButton.START;

/**
 * The one screen notice (`ScreenNoticeService`), placed clear of everything
 * that wears `data-screen-notice-avoid` (`screen-notice-placement.ts`): the
 * chat, open or resting, and its unread badge; the HUD dock; the touch deck;
 * a 3D view's HUD; the banners. Owner 2026-11-30: Auto's step-down line was
 * drawn under the chat by each 3D view in its own bottom-left corner.
 *
 * - **Where**: re-measured every frame while it is up (the chat opens and
 *   folds, the badge comes and goes, the screen turns), and hidden while a
 *   dialog pane holds the screen, so it never sits over a story box. Its
 *   count stops while hidden. A full view (the pond) is not a pane: the
 *   notice stands over it.
 * - **Said**: a polite status region that is always in the DOM, so it is
 *   announced as the line arrives. The visible line is its twin, hidden from
 *   assistive tech, and the button is described by the region. A standing
 *   notice that is back after a passing one is not said again: the region
 *   stays empty and the visible line is the one to read.
 * - **Gone**: by itself after `BALANCE.screenNotice.showMs` (held while the
 *   pointer or focus is in it, never for one that `stands`); its button (click, tap, Enter, Space);
 *   Escape, heard first on the window (outside a text field), which is
 *   the keyboard's way to it inside a full view's Tab trap; the pad's START (`SCREEN_NOTICE_PAD_BUTTON`),
 *   whose glyph the button shows while a pad is in hand. The button is a
 *   `libGameBtn`, so focus draws the game's ring.
 *
 * Screen space, a canvas sibling (ui-scale.config.ts): ONE font size off
 * `--ui-magnification` on the host, every other length in em, real px for
 * the tap floor and the margins (the placement keeps those, with the
 * safe-area insets). Over the full views (the pond), under the connection
 * notice and every dialog: `--pmd-z-screen-notice`.
 */
@Component({
    selector: 'app-screen-notice',
    standalone: true,
    imports: [LibGameButtonDirective],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '(pointerover)': 'onPointer(true, $event)',
        '(pointerout)': 'onPointer(false, $event)',
        '(focusin)': 'onFocus(true, $event)',
        '(focusout)': 'onFocus(false, $event)',
    },
    template: `
        <p class="sr-only" role="status" [id]="textId">{{ spoken() }}</p>
        <div #insetProbe class="inset-probe" aria-hidden="true"></div>
        @if (visible(); as notice) {
        <div
            #box
            class="screen-notice pmd-hud-panel"
            data-screen-notice
            [class.placed]="placement() !== null"
            [style.left.px]="placement()?.left ?? 0"
            [style.top.px]="placement()?.top ?? 0">
            <p class="text" [id]="lineId" [attr.aria-hidden]="notice.returned ? null : 'true'">{{ notice.text }}</p>
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="dismiss pmd-hud-btn"
                [attr.aria-describedby]="notice.returned ? lineId : textId"
                (click)="dismiss()">
                @if (padGlyph(); as glyph) {<span class="glyph" aria-hidden="true">{{ glyph }}</span>}
                {{ notice.dismissLabel }}
            </button>
        </div>
        }
    `,
    styles: [
        `
            :host {
                font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
            }

            .inset-probe {
                position: fixed;
                top: 0;
                left: 0;
                width: 0;
                height: 0;
                visibility: hidden;
                pointer-events: none;
                padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px)
                    env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px);
            }

            .screen-notice {
                position: fixed;
                z-index: var(--pmd-z-screen-notice);
                box-sizing: border-box;
                display: flex;
                align-items: center;
                gap: 0.6em;
                width: max-content;
                max-width: min(26em, calc(100vw - 24px));
                padding: 0.5em 0.8em;
                line-height: 1.3;
                /* Measured before it is shown: the first frame places it. */
                visibility: hidden;
            }

            .screen-notice.placed {
                visibility: visible;
            }

            .text {
                margin: 0;
                font-size: 0.9em;
            }

            .dismiss {
                flex: none;
                font-size: 0.9em;
                padding: 0.25em 0.7em;
                /* A tap target (WCAG 2.5.8), real px. */
                min-width: 44px;
                min-height: 44px;
            }

            .glyph {
                color: var(--pmd-gold);
            }
        `,
    ],
})
export class ScreenNoticeComponent {
    private readonly notices = inject(ScreenNoticeService);
    private readonly dialogs = inject(DialogService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    private readonly box = viewChild<ElementRef<HTMLElement>>('box');
    private readonly insetProbe = viewChild.required<ElementRef<HTMLElement>>('insetProbe');

    protected readonly textId = 'pmd-screen-notice-text';
    protected readonly lineId = 'pmd-screen-notice-line';
    protected readonly notice = this.notices.current;
    /** What the status region says: a standing notice that is back was said when it first came. */
    protected readonly spoken = computed(() => {
        const notice = this.notice();
        return notice && !notice.returned ? notice.text : '';
    });
    /** The notice, while no dialog pane (a prompt, the story box) holds the screen. */
    protected readonly visible = computed(() => (this.dialogs.hasOpenPanes() ? null : this.notice()));
    /** Where it stands; null until the first frame has measured it. */
    readonly placement = signal<ScreenNoticePlacement | null>(null);
    /** START's glyph on the button while a pad is in hand. */
    protected readonly padGlyph = computed(() =>
        this.inputDevice.device() === 'gamepad' ? this.inputDevice.padGlyph(SCREEN_NOTICE_PAD_BUTTON) : null,
    );

    private frame: number | null = null;

    constructor() {
        const destroyRef = inject(DestroyRef);
        effect(() => {
            const open = this.dialogs.hasOpenPanes();
            untracked(() => this.notices.hold('dialog', open));
        });
        // Capture, on the window, so Escape is the notice's before a view's
        // own key listeners (the pond's leave, the camp's) or a full view's
        // dismiss hear it: the top layer goes first.
        const view = inject(DOCUMENT).defaultView;
        const onKeydown = (event: KeyboardEvent) => this.onKeydown(event);
        view?.addEventListener('keydown', onKeydown, true);
        destroyRef.onDestroy(() => view?.removeEventListener('keydown', onKeydown, true));
        effect(() => {
            const up = this.visible() !== null;
            untracked(() => {
                if (up) this.startPlacing();
                else this.stopPlacing();
            });
        });
        effect(() => {
            const up = this.notice() !== null;
            untracked(() => {
                if (up) this.gamepad.registerAction(PAD_DISMISS, { gamepad: { buttons: [SCREEN_NOTICE_PAD_BUTTON] } });
                else this.gamepad.unregisterAction(PAD_DISMISS);
            });
        });
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(destroyRef))
            .subscribe(event => {
                if (event.type !== 'down' || event.action !== PAD_DISMISS || event.device === LibGamepadInputDevice.KEYBOARD) return;
                if (this.visible() !== null) this.dismiss();
            });
        destroyRef.onDestroy(() => {
            this.stopPlacing();
            this.gamepad.unregisterAction(PAD_DISMISS);
        });
    }

    protected dismiss(): void {
        this.notices.dismiss();
    }

    /**
     * Measures the notice and everything it avoids, and stands it clear of
     * them. Every frame while it is up; public for the specs.
     */
    place(): void {
        const box = this.box()?.nativeElement;
        if (!box) return;
        const doc = box.ownerDocument;
        const view = doc.defaultView;
        if (!view) return;
        const obstacles: NoticeRect[] = [];
        for (const element of Array.from(doc.querySelectorAll<HTMLElement>(`[${SCREEN_NOTICE_AVOID_ATTR}]`))) {
            if (this.host.nativeElement.contains(element)) continue;
            const rect = element.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) continue;
            obstacles.push({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
        }
        const next = placeScreenNotice({
            viewport: { width: view.innerWidth, height: view.innerHeight },
            insets: this.readInsets(),
            margin: BALANCE.screenNotice.marginPx,
            size: { width: box.offsetWidth, height: box.offsetHeight },
            obstacles,
        });
        const had = this.placement();
        if (!had || had.left !== next.left || had.top !== next.top || had.clear !== next.clear) this.placement.set(next);
    }

    private readInsets(): NoticeInsets {
        const probe = this.insetProbe().nativeElement;
        const view = probe.ownerDocument.defaultView;
        if (!view) return NO_INSETS;
        const style = view.getComputedStyle(probe);
        const px = (value: string) => Number.parseFloat(value) || 0;
        return {
            top: px(style.paddingTop),
            right: px(style.paddingRight),
            bottom: px(style.paddingBottom),
            left: px(style.paddingLeft),
        };
    }

    private startPlacing(): void {
        if (this.frame !== null) return;
        const tick = () => {
            this.frame = null;
            this.place();
            if (this.visible() !== null) this.frame = requestAnimationFrame(tick);
        };
        this.frame = requestAnimationFrame(tick);
    }

    private stopPlacing(): void {
        if (this.frame !== null) cancelAnimationFrame(this.frame);
        this.frame = null;
        this.placement.set(null);
        this.notices.hold('pointer', false);
        this.notices.hold('focus', false);
    }

    protected onPointer(over: boolean, event: PointerEvent): void {
        const box = this.box()?.nativeElement;
        if (!box) return;
        if (over) {
            if (event.target instanceof Node && box.contains(event.target)) this.notices.hold('pointer', true);
            return;
        }
        const next = event.relatedTarget;
        if (next instanceof Node && box.contains(next)) return;
        this.notices.hold('pointer', false);
    }

    protected onFocus(inside: boolean, event: FocusEvent): void {
        if (inside) {
            this.notices.hold('focus', true);
            return;
        }
        const next = event.relatedTarget;
        if (next instanceof Node && this.host.nativeElement.contains(next)) return;
        this.notices.hold('focus', false);
    }

    /**
     * Escape takes a shown notice down, wherever focus is, except in a text
     * field outside it (the chat composer's Escape is its own). A full view
     * traps Tab inside itself, so this is the keyboard's way to the notice
     * there; elsewhere Tab reaches its button too.
     */
    onKeydown(event: KeyboardEvent): void {
        if (event.key !== 'Escape' || event.repeat || this.visible() === null) return;
        const target = event.target;
        if (target instanceof HTMLElement && !this.host.nativeElement.contains(target) && isTextField(target)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        this.dismiss();
    }
}
