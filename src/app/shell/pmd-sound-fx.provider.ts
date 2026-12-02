import { inject, isDevMode } from '@angular/core';
import { LIB_SOUND_FX_PLAYER, type LibSoundFxPlayer } from '@singularity/ngx-ui';
import { UiSfxService } from '../core/services/ui-sfx/ui-sfx.service';
import { AudioSettingsService } from '../core/services/audio-settings/audio-settings.service';
import { isKitchenSfxKey } from '../features/restaurant/config/kitchen-sfx.config';
import { UI_SFX_ASSETS } from '../shared/config/ui-sfx.config';

/**
 * Bridges `LibSoundFxService` (used by retro library components and every
 * Angular dialog) to Phaser's scene-based sound system, through
 * `UiSfxService`: the current scene plays the key when it is in the audio
 * cache, a missing UI key is loaded late, and nothing is played otherwise.
 *
 * The playable keys are exactly `UI_SFX_ASSETS`, which the preloader puts in
 * the game-global audio cache — a key loaded by a single scene's `preload()`
 * plays in that scene and throws ("Audio key not found in cache") in every
 * other one, which is how hub dialogue went quiet. The one other set is the
 * café kitchen's (`KITCHEN_SFX`), which only the café plays and whose scene
 * queues them.
 *
 * Volume: the player's master × sfx gain already scales Phaser's global sound
 * manager (phaser-game.component). Zero gain also skips the call outright, so
 * a muted game creates no sound object at all rather than one at volume 0.
 */
export function providePmdSoundFx() {
    return {
        provide: LIB_SOUND_FX_PLAYER,
        useFactory: (): LibSoundFxPlayer => {
            const uiSfx = inject(UiSfxService);
            const audioSettings = inject(AudioSettingsService);
            return (sound, opts) => {
                if (audioSettings.sfxGain() <= 0) return;
                if (isDevMode() && !(sound in UI_SFX_ASSETS) && !isKitchenSfxKey(sound)) {
                    console.warn(
                        `[PmdSoundFx] "${sound}" is not in UI_SFX_ASSETS — no scene preloads it`,
                    );
                }
                uiSfx.play(sound, opts);
            };
        },
    };
}
