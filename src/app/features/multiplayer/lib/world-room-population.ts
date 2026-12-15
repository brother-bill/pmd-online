import { WORLD_PUBLIC_ROOMS, type WorldRoomKey, type WorldRosterEntry } from '@singularity/pmd-contracts';

/** How many players stand in each public room of a world (doc 50 §15, #6462). */
export type WorldRoomCounts = Readonly<Record<WorldRoomKey, number>>;

/**
 * Each public room's population, from the world roster (§13 `roster`): a
 * count for every key in `WORLD_PUBLIC_ROOMS`, 0 included, so a reader never
 * has to tell "empty" from "unknown". An entry in no room (`room: null`: away
 * in a dungeon, on a plot, in the Guild Hall) counts nowhere.
 *
 * Every entry counts, ourselves and anyone we muted included: this is how
 * many are in the room, not how many we can see there. The town menu's
 * Travel page shows it as "N here" on each stop that is a room.
 */
export function worldRoomCounts(roster: readonly Pick<WorldRosterEntry, 'room'>[]): WorldRoomCounts {
    const counts = Object.fromEntries(WORLD_PUBLIC_ROOMS.map(room => [room, 0])) as Record<WorldRoomKey, number>;
    for (const entry of roster) {
        if (entry.room !== null && entry.room in counts) counts[entry.room] += 1;
    }
    return counts;
}
