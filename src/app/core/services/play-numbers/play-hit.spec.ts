import { PLAY_HIT_CAUSES, PLAY_NAME_OTHER, PLAY_TRAPS } from '@singularity/pmd-contracts';
import { describe, expect, it } from 'vitest';
import { playHit } from './play-hit';

describe('playHit', () => {
    it('a Pokémon and its move, as the registry spells them', () => {
        expect(playHit({ source: 'Zapdos', move: 'Thunder Shock' })).toEqual(['Zapdos', 'Thunder Shock']);
        expect(playHit({ source: 'Raichu-Alola', move: 'Struggle' })).toEqual(['Raichu-Alola', 'Struggle']);
    });

    it('an ability or a thrown item in the move\'s place', () => {
        expect(playHit({ source: 'Darkrai', move: 'Bad Dreams' })).toEqual(['Darkrai', 'Bad Dreams']);
        expect(playHit({ source: 'Geodude', move: 'Gravelerock' })).toEqual(['Geodude', 'Gravelerock']);
    });

    it('a trap, the wind and a cause by the server\'s word for it', () => {
        for (const word of [...PLAY_TRAPS, ...PLAY_HIT_CAUSES]) expect(playHit({ source: word })).toEqual([word]);
        expect(playHit({ source: { key: 'dungeon.status.name.badPoison' } })).toEqual(['badPoison']);
        expect(playHit({ source: 'Wobbuffet', move: { key: 'dungeon.status.name.counter' } })).toEqual(['Wobbuffet', 'counter']);
    });

    it('a weather the server has no word for is the weather', () => {
        expect(playHit({ source: { key: 'dungeon.hud.weather.hail' } })).toEqual(['hail']);
        expect(playHit({ source: { key: 'dungeon.hud.weather.snow' } })).toEqual(['weather']);
    });

    it('any other text is `other`, never itself', () => {
        expect(playHit({ source: 'Mr. Sparkles', move: 'My Best Move' })).toEqual([PLAY_NAME_OTHER, PLAY_NAME_OTHER]);
        expect(playHit({ source: { key: 'dungeon.log.party.leader-down', params: { name: 'Mr. Sparkles' } } })).toEqual([PLAY_NAME_OTHER]);
        expect(playHit({ source: '' })).toEqual([PLAY_NAME_OTHER]);
    });
});
