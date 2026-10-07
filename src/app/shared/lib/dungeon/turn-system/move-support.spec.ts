import { describe, expect, it } from 'vitest';
import { filterImplementedMoves, isMoveImplemented } from './move-support';

/** No-mislabel rule: only moves the engine actually performs get offered. */
describe('move support classifier', () => {
    it('allows plain damaging moves', () => {
        for (const m of ['Tackle', 'Ember', 'Thunderbolt', 'Karate Chop']) {
            expect(isMoveImplemented(m), m).toBe(true);
        }
    });

    it('allows special-damage formulas the calc engine computes', () => {
        for (const m of ['Seismic Toss', 'Dragon Rage', 'Low Kick', 'Grass Knot']) {
            expect(isMoveImplemented(m), m).toBe(true);
        }
    });

    it('allows drain and recoil moves (resolver applies both)', () => {
        for (const m of ['Absorb', 'Giga Drain', 'Take Down', 'Double-Edge']) {
            expect(isMoveImplemented(m), m).toBe(true);
        }
    });

    it('allows status moves whose effect the resolver applies', () => {
        for (const m of ['Growl', 'Swords Dance', 'Thunder Wave', 'Confuse Ray', 'Recover', 'Toxic', 'Hypnosis']) {
            expect(isMoveImplemented(m), m).toBe(true);
        }
    });

    it('offers the one-hit KOs and the turn-system effects now that the resolver performs them', () => {
        for (const m of [
            'Guillotine', 'Fissure', 'Horn Drill', 'Sheer Cold',
            'Counter', 'Mirror Coat', 'Metal Burst', 'Bide', 'Beat Up', 'Fling', 'Present',
        ]) {
            expect(isMoveImplemented(m), m).toBe(true);
        }
    });

    it('allows the weather-setting moves the engine flips floor weather for', () => {
        for (const m of ['Sunny Day', 'Rain Dance', 'Sandstorm', 'Hail', 'Snowscape']) {
            expect(isMoveImplemented(m), m).toBe(true);
        }
        // A dex weather move the engine does NOT map stays blocked
        expect(isMoveImplemented('Chilly Reception')).toBe(false);
    });

    it('allows the defensive states the engine now models (G4a)', () => {
        for (const m of [
            'Protect',
            'Detect',
            "King's Shield",
            'Spiky Shield',
            'Baneful Bunker',
            'Reflect',
            'Light Screen',
            'Safeguard',
            'Mist',
        ]) {
            expect(isMoveImplemented(m), m).toBe(true);
        }
    });

    it('allows the utility states the engine now models (G4b)', () => {
        // Four of these unhid themselves: `mapDexStatus` maps their dex
        // volatiles, so the generic status path applies them and this
        // classifier sees them without naming any of them. Curse and
        // Substitute are the two the dex can't describe, and are whitelisted
        // by name in move-support.ts.
        for (const m of ['Leech Seed', 'Taunt', 'Encore', 'Attract', 'Curse', 'Substitute']) {
            expect(isMoveImplemented(m), m).toBe(true);
        }
    });

    it('allows the four the dex could already describe (G4c)', () => {
        // Ingrain, Torment and Disable unhid themselves the way G4b's four
        // did — `mapDexStatus` maps their volatiles and nothing here names
        // them. Perish Song is the third move in `move-support.ts` that the
        // dex cannot route at all (no volatile; an `onHitField` we never
        // run), so it joins Curse and Substitute on the by-name whitelist.
        for (const m of ['Ingrain', 'Torment', 'Disable', 'Perish Song']) {
            expect(isMoveImplemented(m), m).toBe(true);
        }
    });

    it('allows the exotic states the engine now models (G4d)', () => {
        // Three more that unhid themselves off `mapDexStatus`: Nightmare,
        // Foresight/Odor Sleuth and Magnet Rise all carried a volatile this
        // engine simply had no state to name. Rest is the odd one — it was
        // never blocked (its dex `heal` made it look implemented) and was
        // doing the WRONG thing, so `NAPPING_MOVE` is a name in
        // move-support.ts for the resolver's benefit, not for this
        // classifier's.
        for (const m of [
            'Nightmare',
            'Foresight',
            'Odor Sleuth',
            'Magnet Rise',
            'Rest',
        ]) {
            expect(isMoveImplemented(m), m).toBe(true);
        }
    });

    it('blocks status moves with unmodelled mechanics', () => {
        // What is STILL missing after G4d (doc 30 §1.1): hazards, cures,
        // side-wide buffs, and the two conditions left in the wiki's
        // unmodelled list. `mapDexStatus` stays a whitelist and not a
        // passthrough for exactly these: Imprison's volatile is as readable
        // as Torment's was, and nothing in the engine acts on it. Mean Look
        // carries no volatile at all and still does nothing here — a move
        // with no mapped effect is blocked, not silently offered.
        //
        // Magnet Rise used to head this list and is now on the one below:
        // its volatile is mapped, which is the whole of what "unhide a move"
        // means here. Transform is its replacement — a volatile-less move
        // for a state doc 30 still has no row for.
        for (const m of [
            'Stealth Rock',
            'Heal Bell',
            'Splash',
            'Teleport',
            'Tailwind',
            'Imprison',
            'Mean Look',
            'Transform',
            // The guard-the-SIDE family is deliberately not folded into
            // Protect: PMD has no side to guard (DEFENSIVE_STATUS_MOVES).
            'Wide Guard',
            'Quick Guard',
            'Crafty Shield',
        ]) {
            expect(isMoveImplemented(m), m).toBe(false);
        }
    });

    it('blocks unknown moves', () => {
        expect(isMoveImplemented('Totally Made Up Move')).toBe(false);
    });

    it('filterImplementedMoves preserves order and drops the rest', () => {
        expect(filterImplementedMoves(['Growl', 'Imprison', 'Tackle', 'Fissure'])).toEqual([
            'Growl',
            'Tackle',
            'Fissure',
        ]);
    });
});
