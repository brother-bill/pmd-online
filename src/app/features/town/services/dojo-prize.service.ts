import { Injectable, inject } from '@angular/core';
import { SaveService } from '../../../core/services/save/save.service';
import { TownRecordsService, storedDojo } from '../../../core/services/town-ledger/town-records.service';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { WardrobeOwnershipService } from '../../../core/services/wardrobe/wardrobe-ownership.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { PrizeHomeLoader } from '../../home/services/prize-home.lazy';
import { isConvertedFurniture } from '../../../shared/config/furniture-old.config';
import { dojoPrizeGrantId, getDojoPrize } from '../../../shared/config/dojo/dojo.config';
import type { DojoPrize } from '../../../shared/config/dojo/dojo.config';
import { claimDojoPrize, dojoPrizesOwned, dojoRecordForDay } from '../../../shared/lib/records/dojo-tickets';
import type { PmdDojoRecord } from '../../../shared/lib/records/dojo-tickets';

/**
 * Where a bought prize went.
 * - `bag` / `storage`: a piece of furniture, through the grant ledger.
 * - `delivered`: the ledger says this piece was handed over before.
 * - `owed`: no room in the bag or the storeroom. The piece stays owed and the
 *   hub-entry drain offers it again with the make-room panel.
 * - `home`: an old piece that became one of the art packs, with the furniture
 *   of the new home.
 * - `wardrobe`: a worn piece, in the wardrobe.
 */
export type DojoDelivery = 'bag' | 'storage' | 'delivered' | 'owed' | 'home' | 'wardrobe';

/** Why nothing was sold. */
export type DojoPrizeRefusal = 'unknown' | 'owned' | 'short';

export type DojoPurchase =
    | { ok: true; prize: DojoPrize; record: PmdDojoRecord; delivery: DojoDelivery }
    | {
          ok: false;
          reason: DojoPrizeRefusal;
          prize?: DojoPrize;
          record: PmdDojoRecord;
          /** Tickets still missing; 0 unless `reason` is `short`. */
          short: number;
      };

type Claim =
    | { ok: true; record: PmdDojoRecord }
    | { ok: false; reason: 'owned' | 'short'; record: PmdDojoRecord; short: number };

/**
 * Marowak's prizes for dojo tickets (doc 25 §2.2), sold the way the Play
 * Yard's are (`YardPrizeService`): pay in ONE `mutateTownRecords`, then
 * deliver through the owner the prize already has. The price is checked and
 * spent in the same write, so no dojo win or spar can land in between.
 *
 * Delivery hands nothing over twice, and what is owed can be read off the
 * record (`PmdDojoRecord.prizes`), so a tab that dies after paying loses
 * nothing: `reconcile` delivers again. Whatever shows the prizes calls it
 * when it opens.
 */
@Injectable({ providedIn: 'root' })
export class DojoPrizeService {
    private readonly save = inject(SaveService);
    private readonly records = inject(TownRecordsService);
    private readonly grants = inject(ItemGrantService);
    private readonly wardrobe = inject(WardrobeOwnershipService);
    private readonly homes = inject(PrizeHomeLoader);
    private readonly clock = inject(ServerClock);

    /** The dojo record as of now, for the balance and the owned marks (`dojoPrizesOwned`). */
    ledger(): Promise<PmdDojoRecord> {
        return this.records.dojo();
    }

    async buy(prizeId: string): Promise<DojoPurchase> {
        const prize = getDojoPrize(prizeId);
        if (!prize) return { ok: false, reason: 'unknown', record: await this.ledger(), short: 0 };

        await this.save.forgetPrizeNotHad(dojoPrizeGrantId(prize.id));
        const now = this.clock.now();
        const claim = await this.save.mutateTownRecords<Claim>(current => {
            const stored = storedDojo(current);
            const record = dojoRecordForDay(stored, now);
            const next = claimDojoPrize(record, prize.id, prize.cost);
            if (next) return { patch: { dojo: next }, result: { ok: true, record: next } };
            const owned = dojoPrizesOwned(record).includes(prize.id);
            return {
                // A refusal writes nothing, bar a heal of the day stamp it read.
                patch: record === stored ? {} : { dojo: record },
                result: {
                    ok: false,
                    reason: owned ? 'owned' : 'short',
                    record,
                    short: owned ? 0 : prize.cost - record.tickets,
                },
            };
        });
        if (!claim.ok) return { ...claim, prize };

        return { ok: true, prize, record: claim.record, delivery: await this.deliver(prize) };
    }

    /** Deliver again everything that was paid for; what arrived before is not handed over twice. Returns the record it read. */
    async reconcile(): Promise<PmdDojoRecord> {
        const record = await this.ledger();
        for (const id of dojoPrizesOwned(record)) {
            const prize = getDojoPrize(id);
            if (prize) await this.deliver(prize);
        }
        return record;
    }

    private async deliver(prize: DojoPrize): Promise<DojoDelivery> {
        if (prize.kind === 'accessory') {
            await this.wardrobe.grant([prize.accessoryId]);
            return 'wardrobe';
        }
        // Not interactive, for the yard's reason: "leave it behind" in the
        // make-room panel would settle the grant of a prize just paid for.
        const placed = await this.grants.grant({
            id: dojoPrizeGrantId(prize.id),
            itemId: prize.furnitureId,
            source: 'dojo',
            everyVisit: true,
        });
        if (placed === 'bag' || placed === 'storage') {
            if (!isConvertedFurniture(prize.furnitureId)) return placed;
            await this.homes.arrived(prize.furnitureId);
            return 'home';
        }
        return placed === 'already-granted' ? 'delivered' : 'owed';
    }
}
