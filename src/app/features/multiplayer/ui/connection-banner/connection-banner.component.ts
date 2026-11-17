import { ChangeDetectionStrategy, Component, DestroyRef, Injector, computed, inject } from '@angular/core';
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
import { InputDeviceService, padGlyph } from '../../../../core/services/input/input-device.service';
import { PartyRejoinService } from '../../services/party-rejoin.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { CONNECTION_STATUS_PAD_BUTTON } from '../../../../shared/config/connection.config';
import { Scenes } from '../../../../shared/enums/scenes';
import { ConnectionStatusDialogComponent } from '../../../../shared/components/dialog/connection-status-dialog/connection-status-dialog.component';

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
 */
@Component({
    selector: 'app-connection-banner',
    standalone: true,
    imports: [LibConnectionHealthBannerComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `<lib-connection-health-banner [statusHint]="hint()" />`,
})
export class ConnectionBannerComponent {
    private readonly gamepad = inject(LibGamepadService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly dialogs = inject(DialogService);
    private readonly scenes = inject(SceneService);
    private readonly injector = inject(Injector);
    private readonly availability = inject(ApiAvailabilityService);
    private readonly health = inject(ConnectionHealthService);

    private readonly state = computed(() => connectionBannerState(this.availability.state(), this.health.state()));

    /** True where Y opens the explanation. */
    readonly padReaches = computed(() => {
        const scene = this.scenes.currentScene()?.scene.key;
        if (this.state() === 'none') return false;
        if (!scene || !PAD_SCENES.has(scene) || this.dialogs.hasOpenDialogs()) return false;
        // Read only in the square, where the game has long since built it:
        // building it from here, at app start, would start its party watch early.
        return scene !== Scenes.HubWorld || !this.injector.get(PartyRejoinService).notifying();
    });

    protected readonly hint = computed(() =>
        this.inputDevice.device() === 'gamepad' && this.padReaches() ? padGlyph(CONNECTION_STATUS_PAD_BUTTON) : null,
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
