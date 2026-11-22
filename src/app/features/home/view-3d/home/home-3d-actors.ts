import type { Home3dActorFrame, Home3dRoomFrame } from '../../services/home-3d-overlay.service';
import { walkActorPose, type WalkLeaderFrame } from '../../services/walk-frame';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { HUB_NPC_ANIMATIONS, HUB_PLAYER_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { DIRECTION_OFFSETS } from '../../../../shared/lib/grid/grid-util';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import type { RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { gridToWorld } from '../../../../shared/lib/three/grid-world';
import type { Home3dShell } from './home-3d-layout';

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

/** How far a drawn body reaches either side of its feet, world units (`PmdBillboard.drawnHalfWidths`). */
export interface Home3dBodyReach {
    readonly left: number;
    readonly right: number;
}

/**
 * The x an actor is DRAWN at in a walled room (owner playtest 2026-11-21:
 * "regardless of pokemon size, always keep them within the walls"): its
 * feet, moved in just far enough that its drawn body (`reach`) stays
 * `HOME_3D.wallClearance` inside the side walls' faces, the full-height
 * left wall and the low right one. The walker's 2D body is 16 px whatever
 * the species, so a wide sprite on the edge column would otherwise stand
 * half inside a wall. A body wider than the room stands in its middle;
 * the view draws none that wide (`home3dRoomBodyWidth`) above 1 px a texel.
 * The yard has no walls, and its actors stand where they are.
 */
export function home3dActorInsideWalls(
    x: number,
    reach: Home3dBodyReach,
    shell: Pick<Home3dShell, 'floor' | 'outdoors'>,
    clearance = HOME_3D.wallClearance,
): number {
    if (shell.outdoors) return x;
    const low = shell.floor.x - shell.floor.w / 2 + clearance + reach.left;
    const high = shell.floor.x + shell.floor.w / 2 - clearance - reach.right;
    if (low > high) return (low + high) / 2;
    return Math.min(high, Math.max(low, x));
}

/**
 * The widest a drawn body may be in a walled room, world units across (its
 * left reach plus its right, `PmdBillboard`'s `maxWidth`): the floor between
 * the side walls' faces, `clearance` inside each. A body that fits this is
 * one `home3dActorInsideWalls` can stand wholly inside the walls; a wider
 * one (a Guzzlord-sized frame in the 8-wide cabin, drawn a whole step bigger
 * than its nominal texel when the integer scale rounds up) is drawn a whole
 * step smaller instead of reaching into both. Null outdoors: no walls.
 */
export function home3dRoomBodyWidth(
    shell: Pick<Home3dShell, 'floor' | 'outdoors'>,
    clearance = HOME_3D.wallClearance,
): number | null {
    return shell.outdoors ? null : Math.max(0, shell.floor.w - 2 * clearance);
}

/** One drawn actor for a probe: its id, where its feet are drawn, and its body's reach (`PmdBillboard.reach`). */
export interface Home3dActorReach {
    readonly id: string;
    readonly x: number;
    readonly z: number;
    readonly left: number;
    readonly right: number;
    readonly depthZ: number;
    readonly upright: boolean;
}
