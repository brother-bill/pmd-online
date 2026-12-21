import { describe, expect, it, vi } from 'vitest';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { tmItemId } from '../../../shared/config/item-registry';
import {
    TM_LEARNERS_NAMED,
    learnerNames,
    tmLearners,
    tmLearnersCellPhrase,
    tmLearnersLine,
    tmMoveOf,
    tmOtherLearnersLine,
    withoutMember,
} from './tm-learners';

/**
 * "Can any of my Pokémon learn this disc?" (Discord 12-11, owner-approved
 * 2026-12-19): the purple Kecleon's ✓ and Buy panel line, and Electivire's
 * "your other Pokémon" line. The dialogs' own specs draw them.
 */
describe('TM learners (tm-learners.ts)', () => {
    let next = 0;
    function mon(species: string, over: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
        return {
            id: `m${next++}`,
            species,
            dexNo: 1,
            level: 10,
            xp: 0,
            moves: ['Tackle'],
            partySlot: -1,
            isBossRecruit: false,
            recruitedAt: '2026-12-19T00:00:00.000Z',
            ...over,
        } as PmdRosterEntry;
    }

    /** Echoes the key and its params, so a line's shape can be read off. */
    const t = (key: string, params?: Record<string, string | number>): string => {
        if (key === 'story.shop.tm-learners.separator') return ', ';
        if (key === 'story.shop.tm-learners.and-more') return `${params!['names']} +${params!['more']}`;
        return params ? `${key} ${JSON.stringify(params)}` : key;
    };

    it('reads the move off a TM still sold, and nothing off anything else', () => {
        expect(tmMoveOf(tmItemId('Flamethrower'))).toBe('Flamethrower');
        expect(tmMoveOf('oran_berry')).toBeNull();
        expect(tmMoveOf('no_such_item')).toBeNull();
    });

    it('splits the roster into who can learn it and who already knows it, against the real dex', async () => {
        const charmander = mon('Charmander');
        const squirtle = mon('Squirtle');
        const knower = mon('Charizard', { moves: ['Flamethrower'] });
        const learners = await tmLearners('Flamethrower', [squirtle, knower, charmander]);
        expect(learners.can).toEqual([charmander]);
        expect(learners.knows).toEqual([knower]);
    });

    it('lists in the picker order: the party by slot first, then the rest by species', async () => {
        const storedAbra = mon('Abra');
        const partner = mon('Zubat', { partySlot: 1 });
        const leader = mon('Pikachu', { partySlot: 0 });
        const learners = await tmLearners('Rest', [storedAbra, partner, leader], async () => true);
        expect(learners.can.map(entry => entry.species)).toEqual(['Pikachu', 'Zubat', 'Abra']);
    });

    it('reads each species once, across calls that share a cache', async () => {
        const check = vi.fn(async () => true);
        const cache = new Map<string, Promise<boolean>>();
        const roster = [mon('Eevee'), mon('Eevee'), mon('Eevee', { level: 30 }), mon('Pidgey')];
        await tmLearners('Rest', roster, check, cache);
        await tmLearners('Rest', roster, check, cache);
        expect(check).toHaveBeenCalledTimes(2);
        await tmLearners('Protect', roster, check, cache);
        expect(check).toHaveBeenCalledTimes(4);
    });

    it('takes a failed learnset read as "cannot", never as a promise the disc would break', async () => {
        const learners = await tmLearners('Rest', [mon('Eevee')], () => Promise.reject(new Error('dex down')));
        expect(learners.can).toEqual([]);
    });

    it('names the first few and counts the rest', () => {
        const many = Array.from({ length: TM_LEARNERS_NAMED + 2 }, (_, i) => mon(`Mon${i}`));
        expect(learnerNames(many.slice(0, 2), t)).toBe('Mon0, Mon1');
        expect(learnerNames(many, t)).toBe('Mon0, Mon1, Mon2, Mon3, Mon4 +2');
        expect(learnerNames([mon('Eevee', { nickname: 'Pip' })], t)).toBe('Pip');
    });

    it('says who can learn it, who knows it, nobody, or that it is still checking', () => {
        const eevee = mon('Eevee');
        const pikachu = mon('Pikachu');
        expect(tmLearnersLine(undefined, t)).toBe('story.shop.tm-learners.checking');
        expect(tmLearnersLine({ can: [], knows: [] }, t)).toBe('story.shop.tm-learners.none');
        expect(tmLearnersLine({ can: [eevee], knows: [pikachu] }, t)).toBe(
            'story.shop.tm-learners.can {"names":"Eevee"} story.shop.tm-learners.knows {"names":"Pikachu"}',
        );
        expect(tmLearnersLine({ can: [], knows: [pikachu] }, t)).toBe(
            'story.shop.tm-learners.none-other story.shop.tm-learners.knows {"names":"Pikachu"}',
        );
    });

    it("gives a focused cell the count, or that nobody can, and nothing while it checks", () => {
        expect(tmLearnersCellPhrase(undefined, t)).toBe('');
        expect(tmLearnersCellPhrase({ can: [mon('Eevee'), mon('Abra')], knows: [] }, t)).toBe(
            'story.shop.tm-learners.cell {"count":2}',
        );
        expect(tmLearnersCellPhrase({ can: [], knows: [mon('Abra')] }, t)).toBe('story.shop.tm-learners.cell-none');
    });

    it("leaves Electivire's member out of his page's line", () => {
        const member = mon('Eevee');
        const other = mon('Abra');
        const learners = withoutMember({ can: [member, other], knows: [] }, member.id);
        expect(learners.can).toEqual([other]);
        expect(tmOtherLearnersLine(learners, t)).toBe('story.relearner.tm-others {"names":"Abra"}');
        expect(tmOtherLearnersLine({ can: [], knows: [] }, t)).toBe('story.shop.tm-learners.none-other');
        expect(tmOtherLearnersLine(undefined, t)).toBe('story.shop.tm-learners.checking');
    });
});
