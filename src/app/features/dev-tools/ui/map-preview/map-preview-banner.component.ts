import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGameButtonDirective, LibGamepadButton, LibGamepadInputDevice, LibGamepadService } from '@singularity/ngx-ui';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { MapPreviewService } from '../../services/map-preview.service';
import { MapBrowserDialogComponent } from '../dialog/map-browser-dialog/map-browser-dialog.component';

/** The pad buttons the banner answers to: the stick clicks, which no town scene uses. */
export const MAP_PREVIEW_PAD_BUTTONS = { browse: LibGamepadButton.L3, back: LibGamepadButton.R3 } as const;

const PAD = { BROWSE: 'mapPreviewBrowse', BACK: 'mapPreviewReturn' } as const;

/**
 * The developer map preview's banner (Dev tools → Maps → Map browser):
 * up for as long as a preview is, saying which map this is and that nothing
 * is saved, with the two ways on — another map, or Return to where the
 * preview started. Screen space, a sibling of the canvas like the rejoin
 * banner. Tab reaches both buttons; on a pad, L3 browses and R3 returns.
 * Magnified as the rejoin banner is: one font size off `--ui-magnification`
 * on the host, `em` for the rest, real px only for the 24px tap floor.
 */
@Component({
    imports: [LibGameButtonDirective],
    selector: 'app-map-preview-banner',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (preview.active()) {
            <div class="banner" role="status" data-testid="map-preview-banner">
                <span class="text">Map preview: {{ preview.entry()?.name ?? '…' }} · nothing here is saved</span>
                <button type="button" libGameBtn variant="secondary" class="action" data-testid="map-preview-browse" (click)="browse()">
                    @if (padHints()) {<span class="glyph" aria-hidden="true">{{ browseGlyph() }}</span>}Maps
                </button>
                <button type="button" libGameBtn variant="secondary" class="action" data-testid="map-preview-return" (click)="back()">
                    @if (padHints()) {<span class="glyph" aria-hidden="true">{{ backGlyph() }}</span>}Return
                </button>
            </div>
        }
    `,
    styles: [
        `
            :host {
                font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
            }

            .banner {
                position: fixed;
                /* Two banner rows below the rejoin banner's (1em). */
                top: 9em;
                left: 50%;
                transform: translateX(-50%);
                z-index: var(--pmd-z-banner);
                display: flex;
                align-items: center;
                gap: 0.85em;
                max-width: min(53em, 92vw);
                padding: 0.65em 1em;
                border: max(1px, 0.08em) solid rgba(255, 255, 255, 0.5);
                border-radius: 0.5em;
                background: var(--hud-panel-bg, rgba(12, 14, 24, 0.92));
                color: #fff;
                font-family: var(--font-family-base);
            }

            .text {
                font-size: 1.15em;
                line-height: 1.3;
                white-space: normal;
            }

            .action {
                flex: 0 0 auto;
                font-size: 1em;
                line-height: 1;
                min-height: 24px;
            }

            .glyph {
                margin-right: 0.35em;
                color: var(--pmd-gold);
            }
        `,
    ],
})
export class MapPreviewBannerComponent {
    protected readonly preview = inject(MapPreviewService);
    private readonly dialogs = inject(DialogService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly gamepad = inject(LibGamepadService);

    protected readonly browseGlyph = computed(() => this.inputDevice.padGlyph(MAP_PREVIEW_PAD_BUTTONS.browse));
    protected readonly backGlyph = computed(() => this.inputDevice.padGlyph(MAP_PREVIEW_PAD_BUTTONS.back));

    constructor() {
        this.gamepad.registerAction(PAD.BROWSE, { gamepad: { buttons: [MAP_PREVIEW_PAD_BUTTONS.browse] } });
        this.gamepad.registerAction(PAD.BACK, { gamepad: { buttons: [MAP_PREVIEW_PAD_BUTTONS.back] } });
        const destroyRef = inject(DestroyRef);
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(destroyRef))
            .subscribe(event => {
                if (event.type !== 'down' || event.device === LibGamepadInputDevice.KEYBOARD) return;
                if (!this.preview.active() || this.dialogs.hasOpenDialogs()) return;
                if (event.action === PAD.BROWSE) this.browse();
                else if (event.action === PAD.BACK) void this.back();
            });
        destroyRef.onDestroy(() => {
            this.gamepad.unregisterAction(PAD.BROWSE);
            this.gamepad.unregisterAction(PAD.BACK);
        });
    }

    protected padHints(): boolean {
        return this.inputDevice.device() === 'gamepad';
    }

    protected browse(): void {
        this.dialogs.open(MapBrowserDialogComponent);
    }

    protected async back(): Promise<void> {
        await this.preview.returnFromPreview();
    }
}
