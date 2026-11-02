import type { PlotFrame } from '../../core/services/home/camp-3d-walk.service';
import type { WalkActorFrame } from '../../core/services/home/walk-frame';
import { HUB_NPC_ANIMATIONS, HUB_PLAYER_ANIMATIONS } from '../../shared/config/sprite-animation-sets';
import { DIRECTION_OFFSETS } from '../../shared/lib/dungeon/grid-util';
import type { Home3dActor } from '../home-3d/home-3d-actors';
import type { CampHeightfield } from './camp-heightfield';

/**
 * A body in the camp, as the scene stands it: the room's actor
 * (`Home3dActor`, so `Home3dActorBillboards` keys and loads it the same
 * way), with its feet on the heightfield. `x`/`y` stay the frame's
 * plot-world px; `anchor` and `feetY` are world units.
 */
export interface Camp3dActor extends Home3dActor {
    /** The ground's height under the feet: `field.heightAt` at the frame's px. */
    readonly feetY: number;
}

/**
 * The leader, the ghosts and the residents of a `PlotFrame`, in world
 * units, without three.js: the leader first (the camera follows it), then
 * the ghosts and the residents in the frame's order. Ids are the room's
 * (`leader`, `peer:<id>`, `roster:<id>`), so a billboard means the same
 * actor in either view.
 */
export function camp3dActors(field: CampHeightfield, frame: PlotFrame | null): Camp3dActor[] {
    if (!frame) return [];
    const map = (actor: WalkActorFrame, id: string, animations: readonly string[]): Camp3dActor => {
        const direction = DIRECTION_OFFSETS[actor.dir];
        const feet = field.toWorld(actor.x, actor.y);
        return {
            ...actor, id, animations,
            anchor: { x: feet.x, z: feet.z },
            feetY: feet.y,
            facing: { x: direction.x, z: direction.y },
            animation: actor.moving ? 'Walk' : 'Idle',
        };
    };
    // One list, filled in place: this runs every drawn frame.
    const actors = [map(frame.leader, 'leader', HUB_PLAYER_ANIMATIONS)];
    for (const actor of frame.ghosts) actors.push(map(actor, `peer:${actor.id}`, HUB_PLAYER_ANIMATIONS));
    for (const actor of frame.residents) actors.push(map(actor, `roster:${actor.id}`, HUB_NPC_ANIMATIONS));
    return actors;
}
