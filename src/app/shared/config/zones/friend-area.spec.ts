import { describe, expect, it, vi } from 'vitest';
import { QUIZ_CONFIG } from '../../../features/story/scenes/personality-quiz/game-config';
import { QUIZ_STARTER_SPECIES } from '../../../features/story/scenes/personality-quiz/quiz-sitting';
import { PARTNER_CANDIDATES } from '../../../features/story/config/partner-registry';
import { RT_FRIEND_AREA_BY_SPECIES, TYPE_FALLBACK_ZONE } from './friend-areas.config';
import { ZONE_REGISTRY } from './zone-registry.generated';
import { pmdGenerations } from '../../lib/pokemon-data/pmd-generations';
import { getPMDSpecies } from '../../lib/pokemon-data/pmd-species-adapter';
import { friendAreaFor } from './friend-area';

describe('friendAreaFor', () => {
    const partners = {
        Bulbasaur: 'beau-plains',
        Charmander: 'mt-cleft',
        Squirtle: 'turtleshell-pond',
        Pikachu: 'energetic-forest',
        Vulpix: 'darkness-ridge',
        Meowth: 'energetic-forest',
        Psyduck: 'turtleshell-pond',
        Machop: 'mt-discipline',
        Cubone: 'mt-deepgreen',
        Eevee: 'transform-forest',
        Chikorita: 'beau-plains',
        Cyndaquil: 'scorched-plains',
        Totodile: 'rub-a-dub-river',
        Treecko: 'overgrown-forest',
        Torchic: 'scorched-plains',
        Mudkip: 'peanut-swamp',
        Skitty: 'energetic-forest',
        Turtwig: 'beau-plains',
        Chimchar: 'scorched-plains',
        Piplup: 'turtleshell-pond',
        Munchlax: 'energetic-forest',
        Riolu: 'mt-discipline',
        Shinx: 'energetic-forest',
        Phanpy: 'safari',
        Snivy: 'beau-plains',
        Tepig: 'scorched-plains',
        Oshawott: 'turtleshell-pond',
        Axew: 'dragon-cave',
        Fennekin: 'scorched-plains',
        Froakie: 'turtleshell-pond',
    };

    it('pins a home for every current partner and all 30 starters the quiz choice offers', () => {
        expect(Object.keys(partners)).toEqual(PARTNER_CANDIDATES);
        for (const [species, zone] of Object.entries(partners)) {
            expect(friendAreaFor(species), species).toBe(zone);
        }
        // Both columns of the pairs, and every partner through "Neither, let me choose".
        const starters = new Set(QUIZ_STARTER_SPECIES);
        for (const species of Object.values(QUIZ_CONFIG.nature_to_pokemon).flat()) expect(starters, species).toContain(species);
        expect(starters.size).toBe(30);
        for (const species of starters) {
            expect(friendAreaFor(species), species).toBe(partners[species as keyof typeof partners]);
        }
        expect([...new Set(PARTNER_CANDIDATES.map(friendAreaFor))].sort()).toEqual([
            'beau-plains', 'darkness-ridge', 'dragon-cave', 'energetic-forest',
            'mt-cleft', 'mt-deepgreen', 'mt-discipline', 'overgrown-forest',
            'peanut-swamp', 'rub-a-dub-river', 'safari', 'scorched-plains',
            'transform-forest', 'turtleshell-pond',
        ]);
    });

    it('uses primary-type fallback for the 12 later-generation partners', () => {
        const later = PARTNER_CANDIDATES.filter(species => getPMDSpecies(species)!.num > 386);
        expect(later).toHaveLength(12);
        for (const species of later) {
            expect(RT_FRIEND_AREA_BY_SPECIES[species], species).toBeUndefined();
            expect(friendAreaFor(species), species).toBe(TYPE_FALLBACK_ZONE[getPMDSpecies(species)!.types[0]]);
        }
    });

    it('keeps every partner evolution branch in its original home', () => {
        const dex = pmdGenerations.get(9).species;
        const visit = (name: string, expected: string): void => {
            expect(friendAreaFor(name), name).toBe(expected);
            for (const evolved of dex.get(name)?.evos ?? []) visit(evolved, expected);
        };
        for (const partner of PARTNER_CANDIDATES) visit(partner, friendAreaFor(partner));
        // Evolution changes the primary type: the base family still wins.
        expect(friendAreaFor('Vibrava')).toBe(friendAreaFor('Trapinch'));
        expect(friendAreaFor('Corviknight')).toBe(friendAreaFor('Rookidee'));
        expect(friendAreaFor('Sylveon')).toBe('transform-forest');
        expect(friendAreaFor('Annihilape')).toBe('energetic-forest');
    });

    it('normalizes dex names and forms, including the two Unown chambers', () => {
        expect(friendAreaFor('charmeleon')).toBe('mt-cleft');
        expect(friendAreaFor('Charizard-Mega-X')).toBe('mt-cleft');
        expect(friendAreaFor('Raichu-Alola')).toBe('energetic-forest');
        expect(friendAreaFor('Sirfetch’d')).toBe(friendAreaFor('Farfetch’d'));
        expect(friendAreaFor('Perrserker')).toBe(friendAreaFor('Meowth'));
        expect(friendAreaFor('Unown')).toBe('aged-chamber-an');
        expect(friendAreaFor('Unown-N')).toBe('aged-chamber-an');
        expect(friendAreaFor('Unown-O')).toBe('aged-chamber-o');
        expect(friendAreaFor('Unown-Question')).toBe('aged-chamber-o');
        expect(friendAreaFor('Deoxys-Speed')).toBe('enclosed-island');
    });

    it('exercises all type fallbacks and gives unknown names the Normal home', () => {
        const representatives = [
            'Munchlax', 'Fennekin', 'Froakie', 'Shinx', 'Snivy', 'Vanillite',
            'Riolu', 'Trubbish', 'Drilbur', 'Rookidee', 'Gothita', 'Sewaddle',
            'Roggenrola', 'Yamask', 'Axew', 'Purrloin', 'Klink', 'Spritzee',
        ];
        expect(new Set(representatives.map(species => getPMDSpecies(species)!.types[0])).size).toBe(18);
        for (const species of representatives) {
            const type = getPMDSpecies(species)!.types[0];
            expect(friendAreaFor(species), species).toBe(TYPE_FALLBACK_ZONE[type]);
        }
        for (const name of ['', 'not-a-pokemon', 'constructor', '__proto__']) {
            expect(friendAreaFor(name), name).toBe(TYPE_FALLBACK_ZONE.Normal);
        }
    });

    it('resolves every dex species to a registered home, never Luminous Spring', () => {
        const homes = new Set<string>(ZONE_REGISTRY.filter(zone => zone.kind === 'friend-area').map(zone => zone.slug));
        for (const species of pmdGenerations.get(9).species) {
            const zone = friendAreaFor(species.name);
            expect(homes.has(zone), species.name).toBe(true);
            expect(zone, species.name).not.toBe('spring');
        }
    });

    it('is deterministic without consuming randomness or changing the tables', () => {
        const rtBefore = { ...RT_FRIEND_AREA_BY_SPECIES };
        const fallbackBefore = { ...TYPE_FALLBACK_ZONE };
        const random = vi.spyOn(Math, 'random').mockImplementation(() => {
            throw new Error('Friend-area lookup must not draw randomness');
        });
        try {
            const species = [...PARTNER_CANDIDATES, 'Sylveon', 'Corviknight', 'Unown-O', 'unknown'];
            const first = species.map(friendAreaFor);
            expect([...species].reverse().map(friendAreaFor).reverse()).toEqual(first);
            expect(species.map(friendAreaFor)).toEqual(first);
            expect(random).not.toHaveBeenCalled();
            expect(RT_FRIEND_AREA_BY_SPECIES).toEqual(rtBefore);
            expect(TYPE_FALLBACK_ZONE).toEqual(fallbackBefore);
        } finally {
            random.mockRestore();
        }
    });
});
