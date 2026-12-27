import { describe, expect, it } from 'vitest';
import { isAnnouncedShiny, isHeardShiny, ShinySightings, sightKey, type ShinySightCandidate } from './shiny-sighting';

/**
 * A shiny foe's first sight on a floor (owner 2026-12-06, bosses since
 * 2026-12-19): once per Pokémon per floor, only for a shiny foe (a wild one
 * or a boss), and only off what the leader can
 * see (the scene hands in Z-targeting's list; `shiny-sighting-wiring.spec.ts`).
 */

type Foe = ShinySightCandidate;

function foe(id: string, extra: Partial<Foe> = {}): Foe {
    return { id, isShiny: false, isAlly: false, stats: { hp: 20 }, ...extra };
}

describe('isAnnouncedShiny — who the cue is about', () => {
    it('a live shiny foe, wild or a boss, and nobody else', () => {
        expect(isAnnouncedShiny(foe('a', { isShiny: true }))).toBe(true);
        // A shiny boss gets the wild shiny's cue (Discord 2026-12-14)
        expect(isAnnouncedShiny(foe('boss-0', { isShiny: true, isBoss: true }))).toBe(true);
        expect(isAnnouncedShiny(foe('b'))).toBe(false);
        expect(isAnnouncedShiny(foe('boss-1', { isBoss: true }))).toBe(false);
        // A shiny recruit walking with you is yours, not news
        expect(isAnnouncedShiny(foe('c', { isShiny: true, isAlly: true }))).toBe(false);
        // The purple Kecleon wears its coat by design
        expect(isAnnouncedShiny(foe('e', { isShiny: true, isPassive: true }))).toBe(false);
        expect(isAnnouncedShiny(foe('f', { isShiny: true, stats: { hp: 0 } }))).toBe(false);
    });
});

describe('isHeardShiny — who is heard before it is seen', () => {
    it('a live wild shiny; never a boss, nor a Kecleon once robbed', () => {
        expect(isHeardShiny(foe('enemy-1', { isShiny: true }))).toBe(true);
        expect(isHeardShiny(foe('enemy-2'))).toBe(false);
        expect(isHeardShiny(foe('enemy-3', { isShiny: true, stats: { hp: 0 } }))).toBe(false);
        expect(isHeardShiny(foe('boss-0', { isShiny: true, isBoss: true }))).toBe(false);
        expect(isHeardShiny(foe('kecleon-shopkeeper', { isShiny: true }))).toBe(false);
        expect(isHeardShiny(foe('kecleon-thief-hunter-1-40', { isShiny: true }))).toBe(false);
    });
});

describe('ShinySightings — heard once per floor', () => {
    it('returns each wild shiny once, a later spawn when it comes, and all again on a new floor', () => {
        const sightings = new ShinySightings();
        const a = foe('a', { isShiny: true });
        const b = foe('b', { isShiny: true });
        expect(sightings.hear([foe('plain'), a])).toEqual([a]);
        expect(sightings.hear([a])).toEqual([]);
        expect(sightings.hear([a, b])).toEqual([b]);
        // Hearing one is not seeing it
        expect(sightings.anyUnseen([a])).toBe(true);
        sightings.reset();
        expect(sightings.hear([a, b])).toEqual([a, b]);
    });
});

describe('sightKey — who a foe is for the once-per-floor rule', () => {
    it('a phases boss\'s later forme is the guardian it changed from', () => {
        expect(sightKey('boss-0-forme-1')).toBe('boss-0');
        expect(sightKey('boss-2-forme-3')).toBe('boss-2');
        expect(sightKey('boss-0')).toBe('boss-0');
    });

    it('a crew\'s later wave and every other foe are themselves', () => {
        expect(sightKey('boss-1-wave-1')).toBe('boss-1-wave-1');
        expect(sightKey('enemy-4')).toBe('enemy-4');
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

    it('the fast path is false on a floor with no shiny foe, which is nearly every floor', () => {
        const sightings = new ShinySightings();
        expect(sightings.anyUnseen([])).toBe(false);
        expect(sightings.anyUnseen([foe('a'), foe('b', { isShiny: true, isAlly: true }), foe('boss-0', { isBoss: true })])).toBe(false);
        expect(sightings.anyUnseen([foe('boss-0', { isShiny: true, isBoss: true })])).toBe(true);
    });

    it('a shiny boss\'s forme change is the same Pokémon: announced once', () => {
        const sightings = new ShinySightings();
        const first = foe('boss-0', { isShiny: true, isBoss: true });
        expect(sightings.sight([first])).toEqual([first]);
        const next = foe('boss-0-forme-1', { isShiny: true, isBoss: true });
        expect(sightings.anyUnseen([next])).toBe(false);
        expect(sightings.sight([next])).toEqual([]);
        expect(sightings.hasSeen('boss-0-forme-1')).toBe(true);
    });

    it('a crew\'s next wave is a Pokémon of its own: announced when it stands', () => {
        const sightings = new ShinySightings();
        const first = foe('boss-0', { isShiny: true, isBoss: true });
        const second = foe('boss-0-wave-1', { isShiny: true, isBoss: true });
        sightings.sight([first]);
        expect(sightings.sight([second])).toEqual([second]);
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
