import type Phaser from 'phaser';
import type { MapPoint } from '../../../../core/scenes/district-kit/district-map';
import type { CutsceneDirector, CutsceneDirectorSfx } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import type { CutsceneStage } from '../../../../shared/lib/cutscene-stage/cutscene-stage';

/**
 * An outdoor map lent to a player's story as its stage (doc 90 §1.4, PS-6):
 * what `DistrictScene.holdForMapStage` hands the pack's map stage
 * (`player-stories/scenes/map-pack-stage.ts`) while the walker is held.
 *
 * The scene builds the director and the cast stage itself, on its own
 * ground and y-sort, and adopts them as its story's (`sceneStage`), so a
 * second renderer that draws the map's story (the camp's 3D view) draws
 * this one too. Nothing here reads or writes a save.
 */
export interface MapStageHold {
    readonly scene: Phaser.Scene;
    /** The map's effects (flashes, emotes, pans, rumbles), on this visit's run. */
    readonly director: CutsceneDirector;
    /** The cast's stage: spots and walks keep to the map's ground (`StageGround`). */
    readonly stage: CutsceneStage;
    /**
     * Every named point the map holds, raw: its Tiled "Stations" points and
     * its stations' live points (the square's only points). A pack may name
     * only the ones `map-stage-anchors.ts` publishes.
     */
    readonly points: ReadonlyMap<string, MapPoint>;
    /** Where a player arrives on the map (the `spawn` anchor). */
    readonly spawn: MapPoint;
    /** False once the visit ended under the stage, or the hold was released. */
    isLive(): boolean;
    /**
     * Give the map back: the cast struck, the walker shown and free, the
     * camera on it again. Once; nothing to do on a visit already gone.
     */
    release(): void;
}

/** A scene that can lend itself as a map stage. `DistrictScene` (the square, the districts, the plot, a friend area) is one. */
export interface MapStageHost {
    /** Hold the walker and lend the map, or null when it cannot now (not active, a scene already playing, no walker). */
    holdForMapStage(sfx?: CutsceneDirectorSfx): MapStageHold | null;
}

/** Duck-typed, so a caller never imports a scene class. */
export function isMapStageHost(scene: unknown): scene is MapStageHost {
    return typeof scene === 'object' && scene !== null && typeof (scene as Partial<MapStageHost>).holdForMapStage === 'function';
}
