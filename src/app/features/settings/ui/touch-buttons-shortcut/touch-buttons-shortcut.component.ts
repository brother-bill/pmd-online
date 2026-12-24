import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    effect,
    inject,
    input,
    signal,
    untracked,
    viewChild,
    type ElementRef,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGameButtonDirective, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { UiSettingsService, touchDeckShown } from '../../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { INPUT_ACTIONS, eventToken, unshiftedToken } from '../../../../shared/config/input-bindings.config';
import { readHudObstacles } from '../../../../shared/lib/hud-obstacle/hud-obstacle';
import { acceptsTypedText } from '../../../../shared/lib/input/typed-text';
import { SCREEN_NOTICE_AVOID_ATTR, type NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';
import { placeNearCorner } from './corner-placement';

const ACTION = INPUT_ACTIONS.TOUCH_BUTTONS;

/**
 * The touch buttons' shortcut (player report, owner 2026-12-23):
 * `INPUT_ACTIONS.TOUCH_BUTTONS` (X by default; remappable in Change
 * controls) hides the on-screen controls and shows them again. Mounted once
 * in the game shell, beside the quick mute. Off a touch screen there are no
 * touch buttons, and it does nothing.
 *
 * **A press changes what the player sees**: buttons up, it hides them;
 * buttons down, whoever took them down, it shows them. On Auto the press
 * itself already made the keyboard the last input, so "up" is read from
 * before it (`InputDeviceService.deviceBeforePress`).
 *
 * **Hidden is hidden** (`UiSettingsService.touchButtonsHidden`, remembered
 * on the device), on Auto and on Always: a touch no longer brings them back.
 * A tap offers one small "Show buttons" button instead, so nobody is stuck
 * when the keyboard is unplugged. It puts the buttons back and the setting
 * on Auto. The key puts back whatever the setting was.
 *
 * **The small button** stands near a corner, clear of everything that wears
 * `data-screen-notice-avoid` or `data-hud-obstacle` (the chat, the dock, the
 * menus, the party cards, the minimap; `placeNearCorner`), under every
 * dialog and only while none is open. It only listens to taps, never takes
 * one, so a tap on a menu, the map or the chat does what it always did. It
 * fades `BALANCE.showTouchButtons.showMs` after the last tap, but never
 * while it has focus.
 *
 * Screen space, a canvas sibling (ui-scale.config.ts): one font size off
 * `--ui-magnification` on the host, em for the rest, real px for the tap
 * floor.
 */
@Component({
    selector: 'app-touch-buttons-shortcut',
    standalone: true,
    imports: [LibGameButtonDirective],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '(document:keydown)': 'keydown($event)',
        '(focusin)': 'onFocus(true)',
        '(focusout)': 'onFocus(false)',
    },
    template: `
        <p class="sr-only" role="status" aria-live="polite" data-testid="touch-buttons-status">{{ status() }}</p>
        @if (offered()) {
            <div #insetProbe class="inset-probe" aria-hidden="true"></div>
            <button
                #button
                type="button"
                libGameBtn
                variant="secondary"
                class="show-buttons pmd-hud-btn lib-game-focus-strong"
                data-testid="show-touch-buttons"
                data-screen-notice-avoid
                [class.placed]="spot() !== null"
                [class.fading]="fading()"
                [style.transition-duration.ms]="fadeMs()"
                [style.left.px]="spot()?.left ?? 0"
                [style.top.px]="spot()?.top ?? 0"
                (click)="pressed()">
                {{ t('story.settings.controls.touchButtons.show') }}
            </button>
        }
    `,
    styles: [
        `
            :host {
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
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

            .show-buttons {
                position: fixed;
                z-index: var(--pmd-z-touch-deck);
                width: max-content;
                max-width: calc(100vw - 24px);
                padding: 0.3em 0.9em;
                /* A finger's target, real px. */
                min-width: 44px;
                min-height: 44px;
                transition-property: opacity;
                transition-timing-function: ease-out;
                /* Measured before it is shown: the next frame places it. */
                visibility: hidden;
            }

            .show-buttons.placed {
                visibility: visible;
            }

            .show-buttons.fading {
                opacity: 0;
            }
        `,
    ],
})
export class TouchButtonsShortcutComponent {
    /** A full view covers the screen (the pond, the home editor in 3D): it has no touch buttons to show. */
    readonly covered = input(false);

