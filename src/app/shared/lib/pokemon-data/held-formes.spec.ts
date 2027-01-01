import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { ITEM_REGISTRY, describeItem, isFormeItem, isHeldBackItem } from '../../config/item-registry';
import { isTradeable } from '../items/item-trade';
import { DEPOSIT_BOXES } from '../../config/deposit-box.config';
import { depositBoxPrizesFor } from '../items/deposit-box';
import { isNeverCraftable } from '../craft-resolver/craft-catalog';
import { currentFormeSpecies, entryFormeSpecies, formeMoveType, heldFormeTarget, isBattleFormeOf } from './battle-formes';
import { HELD_FORMES, heldFormeByItem, isPrimalForme, townFormeOf, townFormeSpecies } from './held-formes';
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
        const items = Object.values(ITEM_REGISTRY).filter(item => item.formeFor && !item.formeFusion).map(item => item.id);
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

describe('Ogerpon’s masks (doc 109 §11)', () => {
    const MASKS = HELD_FORMES.filter(row => row.mask);

    it('are the three, each with the official type and ability and plain Ogerpon’s stats', () => {
        expect(MASKS.map(row => {
            const dex = gen.species.get(row.forme)!;
            expect(dex.baseStats, row.forme).toEqual(gen.species.get('Ogerpon')!.baseStats);
            return [row.itemName, [...dex.types], dex.abilities[0]];
        })).toEqual([
            ['Wellspring Mask', ['Grass', 'Water'], 'Water Absorb'],
            ['Hearthflame Mask', ['Grass', 'Fire'], 'Mold Breaker'],
            ['Cornerstone Mask', ['Grass', 'Rock'], 'Sturdy'],
        ]);
        // No Terastal forme is reachable.
        expect(HELD_FORMES.some(row => row.forme.includes('Tera'))).toBe(false);
    });

    it.each(MASKS.map(row => [row.itemId, row] as const))('%s: the item’s words are the dex’s and the table’s', (itemId, row) => {
        const dex = gen.species.get(row.forme)!;
        expect(ITEM_REGISTRY[itemId].formeMask).toEqual({ type: dex.types[1], ability: dex.abilities[0] });
        expect(row.moveTypes).toEqual({ ivycudgel: dex.types[1] });
        expect(formeMoveType('Ogerpon', row.forme, 'Ivy Cudgel')).toBe(dex.types[1]);
        expect(formeMoveType('Ogerpon', undefined, 'Ivy Cudgel')).toBeUndefined();
        expect(describeItem(itemId)).toBe(`An Ogerpon holding it is Grass- and ${dex.types[1]}-type with ${dex.abilities[0]}, its Ivy Cudgel is ${dex.types[1]}-type, and all its moves are 20% stronger. Foes cannot take it, and a fallen team keeps it.`);
        expect(isHeldBackItem(ITEM_REGISTRY[itemId])).toBe(!BALANCE.ogerponMasks.dropsEnabled);
    });

    it('all three are hers on the wire, in town and when one replaces another', () => {
        for (const row of MASKS) {
            expect(isBattleFormeOf('Ogerpon', row.forme)).toBe(true);
            expect(currentFormeSpecies('Ogerpon', row.forme)).toBe(row.forme);
            expect(isBattleFormeOf('Dialga', row.forme)).toBe(false);
            expect(townFormeSpecies('Ogerpon', townFormeOf({ species: 'Ogerpon', heldItem: row.itemId }))).toBe(row.forme);
            expect(heldFormeTarget({ species: 'Ogerpon', heldItem: null, formeSpecies: row.forme })).toBe('Ogerpon');
            for (const other of MASKS) {
                expect(heldFormeTarget({ species: 'Ogerpon', heldItem: other.itemId, formeSpecies: row.forme }))
                    .toBe(other === row ? null : other.forme);
            }
        }
    });
});

describe('the forme an item gives by itself', () => {
    it('is its own species’, while held, in a dungeon and in town', () => {
        const dialga = { species: 'Dialga', moves: [], heldItem: 'adamant_crystal' };
        expect(entryFormeSpecies(dialga)).toBe('Dialga-Origin');
        expect(entryFormeSpecies({ ...dialga, heldItem: 'lustrous_globe' })).toBe('Dialga');
        expect(entryFormeSpecies({ ...dialga, heldItem: null })).toBe('Dialga');
        // The leader has to act with an orb, so holding it changes nothing by itself.
        expect(entryFormeSpecies({ species: 'Kyogre', moves: [], heldItem: 'blue_orb' })).toBe('Kyogre');
        expect(townFormeOf({ species: 'Kyogre', heldItem: 'blue_orb' })).toBe('Primal');
        expect(townFormeOf({ species: 'Dialga', heldItem: 'adamant_crystal' })).toBe('Origin');
        expect(townFormeOf({ species: 'Dialga', heldItem: 'blue_orb' })).toBe('');
        expect(townFormeSpecies('Dialga', 'Origin')).toBe('Dialga-Origin');
        expect(townFormeSpecies('Dialga', 'Primal')).toBeUndefined();
    });

    it('comes and goes with the hand, and leaves every other forme alone', () => {
        expect(heldFormeTarget({ species: 'Dialga', heldItem: 'adamant_crystal' })).toBe('Dialga-Origin');
        expect(heldFormeTarget({ species: 'Dialga', heldItem: 'adamant_crystal', formeSpecies: 'Dialga-Origin' })).toBeNull();
        expect(heldFormeTarget({ species: 'Dialga', heldItem: null, formeSpecies: 'Dialga-Origin' })).toBe('Dialga');
        expect(heldFormeTarget({ species: 'Dialga', heldItem: null })).toBeNull();
        expect(heldFormeTarget({ species: 'Meloetta', heldItem: null, formeSpecies: 'Meloetta-Pirouette' })).toBeNull();
    });
});
