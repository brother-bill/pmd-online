import type { Home3dActorFrame, Home3dRoomFrame } from '../../services/home-3d-overlay.service';
import { walkActorPose, type WalkLeaderFrame } from '../../services/walk-frame';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { HUB_NPC_ANIMATIONS, HUB_PLAYER_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { DIRECTION_OFFSETS } from '../../../../shared/lib/grid/grid-util';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import type { RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { gridToWorld } from '../../../../shared/lib/three/grid-world';

export interface Home3dActor extends Home3dActorFrame {
    readonly id: string;
    readonly animations: typeof HUB_PLAYER_ANIMATIONS;
    readonly anchor: { readonly x: number; readonly z: number };
    readonly facing: { readonly x: number; readonly z: number };
    /** The role the billboard plays: the frame's `anim`, else Walk while moving, else Idle (`walkActorPose`). */
    readonly animation: string;
    /** How fast it plays: Walk's run speed for the sprinting leader, else 1 (`walkActorPose`). */
    readonly speed: number;
    /** The leader on a seat: facing down, and drawn over the seat it sits on (`walkActorPose`). */
    readonly seated: boolean;
}

/** Room-frame feet in cell-space px → the centred XZ ground, without three.js. */
export function home3dActors(room: Pick<RoomLayout, 'w' | 'h'>, frame: Home3dRoomFrame | null): Home3dActor[] {
    if (!frame) return [];
    const grid = { w: room.w, h: room.h, cellWorld: HOME_3D.cellWorld };
    const map = (actor: Home3dActorFrame | WalkLeaderFrame, id: string, animations: typeof HUB_PLAYER_ANIMATIONS): Home3dActor => {
        const { dir, animation, speed, seated } = walkActorPose(actor);
        const direction = DIRECTION_OFFSETS[dir];
        return {
            ...actor, id, animations, dir, animation, speed, seated,
            anchor: gridToWorld(grid, actor.x / CELL_PX, actor.y / CELL_PX),
            facing: { x: direction.x, z: direction.y },
        };
    };
    // One list, filled in place: this runs every drawn frame.
    const actors = [map(frame.leader, 'leader', HUB_PLAYER_ANIMATIONS)];
    for (const actor of frame.ghosts) actors.push(map(actor, `peer:${actor.id}`, HUB_PLAYER_ANIMATIONS));
    for (const actor of frame.residents) actors.push(map(actor, `roster:${actor.id}`, HUB_NPC_ANIMATIONS));
    return actors;
}
