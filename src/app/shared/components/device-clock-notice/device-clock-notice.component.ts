import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { GAME_CLOCK } from '../../../core/services/clock/game-clock';
import { deviceClockSkew } from '../../../core/services/clock/device-clock-skew';

/**
 * "Your device's clock is 47 min behind", and how to fix it (doc 52 §8),
 * when the server has said this device's own clock is off by at least
 * `DAILY.deviceClockSkewNoticeMs`; otherwise nothing at all.
 *
 * Parties correct for the device's clock while the server answers
 * (`provideNostrClock`), but a clock that is off is still the first
 * thing to fix when one will not connect, and the player is the only one
 * who can fix it. Settings shows it whenever it applies; Play Together
 * while nobody is connected.
 *
 * It asks the clock to sync when it renders: the first sync is otherwise
 * the hub entry's, and Settings opens from the main menu before that. A
 * clock already synced asks nothing, and an offline one renders nothing.
 *
 * A note, not a live region: it is true when the screen opens, and it does
 * not change while the player reads it. It reads on its host's surface:
 * both hosts are dialog panes, so its lengths are real px.
 */
@Component({
    selector: 'app-device-clock-notice',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (skew(); as off) {
            <p class="device-clock-notice" role="note">
                <span class="what">{{ t(off.direction === 'slow' ? 'device_clock.slow' : 'device_clock.fast', { minutes: off.minutes }) }}</span>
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
                margin: 0;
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
