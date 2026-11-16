import { inject, isDevMode } from '@angular/core';
import { LIB_SOUND_FX_PLAYER, type LibSoundFxPlayer } from '@singularity/ngx-ui';
import { SceneService } from '../../core/services/scene/scene.service';
import { AudioSettingsService } from '../../core/services/audio-settings/audio-settings.service';
import { isKitchenSfxKey } from '../../features/restaurant/config/kitchen-sfx.config';
import { UI_SFX_ASSETS } from '../config/ui-sfx.config';

/**
 * Bridges `LibSoundFxService` (used by retro library components and every
 * Angular dialog) to Phaser's scene-based sound system. The current scene's
 * `sound.play(...)` is invoked if a scene is active; otherwise the call is
 * silently dropped.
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
            const sceneService = inject(SceneService);
            const audioSettings = inject(AudioSettingsService);
            return (sound, opts) => {
                if (audioSettings.sfxGain() <= 0) return;
                if (isDevMode() && !(sound in UI_SFX_ASSETS) && !isKitchenSfxKey(sound)) {
                    console.warn(
                        `[PmdSoundFx] "${sound}" is not in UI_SFX_ASSETS — no scene preloads it`,
                    );
                }
                sceneService.getCurrentScene()?.sound.play(sound, opts);
            };
        },
    };
}
