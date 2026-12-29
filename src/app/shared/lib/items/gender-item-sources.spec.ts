import { afterEach, describe, expect, it } from 'vitest';
import { TRADE_RULES, isVaultEligible } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { DEPOSIT_BOXES } from '../../config/deposit-box.config';
import { MIRROR_RIBBON_ID, describeItem, getItemDef, isHeldBackItem } from '../../config/item-registry';
import { dungeonStallCandidates } from '../../config/shops/kecleon-shop.config';
import { evolutionStallStock } from '../../config/shops/evolution-stall.config';
import { dailyShopCandidates } from '../../config/shops/shop.config';
import { isNeverCraftable } from '../craft-resolver/craft-catalog';
import { depositBoxPrizes, depositBoxPrizesFor, openDepositBox } from './deposit-box';
import { evolutionItemsInBand, itemsInBand } from './evolution-bands';
import { evolutionStallShelfOdds } from './treasure-rates';

/** Where a Mirror Ribbon comes from (doc 111 §4): nowhere, until its switch is on. */
const switches = BALANCE.genderItem as { dropsEnabled: boolean };
const shipped = switches.dropsEnabled;
afterEach(() => void (switches.dropsEnabled = shipped));

const SEEDS = Array.from({ length: 800 }, (_, i) => i * 7919 + 1);
const onShelf = (band: 'common' | 'special') =>
    SEEDS.filter(seed => evolutionStallStock(seed, 70, band).some(ware => ware.itemKey === MIRROR_RIBBON_ID)).length;
const boxes = () => DEPOSIT_BOXES.map(box => box.id).filter(id => depositBoxPrizesFor(id).includes(MIRROR_RIBBON_ID));
const opened = (box: string) => new Set(Array.from({ length: 100 }, (_, i) => openDepositBox(box, i / 100)));

describe('the Mirror Ribbon’s sources', () => {
    it('ships switched off, until the server knows the item', () => {
        expect(shipped).toBe(false);
    });

    it('off: no stall sells one and no box holds one', () => {
        switches.dropsEnabled = false;
        expect(isHeldBackItem(getItemDef(MIRROR_RIBBON_ID)!)).toBe(true);
        expect([onShelf('common'), onShelf('special'), ...boxes()]).toEqual([0, 0]);
        expect(depositBoxPrizes(2)).not.toContain(MIRROR_RIBBON_ID);
        for (const { id } of DEPOSIT_BOXES) expect(opened(id).has(MIRROR_RIBBON_ID), id).toBe(false);
    });

    it('on: the special stalls, and the Shiny and Deluxe Boxes, each as likely as any item there', () => {
        switches.dropsEnabled = true;
        expect(itemsInBand('special')).toHaveLength(evolutionItemsInBand('special').length + 1);
        expect(onShelf('common')).toBe(0);
        expect(onShelf('special') / SEEDS.length).toBeCloseTo(evolutionStallShelfOdds(MIRROR_RIBBON_ID, 'special'), 1);
        expect(evolutionStallShelfOdds(MIRROR_RIBBON_ID, 'special')).toBe(evolutionStallShelfOdds('dawn_stone', 'special'));
        expect(boxes().sort()).toEqual(['box_deluxe', 'box_shiny']);
        expect(opened('box_shiny').has(MIRROR_RIBBON_ID)).toBe(true);
    });

    it('either way: never a counter, an ordinary stall, a floor, a recipe, the market or the Vault', () => {
        for (const on of [false, true]) {
            switches.dropsEnabled = on;
            const row = getItemDef(MIRROR_RIBBON_ID)!;
            expect([row.shopWeight, row.stallWeight, row.floorLoot, row.vaultEligible]).toEqual([0, 0, undefined, false]);
            expect(dailyShopCandidates('items').some(([id, pricing]) => id === MIRROR_RIBBON_ID && pricing.shopWeight > 0)).toBe(false);
            expect(dungeonStallCandidates(100).map(({ key }) => key)).not.toContain(MIRROR_RIBBON_ID);
            expect(isNeverCraftable(MIRROR_RIBBON_ID)).toBe(true);
            expect(Object.hasOwn(TRADE_RULES, MIRROR_RIBBON_ID)).toBe(false);
            expect(isVaultEligible(MIRROR_RIBBON_ID)).toBe(false);
        }
    });

    it('says what it does and that it is used up', () => {
        expect(describeItem(MIRROR_RIBBON_ID)).toMatch(/Used in town.*male or female becomes the other.*used up/);
    });
});
