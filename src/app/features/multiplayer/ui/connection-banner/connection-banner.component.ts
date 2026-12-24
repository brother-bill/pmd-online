import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
    ApiAvailabilityService,
    ConnectionHealthService,
    LibConnectionHealthBannerComponent,
    connectionBannerState,
    LibGamepadInputDevice,
    LibGamepadService,
} from '@singularity/ngx-ui';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { PartyRejoinService } from '../../services/party-rejoin.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { CONNECTION_STATUS_PAD_BUTTON } from '../../../../shared/config/connection.config';
import { Scenes } from '../../../../shared/enums/scenes';
import { ConnectionStatusDialogComponent } from '../../../../shared/components/dialog/connection-status-dialog/connection-status-dialog.component';
import { ServerNoticeService } from '../../services/server-notice.service';

const PAD_ACTION = 'pmdConnectionStatus';

/** Where Y is nobody else's: the front door, and the square while no rejoin banner holds it. */
const PAD_SCENES: ReadonlySet<string> = new Set([Scenes.Title, Scenes.MainMenu, Scenes.HubWorld]);

/**
 * The connection banner (2026-10-28): ngx-ui's `lib-connection-health-banner`
 * (slow: amber, can't reach: red, offline), plus the one thing only the game
 * knows, which pad button may open its status link and when.
 *
 * Keyboard and touch reach the link as they reach any link, and it never
 * takes focus. A pad cannot Tab, so Y opens the same explanation in a game
 * dialog (shown on the link while a pad is in use), but only where Y is
 * free: the title, the main menu, and the square with no dialog up and no
 * party rejoin banner (which takes Y for Try again). In a dungeon Y is the
 * game's.
 *
 * **The game look** (2026-11-23). The lib's default look is
 * `lib-alert-banner`, colored by the `--ui-*` palette that ngx-ui declares
 * only under `html.look-retro.light|dark`, and this page never gets that
 * class (styles.scss says so for `--pmd-button-text`). So the banner drew
 * with no background, black text in the browser's default serif and a 1px
 * currentColor box, in every scene: the operator saw it over the 3D camp
 * after six minutes with no API. `look="game"` is `lib-game-notice`, which
 * states its own panel, text color and font; the tokens below give it the
 * dungeon HUD's panel family. It can be dismissed, and comes back when the
 * state changes.
 *
 * **Placement.** A canvas sibling (ui-scale.config.ts): ONE font size,
 * magnified off `--ui-magnification`, and every length in `em` off it, so it
 * keeps pace with the camera bar and the HUD, which scale the same way.
 *
 * - Pointer screens: top center, under the top HUD row (the 3D camera bar's
 *   bottom is 2.95em down, the dungeon's floor pill 2.2em), and at most 30em
 *   wide, which keeps it between the dungeon's status panel and its map
 *   (measured at 1920x1080 and 1280x720, 2026-11-23).
 * - Touch screens: the band the touch deck leaves free and publishes for the
 *   story box (`--pmd-story-inset-*`, touch-deck-band.ts). Sideways, the top
 *   of the middle column, under the chat dock and clear of L, R, the stick
 *   and the diamond; upright, the bottom of the band under the canvas, above
 *   the stick and the face buttons. With no deck on screen (the title) the
 *   insets are unset and it falls back to the top center.
 * - Beside the planned restart notice (`ServerNoticeBannerComponent`), which
 *   takes the same place: this one moves clear of it by the height it
 *   publishes (`--pmd-server-notice-offset`), and once the restart has
 *   begun the red "can't reach our servers" is not shown at all. The
 *   servers are down because the notice said they would be, and its line
 *   already says so. Offline and slow still show: those are not the
 *   restart's to explain.
 * - A screen notice stands clear of it (`data-screen-notice-avoid`, on the
 *   lib's element, which is the positioned box): the warnings about a server
 *   that does not answer come while this is up, and upright it covered them.
 * - Stacking: `--pmd-z-connection`, over every scene and full view, under
 *   the dev tools and CDK's dialogs. The lib's own default is over
 *   everything, which put the notice over a modal's buttons (the parked
 *   expedition's Resume and Abandon on an 844x390 phone).
 */
