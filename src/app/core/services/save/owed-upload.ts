import { hashString } from '@singularity/pmd-contracts';
import type { PmdPendingGrant } from '../database/database.service';

/**
 * Items with no room at home, in a copy of the save that leaves this device
 * (the cloud's, a kept one, a save file). Here they are on the grant ledger,
 * which no copy carries. So the copy counts them in storage's locked bin, the
 * withdraw-only copies a collapse also leaves, and says so with one story flag
 * an item. The device's own rows are never changed.
 *
 * The flag is the proof: a save that has it grew from one that counted the
 * item, whoever stored it last and whether this device heard the answer or
 * not. A restore of it here settles the ledger's row
 * (`PendingGrantStore.settleCounted`). A save without the flag never heard of
 * the item, and the row stays owed.
 *
 * The flag also stands in for the ledger on a device that has none of these
 * rows: the same reward asked for again there is refused (`hadReward`).
 */

/** Not `owed.`, which the café's pay has (`owedPokeFlag`). */
const OWED_PREFIX = 'due.';

/**
 * The flag of a reward this device's ledger has settled: the item is in the
 * copy's bag or storage, or was left behind. Nobody reads it here, where the
 * ledger itself refuses the reward. On another device it is all that does,
 * while whoever asked for it has not written down that it arrived: a rescue
 * thank-you's journal, a mission not yet `claimed`.
 */
const PAID_PREFIX = 'paid.';

/**
 * The flag of a reward somebody asks for on every visit, for good
 * (`GrantRequest.everyVisit`): a prize wall's. By its whole id, one a prize.
 */
const GIVEN_PREFIX = 'given.';

/**
 * How many owed items a copy counts, the oldest first: a full bag (56) and as
 * much as half a bag more. Any past that stay on this device's ledger alone,
 * as all of them did before copies counted any.
 */
export const OWED_COUNTED_MAX = 80;

/**
 * How many flags of earlier items a copy carries on. They are for a device
 * that has not looked at the cloud since it uploaded, so a full bag's worth
 * and a little more, the newest first.
 */
export const OWED_FLAGS_KEPT = 64;

/** How many `paid.` flags a copy has, the newest first. Who asks again does so by the next visit to town. */
export const PAID_FLAGS_KEPT = 32;

/** One owed item as a copy counts it: `qty` is what has not landed, none when a closed tab only left the row open. */
export type OwedCopies = Pick<PmdPendingGrant, 'id' | 'itemId' | 'qty' | 'createdAt'>;

/** One settled row of the ledger. */
export type PaidRow = Pick<PmdPendingGrant, 'id' | 'createdAt' | 'settledAt'>;

const named = (id: string) => `.${hashString(id).toString(36)}`;
const timed = (prefix: string, at: string, id: string) =>
    `${prefix}${Math.max(0, Date.parse(at) || 0).toString(36).padStart(8, '0')}${named(id)}`;

/**
 * The flag of one owed row. By its id and when it was owed, never its
 * quantity: part of it can land later, and the row is the same debt.
 * At most 20 characters.
 */
export function owedFlag({ id, createdAt }: Pick<PmdPendingGrant, 'id' | 'createdAt'>): string {
    return timed(OWED_PREFIX, createdAt, id);
}

/** The flag of one settled row, by when it was settled. */
export function paidFlag({ id, createdAt, settledAt }: PaidRow): string {
    return timed(PAID_PREFIX, settledAt ?? createdAt, id);
}

export function givenFlag(id: string): string {
    return `${GIVEN_PREFIX}${id}`;
}

/**
 * A run's own loot. Its id names the seed and the round, and a seed can be
 * played twice, on two devices that count their rounds apart
 * (`run-loot-round.ts`). Nobody asks for it again by that id: a run still to
 * be settled travels in the copy itself.
 */
const isRunLoot = (id: string) => id.startsWith('loot:');

/** Has the save with these flags had the reward `id` already, on whichever device? */
export function hadReward(flags: Readonly<Record<string, boolean>>, id: string): boolean {
    return !isRunLoot(id) && Object.entries(flags).some(([flag, on]) => on && speaksOf(flag, id));
}

/**
 * A cloud save of this same account was taken, with these flags: did what this
 * settled row speaks for go with the save it replaced? The copy names what it
 * has had (`due.`, `paid.`, `given.`), and a row it does not name would refuse
 * a reward that is then earned again. So this device's ledger is left knowing
 * what a new device would be told, and no more. What is still owed is not
 * settled, and stays owed (`settleCounted`).
 *
 * Kept whatever the flags say, since they never name either: a run's own loot,
 * which goes by its run (`returnOf`), and a trade's rows, because the trade
 * ledger stays on the device too and asks by them whether it has paid.
 */
export function wentWithSave({ id, status }: Pick<PmdPendingGrant, 'id' | 'status'>, flags: Readonly<Record<string, boolean>>): boolean {
    return status === 'settled' && !isRunLoot(id) && !id.startsWith('trade:') && !hadReward(flags, id);
}

/** The flags with nothing said of the reward `id`: the save does not have it after all. */
export function withoutReward(flags: Readonly<Record<string, boolean>>, id: string): Record<string, boolean> {
    return Object.fromEntries(Object.entries(flags).filter(([flag]) => !speaksOf(flag, id)));
}

function speaksOf(flag: string, id: string): boolean {
    return flag === givenFlag(id) || (flag.endsWith(named(id)) && (flag.startsWith(OWED_PREFIX) || flag.startsWith(PAID_PREFIX)));
}

interface StorageCopy {
    itemId: string;
    qty: number;
    lockedQty?: number;
}

/** Storage and the story flags of a copy that counts `owed`, of a ledger that has settled `paid`. */
export function withOwedCounted<T extends StorageCopy>(
    storage: readonly T[],
    flags: Readonly<Record<string, boolean>>,
    owed: readonly OwedCopies[],
    paid: readonly PaidRow[] = [],
): { storage: (T | StorageCopy)[]; storyFlags: Record<string, boolean> } {
    const copies = new Map<string, number>();
    for (const { itemId, qty } of owed) if (qty > 0) copies.set(itemId, (copies.get(itemId) ?? 0) + qty);
    const rows: (T | StorageCopy)[] = storage.map(row => {
        const more = copies.get(row.itemId);
        copies.delete(row.itemId);
        return more ? { ...row, lockedQty: (row.lockedQty ?? 0) + more } : row;
    });
    if (copies.size > 0) {
        for (const [itemId, lockedQty] of copies) rows.push({ itemId, qty: 0, lockedQty });
        // In the collection's own order, so a device that restores it builds the same list
        rows.sort((a, b) => (a.itemId < b.itemId ? -1 : 1));
    }
    const starting = (prefix: string) => Object.keys(flags).filter(flag => flag.startsWith(prefix));
    const kept = [
        ...owed.map(owedFlag),
        ...newest(starting(OWED_PREFIX), OWED_FLAGS_KEPT),
        ...newest([...starting(PAID_PREFIX), ...paid.filter(({ id }) => !isRunLoot(id)).map(paidFlag)], PAID_FLAGS_KEPT),
    ];
    const others = Object.entries(flags).filter(([flag]) => !flag.startsWith(OWED_PREFIX) && !flag.startsWith(PAID_PREFIX));
    return { storage: rows, storyFlags: Object.fromEntries([...others, ...kept.map(flag => [flag, true] as const)]) };
}

/** The time is at a fixed place in each, so the order of the text is the order in time. */
function newest(flags: readonly string[], keep: number): string[] {
    return [...new Set(flags)].sort().reverse().slice(0, keep);
}
