import { inject } from '@angular/core';
import { LIB_SOUND_FX_PLAYER, type LibSoundFxPlayer } from '@singularity/ngx-ui';
import { SceneService } from '../../core/services/scene/scene.service';

/**
 * Bridges `LibSoundFxService` (used by retro library components) to Phaser's
 * scene-based sound system. The current scene's `sound.play(...)` is invoked
 * if a scene is active; otherwise the call is silently dropped.
 */
export function providePmdSoundFx() {
    return {
        provide: LIB_SOUND_FX_PLAYER,
        useFactory: (): LibSoundFxPlayer => {
            const sceneService = inject(SceneService);
            return (sound, opts) => {
                sceneService.getCurrentScene()?.sound.play(sound, opts);
            };
        },
    };
}
