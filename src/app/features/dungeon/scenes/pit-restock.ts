import type { RestockItem } from '../../../core/services/save/pit-restock';
import type { SaveService } from '../../../core/services/save/save.service';
import { packRestock } from '../lib/pit-restock';
import type { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import type { DungeonRunService } from '../services/dungeon-run.service';

/** What a restock needs of the scene. */
export interface PitRestockHost {
    readonly save: Pick<SaveService, 'getStorage' | 'normalizeStorageOverflow' | 'takeForPitRestock' | 'settlePitRestock'>;
    readonly store: Pick<
        InstanceType<typeof DungeonTurnStore>,
        'floorNumber' | 'inventory' | 'bagCap' | 'restoreInventory' | 'floorArrivalItems' | 'markFloorArrival'
    >;
    readonly run: Pick<DungeonRunService, 'runSeed' | 'restockOpen' | 'restockedFloor' | 'noteRestock'>;
    /** Save the run as it stands (`DungeonScene.quicksaveRun`); false when it wrote nothing. */
    parkRun(): Promise<boolean>;
    /** A write that failed: reported, never thrown at the room. */
    report(error: unknown): void;
}

/**
 * Refill the run bag from the player's own storage on a restock floor (doc 104
 * §6), once per floor: `picks` up to what storage holds and the
 * bag has slots for. The writes and their order are `save/pit-restock.ts`'s.
 *
 * The bag, the floor's arrival count and the used mark change together, with
 * nothing awaited between them and the save, so any save of the run has all of
 * it or none. The haul counts as brought to the floor: a save drops what the
 * team gained on the floor it is on (`floor-gains.ts`).
 *
 * Answers what moved. Empty when nothing could, which does not use the restock
 * up. Null when there is none to have here, or it fell through: then the bag
 * and storage are as they were and the player may ask again.
 */
export async function restockPitRun(host: PitRestockHost, picks: readonly RestockItem[]): Promise<RestockItem[] | null> {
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

    let taken: RestockItem[] | null;
    try {
        // Copies a restock that stopped half way has out are back in storage first
        await save.normalizeStorageOverflow();
        const plan = packRestock(store.inventory(), store.bagCap(), await save.getStorage(), picks);
        if (plan.items.length === 0) return [];
        taken = await save.takeForPitRestock(ref, plan.items);
    } catch (error) {
        host.report(error);
        await settle();
        return null;
    }
    if (!taken) return null;
    const packed = packRestock(store.inventory(), store.bagCap(), taken, taken);
    const allFit = taken.every(({ itemId, qty }) => packed.items.some(item => item.itemId === itemId && item.qty === qty));
    // The floor was left or the bag filled up while storage was being written
    if (!stillHere() || !allFit || taken.length === 0) {
        await settle();
        return taken.length === 0 ? [] : null;
    }

    const before = { bag: store.inventory(), arrival: store.floorArrivalItems(), restocked: run.restockedFloor() };
    store.restoreInventory(packed.stacks);
    if (before.arrival) {
        const arrival = { ...before.arrival };
        for (const { itemId, qty } of taken) arrival[itemId] = (arrival[itemId] ?? 0) + qty;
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
    if (end === 'joined') return taken;
    store.restoreInventory([...before.bag]);
    if (before.arrival) store.markFloorArrival(before.arrival);
    run.noteRestock(before.restocked);
    return null;
}
