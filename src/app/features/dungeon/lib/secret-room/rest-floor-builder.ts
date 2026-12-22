import { BALANCE } from '../../../../shared/config/balance.config';
import type { GridPosition } from '../../../../shared/types/grid';
import { buildSecretRoom, type SecretRoom } from './secret-room-builder';

/**
 * A Pit rest floor (doc 97 §2): one small safe room, the entrance on the west
 * side and the stairs down on the east, with nothing lying in it.
 *
 * It is the treasure room's builder with the items taken out, so it is a
 * `SecretRoom` and the scene treats it as one (no enemies, lit whole, the
 * room camera). What differs is what it IS: a numbered floor of the run, not
 * a detour between two of them, so the run's seed and the floor number alone
 * rebuild it on a reload or for a late teammate.
 */
export interface RestFloor extends SecretRoom {
    /** Where the keeper stands: north of the walk from the entrance to the stairs. */
    keeper: GridPosition;
}

/** Its own salt, so a rest floor and a detour off one seed never share a stream. */
const REST_FLOOR_ROOM_SALT = 0x4e570f;

export function buildRestFloor(seed: number): RestFloor {
    const room = buildSecretRoom(seed, {
        width: BALANCE.pitRest.roomWidth,
        height: BALANCE.pitRest.roomHeight,
        items: 0,
        salt: REST_FLOOR_ROOM_SALT,
    });
    // Two tiles off the walk, as the Secret Bazaar's keepers are: a keeper
    // speaks to whoever stands next to them, and crossing the room to the
    // stairs must not be a conversation.
    const keeper = { x: Math.floor(room.width / 2), y: Math.max(1, room.spawn.y - 2) };
    // Nothing is planted here: the free tile is a sealed chamber's.
    return { ...room, treasure: null, keeper };
}
