import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { saveWithoutPokemon } from './save-without-pokemon';

const save = (roster: [string, number][], profile: Record<string, unknown> = {}) =>
    ({
        profile: { teamName: 'Team Tide', storyFlags: {}, money: 40, ...profile },
        roster: roster.map(([id, partySlot]) => ({ id, partySlot })),
        bag: [{ itemId: 'apple', qty: 2 }],
    }) as unknown as PmdSaveBlob;
const slots = (blob: PmdSaveBlob) => blob.roster.map(entry => [entry.id, entry.partySlot]);

describe('saveWithoutPokemon', () => {
    it('is the very same save when none of them is in it', () => {
        const blob = save([['hero', 0]], { heroRosterId: 'hero' });
        expect(saveWithoutPokemon(blob, new Set(['elsewhere']))).toBe(blob);
    });

    it('leaves out only the named ones, and nothing else of the save', () => {
        const blob = save([['hero', 0], ['a', 1], ['b', 2]], { heroRosterId: 'hero', partnerRosterId: 'a', quizNature: 'Bold' });
        const left = saveWithoutPokemon(blob, new Set(['b']));
        expect(slots(left)).toEqual([['hero', 0], ['a', 1]]);
        expect(left.profile).toEqual(blob.profile);
        expect(left.bag).toEqual(blob.bag);
        // The file as read is not changed by it.
        expect(blob.roster).toHaveLength(3);
    });

    it('gives the lead to the next in the party, and lets the story choose a new cast, when the hero and partner go', () => {
        const blob = save([['hero', 0], ['partner', 1], ['a', 2], ['b', -1]], { heroRosterId: 'hero', partnerRosterId: 'partner', quizNature: 'Bold' });
        const left = saveWithoutPokemon(blob, new Set(['hero', 'partner']));
        expect(slots(left)).toEqual([['a', 0], ['b', -1]]);
        expect(left.profile).toMatchObject({ heroRosterId: null, partnerRosterId: null, quizNature: null, money: 40 });
    });

    it('puts the hero back in front when only the leader goes', () => {
        const left = saveWithoutPokemon(save([['a', 0], ['hero', 1], ['b', 2]], { heroRosterId: 'hero' }), new Set(['a']));
        expect(slots(left)).toEqual([['hero', 0], ['b', 2]]);
    });
});
