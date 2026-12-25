import { afterEach, describe, expect, it } from 'vitest';

import { usePacks } from '../../config/pack-assets';
import { getItemDef } from '../../config/item-registry';
import { isTradeableRow, tradeRowMost, wareOfRow, wareRow } from './ware-trade';

describe('a piece of the packs’ home on the trade table', () => {
    afterEach(() => usePacks(false));

    it('names a piece, a nature model, a wall and a floor, and nothing else', () => {
        for (const ware of ['410/R410_Arcade_Machine_2', 'nature/adventure-bush', 'Wall/155', 'Floor/3']) {
            expect(wareOfRow(wareRow(ware)), ware).toBe(ware);
            expect(getItemDef(wareRow(ware))).toBeUndefined();
        }
        for (const row of ['oran_berry', 'pack:', 'pack:Wall/x', 'pack:Window/1', 'pack:1/', 'pack:1/a/b', 'pack:1/<b>', 'pack:__proto__', `pack:1/${'a'.repeat(200)}`, 'pack:1/Chair:x']) expect(wareOfRow(row), row).toBeNull();
    });

    it('is tradeable only where the packs are on, and changes nothing for items', () => {
        expect(isTradeableRow('pack:1/R1_Chair_1')).toBe(false);
        usePacks();
        expect(isTradeableRow('pack:1/R1_Chair_1')).toBe(true);
        expect(isTradeableRow('oran_berry')).toBe(true);
        expect(isTradeableRow('poke_money')).toBe(false);
        expect(isTradeableRow('pack:nonsense')).toBe(false);
    });

    it('holds a bounded number of one ware', () => {
        expect(tradeRowMost('pack:1/R1_Chair_1', 8)).toBe(99);
    });
});
