import { getPMDMove } from '../pmd-move-adapter';
import { mechanicsOf, moveRuleInput } from '../pmd-move-mechanics';
import { rangeRule, resolvePriority, resolveRange } from './range';

describe('move rules: range', () => {
    it("reads the dex priority and the adapter's range", () => {
        expect(resolvePriority(moveRuleInput('Quick Attack'))).toEqual({ value: 1, source: 'dex' });
        expect(resolvePriority(moveRuleInput('Tackle')).value).toBe(0);
        expect(resolveRange(moveRuleInput('Surf')).value).toBe(getPMDMove('Surf').range);
    });

    it('says whether the range is an override, canon, a rule or the classifier', () => {
        expect(resolveRange(moveRuleInput('Surf')).source).toBe('eos');
        // Jet Punch's dash is §4.2's rule; Raging Bull's front tile is the classifier's shape.
        expect(resolveRange(moveRuleInput('Jet Punch')).source).toBe('rule');
        expect(resolveRange(moveRuleInput('Raging Bull')).source).toBe('dex');
        const pinned = { ...moveRuleInput('Surf'), override: { range: 'room' as const } };
        expect(resolveRange(pinned).source).toBe('override');
        // The owner's choice, over its Explorers row (pmd-chosen-ranges.ts).
        expect(resolveRange(moveRuleInput('Hyper Voice'))).toEqual({ value: 'around-1', source: 'override' });
    });

    it('takes a priority override over the dex', () => {
        const input = { ...moveRuleInput('Quick Attack'), mechanics: { priority: 0 } };
        expect(resolvePriority(input)).toEqual({ value: 0, source: 'override' });
    });

    it('holds an area move and a damaging priority move, not a status priority move', () => {
        for (const name of ['Surf', 'Quick Attack', 'Jet Punch']) {
            const input = moveRuleInput(name);
            expect(rangeRule.matches(input, mechanicsOf(input)), name).toBe(true);
        }
        for (const name of ['Tackle', 'Protect']) {
            const input = moveRuleInput(name);
            expect(rangeRule.matches(input, mechanicsOf(input)), name).toBe(false);
        }
    });
});
