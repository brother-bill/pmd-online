import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { GAME_CLOCK } from '../../../core/services/clock/game-clock';
import { deviceClockSkew } from '../../../core/services/clock/device-clock-skew';

/**
 * "Your device's clock is 47 min behind", what that changes, and how to fix
 * it (doc 52 §8), when the server has said this device's own clock is off by
 * at least `DAILY.deviceClockSkewNoticeMs`; otherwise nothing at all.
 *
 * Shown in one place only: the save conflict dialog, the last screen where
 * the device's clock still shows (owner, 2026-12-06, #5824). It dates the
 * device save by the time this device stamped on it, moved onto the
 * server's clock (`SyncService.onServerClock`), so the times the player
 * reads there can disagree with the clock on their own screen, and the
 * notice says why. Parties no longer depend on the device's clock at all
 * (#2247: Trystero signals on the server clock), so Play Together and
 * Settings no longer show it.
 *
 * It asks the clock to sync when it renders. A clock already synced asks
 * nothing, and an offline one renders nothing.
 *
 * A note, not a live region: it is true when the screen opens, and it does
 * not change while the player reads it. It reads on its host's surface, a
 * dialog pane, so its lengths are real px.
 */
@Component({
    selector: 'app-device-clock-notice',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (skew(); as off) {
            <p class="device-clock-notice" role="note">
                <span class="what">{{ t(off.direction === 'slow' ? 'device_clock.slow' : 'device_clock.fast', { minutes: off.minutes }) }}</span>
                {{ t('device_clock.conflict') }}
                {{ t('device_clock.fix') }}
            </p>
        }
    `,
    styles: [
        `
            :host {
                display: contents;
            }

            .device-clock-notice {
                /* The host lays it out; display: contents passes this down. */
                margin: var(--device-clock-notice-margin, 0);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.4;
                color: var(--pmd-warn);
            }

            .what {
                font-weight: bold;
            }
        `,
    ],
})
export class DeviceClockNoticeComponent {
    private readonly trans = inject(TranslationService);
    private readonly clock = inject(GAME_CLOCK);

    /** How far off, or null for a clock that is right or not known yet. */
    protected readonly skew = computed(() => deviceClockSkew(this.clock.deviceOffsetMs()));

    constructor() {
        // Resolves `trusted()` and never rejects; the offset is a signal.
        void this.clock.ensureSynced();
    }

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.trans.instant(key, params) as string;
    }
}
