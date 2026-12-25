import { BALANCE } from '../../../../shared/config/balance.config';
import type { BazaarStallPlacement } from './secret-bazaar-builder';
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
    /** The keeper and where he stands: north of the walk from the entrance to the stairs. */
    keeper: BazaarStallPlacement;
    /** Kangaskhan, on a floor with a restock (doc 104 §6); null on every other. */
    restocker: BazaarStallPlacement | null;
}

/** The town's relearner, and Explorers of Sky's (doc 97 §3). */
export const REST_FLOOR_KEEPER = 'Electivire';

/** Who minds storage in town minds it here. */
export const REST_FLOOR_RESTOCKER = 'Kangaskhan';

/** Far enough from Electivire that no tile is beside them both: a step up to one never opens the other. */
const RESTOCKER_GAP = 3;

/** Its own salt, so a rest floor and a detour off one seed never share a stream. */
const REST_FLOOR_ROOM_SALT = 0x4e570f;

/** `restock`: the run refills from storage on this floor (`DungeonRunService.isRestockFloor`). */
export function buildRestFloor(seed: number, restock = false): RestFloor {
    const room = buildSecretRoom(seed, {
        width: BALANCE.pitRest.roomWidth,
        height: BALANCE.pitRest.roomHeight,
        items: 0,
        salt: REST_FLOOR_ROOM_SALT,
    });
    // Two tiles off the walk, as the Secret Bazaar's keepers are: a keeper
    // speaks to whoever stands next to them, and crossing the room to the
    // stairs must not be a conversation.
    const keeper: BazaarStallPlacement = {
        kind: 'tutor',
        species: REST_FLOOR_KEEPER,
        x: Math.floor(room.width / 2),
        y: Math.max(1, room.spawn.y - 2),
    };
    const restocker: BazaarStallPlacement | null = restock
        ? { kind: 'restock', species: REST_FLOOR_RESTOCKER, x: Math.min(keeper.x + RESTOCKER_GAP, room.width - 2), y: keeper.y }
        : null;
    // Nothing is planted here: the free tile is a sealed chamber's.
    return { ...room, treasure: null, keeper, restocker };
}
