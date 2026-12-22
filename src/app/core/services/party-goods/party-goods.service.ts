import { Injectable, computed, inject, signal } from '@angular/core';
import {
    countedItems,
    emptyReceivedGoods,
    receivedRoom,
    type ReceivedGoods,
    type ReceivedGoodsRecord,
} from '../../../shared/lib/records/received-goods';
import { ServerClock } from '../clock/server-clock.service';
import { TownRecordsService } from '../town-ledger/town-records.service';

/**
 * The daily limit on goods from other players (doc 100 §4.8), for the four
 * doors they come through: a trade, a throw, a dungeon floor and a rescue's
 * thank-you. Each door asks for the room before the goods move and records
 * them once they have.
 *
 * The rule is this game's own, about what THIS player takes in, so it holds
 * whatever build the other player runs.
 *
 * `room()` is synchronous because a dungeon step cannot wait for the
 * database: it answers from the record as last read (`refresh()`, called
 * where a floor, a trade or a town visit begins) less what is still being
 * written.
 */
@Injectable({ providedIn: 'root' })
export class PartyGoodsService {
    private readonly town = inject(TownRecordsService);
    private readonly clock = inject(ServerClock);

    private readonly stored = signal<ReceivedGoodsRecord>(emptyReceivedGoods());
    /** Items recorded whose write has not landed yet. */
    private readonly writing = signal(0);

    /** How many more items this player may take from others today. */
    readonly room = computed(() => {
        // The day is the clock's: reading it here re-opens the room at the rollover.
        this.clock.gameDay();
        return Math.max(0, receivedRoom(this.stored(), this.clock.now()) - this.writing());
    });

    /** Read the save again and answer the room. A save swap or another tab may have moved it. */
    async refresh(): Promise<number> {
        this.stored.set(await this.town.receivedGoods());
        return this.room();
    }

    /** Goods that arrived. The room shrinks at once, before the write lands. */
    async record(goods: readonly ReceivedGoods[]): Promise<void> {
        const items = countedItems(goods);
        this.writing.update(count => count + items);
        try {
            this.stored.set(await this.town.recordReceivedGoods(goods));
        } finally {
            this.writing.update(count => count - items);
        }
    }
}
