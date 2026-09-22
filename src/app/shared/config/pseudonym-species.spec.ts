import { describe, expect, it } from 'vitest';
import { PSEUDONYM_SPECIES } from '@singularity/pmd-contracts';
import { getPMDSpriteInfo } from '../lib/pokemon-data';

/**
 * The contract's pseudonym wordlist, checked against the client's own species
 * data (owner, 2026-09-22).
 *
 * `PSEUDONYM_SPECIES` has to live in `@singularity/pmd-contracts`, because
 * api-time is what derives a name from it and api-time cannot import this
 * app. That leaves the list one copy away from the data it describes, and the
 * failure mode is quiet: a species the client does not know renders as the
 * Substitute "?" instead of a portrait, on every byline that player ever
 * writes, with nothing in any log. So the two are tied together here.
 *
 * This is also the guard on the wordlist's stated rule — "every name resolves
 * to a real CDN portrait". Adding a species outside that promise (a dex
 * number in `MISSING_SPRITE_DEX_NOS`, or a name `@pkmn/data` spells
 * differently) fails here rather than in front of a player.
 */
describe('PSEUDONYM_SPECIES', () => {
    it('names a species this client knows, with a real sprite, every time', () => {
        const substitutes = PSEUDONYM_SPECIES.filter(
            species => !getPMDSpriteInfo(species).hasSprite,
        );
        expect(substitutes).toEqual([]);
    });

    it('spells each name the way the species data does', () => {
        const misspelled = PSEUDONYM_SPECIES.filter(
            species => getPMDSpriteInfo(species).name !== species,
        );
        expect(misspelled).toEqual([]);
    });

    /**
     * A pseudonym is drawn in the game font and read aloud by screen readers.
     * `Nidoran♀` and `Mr. Mime` are the names this excludes — the font has no
     * glyph for one and the other is two words where the format expects one.
     */
    it('keeps every name to plain single-word ASCII', () => {
        const awkward = PSEUDONYM_SPECIES.filter(species => !/^[A-Za-z0-9]+$/.test(species));
        expect(awkward).toEqual([]);
    });
});
