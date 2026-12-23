import { hashString, mulberry32, parseDayKey } from '@singularity/pmd-contracts';

/**
 * Which furnished rooms stand in Sudowoodo's shop on a game day. Everything
 * in them is for sale, and nothing else is (owner 2026-12-22: "still very
 * confusing being able to tell what I can/can't buy"): what stands in the
 * shop can be bought, any other room is only to look at.
 *
 * As the Wares' own daily stock (`pmd-contracts/wares.ts`): rolled from the
 * day key alone, so every player and the server have the same rooms with
 * nothing stored. The rooms are lined up kind by kind and cut into as many
 * parts as the shop has showrooms; each part is shuffled once a cycle and
 * gives a room a day, so a day has rooms of different kinds and a cycle has
 * them all.
 */

/** A furnished room, as far as the day's roll goes. */
export interface WareRoom {
    readonly file: number;
    /** What kind of room it is: living room, kitchen. */
    readonly kind: string;
}

const MS_PER_DAY = 86_400_000;

function dayOf(dayKey: string): number | null {
    const date = parseDayKey(dayKey);
    return date && Math.floor(date.getTime() / MS_PER_DAY);
}

/** The rooms in the one order every machine has them in, cut into `showrooms` parts. By code unit, never by locale. */
function parts(rooms: readonly WareRoom[], showrooms: number): number[][] {
    const files = [...rooms].sort((a, b) => (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : a.file - b.file)).map(({ file }) => file);
    return Array.from({ length: showrooms }, (_, i) => files.slice(Math.floor((i * files.length) / showrooms), Math.floor(((i + 1) * files.length) / showrooms))).filter(part => part.length);
}

/** One room a day of a part that is shuffled anew each cycle. */
function pick(part: readonly number[], index: number, day: number): number {
    const random = mulberry32(hashString(`wares-rooms:${index}:${Math.floor(day / part.length)}`));
    const order = [...part];
    for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
    }
    return order[day % part.length];
}

/** The files of the rooms in the shop on a game day; none on a key that is no day. */
export function roomsToday(rooms: readonly WareRoom[], dayKey: string, showrooms: number): number[] {
    const day = dayOf(dayKey);
    return day === null ? [] : parts(rooms, showrooms).map((part, i) => pick(part, i, day));
}

/** In how many days a room stands in the shop next, 0 for today; null for one that never does. */
export function daysUntilRoom(rooms: readonly WareRoom[], file: number, dayKey: string, showrooms: number): number | null {
    const day = dayOf(dayKey);
    const all = parts(rooms, showrooms);
    const index = all.findIndex(part => part.includes(file));
    if (day === null || index < 0) return null;
    // The end of the next cycle at the latest.
    for (let wait = 0; wait < all[index].length * 2; wait++) if (pick(all[index], index, day + wait) === file) return wait;
    return null;
}