    private readonly settings = inject(UiSettingsService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly touch = inject(TouchDeviceService);
    private readonly dialogs = inject(DialogService);
    private readonly bindings = inject(InputBindingsService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly trans = inject(TranslationService);
    private readonly document = inject(DOCUMENT);

    private readonly button = viewChild<ElementRef<HTMLButtonElement>>('button');
    private readonly insetProbe = viewChild<ElementRef<HTMLElement>>('insetProbe');

    protected readonly fadeMs = computed(() => (this.settings.reduceMotion() ? 0 : BALANCE.showTouchButtons.fadeMs));
    private readonly binding = computed(() => this.bindings.bindings()[ACTION]);

    /** What the status line last said. */
    protected readonly status = signal('');

    /** The buttons are hidden by the shortcut, and nothing covers the game: a tap may offer them. */
    private readonly offerable = computed(
        () =>
            this.touch.isTouchDevice() &&
            this.settings.touchButtonsHidden() &&
            !this.covered() &&
            !this.dialogs.hasOpenPanes(),
    );
    private readonly tapped = signal(false);
    protected readonly offered = computed(() => this.offerable() && this.tapped());
    protected readonly fading = signal(false);
    /** Where the small button stands; null until it has been measured. */
    protected readonly spot = signal<{ readonly left: number; readonly top: number } | null>(null);

    private timer: ReturnType<typeof setTimeout> | null = null;
    private raf: number | null = null;
    private focused = false;
    private held = false;
    /** The last press put the buttons up, and its key may still be down. */
    private keyShowed = false;

    constructor() {
        const destroyRef = inject(DestroyRef);
        const view = this.document.defaultView;
        const onPointer = (event: PointerEvent) => {
            if (event.pointerType === 'touch' || event.pointerType === 'pen') this.onTap();
        };
        // Capture, so a surface that stops the event (the canvas, a menu)
        // still counts as a tap; it only listens.
        view?.addEventListener('pointerdown', onPointer, true);

        effect(() => {
            const offerable = this.offerable();
            untracked(() => {
                if (!offerable) this.withdraw();
            });
        });
        effect(() => {
            const offered = this.offered();
            untracked(() => {
                if (offered) this.startPlacing();
                else this.stopPlacing();
            });
        });
        effect(() => {
            this.gamepad.registerAction(ACTION, { gamepad: { buttons: [...this.binding().buttons] } });
        });
        // A pad button answers as it is let go: its press is what makes the
        // pad the last input, which on Auto would take the buttons straight
        // back down. A release is no input (`observeGamepads`).
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(destroyRef))
            .subscribe(event => {
                if (event.action !== ACTION) return;
                if (event.type !== 'up') {
                    this.held = true;
                    return;
                }
                if (!this.held) return;
                this.held = false;
                if (!acceptsTypedText(this.document.activeElement)) this.toggle();
            });
        destroyRef.onDestroy(() => {
            view?.removeEventListener('pointerdown', onPointer, true);
            this.withdraw();
            this.stopPlacing();
            this.gamepad.unregisterAction(ACTION);
        });
    }

    protected keydown(event: KeyboardEvent): void {
        if (event.isComposing || event.defaultPrevented || acceptsTypedText(event.target)) return;
        const keys = this.binding().keys;
        const bare = unshiftedToken(event);
        if (!keys.includes(eventToken(event)) && !(bare !== null && keys.includes(bare))) return;
        if (!this.touch.isTouchDevice()) return;
        event.preventDefault();
        if (event.repeat) {
            // A key held down is the keyboard in use again, each repeat.
            if (this.keyShowed) this.putUp();
            return;
        }
        this.toggle();
    }

    /** The small button: the touch buttons back, on Auto. */
    protected pressed(): void {
        this.settings.setOnScreenControls('auto');
        this.putUp();
        this.status.set(this.t('story.settings.controls.touchButtons.shown'));
    }

    protected onFocus(inside: boolean): void {
        this.focused = inside;
        if (this.offered()) this.restartCount();
    }

    private toggle(): void {
        if (!this.touch.isTouchDevice()) return;
        const wereUp = touchDeckShown(
            this.settings.onScreenControls(),
            this.inputDevice.deviceBeforePress() === 'touch',
            this.settings.touchButtonsHidden(),
        );
        this.keyShowed = !wereUp;
        this.settings.setTouchButtonsHidden(wereUp);
        if (!wereUp) this.putUp();
        this.status.set(
            this.t(wereUp ? 'story.settings.controls.touchButtons.hidden' : 'story.settings.controls.touchButtons.shown'),
        );
    }

    /** On Auto the buttons are up while touch is the device in use, so asking for them is choosing it. */
    private putUp(): void {
        if (this.settings.onScreenControls() === 'auto') this.inputDevice.use('touch');
    }

    private onTap(): void {
        if (!this.offerable()) return;
        this.tapped.set(true);
        this.restartCount();
    }

    /** In full, from now; not at all while the button has focus. */
    private restartCount(): void {
        this.clearTimer();
        this.fading.set(false);
        if (this.focused) return;
        this.timer = setTimeout(() => {
            this.fading.set(true);
            this.timer = setTimeout(() => this.withdraw(), this.fadeMs());
        }, BALANCE.showTouchButtons.showMs);
    }

    private withdraw(): void {
        this.clearTimer();
        this.focused = false;
        this.fading.set(false);
        this.tapped.set(false);
    }

    private clearTimer(): void {
        if (this.timer !== null) clearTimeout(this.timer);
        this.timer = null;
    }

    private startPlacing(): void {
        if (this.raf !== null) return;
        const tick = () => {
            this.place();
            this.raf = requestAnimationFrame(tick);
        };
        this.raf = requestAnimationFrame(tick);
    }

    private stopPlacing(): void {
        if (this.raf !== null) cancelAnimationFrame(this.raf);
        this.raf = null;
        this.spot.set(null);
    }

    /** Near a corner, clear of the HUD; where it is, for as long as that stays clear. */
    private place(): void {
        const button = this.button()?.nativeElement;
        const probe = this.insetProbe()?.nativeElement;
        const view = this.document.defaultView;
        if (!button || !probe || !view) return;
        const obstacles: NoticeRect[] = readHudObstacles(this.document, button);
        for (const element of Array.from(this.document.querySelectorAll(`[${SCREEN_NOTICE_AVOID_ATTR}]`))) {
            if (element !== button) obstacles.push(element.getBoundingClientRect());
        }
        const inset = view.getComputedStyle(probe);
        const px = (value: string) => Number.parseFloat(value) || 0;
        const had = this.spot();
        const { left, top } = placeNearCorner(
            {
                viewport: { width: view.innerWidth, height: view.innerHeight },
                insets: {
                    top: px(inset.paddingTop),
                    right: px(inset.paddingRight),
                    bottom: px(inset.paddingBottom),
                    left: px(inset.paddingLeft),
                },
                margin: BALANCE.screenNotice.marginPx,
                size: { width: button.offsetWidth, height: button.offsetHeight },
                obstacles,
            },
            had,
        );
        if (had?.left !== left || had.top !== top) this.spot.set({ left, top });
    }

    protected t(key: string): string {
        return this.trans.instant(key) as string;
    }
}
