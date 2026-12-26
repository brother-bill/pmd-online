import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { LibGamepadInputDevice, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { TouchDeviceService } from '../../../../../core/services/touch-device/touch-device.service';

/** What each way of playing lists, in reading order. The words are `packRooms.controls.<device>.<row>`. */
export const ROOM_CONTROLS = {
    keys: ['bring', 'walk', 'use', 'turnPiece', 'raise', 'fine', 'away', 'undo', 'turnView', 'slideView', 'zoom'],
    touch: ['bring', 'choose', 'turnView', 'zoom', 'walk'],
    pad: ['walk', 'turnView', 'zoom', 'reset'],
} as const;

/** The room's controls for the device in hand: what each does, and what to press. */
@Component({
    selector: 'app-room-controls',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <dl class="rows" [attr.data-device]="device()">
            @for (row of rows(); track row) {
                <div class="row">
                    <dt>{{ t(row + '.does') }}</dt>
                    <dd>{{ t(row + '.press') }}</dd>
                </div>
            }
        </dl>
    `,
    styles: [
        `
            :host { display: block; }
            .rows { margin: 0; display: flex; flex-direction: column; gap: 3px; font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.35; }
            .row { display: flex; justify-content: space-between; gap: 8px; }
            dd { margin: 0; text-align: end; color: var(--pmd-gold); }
        `,
    ],
})
export class RoomControlsComponent {
    private readonly translations = inject(TranslationService);
    private readonly pad = inject(LibGamepadService);
    private readonly touch = inject(TouchDeviceService);

    protected readonly device = computed((): keyof typeof ROOM_CONTROLS => {
        if (this.pad.lastDevice() === LibGamepadInputDevice.GAMEPAD) return 'pad';
        return this.touch.isTouchDevice() ? 'touch' : 'keys';
    });
    protected readonly rows = computed(() => ROOM_CONTROLS[this.device()].map(row => `${this.device()}.${row}`));

    protected t(key: string): string {
        return this.translations.instant(`packRooms.controls.${key}`) as string;
    }
}
