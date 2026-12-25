import { PIT_ID } from '../../../shared/config/pit-config';
import { poolUsage, storagePoolFor, type StorageCaps, type StoragePool, type StorageRow } from '../../../shared/lib/items/storage-pools';
import { withoutReceipt, type ReceiptBook } from './delivery-receipts';

/**
 * The Pit's restock in the save (doc 104 §6): items leave the player's storage
 * and join the parked run, and others leave the run for storage, in one go.
 * Those are writes to several documents, and a closed tab can stop between any
 * two, so there is one write that decides, for both directions:
 *
 * 1. Each storage row gets a receipt that counts the copies
 *    (`SaveService.openPitRestock`). Copies going out leave the row in that
 *    write. Copies coming in are only announced: the run still has them.
 * 2. The parked run is written with its new bag and the floor in
 *    `restockFloor`. **This is the write that decides.**
 * 3. The receipts come off (`SaveService.settlePitRestock`), and the copies
 *    coming in join the row in the same write.
 *
 * Found later, a receipt is settled by asking the parked run (`settleHolds`).
 * It names that floor: what went out is in its bag, and what came in has left
 * it and is storage's now. It does not: what went out goes back to storage, and
 * what was to come in never left the run. Neither loses a copy or makes one.
 *
 * So a row that names a restock must not go while storage still has receipts
 * for it: `closeRestocksOf` settles them first.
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

/** Everything one restock moves. An item goes one way in it, never both. */
export interface RestockMoves {
    /** Out of storage, into the run's bag. */
    readonly take: readonly RestockItem[];
    /** Out of the run's bag, into storage. */
    readonly store: readonly RestockItem[];
}

/** Storage once `moves` are done. */
export function storageAfter(rows: readonly StorageRow[], { take, store }: RestockMoves): StorageRow[] {
    return [
        ...rows.map(({ itemId, qty }) => ({ itemId, qty: qty - (take.find(item => item.itemId === itemId)?.qty ?? 0) })),
        ...store,
    ];
}

/**
 * The limits `moves` would put items past (doc 57, town storage's rule). What
 * is taken makes room for what is stored. A limit that is already past, with
 * nothing going to it, is not theirs to answer for.
 */
export function storageOverfilled(rows: readonly StorageRow[], caps: StorageCaps, moves: RestockMoves): StoragePool[] {
    const after = storageAfter(rows, moves);
    return [...new Set(moves.store.map(({ itemId }) => storagePoolFor(itemId)))].filter(pool => poolUsage(after, pool) > caps[pool]);
}

/** Copies of a storage row that a restock has under way. */
export interface PitRestockHold extends PitRestockRef {
    readonly qty: number;
    /** On their way into storage; otherwise out of it. */
    readonly incoming: boolean;
}

