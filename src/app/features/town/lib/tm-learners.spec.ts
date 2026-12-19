import { describe, expect, it } from 'vitest';
import EN from '../../../../../public/i18n/en.json';
import { canLearnMove, moveCompatibility } from '../../dungeon/lib/progression';
import { tmMoves } from './tm-tutor';
import { TM_LEARNER_NAMES_SHOWN, loadTmLearnerIndex, tmLearnersLine } from './tm-learners';
import type { TmLearnerCandidate } from './tm-learners';

/**
 * "Which of my Pokémon can learn this disc?" (Discord 2026-12-11, owner
 * 2026-12-19): the answer the TM counter and Electivire's TM page share.
 */

let nextId = 0;
function mon(species: string, extra: Partial<TmLearnerCandidate> = {}): TmLearnerCandidate {
    return { id: `m${nextId++}`, species, moves: [], partySlot: -1, ...extra };
}

/** The English pack, with its `{{params}}` filled: the words a player reads. */
function en(key: string, params: Record<string, string | number> = {}): string {
    const text = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], EN);
    if (typeof text !== 'string') throw new Error(`no English row for ${key}`);
    return text.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name]));
}

describe('who on the roster can learn a TM (tm-learners.ts)', () => {
    it('answers with the disc\'s own rule: the species is compatible and does not know it yet', async () => {
        const squirtle = mon('Squirtle');
        const charmander = mon('Charmander');
        const wartortle = mon('Wartortle', { moves: ['Surf'] });
        const index = await loadTmLearnerIndex([squirtle, charmander, wartortle]);

        const surf = index.learnersOf('Surf');
        expect(surf.kind).toBe('learners');
        expect(surf.kind === 'learners' && surf.learners.map(entry => entry.id)).toEqual([squirtle.id]);

        expect(index.learnersOf('Flamethrower')).toEqual({ kind: 'learners', learners: [charmander] });
        expect(index.learnersOf('Thunderbolt')).toEqual({ kind: 'none' });
    });

    it('says "already known" rather than "nobody" when every compatible Pokémon knows it', async () => {
        const index = await loadTmLearnerIndex([mon('Squirtle', { moves: ['Surf'] }), mon('Charmander')]);
        expect(index.learnersOf('Surf')).toEqual({ kind: 'known' });
    });

    it('agrees with canLearnMove for every TM move', async () => {
        const check = await moveCompatibility('Pikachu');
        for (const move of tmMoves()) {
            expect(check(move), move).toBe(await canLearnMove('Pikachu', move));
        }
        // A species the dex does not know learns nothing, as the disc refuses it.
        const unknown = await moveCompatibility('Not A Pokemon');
        expect(unknown('Rest')).toBe(false);
    });

    it('puts the team first, leader then partner, and the rest by name', async () => {
        const stored = [mon('Squirtle'), mon('Bulbasaur'), mon('Charmander', { nickname: 'Ash' })];
        const partner = mon('Pikachu', { partySlot: 1 });
        const leader = mon('Eevee', { partySlot: 0 });
        const index = await loadTmLearnerIndex([...stored, partner, leader]);
        const rest = index.learnersOf('Rest');
        expect(rest.kind === 'learners' && rest.learners.map(entry => entry.nickname ?? entry.species)).toEqual([
            'Eevee',
            'Pikachu',
            'Ash',
            'Bulbasaur',
            'Squirtle',
        ]);
    });

    it('reads each species once, however many of it the roster holds', async () => {
        const roster = Array.from({ length: 50 }, () => mon('Eevee'));
        const index = await loadTmLearnerIndex(roster);
        const rest = index.learnersOf('Rest');
        expect(rest.kind === 'learners' && rest.learners).toHaveLength(50);
    });

    describe('in words', () => {
        it('names up to three Pokémon, then counts the rest', async () => {
            const index = await loadTmLearnerIndex([
                mon('Eevee', { partySlot: 0 }),
                mon('Pikachu', { partySlot: 1 }),
                mon('Bulbasaur'),
                mon('Squirtle'),
                mon('Charmander'),
            ]);
            expect(tmLearnersLine(index.learnersOf('Rest'), en)).toBe(
                'Can learn it: Eevee, Pikachu, Bulbasaur and 2 more',
            );
            expect(tmLearnersLine(index.learnersOf('Flamethrower'), en)).toBe('Can learn it: Charmander');
            expect(TM_LEARNER_NAMES_SHOWN).toBe(3);
        });

        it('folds Pokémon called the same into one name with a count', async () => {
            const index = await loadTmLearnerIndex([mon('Eevee'), mon('Eevee'), mon('Eevee', { nickname: 'Bun' })]);
            expect(tmLearnersLine(index.learnersOf('Rest'), en)).toBe('Can learn it: Bun, Eevee ×2');
        });

        it('says when nobody can, and when they all know it already', async () => {
            const index = await loadTmLearnerIndex([mon('Squirtle', { moves: ['Surf'] })]);
            expect(tmLearnersLine(index.learnersOf('Thunderbolt'), en)).toBe('None of your Pokémon can learn it');
            expect(tmLearnersLine(index.learnersOf('Surf'), en)).toBe(
                'Your Pokémon that can learn it already know it',
            );
            expect(tmLearnersLine({ kind: 'none' }, en)).toBe('None of your Pokémon can learn it');
        });

        it('leaves one Pokémon out for the tutor, and says nothing when nobody else can', async () => {
            const pupil = mon('Squirtle', { partySlot: 0 });
            const index = await loadTmLearnerIndex([pupil, mon('Wartortle'), mon('Charmander')]);
            expect(tmLearnersLine(index.learnersOf('Surf'), en, pupil.id)).toBe('Also learnable by: Wartortle');
            expect(tmLearnersLine(index.learnersOf('Flamethrower'), en, pupil.id)).toBe('Also learnable by: Charmander');
            const alone = await loadTmLearnerIndex([pupil]);
            expect(tmLearnersLine(alone.learnersOf('Surf'), en, pupil.id)).toBe('');
            expect(tmLearnersLine(alone.learnersOf('Thunderbolt'), en, pupil.id)).toBe('');
        });

        it('counts the others past three for the tutor too', async () => {
            const pupil = mon('Eevee', { partySlot: 0 });
            const index = await loadTmLearnerIndex([
                pupil,
                ...['Bulbasaur', 'Charmander', 'Squirtle', 'Pikachu', 'Jigglypuff'].map(name => mon(name)),
            ]);
            expect(tmLearnersLine(index.learnersOf('Rest'), en, pupil.id)).toBe(
                'Also learnable by: Bulbasaur, Charmander, Jigglypuff and 2 more',
            );
        });
    });
});