@Component({
    selector: 'app-connection-banner',
    standalone: true,
    imports: [LibConnectionHealthBannerComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[class.touch]': 'touch.isTouchDevice()',
        '[class.portrait]': 'touch.isPortraitTouch()',
        '[style.--pmd-server-notice-offset]': 'serverNoticeOffset()',
    },
    // data-nosnippet: a render that catches the banner ("can't reach our
    // servers") never quotes it as the site's search snippet. Google honors
    // the attribute on a div, not on a custom element, hence the wrapper,
    // which display: contents keeps out of the layout.
    template: `@if (!yieldsToServerNotice()) {<div class="nosnippet" data-nosnippet><lib-connection-health-banner
        data-screen-notice-avoid
        look="game"
        dismissible
        dismissLabel="connection_health.dismiss"
        [statusHint]="hint()" /></div>}`,
    styles: [
        `
            .nosnippet {
                display: contents;
            }

            :host {
                font-size: max(var(--pmd-hud-text-floor, 12px), calc(12px * var(--ui-magnification, 3)));

                /* The dungeon HUD's panel family (styles.scss, .pmd-hud-panel). */
                --lib-game-notice-bg: linear-gradient(175deg, var(--dhud-panel-top, #18306b) 0%, var(--dhud-panel-bg, #0b1633) 70%);
                --lib-game-notice-border: 1px solid var(--dhud-frame-soft, rgba(140, 176, 255, 0.45));
                --lib-game-notice-color: var(--pmd-button-text, #fff);
                --lib-game-notice-font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                --lib-game-notice-accent-info: var(--pmd-info);
                --lib-game-notice-accent-warn: var(--pmd-warn);

                --lib-connection-health-banner-z: var(--pmd-z-connection);
                --lib-connection-health-banner-top: calc(max(env(safe-area-inset-top, 0px), 3.3em) + var(--pmd-server-notice-offset, 0px));
                --lib-connection-health-banner-left: 0.5em;
                --lib-connection-health-banner-right: 0.5em;
                --lib-connection-health-banner-max-width: 30em;
            }

            :host(.touch) {
                --lib-connection-health-banner-top: calc(
                    max(env(safe-area-inset-top, 0px), var(--pmd-story-inset-top, 3.3em)) + var(--pmd-server-notice-offset, 0px)
                );
                --lib-connection-health-banner-left: max(0.5em, var(--pmd-story-inset-left, 0px));
                --lib-connection-health-banner-right: max(0.5em, var(--pmd-story-inset-right, 0px));
            }

            :host(.touch.portrait) {
                --lib-connection-health-banner-top: auto;
                --lib-connection-health-banner-bottom: calc(
                    8px + max(env(safe-area-inset-bottom, 0px), var(--pmd-story-inset-bottom, 0px)) + var(--pmd-server-notice-offset, 0px)
                );
            }
        `,
    ],
})
export class ConnectionBannerComponent {
    private readonly gamepad = inject(LibGamepadService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly dialogs = inject(DialogService);
    private readonly scenes = inject(SceneService);
    private readonly rejoin = inject(PartyRejoinService);
    private readonly availability = inject(ApiAvailabilityService);
    private readonly health = inject(ConnectionHealthService);
    protected readonly touch = inject(TouchDeviceService);
    private readonly serverNotice = inject(ServerNoticeService);

    private readonly state = computed(() => connectionBannerState(this.availability.state(), this.health.state()));
    private readonly banner = viewChild(LibConnectionHealthBannerComponent);

    /** The restart has begun and the servers cannot be reached: the restart notice says why, so this says nothing. */
    protected readonly yieldsToServerNotice = computed(() => this.state() === 'unreachable' && this.serverNotice.started());

    /** How far to stand clear of the restart notice on screen (its height and a small gap), 0px with none. */
    protected readonly serverNoticeOffset = computed(() => {
        const height = this.serverNotice.visible() ? this.serverNotice.bannerHeightPx() : 0;
        return height > 0 ? `calc(${height}px + 0.4em)` : '0px';
    });

    /** True where Y opens the explanation: a notice on screen (not dismissed), and Y free. */
    readonly padReaches = computed(() => {
        const scene = this.scenes.currentScene()?.scene.key;
        if (this.state() === 'none' || !this.banner()?.visible()) return false;
        if (!scene || !PAD_SCENES.has(scene) || this.dialogs.hasOpenDialogs()) return false;
        return scene !== Scenes.HubWorld || !this.rejoin.notifying();
    });

    protected readonly hint = computed(() =>
        this.inputDevice.device() === 'gamepad' && this.padReaches() ? this.inputDevice.padGlyph(CONNECTION_STATUS_PAD_BUTTON) : null,
    );

    constructor() {
        this.gamepad.registerAction(PAD_ACTION, { gamepad: { buttons: [CONNECTION_STATUS_PAD_BUTTON] } });
        const destroyRef = inject(DestroyRef);
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(destroyRef))
            .subscribe(event => {
                // On release: a held button auto-repeats `down`, and every
                // repeat would be another tab.
                if (event.action !== PAD_ACTION || event.type !== 'up') return;
                if (event.device === LibGamepadInputDevice.KEYBOARD) return;
                if (this.padReaches()) this.openExplanation();
            });
        destroyRef.onDestroy(() => this.gamepad.unregisterAction(PAD_ACTION));
    }

    /**
     * The explanation in a dialog, not the status page in a tab: a pad press
     * is no user gesture to the popup blocker, so `window.open` from here
     * would be refused. The dialog carries the page's link for later.
     */
    private openExplanation(): void {
        if (this.state() === 'none') return;
        this.dialogs.open<ConnectionStatusDialogComponent, never, void>(ConnectionStatusDialogComponent);
    }
}
