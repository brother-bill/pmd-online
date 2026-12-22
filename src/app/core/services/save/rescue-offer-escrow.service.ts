import { Injectable, inject } from '@angular/core';
import { isRescueGiftItem } from '../../../shared/lib/items/rescue-gift';
import { staysInBag } from '../../../shared/lib/items/stays-in-bag';
import { frozenClientBoxes } from '../../../shared/lib/mission-ledger/mission-status';
import { DatabaseService } from '../database/database.service';
import type { PmdRunState } from '../database/database.service';
import { LoggerService } from '../logger/logger.service';

/**
 * Where an offered item came from: the frozen run's bag (what the team was
 * carrying when it fell) or storage at home.
 */
export type RescueOfferSource = 'bag' | 'storage';

/** One item a fallen player may offer, and how many of it they hold there. */
export interface RescueOfferOption {
    itemId: string;
    from: RescueOfferSource;
    count: number;
}

export interface RescueOfferChoice {
    itemId: string;
    from: RescueOfferSource;
}

/**
 * How a `setOffer` ended. Only `offered` moved anything.
 *
 * - `unchanged`: the SOS already offers that (or offers nothing, and nothing was asked for).
 * - `not-owned`: the item is no longer where the choice said it was.
 * - `not-giftable`: not an item a rescue may carry (`isRescueGiftItem`), or a treasure hunt client's box (`staysInBag`).
 * - `no-sos`: no frozen run with that settlement is waiting for a rescue.
 * - `lost-save`: the save changed hands (another account, a restore) mid-write.
 */
export type RescueOfferResult = 'offered' | 'unchanged' | 'not-owned' | 'not-giftable' | 'no-sos' | 'lost-save';

/** Receipt on a storage row: one copy left it for this settlement's escrow. */
export function rescueOfferDebitReceipt(settlementId: string): string {
    return `rescue-offer:debit:${settlementId}`;
}

/** Receipt on a storage row: one copy is on its way back from this settlement's escrow. */
export function rescueOfferReturnReceipt(settlementId: string): string {
    return `rescue-offer:return:${settlementId}`;
}

const RECEIPT = /^rescue-offer:(?:debit|return):(.+)$/;

/** The bag with one unstuck copy of `itemId` taken out, or null when it holds none. */
export function takeOneFromBag(
    inventory: PmdRunState['inventory'],
    itemId: string,
): PmdRunState['inventory'] | null {
    const index = inventory.findIndex(stack => stack.itemKey === itemId && !stack.sticky && stack.count > 0);
    if (index < 0) return null;
    const stack = inventory[index];
    return stack.count > 1
        ? inventory.map((row, i) => (i === index ? { ...row, count: row.count - 1 } : row))
        : inventory.filter((_, i) => i !== index);
}

/** Unstuck, giftable copies in a frozen bag, one option per item. */
export function bagOfferOptions(inventory: PmdRunState['inventory']): RescueOfferOption[] {
    const counts = new Map<string, number>();
    for (const stack of inventory) {
        if (stack.sticky || stack.count <= 0 || !isRescueGiftItem(stack.itemKey)) continue;
        counts.set(stack.itemKey, (counts.get(stack.itemKey) ?? 0) + stack.count);
    }
    return [...counts].map(([itemId, count]) => ({ itemId, from: 'bag', count }));
}

