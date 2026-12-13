import { getMoveMechanics, moveRuleInput } from '../pmd-move-mechanics';
import { resolveSwapsBehind, TEAMMATE_SWAP_MOVE_IDS } from './teammate-swap';

describe('move rules: the trade with the teammate behind', () => {
    it('holds Volt Switch and its Water twin Flip Turn, by this file’s table', () => {
        expect(TEAMMATE_SWAP_MOVE_IDS).toEqual(['voltswitch', 'flipturn']);
        for (const name of ['Volt Switch', 'Flip Turn']) {
            expect(resolveSwapsBehind(moveRuleInput(name)), name).toEqual({ value: true, source: 'rule' });
            expect(getMoveMechanics(name).swapsBehind, name).toBe(true);
        }
    });

    it('leaves U-turn as plain damage, as Explorers of Sky plays it, and the dex’s other self-switchers out', () => {
        for (const name of ['U-turn', 'Baton Pass', 'Parting Shot', 'Tackle']) {
            expect(resolveSwapsBehind(moveRuleInput(name)), name).toEqual({ value: false, source: 'dex' });
        }
    });

    it('takes an override over the table', () => {
        const input = { ...moveRuleInput('Volt Switch'), mechanics: { swapsBehind: false } };
        expect(resolveSwapsBehind(input)).toEqual({ value: false, source: 'override' });
    });
});
