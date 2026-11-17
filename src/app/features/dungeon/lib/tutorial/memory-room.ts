import { buildSecretRoom, type SecretRoom } from '../secret-room/secret-room-builder';
import type { GridPosition } from '../../../../shared/types/grid';

export interface MemoryRoom extends SecretRoom {
    childAt: GridPosition;
    approachAt: GridPosition;
    /** The partner's tile: one behind the leader, who faces the child. */
    partnerAt: GridPosition;
}

/** Authored tutorial floor 2: an empty, safe room with a staged child. */
export function buildMemoryRoom(seed: number): MemoryRoom {
    const room = buildSecretRoom(seed, { items: 0, salt: 0x6d656d });
    // Keep the reserved exit coordinate for the run-ending caller, but no
    // usable staircase. Finding the child, rather than walking out, ends it.
    const exit = room.tiles[room.stairs.x][room.stairs.y];
    exit.spawn_or_visibility_flags.f_stairs = false;
    exit.terrain_flags.f_stairs = false;
    // The builder's entry tile is against the west wall, which leaves no
    // tile behind the leader. Step the leader in one and give the partner
    // the entry tile, so the two never share a column.
    const partnerAt = room.spawn;
    const spawn = { x: partnerAt.x + 1, y: partnerAt.y };
    const childAt = { x: spawn.x + 3, y: spawn.y };
    const approachAt = { x: childAt.x - 1, y: childAt.y };
    return { ...room, spawn, childAt, approachAt, partnerAt };
}