/**
 * The SOS thank-you offer, held in escrow (owner 2026-12-02).
 *
 * A fallen player may put ONE item on their SOS for whoever rescues them.
 * One copy, not a stack: the save has carried exactly one item id
 * (`PmdRunState.rescueRewardItem`, v4) since the first version of this
 * feature, a single copy is what the board row can name in a word, and a
 * count would need a save schema bump and a wire field api-time does not
 * have.
 *
 * ## Where the item is while the SOS is open
 *
 * In the frozen run's `rescueRewardItem`, and nowhere else. It is out of the
 * bag and out of storage, so it cannot be used, sold, withdrawn or lost to
 * the collapse cut while the call is open. What happens to it after is
 * decided by the rescue's outcome, which is the server's word:
 *
 * - rescued: the run resumes from its bag, and the escrow is simply never
 *   given back (the rescuer is paid by the board, `RescueService.complete`).
 * - expired, withdrawn or given up: `SaveService.settleFrozenCollapse`
 *   returns it to storage whole, outside the collapse cut.
 *
 * ## Moving it without duplicating it
 *
 * A bag item moves in ONE write: the frozen run holds the bag, so taking a
 * copy out and naming it as the offer is a single document change. A
 * storage item, and an old offer going back to storage, cross two
 * documents, so each crossing leaves a receipt on the storage row first
 * (`rescue-offer:debit|return:<settlement>` in `collapseReceipts`, the same
 * map the settlement's own credits use) and `reconcile` reads the run to
 * finish it: a debit whose item the run does not hold is refunded, a return
 * whose item the run no longer holds is credited, and either one the run
 * agrees with is just cleared. Every step happens under the save's mutation
 * barrier, so a reload, a second call or a settlement in between finds the
 * receipts and finishes them before it does anything else.
 *
 * A receipt whose run is gone cannot be told apart (was the swap before or
 * after the run left?), so it is cleared without a credit: no copy is ever
 * made twice. Every path that removes a frozen run reconciles first
 * (`settleFrozenCollapse`, and the hub's expedition review before a resume),
 * so that case needs a run removed by some other path mid-crash.
 *
 * Two tabs cannot both write this: the save database opens under an
 * exclusive Web Lock (`openSaveDatabase`). A party has no part in it: the
 * frozen run is this save's alone.
 */
@Injectable({ providedIn: 'root' })
export class RescueOfferEscrowService {
    private readonly db = inject(DatabaseService);
    private readonly logger = inject(LoggerService);

    /** What a fallen team may offer: its bag's giftable copies, then storage's. */
    async options(inventory: PmdRunState['inventory']): Promise<RescueOfferOption[]> {
        const collections = await this.db.collections();
        const storage = await collections.pmdStorage.find().exec();
        const stored: RescueOfferOption[] = storage
            .filter(row => row.qty > 0 && isRescueGiftItem(row.itemId))
            .map(row => ({ itemId: row.itemId, from: 'storage', count: row.qty }));
        return [...bagOfferOptions(inventory), ...stored];
    }

