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

    it('blocks OHKO moves', () => {
        for (const m of ['Guillotine', 'Fissure', 'Horn Drill', 'Sheer Cold']) {
            expect(isMoveImplemented(m), m).toBe(false);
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

    it('blocks status moves with unmodelled mechanics', () => {
        // What is STILL missing after G4b (doc 30 §1.1): hazards, cures,
        // side-wide buffs, Perish Song, Ingrain — and Torment / Disable,
        // whose dex volatiles look exactly like Taunt's and Encore's but
        // which nothing in the engine acts on. That last pair is why the
        // `mapDexStatus` switch is a whitelist and not a passthrough.
        for (const m of [
            'Stealth Rock',
            'Heal Bell',
            'Splash',
            'Teleport',
            'Tailwind',
            'Perish Song',
            'Ingrain',
            'Torment',
            'Disable',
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
        expect(filterImplementedMoves(['Growl', 'Torment', 'Tackle', 'Fissure'])).toEqual([
            'Growl',
            'Tackle',
        ]);
    });
});
