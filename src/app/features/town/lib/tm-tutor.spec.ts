import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { CRAFT_RECIPES } from '../../../shared/config/craft-recipes.config';
import { ITEM_REGISTRY } from '../../../shared/config/item-registry';
import { TM_TUTOR_MATERIALS, canPayTutor, tmMoves, tmTutorCost, tmTutorMoves } from './tm-tutor';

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
});
