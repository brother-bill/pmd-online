import { relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isRescueGiftItemId } from '@singularity/pmd-contracts';
import { APP_ROOT, appSourceFiles, appSourceText } from '../../../../testing/app-sources';
import { EGG_ITEM_ID, ITEM_REGISTRY, SEALED_KEY_ITEM_ID, WATERING_CAN_ID } from '../../config/item-registry';
import { DEPOSIT_BOX_IDS } from '../../config/deposit-box.config';
import { TREASURE_BOX } from '../../config/treasure-box.config';
import { isTradeable } from './item-trade';
import { isRescueGiftItem } from './rescue-gift';

/**
 * A rescue's thank-you and its SOS offer follow the trade table (doc 100
 * §4.8). Nothing here counts the contract's generated list: it is
 * regenerated from the registry on its own schedule, and may hold more or
 * fewer items than this build.
 */
describe('isRescueGiftItem', () => {
    it('never lets a rescue carry what a trade refuses, whatever the contract lists', () => {
        for (const id of Object.keys(ITEM_REGISTRY)) {
            expect(isRescueGiftItem(id), id).toBe(isTradeable(id) && isRescueGiftItemId(id));
        }
    });

    it('refuses the Egg, an exclusive item, the boxes, tools, the Key and Poké', () => {
        for (const id of [
            EGG_ITEM_ID, 'grass_silk', TREASURE_BOX.id, ...DEPOSIT_BOX_IDS, WATERING_CAN_ID, SEALED_KEY_ITEM_ID, 'poke_money', 'no-such-item',
        ]) {
            expect(isRescueGiftItem(id), id).toBe(false);
        }
    });

    it('still carries what players do send: a berry, a seed, a held item', () => {
        for (const id of ['oran_berry', 'reviver_seed', 'power_band']) expect(isRescueGiftItem(id), id).toBe(true);
    });

    it("is the only reader of the contract's check", () => {
        const direct = appSourceFiles('src/app', { extensions: ['.ts'] })
            .map(file => ({ file: relative(APP_ROOT, file).split('\\').join('/'), text: appSourceText(file) }))
            .filter(({ file, text }) =>
                /\bisRescueGiftItemId\b/.test(text) &&
                file !== 'src/app/shared/lib/items/rescue-gift.ts' &&
                file !== 'src/app/shared/lib/items/rescue-gift.spec.ts')
            .map(({ file }) => file);
        expect(direct, 'use isRescueGiftItem (shared/lib/items/rescue-gift.ts), which follows the trade table').toEqual([]);
    });
});
