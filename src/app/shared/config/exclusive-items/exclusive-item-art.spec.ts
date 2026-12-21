import { EXCLUSIVE_ITEM_ART, exclusiveItemTexture } from '../exclusive-item-art.config';
import { ITEM_REGISTRY } from '../item-registry';
import { exclusiveItemId } from './exclusive-item-id';

/**
 * Exclusive registry rows draw their icon from the art table (doc 88 §8
 * EX-7.3, #7097).
 *
 * Every surface draws an item by its `ItemDef.texture`: the bag and storage
 * through `itemIconChain` (`item-icon.ts`), the dungeon floor through
 * `floorItemImage` (`floor-item-art.ts`), the asset map's Items tab by the
 * registry row. So the one wiring an exclusive item needs is that its row's
 * `texture` IS `exclusiveItemTexture(eosName)`, EoS's own look
 * (`exclusive-item-art.config.ts`), and never a sprite picked by hand.
 *
 * Until EX-1 builds the first rows this checks none, and EX-1 inherits it:
 * each row it adds is held to the table here.
 */
describe('exclusive registry rows and the art table (doc 88 §8 EX-7)', () => {
    const rows = Object.values(ITEM_REGISTRY).filter(def => def.exclusive);

    it('draws every exclusive registry row with its table look', () => {
        for (const def of rows) {
            expect(def.texture, def.id).toBe(exclusiveItemTexture(def.exclusive!.eosName));
        }
    });

    it('gives every exclusive item a texture the asset path turns back into its table key', () => {
        // `itemIconChain` and the floor's loader both ask for `item/<texture>.png`.
        for (const art of EXCLUSIVE_ITEM_ART) {
            expect(`item/${exclusiveItemTexture(art.name)}.png`, art.name).toBe(art.key);
        }
    });

    /*
     * A row that is not the exclusive item, already under its bag id
     * (`exclusiveItemId`), would draw its own sprite there, and the item
     * could not land under that id. EX-1 renames one side of each; until
     * then they are named here, and the list only shrinks.
     */
    const TAKEN_BAG_IDS: Readonly<Record<string, string>> = {
        // EoS's Chansey-line 2-star item, and this game's garden trinket
        // (2026-11-18), crafted from a Lucky Clover and carried for a breed.
        lucky_charm: 'Lucky Charm',
    };

    it('leaves no other row under an exclusive bag id but the ones named', () => {
        const taken = EXCLUSIVE_ITEM_ART.flatMap(art => {
            const def = ITEM_REGISTRY[exclusiveItemId(art.name)];
            return def && def.exclusive?.eosName !== art.name ? [[def.id, art.name] as const] : [];
        });
        expect(Object.fromEntries(taken)).toEqual(TAKEN_BAG_IDS);
    });
});
