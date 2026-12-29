import { describe, expect, it } from 'vitest';
import { ITEM_REGISTRY, describeItem, isFormeItem } from '../../config/item-registry';
import { isTradeable } from '../items/item-trade';
import { DEPOSIT_BOXES } from '../../config/deposit-box.config';
import { depositBoxPrizesFor } from '../items/deposit-box';
import { isNeverCraftable } from '../craft-resolver/craft-catalog';
import { HELD_FORMES, heldFormeByItem, isPrimalForme } from './held-formes';
import {
    bodyFaceSpecies,
    megaEligibility,
    megaFormeByDisplayName,
    megaFormeByName,
    megaFormes,
    primalFormes,
    primalSpeciesOf,
    resolveMega,
} from './pmd-mega';
import { pmdGenerations } from './pmd-generations';

/**
 * Formes a held item gives (doc 109): the table against the dex and the item
 * registry, and the Primals on the Mega path.
 */

const gen = pmdGenerations.get(9);
const PRIMALS = HELD_FORMES.filter(row => row.how === 'action');

describe('HELD_FORMES', () => {
    it.each(HELD_FORMES.map(row => [row.forme, row] as const))('%s is the dex’s forme of its species, by its item', (_forme, row) => {
        const forme = gen.species.get(row.forme)!;
        expect(forme.name).toBe(row.forme);
        expect(forme.baseSpecies).toBe(row.species);
        expect((forme as { requiredItem?: string }).requiredItem).toBe(row.itemName);
        const item = ITEM_REGISTRY[row.itemId];
        expect(item).toMatchObject({ name: row.itemName, category: 'held', formeFor: row.species });
        expect(heldFormeByItem(row.itemId)).toBe(row);
    });

    it('has a row for every forme item, and one item a row', () => {
        const items = Object.values(ITEM_REGISTRY).filter(item => item.formeFor).map(item => item.id);
        expect(items.sort()).toEqual(HELD_FORMES.map(row => row.itemId).sort());
        expect(new Set(items).size).toBe(HELD_FORMES.length);
    });
});

describe('a forme item comes from its boss and nowhere else (doc 109 §3, §4)', () => {
    it.each(HELD_FORMES.map(row => row.itemId))('%s has no weight, no price, no trade and no recipe', itemId => {
        const item = ITEM_REGISTRY[itemId];
        expect(item).toMatchObject({ shopWeight: 0, stallWeight: 0, buyPrice: 0, sellPrice: 0, vaultEligible: false });
        expect(item.floorLoot).toBeUndefined();
        // The Mega counter and the best deposit boxes take whatever is marked.
        expect(item.megaStone).toBeUndefined();
        expect(isFormeItem(itemId)).toBe(true);
        expect(isTradeable(itemId)).toBe(false);
        expect(isNeverCraftable(itemId)).toBe(true);
        for (const box of DEPOSIT_BOXES) expect(depositBoxPrizesFor(box.id), box.id).not.toContain(itemId);
    });

    it.each(HELD_FORMES.map(row => [row.itemId, row.species] as const))('%s says whose it is', (itemId, species) => {
        expect(describeItem(itemId)).toContain(species);
        expect(describeItem(itemId)).toContain('Foes cannot take it');
    });
});

describe('the Primals ride the Mega path', () => {
    it.each(PRIMALS.map(row => [row.species, row] as const))('Primal %s has the dex’s stats, types and ability', (species, row) => {
        const forme = megaFormeByName(species, 'Primal')!;
        const dex = gen.species.get(row.forme)!;
        expect(forme).toMatchObject({
            megaSpecies: row.forme,
            forme: 'Primal',
            displayName: `Primal ${species}`,
            types: [...dex.types],
            ability: dex.abilities[0],
        });
        expect(megaFormeByDisplayName(species, `Primal ${species}`)).toBe(forme);
        expect(resolveMega(species, row.itemId)).toBe(forme);
        expect(megaEligibility(species, row.itemId, [])).toBe(forme);
        expect(isPrimalForme(forme.forme)).toBe(true);
        expect(primalSpeciesOf(species, 'Primal')).toBe(row.forme);
        expect(bodyFaceSpecies(species, undefined, 'Primal')).toBe(row.forme);
    });

    it('takes its own orb, on its own species', () => {
        expect(megaEligibility('Kyogre', 'red_orb', [])).toBeUndefined();
        expect(megaEligibility('Groudon', 'blue_orb', [])).toBeUndefined();
        expect(megaEligibility('Dialga', 'blue_orb', [])).toBeUndefined();
        expect(megaEligibility('Groudon', null, [])).toBeUndefined();
    });

    it('is no Mega: the list the shop, the wiki and the boxes read is the stones’', () => {
        expect(megaFormes().some(mega => isPrimalForme(mega.forme))).toBe(false);
        expect(primalFormes().map(primal => primal.displayName)).toEqual(['Primal Kyogre', 'Primal Groudon']);
        expect(primalSpeciesOf('Charizard', 'Mega-X')).toBeUndefined();
        expect(primalSpeciesOf('Charizard', 'Primal')).toBeUndefined();
        expect(bodyFaceSpecies('Charizard', undefined, 'Mega-X')).toBe('Charizard');
    });

    it('Primal Groudon is Ground and Fire', () => {
        expect(megaFormeByName('Groudon', 'Primal')!.types).toEqual(['Ground', 'Fire']);
    });
});
