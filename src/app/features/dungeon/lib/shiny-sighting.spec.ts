import { describe, expect, it } from 'vitest';
import { isWildShiny, ShinySightings, type ShinySightCandidate } from './shiny-sighting';

/**
 * A wild shiny's first sight on a floor (owner 2026-12-06): once per
 * Pokémon per floor, only for a wild shiny, and only off what the leader can
 * see (the scene hands in Z-targeting's list; `shiny-sighting-wiring.spec.ts`).
 */

function foe(id: string, extra: Partial<ShinySightCandidate> = {}): ShinySightCandidate {
    return { id, isShiny: false, isAlly: false, stats: { hp: 20 }, ...extra };
}

describe('isWildShiny — who the cue is about', () => {
    it('a live wild shiny, and nobody else', () => {
        expect(isWildShiny(foe('a', { isShiny: true }))).toBe(true);
        expect(isWildShiny(foe('b'))).toBe(false);
        // A shiny recruit walking with you is yours, not news
        expect(isWildShiny(foe('c', { isShiny: true, isAlly: true }))).toBe(false);
        // Pit and raid bosses are shiny every time
        expect(isWildShiny(foe('d', { isShiny: true, isBoss: true }))).toBe(false);
        expect(isWildShiny(foe('e', { isShiny: true, isPassive: true }))).toBe(false);
        expect(isWildShiny(foe('f', { isShiny: true, stats: { hp: 0 } }))).toBe(false);
    });
});

describe('ShinySightings — first sight per floor', () => {
    it('returns a shiny the first time it is in view, and never again on the floor', () => {
        const sightings = new ShinySightings();
        const shiny = foe('s1', { isShiny: true });
        expect(sightings.sight([foe('plain'), shiny])).toEqual([shiny]);
        expect(sightings.hasSeen('s1')).toBe(true);
        // Out of view and back in: no second cue
        expect(sightings.sight([])).toEqual([]);
        expect(sightings.sight([shiny])).toEqual([]);
    });

    it('two shinies in view at once each get their own cue, in the order given', () => {
        const sightings = new ShinySightings();
        const a = foe('a', { isShiny: true });
        const b = foe('b', { isShiny: true });
        expect(sightings.sight([b, a])).toEqual([b, a]);
    });

    it('a shiny never in view is never announced, and keeps the fast path asking', () => {
        const sightings = new ShinySightings();
        const far = foe('far', { isShiny: true });
        const near = foe('near', { isShiny: true });
        const floor = [far, near, foe('x')];
        expect(sightings.anyUnseen(floor)).toBe(true);
        expect(sightings.sight([near])).toEqual([near]);
        expect(sightings.anyUnseen(floor)).toBe(true);
        expect(sightings.sight([far])).toEqual([far]);
        expect(sightings.anyUnseen(floor)).toBe(false);
    });

    it('the fast path is false on a floor with no wild shiny, which is nearly every floor', () => {
        const sightings = new ShinySightings();
        expect(sightings.anyUnseen([])).toBe(false);
        expect(sightings.anyUnseen([foe('a'), foe('b', { isShiny: true, isBoss: true })])).toBe(false);
    });

    it('a new floor forgets: the same id on the next floor is a new Pokémon', () => {
        const sightings = new ShinySightings();
        const shiny = foe('enemy-0', { isShiny: true });
        sightings.sight([shiny]);
        sightings.reset();
        expect(sightings.hasSeen('enemy-0')).toBe(false);
        expect(sightings.sight([shiny])).toEqual([shiny]);
    });
});
