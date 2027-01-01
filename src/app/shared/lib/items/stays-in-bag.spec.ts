import { EGG_ITEM_ID, ITEM_REGISTRY } from '../../config/item-registry';
import { isHeldForClient, staysInBag, staysOffFloor } from './stays-in-bag';

const BOX = 'box_deluxe';
const own = { itemKey: BOX, count: 1 };
const stuck = { ...own, sticky: true };

describe('what stays in the run bag', () => {
    it('keeps the Egg, with or without a client', () => {
        const bag = [{ itemKey: EGG_ITEM_ID, count: 1 }];
        expect(staysInBag(EGG_ITEM_ID, bag)).toBe(true);
        // The Egg is not a client's, so what asks only about clients lets it go.
        expect(isHeldForClient(EGG_ITEM_ID, bag, [BOX])).toBe(false);
    });

    it("keeps a client's box, and never the player's own", () => {
        expect(staysInBag(BOX, [own], [BOX])).toBe(true);
        expect(staysInBag(BOX, [own])).toBe(false);
        expect(staysInBag(BOX, [own], [])).toBe(false);
        expect(staysInBag('oran_berry', [own, { itemKey: 'oran_berry', count: 1 }], [BOX])).toBe(false);
    });

    it('lets a box go while one stays behind for every client, a stuck one counting', () => {
        expect(staysInBag(BOX, [own, own], [BOX])).toBe(false);
        expect(staysInBag(BOX, [own, stuck], [BOX])).toBe(false);
        expect(staysInBag(BOX, [own, own], [BOX, BOX])).toBe(true);
        expect(staysInBag(BOX, [own, own, own], [BOX, BOX])).toBe(false);
    });
});

describe('what the player’s hand never lets go of on a floor', () => {
    it('is the Egg, a client’s box and every item that gives a form (docs 109 and 113)', () => {
        const formeItems = Object.values(ITEM_REGISTRY).filter(item => item.formeFor).map(item => item.id);
        expect(formeItems).toEqual(expect.arrayContaining(['red_orb', 'dna_splicers', 'n_solarizer', 'n_lunarizer']));
        for (const itemKey of [EGG_ITEM_ID, ...formeItems]) expect(staysOffFloor(itemKey, [{ itemKey, count: 1 }]), itemKey).toBe(true);
        expect(staysOffFloor(BOX, [own], [BOX])).toBe(true);
        expect(staysOffFloor(BOX, [own])).toBe(false);
    });

    it('lets an orb into a hand, where it works', () => {
        expect(staysInBag('red_orb', [{ itemKey: 'red_orb', count: 1 }])).toBe(false);
    });
});