const HOLD = /^pit\.restock:([^:#]+):(\d+)(:in)?#(\d+)$/;

/** A restock's name, and the receipt it leaves on each storage row it takes from. */
export function pitRestockReceipt(ref: PitRestockRef): string {
    return `pit.restock:${ref.runSeed}:${ref.floor}`;
}

/** The same restock's receipt on a row it brings copies to. */
export function pitRestockIncoming(ref: PitRestockRef): string {
    return `${pitRestockReceipt(ref)}:in`;
}

/** What a storage row has under way, read off its receipts. */
export function pitRestockHolds(book: ReceiptBook): PitRestockHold[] {
    return Object.keys(book ?? {}).flatMap(key => {
        const [, runSeed, floor, incoming, qty] = HOLD.exec(key) ?? [];
        if (runSeed === undefined) return [];
        return [{ runSeed: Number(runSeed), floor: Number(floor), qty: Number(qty), incoming: incoming !== undefined }];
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

/** Did this restock happen: does a parked run name it? */
export function runHoldsRestock(runs: readonly ParkedPit[], ref: PitRestockRef): boolean {
    return runs.some(run =>
        run.dungeonId === PIT_ID && run.runSeed === ref.runSeed && run.pitParty?.[0]?.restockFloor === ref.floor);
}

/** How many of these copies are storage's: what came in if the restock happened, what went out if it did not. */
function holdsBelongingToStorage(holds: readonly PitRestockHold[], runs: readonly ParkedPit[]): number {
    return holds.reduce((sum, hold) => (runHoldsRestock(runs, hold) === hold.incoming ? sum + hold.qty : sum), 0);
}

/** A storage row with these holds settled by what `runs` say, count and receipts in one. */
export function settleHolds<T extends { qty: number; tutorialSkipReceipts?: Record<string, boolean> }>(
    row: T,
    holds: readonly PitRestockHold[],
    runs: readonly ParkedPit[],
): T {
    return {
        ...row,
        qty: row.qty + holdsBelongingToStorage(holds, runs),
        tutorialSkipReceipts: holds.reduce<Record<string, boolean>>(
            (book, hold) => withoutReceipt(book, hold.incoming ? pitRestockIncoming(hold) : pitRestockReceipt(hold)),
            { ...row.tutorialSkipReceipts },
        ),
    };
}

/** The storage rows, as `closeRestocksOf` edits them (`pmdStorage`). */
interface ReceiptRows {
    find(): { exec(): Promise<readonly ReceiptDoc[]> };
}
interface ReceiptDoc {
    tutorialSkipReceipts?: Record<string, boolean>;
    incrementalModify(change: <T extends { qty: number; tutorialSkipReceipts?: Record<string, boolean> }>(row: T) => T): Promise<unknown>;
}

/**
 * `run`'s parked row is about to go or be replaced (`DatabaseService`): settle
 * the restock it names. With the row gone the receipts would read as one that
 * never happened: what it took would be handed out twice, and what it stored
 * would be lost. No storage rows is a spec that opens the run-state collection alone.
 */
export async function closeRestocksOf(storage: ReceiptRows | undefined, run: ParkedPit): Promise<void> {
    if (!run.pitParty?.[0]?.restockFloor) return;
    await settleRestocks(storage, run, hold => runHoldsRestock([run], hold));
}

/**
 * `run`'s parked row is about to be replaced by another device's copy of it
 * (`DatabaseService.adoptRunStates`): settle every restock of the run by what
 * this row says, the ones that never got as far as it too. The other copy may
 * name the same floor for a restock of its own.
 */
export async function closeAllRestocksOf(storage: ReceiptRows | undefined, run: ParkedPit): Promise<void> {
    if (run.dungeonId === PIT_ID) await settleRestocks(storage, run, hold => hold.runSeed === run.runSeed);
}

async function settleRestocks(storage: ReceiptRows | undefined, run: ParkedPit, which: (hold: PitRestockHold) => boolean): Promise<void> {
    if (!storage) return;
    const held = (book: ReceiptBook) => pitRestockHolds(book).filter(which);
    for (const doc of await storage.find().exec()) {
        if (held(doc.tutorialSkipReceipts).length === 0) continue;
        await doc.incrementalModify(row => settleHolds(row, held(row.tutorialSkipReceipts), [run]));
    }
}

/**
 * Storage as the cloud save carries it (`SyncService.buildSaveBlob`). The blob
 * has no receipts, so each restock under way is settled in it by what the
 * blob's own runs say, or a restore would lose copies or make some.
 */
export function storageWithRestocksBack<T extends { qty: number; restocks?: readonly PitRestockHold[] }>(
    rows: readonly T[],
    runs: readonly ParkedPit[],
): Omit<T, 'restocks'>[] {
    return rows.flatMap(({ restocks = [], ...row }) => {
        const { lockedQty = 0 } = row as { lockedQty?: number };
        const qty = row.qty + holdsBelongingToStorage(restocks, runs);
        return restocks.length > 0 && qty === 0 && lockedQty === 0 ? [] : [{ ...row, qty }];
    });
}
