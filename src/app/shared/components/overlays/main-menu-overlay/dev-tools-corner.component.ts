import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGameButtonDirective, LibGamepadButton, LibGamepadInputDevice, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DebugToolsService } from '../../../../core/services/debug-tools/debug-tools.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputDeviceService, padGlyph } from '../../../../core/services/input/input-device.service';

const PAD_ACTION = 'pmdMainMenuDevTools';
/** The pad's way to the corner: Select, which the main menu has no other use for. */
export const DEV_TOOLS_PAD_BUTTON = LibGamepadButton.SELECT;

/**
 * The main menu's Dev tools button (owner 2026-11-14), in the top-right
 * corner, only while the developer gate is open
 * (`DebugToolsService.canUseDevTools()`). It opens the same hub as F3.
 *
 * A pointer or a tap presses it, and Tab reaches it like any button. A pad
 * cannot Tab out of the main menu's list, so Select opens the hub from the
 * main menu too, and the button names Select while a pad is in use.
 */
@Component({
    selector: 'app-dev-tools-corner',
    standalone: true,
    imports: [LibGameButtonDirective],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (tools.canUseDevTools()) {
            <button type="button" libGameBtn variant="secondary" class="corner" data-testid="main-menu-dev-tools" (click)="open()">
                {{ label() }}
            </button>
        }
    `,
    styles: [
        `
            /* DESIGN space (inside .overlay-wrapper): 1920x1080 px, font
               sizes times --ui-font-scale. The menu's horizontal inset, plus
               the hardware inset divided back out of the wrapper's scale. */
            .corner {
                position: absolute;
                top: calc(24px + env(safe-area-inset-top, 0px) / var(--ui-scale, 1));
                right: calc(50px + env(safe-area-inset-right, 0px) / var(--ui-scale, 1));
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.2;
                pointer-events: auto;
            }
        `,
    ],
})
export class DevToolsCornerComponent {
    protected readonly tools = inject(DebugToolsService);
    private readonly dialogs = inject(DialogService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly trans = inject(TranslationService);

    protected readonly label = computed(() => {
        const name = this.trans.instant('devTools.open') as string;
        return this.inputDevice.device() === 'gamepad' ? `${name} (${padGlyph(DEV_TOOLS_PAD_BUTTON)})` : name;
    });

    constructor() {
        this.gamepad.registerAction(PAD_ACTION, { gamepad: { buttons: [DEV_TOOLS_PAD_BUTTON] } });
        const destroyRef = inject(DestroyRef);
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(destroyRef))
            .subscribe(event => {
                // On release: a held button auto-repeats `down`.
                if (event.action !== PAD_ACTION || event.type !== 'up') return;
                if (event.device === LibGamepadInputDevice.KEYBOARD) return;
                if (this.dialogs.hasOpenDialogs()) return;
                this.open();
            });
        destroyRef.onDestroy(() => this.gamepad.unregisterAction(PAD_ACTION));
    }

    protected open(): void {
        this.tools.openHub();
    }
}
