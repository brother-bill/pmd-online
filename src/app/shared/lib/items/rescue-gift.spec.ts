import { relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RESCUE_GIFT_ITEM_IDS } from '@singularity/pmd-contracts';
import { APP_ROOT, appSourceFiles, appSourceText } from '../../../../testing/app-sources';
import { EGG_ITEM_ID } from '../../config/item-registry';
import { isRescueGiftItem } from './rescue-gift';

/**
 * The Egg never travels by rescue (doc 91 §8): pmd-contracts' generated list
 * holds every registry item but Poké, the Egg included, so the app's one
 * check leaves it out and nothing else reads the list.
 */
describe('isRescueGiftItem', () => {
    it("is the contract's list without the Egg", () => {
        expect(isRescueGiftItem(EGG_ITEM_ID)).toBe(false);
        for (const id of RESCUE_GIFT_ITEM_IDS) {
            if (id !== EGG_ITEM_ID) expect(isRescueGiftItem(id), id).toBe(true);
        }
        expect(isRescueGiftItem('poke_money')).toBe(false);
        expect(isRescueGiftItem('no-such-item')).toBe(false);
    });

    it("is the only reader of the contract's check", () => {
        const direct = appSourceFiles('src/app', { extensions: ['.ts'] })
            .map(file => ({ file: relative(APP_ROOT, file).split('\\').join('/'), text: appSourceText(file) }))
            .filter(({ file, text }) => /\bisRescueGiftItemId\b/.test(text) && file !== 'src/app/shared/lib/items/rescue-gift.ts')
            .map(({ file }) => file);
        expect(direct, 'use isRescueGiftItem (shared/lib/items/rescue-gift.ts), which leaves the Egg out').toEqual([]);
    });
});
