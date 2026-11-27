import type { Home3dActorFrame, Home3dRoomFrame } from '../../services/home-3d-overlay.service';
import { walkActorPose, type WalkLeaderFrame } from '../../services/walk-frame';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { HUB_NPC_ANIMATIONS, HUB_PLAYER_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { DIRECTION_OFFSETS } from '../../../../shared/lib/grid/grid-util';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import type { RoomLayout } from '../../../../shared/lib/home-layout/placement';
import type { BillboardView, PmdBillboard } from '../../../../shared/lib/three/pmd-billboard';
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
 * left reach plus its right, `drawnHalfWidths`): the floor between the side
 * walls' faces, `clearance` inside each. A body that fits this is one
 * `home3dActorInsideWalls` can stand wholly inside the walls; a wider one
 * (a whole attack frame of the roster's widest sprite in the 8-wide cabin)
 * is drawn a whole step smaller instead (`home3dUpdateWithin`). Null
 * outdoors: no walls.
 */
export function home3dRoomBodyWidth(
    shell: Pick<Home3dShell, 'floor' | 'outdoors'>,
    clearance = HOME_3D.wallClearance,
): number | null {
    return shell.outdoors ? null : Math.max(0, shell.floor.w - 2 * clearance);
}

/**
 * The integer scale (px a texel) a body may be drawn at to be no wider than
 * `maxWidth`, when it is `across` wide at `scale`: `scale` itself when it
 * fits (or with no cap), else the largest whole scale that does, never
 * below 1. Whole steps only, so the art stays square texels (D7).
 */
export function home3dScaleWithin(scale: number, across: number, maxWidth: number | null): number {
    if (maxWidth === null || !(across > maxWidth)) return scale;
    return Math.max(1, Math.min(scale, Math.floor((scale * maxWidth) / across)));
}

/**
 * `PmdBillboard.update`, then, in a walled room, once more at a whole scale
 * smaller when the body came out wider than `maxWidth`
 * (`home3dScaleWithin`): the second draw is handed the texel size at which
 * the billboard's own rounding (`integerTexelScale`) lands exactly on that
 * scale, so the sprite stays pixel-exact and the shared billboard (and the
 * camp's chunk, which carries it) needs nothing new. The light's height on
 * the card is read off the same texel size, so it follows the smaller body.
 * The anchor must already be set where the body is drawn this frame.
 */
export function home3dUpdateWithin(billboard: PmdBillboard, nowMs: number, view: BillboardView, maxWidth: number | null, anchor: { readonly x: number; readonly y: number; readonly z: number }): void {
    billboard.update(nowMs, view);
    if (maxWidth === null) return;
    const scale = billboard.pxPerTexel;
    const reach = billboard.drawnHalfWidths(view.camera);
    const fit = home3dScaleWithin(scale, reach.left + reach.right, maxWidth);
    if (fit === scale) return;
    // The distance the first draw was sized by: the view's steady one where it has one.
    const distance = Math.max(view.scaleDistance ?? view.camera.position.distanceTo(anchor), 1e-3);
    const worldPerScreen = 2 * distance * Math.tan((view.camera.fov * Math.PI) / 360);
    billboard.update(nowMs, { ...view, worldPerTexel: (fit * worldPerScreen) / view.viewportPx.y });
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
