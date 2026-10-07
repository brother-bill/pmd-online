import type { Home3dActorFrame, Home3dRoomFrame } from '../../core/services/home/home-3d-overlay.service';
import { HOME_3D } from '../../shared/config/home-3d.config';
import { HUB_NPC_ANIMATIONS, HUB_PLAYER_ANIMATIONS } from '../../shared/config/sprite-animation-sets';
import { DIRECTION_OFFSETS } from '../../shared/lib/dungeon/grid-util';
import { CELL_PX } from '../../shared/lib/home/furniture-draw';
import type { RoomLayout } from '../../shared/lib/home/placement';
import { gridToWorld } from '../../shared/lib/three/grid-world';

export interface Home3dActor extends Home3dActorFrame {
    readonly id: string;
    readonly animations: typeof HUB_PLAYER_ANIMATIONS;
    readonly anchor: { readonly x: number; readonly z: number };
    readonly facing: { readonly x: number; readonly z: number };
    readonly animation: 'Walk' | 'Idle';
}

/** Room-frame feet in cell-space px → the centred XZ ground, without three.js. */
export function home3dActors(room: Pick<RoomLayout, 'w' | 'h'>, frame: Home3dRoomFrame | null): Home3dActor[] {
    if (!frame) return [];
    const map = (actor: Home3dActorFrame, id: string, animations: typeof HUB_PLAYER_ANIMATIONS): Home3dActor => {
        const direction = DIRECTION_OFFSETS[actor.dir];
        return {
            ...actor, id, animations,
            anchor: gridToWorld({ ...room, cellWorld: HOME_3D.cellWorld }, actor.x / CELL_PX, actor.y / CELL_PX),
            facing: { x: direction.x, z: direction.y },
            animation: actor.moving ? 'Walk' : 'Idle',
        };
    };
    return [
        map(frame.leader, 'leader', HUB_PLAYER_ANIMATIONS),
        ...frame.ghosts.map(actor => map(actor, `peer:${actor.id}`, HUB_PLAYER_ANIMATIONS)),
        ...frame.residents.map(actor => map(actor, `roster:${actor.id}`, HUB_NPC_ANIMATIONS)),
    ];
}
