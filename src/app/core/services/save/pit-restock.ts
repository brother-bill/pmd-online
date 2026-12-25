import { PIT_ID } from '../../../shared/config/pit-config';
import { withoutReceipt, type ReceiptBook } from './delivery-receipts';

/**
 * The Pit's restock in the save (doc 104 §6): items leave the player's storage
 * and join the parked run. Those are writes to several documents, and a closed
 * tab can stop between any two, so there is one write that decides:
 *
 * 1. Each item leaves its storage row, and the same write leaves a receipt
 *    there that counts the copies (`SaveService.takeForPitRestock`).
 * 2. The parked run is written with the items in its bag and the floor in
 *    `restockFloor`. **This is the write that decides.**
 * 3. The receipts come off (`SaveService.settlePitRestock`).
 *
 * Found later, a receipt is settled by asking the parked run: it names that
 * floor, so the copies are in its bag and the receipt is only dropped; it does
 * not, so they go back to storage. Neither loses a copy or makes one.
 *
 * So a row that names a restock must not go while storage still has receipts
 * for it: `closeRestocksOf` drops them first.
 */

/** One restock: the run's seed and the floor it stands on. */
export interface PitRestockRef {
    readonly runSeed: number;
    readonly floor: number;
}

/** Some copies of one item, on their way from storage to the run. */
export interface RestockItem {
    readonly itemId: string;
    readonly qty: number;
}

/** Copies a storage row has out for a restock. */
export interface PitRestockHold extends PitRestockRef {
    readonly qty: number;
}

const HOLD = /^pit\.restock:([^:#]+):(\d+)#(\d+)$/;

/** The receipt a restock leaves on each storage row it took from. */
export function pitRestockReceipt(ref: PitRestockRef): string {
    return `pit.restock:${ref.runSeed}:${ref.floor}`;
}

/** What a storage row has out, read off its receipts. */
export function pitRestockHolds(book: ReceiptBook): PitRestockHold[] {
    return Object.keys(book ?? {}).flatMap(key => {
        const [, runSeed, floor, qty] = HOLD.exec(key) ?? [];
        return runSeed === undefined ? [] : [{ runSeed: Number(runSeed), floor: Number(floor), qty: Number(qty) }];
    });
}

/**
 * What a parked row (`PmdRunState`) says of its restock. Spelled out and not
 * imported: the database service imports this file.
 */
interface ParkedPit {
    readonly dungeonId: string;
    readonly runSeed: number;
    readonly pitParty?: readonly { readonly restockFloor?: number }[];
}

/** Is this restock's haul in a parked run's bag? */
export function runHoldsRestock(runs: readonly ParkedPit[], ref: PitRestockRef): boolean {
    return runs.some(run =>
        run.dungeonId === PIT_ID && run.runSeed === ref.runSeed && run.pitParty?.[0]?.restockFloor === ref.floor);
}

/** The storage rows, as `closeRestocksOf` edits them (`pmdStorage`). */
interface ReceiptRows {
    find(): { exec(): Promise<readonly ReceiptDoc[]> };
}
interface ReceiptDoc {
    tutorialSkipReceipts?: Record<string, boolean>;
    incrementalModify(change: <T extends { tutorialSkipReceipts?: Record<string, boolean> }>(row: T) => T): Promise<unknown>;
}

/**
 * `run`'s parked row is about to go or be replaced (`DatabaseService`): take
 * off storage the receipts of what is in its bag. With the row gone they would
 * read as a restock that never landed, and its copies would be handed out
 * twice. No storage rows is a spec that opens the run-state collection alone.
 */
export async function closeRestocksOf(storage: ReceiptRows | undefined, run: ParkedPit): Promise<void> {
    if (!storage || !run.pitParty?.[0]?.restockFloor) return;
    const held = (book: ReceiptBook) => pitRestockHolds(book).filter(hold => runHoldsRestock([run], hold));
    for (const doc of await storage.find().exec()) {
        if (held(doc.tutorialSkipReceipts).length === 0) continue;
        await doc.incrementalModify(row => ({
            ...row,
            tutorialSkipReceipts: held(row.tutorialSkipReceipts).reduce<Record<string, boolean>>(
                (book, hold) => withoutReceipt(book, pitRestockReceipt(hold)),
                { ...row.tutorialSkipReceipts },
            ),
        }));
    }
}

/**
 * Storage as the cloud save carries it (`SyncService.buildSaveBlob`). The blob
 * has no receipts, so copies that are out of storage and not in one of the
 * blob's runs are counted as still in storage, or a restore would lose them.
 */
export function storageWithRestocksBack<T extends { qty: number; restocks?: readonly PitRestockHold[] }>(
    rows: readonly T[],
    runs: readonly ParkedPit[],
): Omit<T, 'restocks'>[] {
    return rows.flatMap(({ restocks = [], ...row }) => {
        const back = restocks.reduce((sum, hold) => (runHoldsRestock(runs, hold) ? sum : sum + hold.qty), 0);
        const { lockedQty = 0 } = row as { lockedQty?: number };
        const qty = row.qty + back;
        return restocks.length > 0 && qty === 0 && lockedQty === 0 ? [] : [{ ...row, qty }];
    });
}
