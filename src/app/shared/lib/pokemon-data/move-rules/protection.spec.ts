import { mechanicsOf, moveRuleInput } from '../pmd-move-mechanics';
import { PROTECTION_MOVE_IDS, protectionRule } from './protection';

describe('move rules: protection', () => {
    it('holds the protecting states and the Decoy, and not the reactive ones', () => {
        for (const name of ['Protect', 'Detect', 'Reflect', 'Light Screen', 'Safeguard', 'Mist', 'Substitute', 'Shed Tail']) {
            const input = moveRuleInput(name);
            expect(protectionRule.matches(input, mechanicsOf(input)), name).toBe(true);
        }
        for (const name of ['Counter', 'Endure', 'Tackle']) {
            const input = moveRuleInput(name);
            expect(protectionRule.matches(input, mechanicsOf(input)), name).toBe(false);
        }
    });

    it('keys its list by dex id', () => {
        for (const id of PROTECTION_MOVE_IDS) expect(moveRuleInput(id).dex?.id, id).toBe(id);
    });
});
