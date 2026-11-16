import { Injectable, computed, inject } from '@angular/core';

import { rhythmLowEffects } from '../lib/rhythm-render';
import { GraphicsSettingsService } from '../../../core/services/graphics/graphics-settings.service';
import { TouchDeviceService } from '../../../core/services/touch-device/touch-device.service';

/**
 * Whether the Stadium plays on its lower-effects path (`rhythmLowEffects`):
 * a phone or tablet, or a device whose video verdict is Low or the software
 * rasteriser. Read by the overlay (no glows), `RhythmService` (the highway's
 * 60 a second cap) and the club (drawn at a fraction of the frame rate while
 * a song runs over it). Live: a verdict changed in Settings → Video, or
 * device emulation toggled, applies on the next frame.
 */
@Injectable({ providedIn: 'root' })
export class RhythmEffectsService {
    private readonly touch = inject(TouchDeviceService);
    private readonly graphics = inject(GraphicsSettingsService);

    readonly low = computed(() =>
        rhythmLowEffects({ touch: this.touch.isTouchDevice(), preset: this.graphics.preset() }),
    );
}
