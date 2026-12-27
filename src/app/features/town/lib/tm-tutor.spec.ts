import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { CRAFT_RECIPES } from '../../../shared/config/craft-recipes.config';
import { ITEM_REGISTRY } from '../../../shared/config/item-registry';
import {
    TM_TUTOR_MATERIALS,
    canPayTutor,
    tmMaterialSource,
    tmMoves,
    tmShortfall,
    tmTutorCost,
    tmTutorMoves,
} from './tm-tutor';

/**
 * Electivire's TM page (2026-12-10, epic #84): which moves, and what they
 * cost. The dialog's own spec drives the purchase.
 */
describe('the TM tutor (tm-tutor.ts)', () => {
    it('teaches every TM\'s move, the Discord thread\'s asks among them, and no retired TM\'s', () => {
        const moves = tmMoves();
        const tms = Object.values(ITEM_REGISTRY).filter(item => item.category === 'tm' && !item.retired);
        expect(moves).toHaveLength(tms.length);
        // Heat Wave's TM was retired and came back the same day as a Scarlet
        // and Violet TM (owner, 2026-12-12), with Thunder Punch beside it.
        for (const asked of ['Return', 'Work Up', 'Rest', 'Rain Dance', 'Agility', 'Heat Wave', 'Thunder Punch']) {
            expect(moves, asked).toContain(asked);
        }
        expect([...moves].sort((a, b) => a.localeCompare(b))).toEqual(moves);
    });

    it('lists only what the species can learn', async () => {
        const squirtle = await tmTutorMoves('Squirtle');
        expect(squirtle).toContain('Rain Dance');
        expect(squirtle).toContain('Surf');
        expect(squirtle).not.toContain('Flamethrower');
        expect(await tmTutorMoves('Not A Pokemon')).toEqual([]);
        // The thread's "Ogerpon can't learn Agility" is the learnset, not a
        // missing TM (doc 06 §3.10): the TM ships, Ogerpon's list lacks it.
        expect(tmMoves()).toContain('Agility');
        expect(await tmTutorMoves('Ogerpon')).not.toContain('Agility');
    });

    it("offers Deoxys's other forms the page Deoxys gets, and Alolan Ninetales its own", async () => {
        const deoxys = await tmTutorMoves('Deoxys');
        expect(deoxys.length).toBeGreaterThan(0);
        for (const form of ['Deoxys-Attack', 'Deoxys-Defense', 'Deoxys-Speed']) {
            expect(await tmTutorMoves(form), form).toEqual(deoxys);
        }
        expect(await tmTutorMoves('Ninetales')).toContain('Flamethrower');
        expect(await tmTutorMoves('Ninetales-Alola')).not.toContain('Flamethrower');
    });

    it('prices a move by its TM\'s tier', () => {
        expect(tmTutorCost('Rest')).toEqual(BALANCE.tmSupply.tutorCost[1]);
        expect(tmTutorCost('Scald')).toEqual(BALANCE.tmSupply.tutorCost[2]);
        expect(tmTutorCost('Hyper Beam')).toEqual(BALANCE.tmSupply.tutorCost[3]);
        expect(tmTutorCost('Tackle')).toEqual([]);
        expect(tmTutorCost('Heat Wave')).toEqual(BALANCE.tmSupply.tutorCost[2]);
        expect(tmTutorCost('Close Combat')).toEqual(BALANCE.tmSupply.tutorCost[3]);
    });

    it('asks only for CRAFTED materials: each one a material some recipe makes', () => {
        const crafted = new Set(
            CRAFT_RECIPES.filter(recipe => recipe.output.kind === 'item').map(recipe => recipe.output.id),
        );
        expect(TM_TUTOR_MATERIALS.length).toBeGreaterThan(0);
        for (const id of TM_TUTOR_MATERIALS) {
            expect(ITEM_REGISTRY[id]?.category, id).toBe('material');
            expect(crafted.has(id), `${id} is not crafted`).toBe(true);
        }
        // A dearer tier never asks for less.
        const total = (tier: 1 | 2 | 3) =>
            BALANCE.tmSupply.tutorCost[tier].reduce((sum, input) => sum + input.qty * ITEM_REGISTRY[input.itemId].buyPrice, 0);
        expect(total(1)).toBeLessThan(total(2));
        expect(total(2)).toBeLessThan(total(3));
    });

    it('pays only when every material is there in full', () => {
        const cost = tmTutorCost('Rest');
        const enough = new Map(cost.map(input => [input.itemId, input.qty]));
        expect(canPayTutor(cost, enough)).toBe(true);
        const short = new Map(enough);
        short.set(cost[0].itemId, cost[0].qty - 1);
        expect(canPayTutor(cost, short)).toBe(false);
        expect(canPayTutor([], enough)).toBe(false);
    });

    it('names how each tutor material is made, read off its one recipe', () => {
        for (const id of TM_TUTOR_MATERIALS) {
            const makers = CRAFT_RECIPES.filter(recipe => recipe.output.kind === 'item' && recipe.output.id === id);
            expect(makers, id).toHaveLength(1);
            const [recipe] = makers;
            expect(tmMaterialSource(id), id).toEqual({
                itemId: id,
                station: recipe.station,
                tools: recipe.tools ?? [],
                inputs: recipe.inputs,
                learn: recipe.learn,
            });
        }
        // The issue's chain: Nails at the table with a Hammer, from an Iron
        // Ingot, which is the Anvil and Tongs. Both are known from the start.
        expect(tmMaterialSource('nails')).toMatchObject({ station: 'table', tools: ['hammer'], learn: 'starter' });
        expect(tmMaterialSource('nails')?.inputs.map(input => input.itemId)).toEqual(['iron_ingot']);
        expect(tmMaterialSource('iron_ingot')).toMatchObject({ station: 'anvil', tools: ['tongs'], learn: 'starter' });
        // A raw material has no recipe.
        expect(tmMaterialSource('wood')).toBeUndefined();
        expect(tmMaterialSource('iron_ore')).toBeUndefined();
    });

    it('lists what an empty purse is short of, and follows Nails to the Iron Ingot', () => {
        const none = new Map<string, number>();
        expect(tmShortfall([BALANCE.tmSupply.tutorCost[1]], none).map(source => source.itemId)).toEqual([
            'plank',
            'nails',
            'iron_ingot',
        ]);
        const every = Object.values(BALANCE.tmSupply.tutorCost);
        expect(tmShortfall(every, none).map(source => source.itemId)).toEqual(['plank', 'nails', 'iron_ingot', 'cloth', 'glass']);
    });

    it('names only what is short, and an input only when none of it is held', () => {
        const tier1 = BALANCE.tmSupply.tutorCost[1];
        const paid = new Map(tier1.map(input => [input.itemId, input.qty]));
        expect(tmShortfall([tier1], paid)).toEqual([]);
        expect(tmShortfall([], new Map())).toEqual([]);

        // Planks in hand, Nails short: Nails, and the Iron Ingot behind them.
        const noNails = new Map([['plank', 99]]);
        expect(tmShortfall([tier1], noNails).map(source => source.itemId)).toEqual(['nails', 'iron_ingot']);
        // An ingot in storage is enough to make Nails, so it is not named.
        const withIngot = new Map([['plank', 99], ['iron_ingot', 1]]);
        expect(tmShortfall([tier1], withIngot).map(source => source.itemId)).toEqual(['nails']);
    });
});
