import { Injectable, inject } from '@angular/core';
import { SaveService } from '../../../core/services/save/save.service';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { ChatService } from '../../multiplayer/services/chat.service';
import { PrizeHomeLoader } from '../../home/services/prize-home.lazy';
import { isConvertedFurniture } from '../../../shared/config/furniture-old.config';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { getYardPrize, yardPrizesOffered } from '../config/yard-prizes';
import type { YardPrize } from '../config/yard-prizes';
import {
    claimYardPrize,
    emptyYardRecords,
    yardPrizeGrantId,
    yardRecordsForDay,
} from '../../../shared/lib/minigames/yard-tickets';
import type { YardRecords } from '../../../shared/lib/minigames/yard-tickets';

/**
 * Where a bought prize went.
 * - `bag` / `storage` — a piece of furniture, handed over through the grant
 *   ledger.
 * - `delivered` — the ledger says this piece was handed over before.
 * - `owed` — no room in the bag or the storeroom. The piece stays owed and
 *   the hub-entry drain offers it again with the make-room panel.
 * - `home` — a piece of the art packs, or an old one that became one: with
 *   the furniture of the new home.
 * - `unlocked` — a Quick Chat phrase, in the stored unlock list.
 */
export type YardDelivery = 'bag' | 'storage' | 'delivered' | 'owed' | 'home' | 'unlocked';

/** Why the wall said no. Every one of these is said in text by the wall. */
export type YardPrizeRefusal = 'unknown' | 'owned' | 'short';

export type YardPurchase =
    | { ok: true; prize: YardPrize; records: YardRecords; delivery: YardDelivery }
    | {
          ok: false;
          reason: YardPrizeRefusal;
          prize?: YardPrize;
          records: YardRecords;
          /** Tickets still missing; 0 unless `reason` is `short`. */
          short: number;
      };

type Claim =
    | { ok: true; records: YardRecords }
    | { ok: false; reason: 'owned' | 'short'; records: YardRecords; short: number };

/**
 * The Play Yard prize wall (doc 26 §5): Munchlax's second tab.
 *
 * A purchase is two steps, and the order is the design:
 *
 * 1. **Pay**, in ONE `mutateTownRecords` — the balance the price is checked
 *    against and the write that spends it cannot be split by a yard win (or
 *    a dojo win) landing in between. `claimYardPrize` is the rule; a refusal
 *    writes nothing but a healed day stamp.
 * 2. **Deliver** through the prize kind's existing owner: a piece of
 *    furniture goes through `ItemGrantService` (the bag, else the storeroom —
 *    the path the pond's furniture prizes take) under a deterministic grant
 *    id, and a phrase goes into `pmdTownRecords.quickChatUnlocked` through
 *    `TownRecordsService.addQuickChatUnlocks`.
 *
 * Step 2 is idempotent and derivable from step 1 (`yard.prizes` says what
 * is owned), so a tab that dies between the two loses nothing: `reconcile`
 * re-runs delivery for everything owned whenever the wall opens.
 *
 * MP-1: nothing a peer says reaches this service. Tickets were written by
 * this client from its own finished tables (`SaveService.recordYardTable`).
 */
@Injectable({ providedIn: 'root' })
export class YardPrizeService {
    private readonly save = inject(SaveService);
    private readonly records = inject(TownRecordsService);
    private readonly grants = inject(ItemGrantService);
    private readonly chat = inject(ChatService);
    private readonly homes = inject(PrizeHomeLoader);
    private readonly clock = inject(ServerClock);

    /** The yard records as of now, for the balance and the owned marks. */
    ledger(): Promise<YardRecords> {
        return this.save.getYardRecords(this.clock.now());
    }

    async buy(prizeId: string): Promise<YardPurchase> {
        const prize = yardPrizesOffered().find(({ id }) => id === prizeId);
        if (!prize) {
            return { ok: false, reason: 'unknown', records: await this.ledger(), short: 0 };
        }

        await this.save.forgetPrizeNotHad(yardPrizeGrantId(prize.id));
        const now = this.clock.now();
        const claim = await this.save.mutateTownRecords<Claim>(current => {
            const stored = current.yard ?? emptyYardRecords();
            const records = yardRecordsForDay(stored, now);
            // A refusal writes nothing — bar a heal of the stamp it read
            // (`SaveService.getYardRecords` says why that one is written).
            const healOnly = records === stored ? {} : { yard: records };
            if (records.prizes.includes(prize.id)) {
                return {
                    patch: healOnly,
                    result: { ok: false, reason: 'owned', records, short: 0 },
                };
            }
            const next = claimYardPrize(records, prize.id, prize.cost);
            if (!next) {
                return {
                    patch: healOnly,
                    result: {
                        ok: false,
                        reason: 'short',
                        records,
                        short: prize.cost - records.tickets,
                    },
                };
            }
            return { patch: { yard: next }, result: { ok: true, records: next } };
        });
        if (!claim.ok) return { ...claim, prize };

        return { ok: true, prize, records: claim.records, delivery: await this.deliver(prize) };
    }

    /**
     * Deliver everything the ledger says is owned. The backfill for a tab
     * that died between paying and delivering: the grant id refuses a second
     * piece and the unlock list refuses a second phrase, so running this on
     * every visit hands over nothing twice. Returns the ledger it read.
     */
    async reconcile(): Promise<YardRecords> {
        const ledger = await this.ledger();
        for (const id of ledger.prizes) {
            const prize = getYardPrize(id);
            if (prize) await this.deliver(prize);
        }
        return ledger;
    }

    private async deliver(prize: YardPrize): Promise<YardDelivery> {
        if (prize.kind === 'phrase' && prize.phraseId) {
            const phraseId = prize.phraseId;
            await this.records.addQuickChatUnlocks([phraseId]);
            // The chat reads its unlock set once, at boot; this is the same
            // union it would compute on the next one, so the phrase is on the
            // Quick Chat menu now rather than after a reload.
            if (!this.chat.unlockedPhraseIds().has(phraseId)) {
                this.chat.unlockedPhraseIds.update(set => new Set([...set, phraseId]));
            }
            return 'unlocked';
        }
        if (prize.kind === 'ware') {
            return (await this.homes.takePrize(prize.id)) ? 'home' : 'delivered';
        }
        // `yard-prizes.spec.ts` holds every furniture prize to a registry row,
        // so the missing-id branch is unreachable; it reports owed rather
        // than claiming a delivery that did not happen.
        if (!prize.furnitureId) return 'owed';
        // Non-interactive for the pond's reason (FishingService.buyPrize): the
        // make-room panel offers "leave it behind", and leaving a prize behind
        // from inside the shop that just sold it is a click that settles the
        // grant for good. With no room it stays owed for the hub-entry drain.
        const placed = await this.grants.grant({
            id: yardPrizeGrantId(prize.id),
            itemId: prize.furnitureId,
            source: 'yard',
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
