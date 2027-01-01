import type { PmdPendingGrant, PmdRunState } from '../database/database.service';
import { copiesReceived, type ReceiptBook } from './delivery-receipts';
import { ownHandItems, withoutOwnHands } from './parked-hands';
import { bagOwedId, bagWayHome, parkedRunItemsFlag, withBagOwed } from './suspended-runs';

/**
 * The cloud copy of a finished run whose bag is part way home
 * (`SaveService.finishBagReturns` could not finish it, and no save waits for
 * it). On this device each item's receipt says how much of it has landed. The
 * save blob has no receipts, so a device restoring it would bring the whole
 * bag home a second time. Instead the uploaded run holds only what is not in
 * the uploaded bag or storage. The device's own row is never changed.
 *
 * In doubt an item stays in the run, since a rare second copy is better than
 * a lost one. That is what has no receipt: an Egg that went to the Eggs tab,
 * until the whole bag is home.
 */

const LANDED = 'parked.items.';

/** What an item row has received of returning bags: its receipts of `parkedRunItemsFlag`. */
export interface LandedRow {
    landed?: Record<string, boolean>;
}

export function landedOf(book: ReceiptBook): LandedRow {
    const landed = Object.entries(book ?? {}).filter(([key]) => key.startsWith(LANDED));
    return landed.length > 0 ? { landed: Object.fromEntries(landed) } : {};
}

/** The rows as the blob has them: no receipts, and no row that was listed only for one. */
export function withoutLanded<T extends LandedRow & { qty: number; lockedQty?: number }>(rows: readonly T[]): Omit<T, 'landed'>[] {
    return rows.flatMap(({ landed, ...row }) => (landed && row.qty <= 0 && (row.lockedQty ?? 0) <= 0 ? [] : [row]));
}

type Flags = Readonly<Record<string, boolean>>;
type Owed = Pick<PmdPendingGrant, 'qty' | 'status'>;

/**
 * The parked runs without what `home` (the bag's rows and storage's) already
 * holds of them, and the story flags that go with them.
 *
 * `owedGrant` reads the device's grant ledger, which the blob does not carry.
 * What it still owes for lack of room is in no uploaded list, so the run keeps
 * it, and the flag that all of the bag is home stays out of the copy, or the
 * restoring device would drop it with the row.
 */
export async function runsWithoutWhatIsHome(
    runs: readonly PmdRunState[],
    flags: Flags,
    home: readonly (LandedRow & { itemId: string })[],
    owedGrant: (id: string) => Promise<Owed | null>,
): Promise<{ runs: PmdRunState[]; storyFlags: Record<string, boolean> }> {
    let storyFlags: Record<string, boolean> = { ...flags };
    const uploaded: PmdRunState[] = [];
    for (const run of runs) {
        const receipt = parkedRunItemsFlag(run);
        const landedOn = (itemId: string) => home.filter(row => row.itemId === itemId).map(row => row.landed);
        const received = (itemId: string, token: string, total: number) =>
            landedOn(itemId).reduce((sum, book) => sum + copiesReceived(book, token, total), 0);
        // The receipts count too: the profile may have been read just before the mark
        const way = bagWayHome(flags, run);
        if (!way && !home.some(({ landed }) => Object.keys(landed ?? {}).some(key => key.startsWith(receipt)))) {
            uploaded.push(run);
            continue;
        }
        const allHome = flags[receipt] === true;
        const leave = new Map<string, number>();
        let owed = false;
        for (const itemId of new Set(run.inventory.map(stack => stack.itemKey))) {
            const count = (sticky: boolean) => run.inventory
                .filter(stack => stack.itemKey === itemId && !!stack.sticky === sticky)
                .reduce((sum, stack) => sum + Math.max(0, stack.count), 0);
            // A played run's stuck copies land first and have a receipt of their own
            const stuck = received(itemId, `${receipt}:stuck`, 1) > 0 ? count(true) : 0;
            const rest = count(true) + count(false) - stuck;
            const grant = way ? await owedGrant(bagOwedId(run, way.round, itemId)) : null;
            // The ledger's row is the last write of an item: with one, all else of it has landed
            const kept = grant ? (grant.status === 'settled' ? 0 : Math.min(rest, grant.qty))
                : allHome ? 0 : Math.max(0, rest - received(itemId, receipt, rest));
            owed ||= kept > 0;
            leave.set(itemId, kept);
        }
        const held = new Map<string, number>();
        for (const itemId of ownHandItems(run)) held.set(itemId, (held.get(itemId) ?? 0) + 1);
        for (const [itemId, total] of held) held.set(itemId, allHome ? total : received(itemId, `${receipt}:held`, total));
        uploaded.push({
            ...run,
            inventory: keeping(run.inventory, leave),
            ...(run.pitParty ? { pitParty: withoutOwnHands(run.pitParty, held) } : {}),
        });
        if (allHome && owed) storyFlags = withBagOwed(storyFlags, run);
    }
    return { runs: uploaded, storyFlags };
}

/** The stacks with `leave` copies of each item in them, its loose ones first. */
function keeping(inventory: PmdRunState['inventory'], leave: ReadonlyMap<string, number>): PmdRunState['inventory'] {
    const left = new Map(leave);
    const kept = new Map<PmdRunState['inventory'][number], number>();
    for (const stack of [...inventory].sort((a, b) => Number(a.sticky ?? false) - Number(b.sticky ?? false))) {
        const count = Math.min(Math.max(0, stack.count), left.get(stack.itemKey) ?? 0);
        left.set(stack.itemKey, (left.get(stack.itemKey) ?? 0) - count);
        kept.set(stack, count);
    }
    return inventory.flatMap(stack => (kept.get(stack) ? [{ ...stack, count: kept.get(stack)! }] : []));
}
