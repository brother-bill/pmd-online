import { DEPOSIT_BOXES } from '../../config/deposit-box.config';
import { ITEM_REGISTRY } from '../../config/item-registry';
import { evolutionStallDungeons, itemSources } from './treasure-rates';

/**
 * `itemSources`: where the Luminous Spring tells a player an item comes from
 * (player reports 2026-12-04). It reads the published odds, so each place it
 * names is a place the real draws can give the item.
 */
describe('itemSources', () => {
    it('sends a Moon Stone hunter to the common evolution shops and the Pretty Box', () => {
        const sources = itemSources('moon_stone');
        expect(sources.stallDungeons).toEqual(evolutionStallDungeons('common'));
        expect(sources.stallDungeons).toContain('crystal-crossing');
        expect(sources.boxes.map(box => box.boxId)).toEqual(['box_pretty']);
        expect(sources.boxes[0]).toEqual({ boxId: 'box_pretty', tier: 2, onFloors: false, inChambers: true });
        expect(sources.floor).toBe(false);
        expect(sources.greenCounter).toBe(false);
    });

    it('sends a Razor Fang hunter to the special evolution shops and the Shiny and Deluxe Boxes', () => {
        const sources = itemSources('razor_fang');
        expect(sources.stallDungeons).toEqual(evolutionStallDungeons('special'));
        expect(sources.boxes.map(box => box.boxId)).toEqual(['box_shiny', 'box_deluxe']);
    });

    it('a treasure-band item is never sold, only boxed', () => {
        const sources = itemSources('sun_ribbon');
        expect(sources.stallDungeons).toEqual([]);
        expect(sources.boxes.map(box => box.boxId)).toEqual(['box_deluxe']);
    });

    it('the Luminous Ribbon comes from the floor boxes and the town counter', () => {
        const sources = itemSources('luminous_ribbon');
        const tier1 = DEPOSIT_BOXES.filter(box => box.tier === 1).map(box => box.id);
        expect(sources.boxes.map(box => box.boxId)).toEqual(tier1);
        expect(sources.boxes.every(box => box.onFloors && box.inChambers)).toBe(true);
        expect(sources.greenCounter).toBe(true);
        expect(sources.stallDungeons).toEqual([]);
    });

    it('every evolution item has somewhere to come from', () => {
        for (const item of Object.values(ITEM_REGISTRY).filter(row => row.evolutionItem)) {
            const sources = itemSources(item.id);
            const anywhere =
                sources.floor ||
                sources.stallDungeons.length > 0 ||
                sources.boxes.length > 0 ||
                sources.greenCounter ||
                sources.importStall;
            expect(anywhere, item.id).toBe(true);
        }
    });
});
