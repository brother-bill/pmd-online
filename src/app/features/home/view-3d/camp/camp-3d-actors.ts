import type { PlotFrame } from '../../services/camp-3d-walk.service';
import { walkActorPose, type WalkActorFrame, type WalkLeaderFrame } from '../../services/walk-frame';
import { CUTSCENE_WALK_ANIMATIONS, HUB_NPC_ANIMATIONS, HUB_PLAYER_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { DIRECTION_OFFSETS } from '../../../../shared/lib/grid/grid-util';
import type { StageSetCinematic } from '../../../../shared/lib/three/stage-set-camera';
import type { Home3dActor } from '../shared/home-3d-actors';
import type { CampHeightfield } from './camp-heightfield';

/**
 * A body in the camp, as the scene stands it: the room's actor
 * (`Home3dActor`, so `PmdActorBillboards` keys and loads it the same
 * way), with its feet on the heightfield. `x`/`y` stay the frame's
 * plot-world px; `anchor` and `feetY` are world units.
 */
export interface Camp3dActor extends Home3dActor {
    /** The ground's height under the feet: `field.toWorld` at the frame's px. */
    readonly feetY: number;
    /** Drawn this frame? False only for a story's cast member faded out or hidden. */
    readonly visible: boolean;
}

/**
 * The leader, the ghosts, the residents and a story's cast of a `PlotFrame`,
 * in world units, without three.js: the leader first (the camera follows
 * it), then the ghosts, the residents and the stage's actors in the frame's
 * order. Ids are the room's (`leader`, `peer:<id>`, `roster:<id>`), so a
 * billboard means the same actor in either view, and a cast member is
 * `stage:<id>` (B3D-12). The scene hands in the ground with
 * its low rocks on it (`campStepField`), so the feet step up on one.
 */
export function camp3dActors(field: CampHeightfield, frame: PlotFrame | null): Camp3dActor[] {
    if (!frame) return [];
    const map = (actor: WalkActorFrame | WalkLeaderFrame, id: string, animations: readonly string[], visible = true): Camp3dActor => {
        const { dir, animation, speed, seated } = walkActorPose(actor);
        const direction = DIRECTION_OFFSETS[dir];
        const feet = field.toWorld(actor.x, actor.y);
        return {
            ...actor, id, animations, visible, dir, animation, speed, seated,
            anchor: { x: feet.x, z: feet.z },
            feetY: feet.y + (actor.lift ?? 0),
            facing: { x: direction.x, z: direction.y },
        };
    };
    // One list, filled in place: this runs every drawn frame.
    const actors = [map(frame.leader, 'leader', HUB_PLAYER_ANIMATIONS)];
    for (const actor of frame.ghosts) actors.push(map(actor, `peer:${actor.id}`, HUB_PLAYER_ANIMATIONS));
    for (const actor of frame.residents) actors.push(map(actor, `roster:${actor.id}`, HUB_NPC_ANIMATIONS));
    // A cast member's sprite fades in 2D; a billboard has no opacity, so it
    // stands while any of the sprite shows and goes once it is gone.
    for (const actor of frame.stageActors) {
        const { id, species, variant, x, y, dir, moving, alpha } = actor;
        actors.push(map({ species, variant, x, y, dir, moving }, `stage:${id}`, CUTSCENE_WALK_ANIMATIONS, alpha > 0));
    }
    return actors;
}

/**
 * Where a story's director has the camera (B3D-12): the centre of Phaser's
 * main camera while it has stopped following the walker
 * (`CutsceneDirector.panTo`), on the ground in world units, shown from
 * `framing` (the view hands in `CAMP_3D.cinematic`: from above, a little
 * out, from the front) rather than the walker's low framing. Null while it
 * follows, or with no frame: the stage-set camera is the player's then.
 */
export function camp3dCinematic(field: CampHeightfield, frame: PlotFrame | null, framing: Omit<StageSetCinematic, 'x' | 'z'>): StageSetCinematic | null {
    if (!frame || frame.camera.following) return null;
    const { x, y } = frame.camera;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const ground = field.toWorld(x, y);
    return { x: ground.x, z: ground.z, ...framing };
}
