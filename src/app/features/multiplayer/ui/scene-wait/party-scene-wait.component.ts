import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGameButtonDirective, LibGamepadButton, LibGamepadInputDevice, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { PartySceneWaitService } from '../../services/party-scene-wait.service';

/** The notice's one pad action, namespaced. */
const PAD_LEAVE = 'pmdSceneWaitLeave';

/** Y: the face button the rejoin banner's Try again uses, free while a scene holds input. */
export const SCENE_WAIT_PAD_BUTTON = LibGamepadButton.Y;

/**
 * "Waiting for Ana to finish the scene…" (owner report 2026-11-28).
 *
 * Whatever is waiting on another player in a party scene says so here
 * (`PartySceneWaitService`): a guest who finished the lines first, the host
 * holding the fight for a teammate still reading, a link that dropped
 * mid-scene. Once the wait is past its bound it offers Return to town,
 * a real button (Tab, Enter or Space, a tap), and on a pad Y, shown on the
 * button while a pad is the device in use. Nothing here decides anything:
 * the wait ends when the host's ordered stream says so.
 *
 * Screen space (a sibling of the canvas in `phaser-game.component.html`),
 * magnified the rejoin banner's way: ONE font size off
 * `--ui-magnification` on the host, every other length in `em` off it,
 * real px only for the 24px tap floor, and an explicit unitless
 * line-height. It sits in the top banner row, a row below the rejoin
 * banner, and a status, not an alert: a screen reader hears it without
 * losing its place.
 */
@Component({
    imports: [LibGameButtonDirective],
    selector: 'app-party-scene-wait',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (wait.notice(); as notice) {
        <div class="notice" role="status" data-testid="party-scene-wait" data-screen-notice-avoid>
            <span class="text">{{ message() }}</span>
            @if (notice.canLeave) {
            <button type="button" libGameBtn variant="secondary" class="action" (click)="wait.leaveToTown()">
                @if (padHints()) {<span class="glyph" aria-hidden="true">{{ leaveGlyph() }}</span>}
                {{ t(notice.leaveKey ?? 'story.party.scene-wait.leave') }}
            </button>
            }
        </div>
        }
    `,
    styles: [
        `
            :host {
                font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
            }

            .notice {
                position: fixed;
                /* Under the rejoin banner's row, over the scene's top bar. */
                top: 5em;
                left: 50%;
                transform: translateX(-50%);
                z-index: var(--pmd-z-banner);
                display: flex;
                align-items: center;
                gap: 0.85em;
                max-width: min(46em, 92vw);
                padding: 0.65em 1em;
                /* A color, not --pmd-menu-border (a border-IMAGE value).
                   White at 0.5 over --pmd-panel-bg is 5.2:1 (WCAG 1.4.11). */
                border: max(1px, 0.08em) solid rgba(255, 255, 255, 0.5);
                border-radius: 0.5em;
                background: var(--pmd-panel-bg);
                color: #fff;
                /* UI_FONT_LINE_HEIGHT, spelled out: a styles literal has to be
                   statically analyzable. */
                line-height: 0.625;
            }

            .text {
                font-size: 1.15em;
                white-space: normal;
            }

            .action {
                flex: 0 0 auto;
                font-size: 1em;
                /* A tap target, not only a click one (WCAG 2.5.8). */
                min-height: 24px;
            }

            .glyph {
                margin-right: 0.35em;
                color: var(--pmd-gold);
            }
        `,
    ],
})
export class PartySceneWaitComponent {
    protected readonly wait = inject(PartySceneWaitService);
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly gamepad = inject(LibGamepadService);

    protected readonly leaveGlyph = computed(() => this.inputDevice.padGlyph(SCENE_WAIT_PAD_BUTTON));

    /** The line, with "a teammate" standing in for a name nobody has told us. */
    protected readonly message = computed(() => {
        const notice = this.wait.notice();
        if (!notice) return '';
        const names = notice.names || this.t('story.party.scene-wait.someone');
        return this.t(notice.messageKey, { names });
    });

    constructor() {
        this.gamepad.registerAction(PAD_LEAVE, { gamepad: { buttons: [SCENE_WAIT_PAD_BUTTON] } });
        const destroyRef = inject(DestroyRef);
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(destroyRef))
            .subscribe(event => {
                if (event.type !== 'down' || event.device === LibGamepadInputDevice.KEYBOARD) return;
                if (event.action !== PAD_LEAVE || this.dialogs.hasOpenDialogs()) return;
                this.wait.leaveToTown();
            });
        destroyRef.onDestroy(() => this.gamepad.unregisterAction(PAD_LEAVE));
    }

    /** Pad glyphs on the button, while a pad is what the player is holding. */
    protected padHints(): boolean {
        return this.inputDevice.device() === 'gamepad';
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }
}