    /**
     * Offer `choice` on the frozen run's SOS (null takes the offer back).
     * An earlier offer goes back to storage. See the class comment for the
     * order of writes.
     */
    async setOffer(
        state: Pick<PmdRunState, 'id' | 'collapseSettlementId'>,
        choice: RescueOfferChoice | null,
        accountActive: () => boolean,
    ): Promise<RescueOfferResult> {
        const settlement = state.collapseSettlementId;
        if (!settlement) return 'no-sos';
        if (choice && !isRescueGiftItem(choice.itemId)) return 'not-giftable';
        const result = await this.db.withSaveMutation(this.db.saveGeneration, accountActive, async owned => {
            await this.reconcileOwned(owned);
            const collections = await this.db.collections();
            const run = await collections.pmdRunState.findOne(state.id).exec();
            const frozen = (doc: Pick<PmdRunState, 'status' | 'collapseSettlementId'> | null) =>
                !!doc && doc.status === 'awaiting-rescue' && doc.collapseSettlementId === settlement;
            if (!frozen(run) || !owned()) return owned() ? 'no-sos' : 'lost-save';
            const current = run!.rescueRewardItem ?? null;
            if ((choice?.itemId ?? null) === current) return 'unchanged';

            if (choice?.from === 'bag') {
                if (!takeOneFromBag(run!.inventory, choice.itemId)) return 'not-owned';
                const jobs = (await collections.pmdMissions.find().exec()).map(doc => doc.toJSON());
                if (staysInBag(choice.itemId, run!.inventory, frozenClientBoxes(jobs, run!.dungeonId))) return 'not-giftable';
                if (!owned()) return 'lost-save';
            }
            if (choice?.from === 'storage') {
                const row = await collections.pmdStorage.findOne(choice.itemId).exec();
                if (!row || row.qty < 1 || !owned()) return owned() ? 'not-owned' : 'lost-save';
                const debit = rescueOfferDebitReceipt(settlement);
                const after = await row.incrementalModify(doc => !owned() || doc.qty < 1 || doc.collapseReceipts?.[debit]
                    ? doc
                    : { ...doc, qty: doc.qty - 1, collapseReceipts: { ...doc.collapseReceipts, [debit]: true } });
                if (!after.collapseReceipts?.[debit]) return owned() ? 'not-owned' : 'lost-save';
            }
            if (current) {
                if (!owned()) return 'lost-save';
                const back = await this.storageRow(current);
                await back.incrementalModify(doc => owned()
                    ? { ...doc, collapseReceipts: { ...doc.collapseReceipts, [rescueOfferReturnReceipt(settlement)]: true } }
                    : doc);
            }
            if (!owned()) return 'lost-save';
            await run!.incrementalModify(doc => {
                if (!frozen(doc) || !owned() || (doc.rescueRewardItem ?? null) !== current) return doc;
                const inventory = choice?.from === 'bag' ? takeOneFromBag(doc.inventory, choice.itemId) : doc.inventory;
                if (!inventory) return doc;
                return { ...doc, inventory, rescueRewardItem: choice?.itemId ?? null };
            });
            await this.reconcileOwned(owned);
            const now = await collections.pmdRunState.findOne(state.id).exec();
            if (!owned()) return 'lost-save';
            return frozen(now) && (now!.rescueRewardItem ?? null) === (choice?.itemId ?? null) ? 'offered' : 'not-owned';
        });
        return result ?? 'lost-save';
    }

    /** Finish every offer a crash or a closed tab left between its writes. */
    async reconcile(accountActive: () => boolean): Promise<void> {
        await this.db.withSaveMutation(this.db.saveGeneration, accountActive, owned => this.reconcileOwned(owned));
    }

    /** `reconcile` for a caller already inside the save's mutation barrier. */
    async reconcileOwned(owned: () => boolean): Promise<void> {
        const collections = await this.db.collections();
        const rows = await collections.pmdStorage.find().exec();
        const pending = rows.flatMap(row => Object.keys(row.collapseReceipts ?? {}).flatMap(key => {
            const match = RECEIPT.exec(key);
            return match ? [{ row, key, settlement: match[1] }] : [];
        }));
        if (pending.length === 0) return;
        const runs = await collections.pmdRunState.find().exec();
        for (const { row, key, settlement } of pending) {
            if (!owned()) return;
            const run = runs.find(doc => doc.status === 'awaiting-rescue' && doc.collapseSettlementId === settlement);
            // One rule for both receipts. A debit the run holds was taken
            // (clear it); one it does not was never taken (refund it). A
            // return the run still holds never left (clear it); one it no
            // longer holds did (credit it).
            const credit = !!run && (run.rescueRewardItem ?? null) !== row.itemId;
            if (!run) this.logger.warn(`[rescue-offer] ${key} on ${row.itemId} outlived its SOS; cleared without a credit`);
            await row.incrementalModify(doc => {
                if (!owned() || !doc.collapseReceipts?.[key]) return doc;
                const receipts = { ...doc.collapseReceipts };
                delete receipts[key];
                return { ...doc, qty: doc.qty + (credit ? 1 : 0), collapseReceipts: receipts };
            });
        }
    }

    /** The storage row for `itemId`, made (empty) if storage has never held it. */
    private async storageRow(itemId: string) {
        const collections = await this.db.collections();
        const existing = await collections.pmdStorage.findOne(itemId).exec();
        if (existing) return existing;
        try {
            return await collections.pmdStorage.insert({ itemId, qty: 0 });
        } catch (error) {
            const raced = await collections.pmdStorage.findOne(itemId).exec();
            if (!raced) throw error;
            return raced;
        }
    }
}
