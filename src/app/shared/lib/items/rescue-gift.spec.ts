import { relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RESCUE_GIFT_ITEM_IDS } from '@singularity/pmd-contracts';
import { APP_ROOT, appSourceFiles, appSourceText } from '../../../../testing/app-sources';
import { EGG_ITEM_ID, ITEM_REGISTRY } from '../../config/item-registry';
import { DEPOSIT_BOX_IDS } from '../../config/deposit-box.config';
import { TREASURE_BOX } from '../../config/treasure-box.config';
import { isRescueGiftItem, staysWithItsFinder } from './rescue-gift';

/**
 * The Egg never travels by rescue (doc 91 §8), nor an exclusive item (doc 88
 * §9 Q5): pmd-contracts' generated list holds every registry item but Poké
 * and the Egg, so the app's one check leaves both out, and nothing else
 * reads the list.
 */
describe('isRescueGiftItem', () => {
    it("is the contract's list without the Egg or an exclusive item", () => {
        expect(isRescueGiftItem(EGG_ITEM_ID)).toBe(false);
        // Doc 88 §9 Q5: an exclusive item never passes between players.
        const exclusive = (id: string) => ITEM_REGISTRY[id]?.category === 'exclusive';
        expect(RESCUE_GIFT_ITEM_IDS.filter(exclusive).length).toBeGreaterThan(600);
        for (const id of RESCUE_GIFT_ITEM_IDS) {
            expect(isRescueGiftItem(id), id).toBe(id !== EGG_ITEM_ID && !exclusive(id) && id !== TREASURE_BOX.id);
        }
        expect(isRescueGiftItem('poke_money')).toBe(false);
        expect(isRescueGiftItem('no-such-item')).toBe(false);
    });

    it('refuses the Treasure Box whatever the list says, and a deposit box only if the list does (doc 88 §9 Q5)', () => {
        // The contract's list is generated from the registry, so its next
        // refresh may hold the box: the refusal is the app's own.
        expect(staysWithItsFinder(TREASURE_BOX.id)).toBe(true);
        expect(isRescueGiftItem(TREASURE_BOX.id)).toBe(false);
        for (const id of DEPOSIT_BOX_IDS) expect(staysWithItsFinder(id), id).toBe(false);
        expect(staysWithItsFinder(EGG_ITEM_ID)).toBe(true);
        expect(staysWithItsFinder('grass_silk')).toBe(true);
        expect(staysWithItsFinder('oran_berry')).toBe(false);
    });

    it("is the only reader of the contract's check", () => {
        const direct = appSourceFiles('src/app', { extensions: ['.ts'] })
            .map(file => ({ file: relative(APP_ROOT, file).split('\\').join('/'), text: appSourceText(file) }))
            .filter(({ file, text }) => /\bisRescueGiftItemId\b/.test(text) && file !== 'src/app/shared/lib/items/rescue-gift.ts')
            .map(({ file }) => file);
        expect(direct, 'use isRescueGiftItem (shared/lib/items/rescue-gift.ts), which leaves the Egg out').toEqual([]);
    });
});
