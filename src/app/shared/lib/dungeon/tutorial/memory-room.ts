import { buildSecretRoom, type SecretRoom } from '../secret-room/secret-room-builder';
import type { GridPosition } from '../turn-system/entity-types';

export interface MemoryRoom extends SecretRoom {
    childAt: GridPosition;
    approachAt: GridPosition;
}

/** Authored tutorial floor 2: an empty, safe room with a staged child. */
export function buildMemoryRoom(seed: number): MemoryRoom {
    const room = buildSecretRoom(seed, { items: 0, salt: 0x6d656d });
    // Keep the reserved exit coordinate for the run-ending caller, but no
    // usable staircase. Finding the child, rather than walking out, ends it.
    const exit = room.tiles[room.stairs.x][room.stairs.y];
    exit.spawn_or_visibility_flags.f_stairs = false;
    exit.terrain_flags.f_stairs = false;
    const childAt = { x: room.spawn.x + 3, y: room.spawn.y };
    const approachAt = { x: childAt.x - 1, y: childAt.y };
    return { ...room, childAt, approachAt };
}
