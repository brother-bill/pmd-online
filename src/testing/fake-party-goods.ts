import type { Provider } from '@angular/core';
import { PartyGoodsService } from '../app/core/services/party-goods/party-goods.service';
import { BALANCE } from '../app/shared/config/balance.config';
import { countedItems, type ReceivedGoods } from '../app/shared/lib/records/received-goods';

/** `PartyGoodsService` with no save behind it: a day's room to set, and what was recorded, in order. */
export class FakePartyGoods implements Pick<PartyGoodsService, 'refresh' | 'record'> {
    left: number = BALANCE.partyGoods.itemsPerDay;
    readonly recorded: ReceivedGoods[] = [];

    readonly room = (): number => this.left;

    async refresh(): Promise<number> {
        return this.left;
    }

    async record(goods: readonly ReceivedGoods[]): Promise<void> {
        this.recorded.push(...goods);
        this.left = Math.max(0, this.left - countedItems(goods));
    }

    provider(): Provider {
        return { provide: PartyGoodsService, useValue: this };
    }
}
