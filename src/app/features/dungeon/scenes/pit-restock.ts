import type { RestockMoves } from '../../../core/services/save/pit-restock';
import type { SaveService } from '../../../core/services/save/save.service';
import type { ItemStack } from '../../../shared/lib/items/item-stacking';
import { layRestock, NO_MOVES, restockFits, storableItems, type PitRestockSheet } from '../lib/pit-restock';
import type { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import type { DungeonRunService } from '../services/dungeon-run.service';

/** What a restock needs of the scene. */
export interface PitRestockHost {
    readonly save: Pick<
        SaveService,
        'getStorage' | 'getStorageCaps' | 'normalizeStorageOverflow' | 'openPitRestock' | 'settlePitRestock'
    >;
    readonly store: Pick<
        InstanceType<typeof DungeonTurnStore>,
        'floorNumber' | 'inventory' | 'bagCap' | 'restoreInventory' | 'floorArrivalItems' | 'markFloorArrival'
    >;
    readonly run: Pick<DungeonRunService, 'runSeed' | 'restockOpen' | 'restockedFloor' | 'noteRestock'>;
    /** The bag as a save of the run would hold it now: without what this floor gave (`dropFloorGains`). */
    keptBag(): readonly ItemStack[];
    /** Save the run as it stands (`DungeonScene.quicksaveRun`); false when it wrote nothing. */
    parkRun(): Promise<boolean>;
    /** A write that failed: reported, never thrown at the room. */
    report(error: unknown): void;
}

/** The bag and storage as they are now. Copies an earlier restock left half way are settled first. */
export async function readRestockSheet({ save, store, keptBag }: PitRestockHost): Promise<PitRestockSheet> {
    await save.normalizeStorageOverflow();
    const [rows, caps] = await Promise.all([save.getStorage(), save.getStorageCaps()]);
    return {
        bag: store.inventory(),
        slotCap: store.bagCap(),
        storable: storableItems(keptBag()),
        stored: rows.filter(({ qty }) => qty > 0).map(({ itemId, qty }) => ({ itemId, qty })),
        caps,
    };
}

/**
 * Move items between the run bag and the player's own storage on a restock
 * floor (doc 104 §6), both ways at once and once per stretch. All of `moves` or
 * none. The writes and their order are `save/pit-restock.ts`'s.
 *
 * The bag, the floor's arrival count and the used mark change together, with
 * nothing awaited between them and the save, so any save of the run has all of
 * it or none. What was taken counts as brought to the floor, and what was
 * stored no longer does: a save drops what the team gained on the floor it is
 * on (`floor-gains.ts`).
 *
 * Answers what moved. `NO_MOVES` for an empty answer, which does not use the
 * restock up. Null when there is none to have here, or it fell through: then
 * the bag and storage are as they were and the player may ask again.
 */
export async function restockPitRun(host: PitRestockHost, moves: RestockMoves): Promise<RestockMoves | null> {
    const { save, store, run } = host;
    const ref = { runSeed: run.runSeed(), floor: store.floorNumber() };
    const stillHere = () => store.floorNumber() === ref.floor && run.runSeed() === ref.runSeed && run.restockOpen(ref.floor);
    const settle = async () => {
        try {
            return await save.settlePitRestock(ref);
        } catch (error) {
            // The receipts are still there: the next sweep of storage settles them
            host.report(error);
            return null;
        }
    };
    if (!stillHere()) return null;
    if (moves.take.length + moves.store.length === 0) return NO_MOVES;

    let sheet: PitRestockSheet;
    try {
        sheet = await readRestockSheet(host);
        if (!restockFits(sheet, moves)) return null;
        if (!(await save.openPitRestock(ref, moves))) return null;
    } catch (error) {
        host.report(error);
        await settle();
        return null;
    }
    // Storage has set its half aside. The bag is the live one: it may have changed meanwhile
    const live = { ...sheet, bag: store.inventory(), slotCap: store.bagCap(), storable: storableItems(host.keptBag()) };
    if (!stillHere() || !restockFits(live, moves)) {
        await settle();
        return null;
    }

    const before = { bag: store.inventory(), arrival: store.floorArrivalItems(), restocked: run.restockedFloor() };
    store.restoreInventory(layRestock(live, moves).stacks);
    if (before.arrival) {
        const arrival = { ...before.arrival };
        for (const { itemId, qty } of moves.take) arrival[itemId] = (arrival[itemId] ?? 0) + qty;
        for (const { itemId, qty } of moves.store) arrival[itemId] = Math.max(0, (arrival[itemId] ?? 0) - qty);
        store.markFloorArrival(arrival);
    }
    run.noteRestock(ref.floor);

    let parked = false;
    try {
        parked = await host.parkRun();
    } catch (error) {
        host.report(error);
    }
    // The parked row's word, not the save's: one that threw may have landed
    const end = (await settle()) ?? (parked ? 'joined' : 'returned');
    if (end === 'joined') return moves;
    store.restoreInventory([...before.bag]);
    if (before.arrival) store.markFloorArrival(before.arrival);
    run.noteRestock(before.restocked);
    return null;
}
