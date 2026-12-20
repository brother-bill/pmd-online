import { enInstant } from '../../../../testing/en-pack';
import { MOVE_ROW_POWER_DASH, moveRowAriaLabel, moveRowFacts, moveRowPower } from './move-row-label';

/**
 * A move row's accessible name (doc 85 §3), over the REAL English pack:
 * the move card's order, then the states, the chain and the rank.
 */
describe('moveRowAriaLabel', () => {
    const ember = { name: 'Ember', type: 'Fire', category: 'Special', power: 40, pp: { now: 22, max: 25 } } as const;

    it('says the move in the move card\'s order: name, type, category, power, PP', () => {
        expect(moveRowAriaLabel(ember, enInstant)).toBe('Ember, Fire, Special, power 40, 22 of 25 PP');
    });

    it('then its states, then the chain, then the rank, in that order', () => {
        const label = moveRowAriaLabel(
            {
                ...ember,
                states: ['sealed', 'Hits allies'],
                chain: 'next',
                rank: 'Rank 2 of 5, 32 of 50 points',
            },
            enInstant,
        );
        expect(label).toBe(
            'Ember, Fire, Special, power 40, 22 of 25 PP, sealed, Hits allies, linked to the next move, Rank 2 of 5, 32 of 50 points',
        );
    });

    it('says the chain\'s foot as linked to the move before', () => {
        expect(moveRowAriaLabel({ ...ember, chain: 'previous' }, enInstant)).toBe(
            'Ember, Fire, Special, power 40, 22 of 25 PP, linked to the move before',
        );
    });

    it('gives a Status move, and a move with no power, no power at all', () => {
        expect(
            moveRowAriaLabel({ name: 'Growl', type: 'Normal', category: 'Status', power: 0, pp: { now: 40, max: 40 } }, enInstant),
        ).toBe('Growl, Normal, Status, 40 of 40 PP');
        expect(
            moveRowAriaLabel({ name: 'Night Shade', type: 'Ghost', category: 'Special', power: 0, pp: null }, enInstant),
        ).toBe('Night Shade, Ghost, Special');
    });

    it('says no PP where the host has none, and skips an empty state', () => {
        expect(moveRowAriaLabel({ ...ember, pp: null, states: ['', 'On'] }, enInstant)).toBe(
            'Ember, Fire, Special, power 40, On',
        );
    });

    it('translates the category, power, PP and chain words through the caller', () => {
        const label = moveRowAriaLabel({ ...ember, chain: 'next' }, key => `<${key}>`);
        expect(label).toBe(
            'Ember, Fire, <story.moveDetails.category.Special>, <dungeon.hud.moves.row.power_aria>, ' +
                '<dungeon.hud.move.pp_aria>, <dungeon.hud.moves.row.linked_next>',
        );
    });
});

describe('moveRowPower and moveRowFacts', () => {
    it('prints a dash for Status and for no power, the number otherwise', () => {
        expect(moveRowPower('Status', 0)).toBeNull();
        expect(moveRowPower('Status', 30)).toBeNull();
        expect(moveRowPower('Physical', 0)).toBeNull();
        expect(moveRowPower('Physical', 40)).toBe(40);
        expect(MOVE_ROW_POWER_DASH).toBe('—');
    });

    it('reads the type, category and power off the move registry', () => {
        expect(moveRowFacts('Ember')).toEqual({ type: 'Fire', category: 'Special', power: 40 });
        expect(moveRowFacts('Growl')).toEqual({ type: 'Normal', category: 'Status', power: 0 });
    });
});
